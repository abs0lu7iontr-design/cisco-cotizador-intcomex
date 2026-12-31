import os
import pathlib
import sys
import re
import json
import threading
import urllib.parse
import urllib.request
import urllib.error
import webview
from datetime import datetime
from typing import Dict, Any, Optional

APP_VERSION = "2.58.1"

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from db_manager import DatabaseManager
from auth_manager import AuthManager
from file_processor import FileProcessor
from dashboard_analytics import AnalyticsEngine

def get_resource_path(relative_path: str) -> str:
    """
    Resolves absolute path to resource reliably in both development
    and PyInstaller bundled executable modes.
    """
    # 1. PyInstaller single-folder / temp extraction directory
    if hasattr(sys, '_MEIPASS'):
        bundle_path = os.path.join(sys._MEIPASS, relative_path)
        if os.path.exists(bundle_path):
            return bundle_path

    # 2. Check next to executable or in _internal
    exe_dir = os.path.dirname(os.path.abspath(sys.executable))
    current_file_dir = os.path.dirname(os.path.abspath(__file__))
    
    candidate_paths = [
        os.path.join(exe_dir, relative_path),
        os.path.join(exe_dir, "_internal", relative_path),
        os.path.join(current_file_dir, relative_path),
        os.path.join(current_file_dir, "..", relative_path),
        os.path.join(os.getcwd(), relative_path),
    ]

    for p in candidate_paths:
        if os.path.exists(p):
            return os.path.abspath(p)

    return os.path.abspath(candidate_paths[0])

EDGE_BASE_URL = (os.environ.get("CISCO_AUTOMATED_EDGE_URL", "https://cisco-automated.pages.dev") or "https://cisco-automated.pages.dev").rstrip("/")
EDGE_FALLBACK_URL = "https://develop.cisco-automated.pages.dev"
MAX_DESKTOP_UPDATE_BYTES = 32 * 1024 * 1024


class DesktopBridge:
    """
    Python-to-JavaScript Bridge exposed to the desktop WebEngine/WebView.
    Allows the HTML/React frontend to call Python native desktop methods seamlessly.
    """

    def __init__(self, window_ref=None):
        self._window = window_ref
        self._db = DatabaseManager(consolidate_on_init=False)
        self._auth = AuthManager(self._db)
        self._file_processor = FileProcessor()
        self._analytics = AnalyticsEngine(self._db)

    def _set_window(self, window):
        self._window = window

    def _require_authenticated_user(self) -> Optional[str]:
        """Returns authenticated username or None if no Desktop session is active."""
        user_id = self._auth.get_current_user_id()
        username = self._auth.get_current_username()
        if not self._auth.current_user or not user_id or not username:
            return None
        return username

    def _is_within_allowed_storage(self, target_path: str) -> bool:
        """Verifies target_path (resolving symlinks via realpath) lies inside an approved gravity_storage folder."""
        try:
            target_real = os.path.realpath(target_path)
            allowed_bases = [
                self._file_processor.base_storage_dir,
            ]
            if not getattr(sys, "frozen", False):
                allowed_bases.append(os.path.join(os.getcwd(), "gravity_storage"))
            if getattr(sys, "frozen", False):
                exe_dir = os.path.dirname(os.path.abspath(sys.executable))
                allowed_bases.append(os.path.join(exe_dir, "gravity_storage"))
            for base_dir in allowed_bases:
                if not base_dir:
                    continue
                base_real = os.path.realpath(base_dir)
                if os.path.commonpath([base_real, target_real]) == base_real:
                    return True
            return False
        except Exception:
            return False

    # -------------------------------------------------------------------------
    # 1. RBAC AUTHENTICATION & SESSION
    # -------------------------------------------------------------------------
    def login_user(self, username, password):
        """Authenticates user via bcrypt/RBAC and returns user session info."""
        success, msg = self._auth.login(username, password)
        if success:
            user = self._auth.current_user
            return {
                "success": True,
                "message": msg,
                "user": {
                    "username": user["username"],
                    "full_name": user["full_name"],
                    "role": user["role"],
                    "email": user.get("email", "")
                }
            }
        else:
            return {"success": False, "message": msg}

    def get_current_user(self):
        if self._auth.current_user:
            u = self._auth.current_user
            return {
                "username": u["username"],
                "full_name": u["full_name"],
                "role": u["role"],
                "email": u.get("email", "")
            }
        return None

    def _require_non_viewer_user(self) -> Optional[str]:
        """Returns authenticated username only if caller is not a read-only viewer."""
        user = getattr(self._auth, "current_user", None)
        if not user or not isinstance(user, dict):
            return None
        username = str(user.get("username") or "").strip()
        role = str(user.get("role") or "").strip().lower()
        if not username or role == "viewer":
            return None
        return username

    def edge_session_auth(self, username, password, turnstile_token="", two_factor_proof=""):
        """Performs server-side Edge session authentication from Desktop app when online."""
        payload = {
            "username": str(username or "").strip(),
            "password": str(password or ""),
            "desktopClient": True,
        }
        if turnstile_token:
            payload["turnstileToken"] = str(turnstile_token)
        if two_factor_proof:
            payload["twoFactorProof"] = str(two_factor_proof)
        bridge_secret = os.environ.get("CISCO_DESKTOP_BRIDGE_SECRET", "").strip()
        extra = {"X-Desktop-Bridge-Secret": bridge_secret} if bridge_secret else None
        # Omit Origin header intentionally so /api/session-auth identifies native Desktop bridge cleanly
        res = self._forward_edge_request(
            "POST",
            "/api/session-auth",
            json.dumps(payload),
            timeout=8,
            omit_origin=True,
            extra_headers=extra,
        )
        if not res.get("success", True) or (res.get("_httpStatus", 200) >= 400):
            status_code = int(res.get("status") or res.get("_httpStatus") or 503)
            if "isEdgeUnavailable" not in res:
                res["isEdgeUnavailable"] = status_code >= 500 or status_code in (404, 405)
        return res

    def refresh_firebase_token(self, session_token=""):
        """Silently mints/refreshes a Firebase Custom Token from Desktop using active Edge session token."""
        tok = str(session_token or "").strip()
        if not tok:
            return {"success": False, "error": "Sesión Edge requerida."}
        return self._forward_edge_request(
            "POST",
            "/api/session-auth",
            json.dumps({"action": "firebase_token"}),
            session_token=tok,
            timeout=8,
        )

    def edge_session_action(self, action: str, payload_json: str = "{}", session_token: str = ""):
        """Proxies allow-listed /api/session-auth actions (revoke_all, security policy, login config) from native Desktop."""
        act = str(action or "").strip().lower()
        if act not in (
            "revoke_all",
            "get_login_config",
            "get_security_policy",
            "set_security_policy",
            "request_security_change_otp",
            "admin_revoke_user_sessions",
        ):
            return {"success": False, "status": 403, "_httpStatus": 403, "error": "Acción de sesión no permitida."}
        try:
            body = json.loads(payload_json) if isinstance(payload_json, str) and payload_json.strip() else {}
            if not isinstance(body, dict):
                body = {}
        except Exception:
            body = {}
        body["action"] = act
        return self._forward_edge_request(
            "POST",
            "/api/session-auth",
            json.dumps(body),
            session_token=session_token,
            timeout=10,
            omit_origin=True,
        )

    def edge_cloud_db_action(self, payload_json: str = "{}", session_token: str = ""):
        """Proxies allow-listed /api/cloud-db actions (e.g. report_security_incident) from native Desktop."""
        try:
            body = json.loads(payload_json) if isinstance(payload_json, str) and payload_json.strip() else {}
            if not isinstance(body, dict):
                return {"success": False, "status": 400, "_httpStatus": 400, "error": "Payload inválido."}
        except Exception:
            return {"success": False, "status": 400, "_httpStatus": 400, "error": "Payload inválido."}
        if str(body.get("action") or "").strip() not in ("report_security_incident",):
            return {"success": False, "status": 403, "_httpStatus": 403, "error": "Acción Cloud DB no permitida por este puente."}
        return self._forward_edge_request(
            "POST",
            "/api/cloud-db",
            json.dumps(body),
            session_token=session_token,
            timeout=15,
            omit_origin=True,
        )

    def edge_send_2fa_otp(self, payload_json: str, session_token: str = ""):
        """Proxies /api/send-2fa-otp from native Desktop (avoids Origin: null / file:// fetch failures)."""
        return self._forward_edge_request(
            "POST",
            "/api/send-2fa-otp",
            payload_json,
            session_token=session_token,
            timeout=12,
            omit_origin=True,
        )

    def edge_fedex_track(self, payload_json: str, session_token: str = ""):
        """Proxies /api/fedex-track from native Desktop."""
        if not self._require_non_viewer_user():
            return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
        return self._forward_edge_request(
            "POST",
            "/api/fedex-track",
            payload_json,
            session_token=session_token,
            timeout=15,
            omit_origin=True,
        )

    def edge_deal_reminder(self, payload_json: str, session_token: str = ""):
        """Proxies /api/deal-reminder-cron from native Desktop."""
        if not self._require_non_viewer_user():
            return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
        return self._forward_edge_request(
            "POST",
            "/api/deal-reminder-cron",
            payload_json,
            session_token=session_token,
            timeout=15,
        )

    def edge_geo_auth(self):
        """Checks connection geolocation via Cloudflare Edge from native Desktop."""
        return self._forward_edge_request(
            "GET",
            "/api/geo-auth",
            timeout=4,
            omit_origin=True,
        )

    def edge_cisco_proxy(self, payload_json: str, session_token: str = ""):
        """Proxies /api/cisco-proxy from native Desktop so server CISCO_CLIENT_* secrets work in .exe."""
        if not self._require_non_viewer_user():
            return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
        return self._forward_edge_request(
            "POST",
            "/api/cisco-proxy",
            payload_json,
            session_token=session_token,
            timeout=20,
            omit_origin=True,
        )

    def edge_cloud_db(self, payload_json: str, session_token: str = ""):
        """Proxies /api/cloud-db (Cloudflare BFF over Firestore REST) from native Desktop."""
        if not self._require_authenticated_user():
            return {"success": False, "code": "unauthenticated", "error": "Sesión local requerida."}
        return self._forward_edge_request(
            "POST",
            "/api/cloud-db",
            payload_json,
            session_token=session_token,
            timeout=20,
            omit_origin=True,
        )

    def _forward_edge_request(
        self,
        method: str,
        path_and_query: str,
        payload_json: str = "",
        session_token: str = "",
        timeout: int = 15,
        omit_origin: bool = False,
        extra_headers: Optional[Dict[str, str]] = None,
    ):
        """Forwards authenticated Edge HTTP requests on behalf of the PyWebView Desktop UI."""
        clean_path = path_and_query if str(path_and_query).startswith("/") else f"/{path_and_query}"
        headers = {
            "Accept": "application/json",
            "User-Agent": f"CiscoAutomatedDesktop/{APP_VERSION}",
        }
        if not omit_origin:
            headers["Origin"] = EDGE_BASE_URL
        if session_token:
            headers["X-Session-Token"] = str(session_token).strip()
        if extra_headers:
            for k, v in extra_headers.items():
                if v:
                    headers[k] = v
        data_bytes = None
        if method.upper() != "GET":
            headers["Content-Type"] = "application/json"
            data_bytes = (
                payload_json.encode("utf-8")
                if isinstance(payload_json, str)
                else json.dumps(payload_json).encode("utf-8")
            )
        req = urllib.request.Request(
            f"{EDGE_BASE_URL}{clean_path}",
            data=data_bytes,
            headers=headers,
            method=method.upper(),
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                status_code = getattr(resp, "status", 200) or 200
                try:
                    parsed = json.loads(raw) if raw else {}
                    if isinstance(parsed, dict):
                        parsed.setdefault("_httpStatus", status_code)
                        return parsed
                    return {"_httpStatus": status_code, "_rawText": raw}
                except Exception:
                    return {"_httpStatus": status_code, "_rawText": raw}
        except urllib.error.HTTPError as he:
            raw_err = ""
            try:
                raw_err = he.read().decode("utf-8", errors="replace")
                parsed_err = json.loads(raw_err)
                if isinstance(parsed_err, dict):
                    parsed_err.setdefault("success", False)
                    parsed_err.setdefault("status", he.code)
                    parsed_err["_httpStatus"] = he.code
                    parsed_err["_rawText"] = raw_err
                    return parsed_err
            except Exception:
                pass
            return {
                "success": False,
                "status": he.code,
                "_httpStatus": he.code,
                "isEdgeUnavailable": he.code >= 500 or he.code in (404, 405),
                "error": f"HTTP {he.code}",
                "_rawText": raw_err,
            }
        except Exception as e:
            return {
                "success": False,
                "status": 503,
                "_httpStatus": 503,
                "isEdgeUnavailable": True,
                "error": str(e),
                "_rawText": "",
            }

    def edge_partner_quote(
        self,
        method: str = "GET",
        query_string: str = "",
        payload_json: str = "",
        session_token: str = "",
    ):
        """Proxies /api/partner-quote from native Desktop."""
        m = str(method or "GET").upper().strip()
        if m not in ("GET", "POST"):
            return {"success": False, "status": 405, "_httpStatus": 405, "error": "Método no permitido."}
        if m == "POST":
            is_public_partner_action = False
            try:
                parsed_req = json.loads(payload_json) if isinstance(payload_json, str) and payload_json.strip() else payload_json
                is_public_partner_action = isinstance(parsed_req, dict) and parsed_req.get("action") in (
                    "confirm",
                    "send-confirmation-code",
                    "verify-view",
                )
            except Exception:
                is_public_partner_action = False
            if not is_public_partner_action and not self._require_non_viewer_user():
                return {"success": False, "status": 403, "_httpStatus": 403, "error": "Permisos insuficientes o sesión requerida."}
        qs = str(query_string or "").lstrip("?").strip()
        path = f"/api/partner-quote?{qs}" if qs else "/api/partner-quote"
        return self._forward_edge_request(m, path, payload_json, session_token, timeout=15)

    def edge_ai_proxy(self, method: str = "POST", payload_json: str = "", session_token: str = ""):
        """Proxies /api/ai-proxy (GET status / POST generation) from native Desktop."""
        m = str(method or "POST").upper().strip()
        if m not in ("GET", "POST"):
            return {"success": False, "status": 405, "_httpStatus": 405, "error": "Método no permitido."}
        if not self._require_non_viewer_user():
            return {"success": False, "status": 403, "_httpStatus": 403, "error": "Permisos insuficientes o sesión requerida."}
        return self._forward_edge_request(m, "/api/ai-proxy", payload_json, session_token, timeout=45)

    def edge_mining_audit(self, payload_json: str = "", session_token: str = ""):
        """Proxies /api/mining-audit from native Desktop."""
        if not self._require_non_viewer_user():
            return {"success": False, "status": 403, "_httpStatus": 403, "error": "Permisos insuficientes o sesión requerida."}
        return self._forward_edge_request("POST", "/api/mining-audit", payload_json, session_token, timeout=15)

    def edge_logout(self, session_token: str = ""):
        """Revokes Edge session from native Desktop."""
        return self._forward_edge_request(
            "POST",
            "/api/session-auth",
            json.dumps({"action": "logout"}),
            session_token=session_token,
            timeout=6,
            omit_origin=True,
        )

    def logout_user(self):
        self._auth.logout()
        return {"success": True}

    # -------------------------------------------------------------------------
    # 2. FILE UPLOAD, REGEX PARSING & HIERARCHICAL STORAGE
    # -------------------------------------------------------------------------
    def open_file_dialog(self):
        """Opens native desktop file dialog to pick an Estimate file (.xlsx)."""
        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "error": "Sesión de usuario requerida."}
        if not self._window:
            return None

        file_types = ('Excel Files (*.xlsx;*.xls)', 'All Files (*.*)')
        result = self._window.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=False, file_types=file_types)
        
        if not result or len(result) == 0:
            return None

        filepath = result[0]
        filename = os.path.basename(filepath)

        # Regex Validation: [Partner]_[ClienteFinal]_resto_del_nombre.xlsx
        is_valid, partner, client, err = self._file_processor.parse_filename(filename)
        if not is_valid:
            return {
                "success": False,
                "error": err
            }

        try:

            # Store in hierarchical folder structure: Partner / ClienteFinal / YYYY-MM / YYYY-MM-DD /
            stored_info = self._file_processor.organize_and_store_file(filepath)

            # Read file bytes to pass via Base64 directly (avoids huge JSON int-array serialization)
            # Guard file size before buffering into Base64 IPC (max 50 MB)
            if os.path.getsize(filepath) > 50 * 1024 * 1024:
                return {
                    "success": False,
                    "error": "El archivo excede el límite máximo de 50 MB soportado por la App Desktop."
                }
            with open(filepath, 'rb') as f:
                raw_bytes = f.read()
                import base64
                file_base64 = base64.b64encode(raw_bytes).decode('utf-8')

            # Audit Trail Log
            self._db.log_audit_event(
                current_user,
                "UPLOAD_ESTIMATE",
                f"Archivo {filename} subido para Partner: {partner}, Cliente: {client}. Guardado en: {stored_info['stored_filepath']}"
            )

            return {
                "success": True,
                "filepath": filepath,
                "filename": filename,
                "partner": partner,
                "client": client,
                "stored_filepath": stored_info["stored_filepath"],
                "file_base64": file_base64
            }
        except Exception as e:
            return {
                "success": False,
                "error": f"Error procesando archivo: {str(e)}"
            }

    # -------------------------------------------------------------------------
    # 3. DOWNLOAD & SAVE EXCEL FILE
    # -------------------------------------------------------------------------
    @staticmethod
    def _decode_ipc_bytes(file_bytes) -> bytes:
        if isinstance(file_bytes, str):
            import base64
            payload = file_bytes[4:] if file_bytes.startswith("b64:") else file_bytes
            return base64.b64decode(payload)
        return bytes(file_bytes)

    def download_excel_file(self, filename, file_bytes):
        """Opens native desktop save dialog to download the processed Excel file."""
        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "error": "Sesión de usuario requerida."}
        if not self._window:
            return {"success": False, "error": "No window reference"}

        file_types = ('Excel Files (*.xlsx)', 'All Files (*.*)')
        save_path = self._window.create_file_dialog(webview.SAVE_DIALOG, save_filename=filename, file_types=file_types)

        if not save_path:
            return {"success": False, "cancelled": True}

        target_file = save_path if isinstance(save_path, str) else save_path[0]
        if not target_file.lower().endswith(('.xlsx', '.xls')):
            target_file += ".xlsx"

        try:
            with open(target_file, 'wb') as f:
                f.write(self._decode_ipc_bytes(file_bytes))

            # Audit Log
            self._db.log_audit_event(
                current_user,
                "EXPORT_EXCEL",
                f"Cotización procesada descargada a: {target_file}"
            )
            return {"success": True, "filepath": target_file}
        except PermissionError:
            return {
                "success": False,
                "error": f"No se pudo guardar el archivo. '{os.path.basename(target_file)}' está abierto en Microsoft Excel u otra aplicación. Ciérralo e intenta nuevamente."
            }
        except Exception as e:
            return {"success": False, "error": str(e)}

    def save_binary_file(self, filename, file_bytes, file_label=""):
        """Opens native desktop save dialog for any binary export (.pdf, .pptx, .xlsx, .csv, .zip)."""
        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "error": "Sesión de usuario requerida."}
        if not self._window:
            return {"success": False, "error": "No window reference"}

        safe_name = os.path.basename(str(filename or "archivo.bin").strip()) or "archivo.bin"
        ext = os.path.splitext(safe_name)[1].lower()
        ext_filters = {
            ".pdf": ("PDF Document (*.pdf)", "All Files (*.*)"),
            ".pptx": ("PowerPoint Presentation (*.pptx)", "All Files (*.*)"),
            ".xlsx": ("Excel Files (*.xlsx)", "All Files (*.*)"),
            ".xls": ("Excel Legacy Files (*.xls)", "All Files (*.*)"),
            ".csv": ("CSV Files (*.csv)", "All Files (*.*)"),
            ".zip": ("ZIP Archive (*.zip)", "All Files (*.*)"),
        }
        file_types = ext_filters.get(ext, ("All Files (*.*)",))
        save_path = self._window.create_file_dialog(
            webview.SAVE_DIALOG,
            save_filename=safe_name,
            file_types=file_types,
        )
        if not save_path:
            return {"success": False, "cancelled": True}

        target_file = save_path if isinstance(save_path, str) else save_path[0]
        if ext and not target_file.lower().endswith(ext):
            target_file += ext

        try:
            raw_data = self._decode_ipc_bytes(file_bytes)
            with open(target_file, "wb") as f:
                f.write(raw_data)
            self._db.log_audit_event(
                current_user,
                "EXPORT_BINARY",
                f"Archivo exportado ({file_label or ext or 'bin'}): {target_file}",
            )
            return {"success": True, "filepath": target_file, "folder": os.path.dirname(target_file)}
        except PermissionError:
            return {
                "success": False,
                "error": f"No se pudo guardar '{os.path.basename(target_file)}' porque está abierto en otra aplicación.",
            }
        except Exception as e:
            return {"success": False, "error": str(e)}

    def save_estimate_structured(self, partner_name, client_final_name, filename, file_bytes):
        """
        Saves processed Excel file in hierarchical folder structure:
        gravity_storage / [Partner] / [ClienteFinal] / [Mes] / [filename]
        """
        try:
            current_user = self._require_non_viewer_user()
            if not current_user:
                return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
            byte_data = self._decode_ipc_bytes(file_bytes)
            res = self._file_processor.save_estimate_in_client_month_structure(
                byte_data,
                partner_name,
                client_final_name,
                filename
            )

            # Audit Log
            self._db.log_audit_event(
                current_user,
                "EXPORT_EXCEL",
                f"Cotización guardada en estructura: {res['filepath']}"
            )

            return res
        except PermissionError as pe:
            return {"success": False, "error": str(pe)}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def open_folder_in_explorer(self, folder_path):
        """Opens directory or highlights file in Windows file explorer (contained inside allowed storage)."""
        try:
            if not self._require_authenticated_user():
                return {"success": False, "error": "Sesión de usuario requerida."}
            if not folder_path:
                return {"success": False, "error": "Ruta no especificada"}
            target = os.path.realpath(str(folder_path).strip())
            if not self._is_within_allowed_storage(target):
                return {"success": False, "error": "Ruta fuera del almacenamiento autorizado."}
            if os.path.isfile(target):
                import subprocess
                windir = os.environ.get("WINDIR") or r"C:\Windows"
                explorer_bin = os.path.join(windir, "explorer.exe")
                if not os.path.isfile(explorer_bin):
                    explorer_bin = "explorer.exe"
                subprocess.Popen([explorer_bin, "/select,", target])
                return {"success": True}
            elif os.path.isdir(target):
                os.startfile(target)
                return {"success": True}
            parent = os.path.dirname(target)
            if parent and self._is_within_allowed_storage(parent) and os.path.isdir(parent):
                os.startfile(parent)
                return {"success": True}
            return {"success": False, "error": f"Directorio no encontrado: {target}"}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def open_email_client(self, recipient, cc="", subject="", body=""):
        """Opens native mail client (Outlook / Windows Mail) with pre-filled fields."""
        try:
            if not self._require_authenticated_user():
                return {"success": False, "error": "Sesión de usuario requerida."}
            import webbrowser
            clean_recipient = str(recipient or "").strip()
            if clean_recipient:
                if any(c in clean_recipient for c in ("\r", "\n", "?", "&", "#")) or not re.match(
                    r"^[^\s?&#<>@]+@[^\s?&#<>@]+\.[^\s?&#<>@]+$", clean_recipient
                ):
                    return {"success": False, "error": "Dirección de destinatario inválida."}
            normalized_body = (body or "").replace('\r\n', '\n').replace('\n', '\r\n')
            params = {}
            if cc:
                params['cc'] = str(cc).replace('\r', '').replace('\n', '')
            if subject:
                params['subject'] = str(subject).replace('\r', '').replace('\n', '')
            if normalized_body:
                params['body'] = normalized_body
            query_string = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
            mailto_url = f"mailto:{clean_recipient}?{query_string}" if query_string else f"mailto:{clean_recipient}"
            webbrowser.open(mailto_url)
            return {"success": True}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def search_storage(self, query_text=""):
        """Searches gravity_storage hierarchical folder and database for matching estimates (scoped by RBAC)."""
        try:
            if not self._require_authenticated_user():
                return {"success": False, "error": "Sesión de usuario requerida.", "results": []}
            q = (query_text or "").strip().lower()
            results = []
            curr_uid = self._auth.get_current_user_id()
            curr_is_admin = self._auth.is_admin()

            db_estimates = (
                self._db.get_estimates_list(user_id=curr_uid, is_admin=curr_is_admin, limit=250)
                if (curr_uid or curr_is_admin)
                else []
            )
            allowed_owned_paths = {
                os.path.realpath(str(est.get("stored_filepath") or ""))
                for est in db_estimates
                if est.get("stored_filepath")
            }

            seen_paths = set()
            found_files = []

            def _append_matched_file(full_path: str, base_root: str):
                nonlocal found_files
                if full_path in seen_paths:
                    return
                seen_paths.add(full_path)
                file = os.path.basename(full_path)
                root = os.path.dirname(full_path)
                try:
                    rel_path = os.path.relpath(full_path, os.path.realpath(base_root))
                except ValueError:
                    rel_path = full_path
                path_parts = rel_path.split(os.sep)
                partner = path_parts[0] if len(path_parts) > 1 else ""
                client = path_parts[1] if len(path_parts) > 2 else ""
                month = path_parts[2] if len(path_parts) > 3 else ""

                if not q or (q in file.lower() or q in rel_path.lower() or q in partner.lower() or q in client.lower()):
                    try:
                        stat = os.stat(full_path)
                        found_files.append({
                            "filename": file,
                            "filepath": full_path,
                            "folder": os.path.abspath(root),
                            "partner": partner,
                            "client": client,
                            "month": month,
                            "size_bytes": stat.st_size,
                            "mtime": stat.st_mtime,
                            "modified_at": datetime.fromtimestamp(stat.st_mtime).isoformat()
                        })
                    except Exception:
                        pass

            # Non-admins can only view their own DB-tracked files: avoid full filesystem walk
            if not curr_is_admin:
                base_root = self._file_processor.base_storage_dir or os.getcwd()
                for owned_path in allowed_owned_paths:
                    if owned_path and owned_path.lower().endswith(('.xlsx', '.xls')) and os.path.isfile(owned_path):
                        _append_matched_file(owned_path, base_root)
                        if len(found_files) >= 150:
                            break
            else:
                # Candidate directories to discover stored Excel files (bounded scan)
                candidate_dirs = [self._file_processor.base_storage_dir]
                if not getattr(sys, 'frozen', False):
                    candidate_dirs.append(os.path.join(os.getcwd(), "gravity_storage"))
                if getattr(sys, 'frozen', False):
                    exe_dir = os.path.dirname(os.path.abspath(sys.executable))
                    candidate_dirs.append(os.path.join(exe_dir, "gravity_storage"))

                scanned_count = 0
                max_scanned = 1500
                max_matches = 150
                for base_dir in candidate_dirs:
                    if not base_dir or not os.path.exists(base_dir):
                        continue
                    stop_walk = False
                    for root, _dirs, files in os.walk(base_dir):
                        for file in files:
                            scanned_count += 1
                            if scanned_count > max_scanned:
                                stop_walk = True
                                break
                            if not file.lower().endswith(('.xlsx', '.xls')):
                                continue
                            full_path = os.path.realpath(os.path.join(root, file))
                            _append_matched_file(full_path, base_dir)
                            if len(found_files) >= max_matches:
                                stop_walk = True
                                break
                        if stop_walk:
                            break
                    if scanned_count > max_scanned or len(found_files) >= max_matches:
                        break

            # Sort files by newest modification time
            found_files.sort(key=lambda x: x.get("mtime", 0), reverse=True)
            for f in found_files[:50]:
                f_copy = dict(f)
                f_copy.pop("mtime", None)
                results.append(f_copy)

            # Also search in SQLite DB records if query is specified or results < 50
            if len(results) < 50:
                try:
                    for est in db_estimates:
                        est_id = str(est.get("estimate_id_cisco", "")).lower()
                        deal_id = str(est.get("deal_id", "")).lower()
                        partner_db = str(est.get("partner_name", "")).lower()
                        client_db = str(est.get("client_final_name", "")).lower()
                        orig_fn = str(est.get("original_filename", "")).lower()
                        if not q or (q in est_id or q in deal_id or q in partner_db or q in client_db or q in orig_fn):
                            fn = est.get("original_filename") or f"{est.get('estimate_id_cisco', 'estimate')}.xlsx"
                            if not any(r.get("filename") == fn for r in results):
                                results.append({
                                    "filename": fn,
                                    "filepath": est.get("stored_filepath", ""),
                                    "folder": os.path.dirname(est.get("stored_filepath", "")) if est.get("stored_filepath") else "",
                                    "partner": est.get("partner_name", ""),
                                    "client": est.get("client_final_name", ""),
                                    "month": str(est.get("created_at", ""))[:7],
                                    "size_bytes": 0,
                                    "modified_at": est.get("created_at", "")
                                })
                                if len(results) >= 50:
                                    break
                except Exception:
                    pass

            return {"success": True, "results": results[:50]}
        except Exception as e:
            return {"success": False, "error": str(e), "results": []}

    def _get_local_version_metadata(self) -> dict:
        """Reads local version.json metadata selecting the highest SemVer candidate matching the active bundle."""
        exe_dir = os.path.dirname(os.path.abspath(sys.executable))
        current_file_dir = os.path.dirname(os.path.abspath(__file__))
        active_html_dir = os.path.dirname(os.path.abspath(get_index_html_path()))
        candidates = [
            os.path.join(active_html_dir, "version.json"),
            os.path.join(_get_persistent_bundle_dir(), "version.json"),
            os.path.join(exe_dir, "_internal", "version.json"),
            os.path.join(exe_dir, "version.json"),
            os.path.join(current_file_dir, "version.json"),
            get_resource_path("version.json"),
            os.path.join(os.getcwd(), "dist", "version.json"),
            os.path.join(os.getcwd(), "public", "version.json"),
        ]
        best_data = None
        best_ver = (0, 0, 0)
        for c in candidates:
            if os.path.exists(c):
                try:
                    with open(c, "r", encoding="utf-8") as f:
                        data = json.load(f)
                        if isinstance(data, dict) and data.get("git_commit"):
                            ver = _release_version(str(data.get("version") or "0.0.0"))
                            if best_data is None or ver > best_ver:
                                best_data = data
                                best_ver = ver
                except Exception:
                    pass
        if best_data is not None:
            if _release_version(APP_VERSION) > best_ver:
                best_data = dict(best_data)
                best_data["version"] = APP_VERSION
            return best_data
        return {
            "name": "cisco-automated",
            "version": "2.58.1",
            "git_commit": "12379f3",
            "git_branch": "develop",
            "build_timestamp": "2026-10-15T00:00:00.000Z",
            "release_notes": "Versión base integrada",
            "download_url": f"{EDGE_BASE_URL}/desktop_build.html",
            "channel": "production" if "develop." not in EDGE_BASE_URL else "develop"
        }

    def check_for_updates(self):
        """
        Checks for latest release info by querying Cloudflare Pages CDN version.json
        with fallback to GitHub raw repository.
        Compares git_commit, build_timestamp, and version.
        """
        local_meta = self._get_local_version_metadata()
        current_version = local_meta.get("version", "2.58.1")
        current_commit = str(local_meta.get("git_commit", "12379f3"))
        current_timestamp = str(local_meta.get("build_timestamp", ""))

        remote_urls = [
            f"{EDGE_BASE_URL}/version.json",
            f"{EDGE_FALLBACK_URL}/version.json",
            "https://raw.githubusercontent.com/abs0lu7iontr-design/cisco-cotizador-intcomex/develop/public/version.json",
        ]

        remote_data = None
        for u in remote_urls:
            try:
                import urllib.request
                req = urllib.request.Request(
                    u,
                    headers={
                        'User-Agent': 'CiscoAutomatedDesktop/2.1',
                        'Cache-Control': 'no-cache',
                        'Pragma': 'no-cache'
                    }
                )
                with urllib.request.urlopen(req, timeout=4) as response:
                    if response.status == 200:
                        raw_text = response.read().decode('utf-8')
                        parsed = json.loads(raw_text)
                        if self._is_trusted_update_url(response.geturl()) and _verify_release_manifest(parsed, response.geturl()):
                            remote_data = parsed
                            break
            except Exception:
                continue

        if remote_data:
            latest_version = remote_data.get("version", current_version)
            latest_commit = str(remote_data.get("git_commit", current_commit))
            latest_timestamp = str(remote_data.get("build_timestamp", ""))
            release_notes = remote_data.get("release_notes", "Mejoras generales y correcciones.")
            download_url = remote_data.get("download_url", f"{EDGE_BASE_URL}/desktop_build.html")
            fallback_url = remote_data.get("fallback_url", "https://raw.githubusercontent.com/abs0lu7iontr-design/cisco-cotizador-intcomex/develop/dist_exe/GravityDesktop/_internal/index.html")

            has_update = _release_version(latest_version) > _release_version(current_version)

            return {
                "success": True,
                "has_update": has_update,
                "current_version": current_version,
                "latest_version": latest_version,
                "current_commit": current_commit,
                "latest_commit": latest_commit,
                "current_timestamp": current_timestamp,
                "latest_timestamp": latest_timestamp,
                "download_url": download_url,
                "fallback_url": fallback_url,
                "release_url": EDGE_BASE_URL,
                "release_notes": release_notes,
                "channel": remote_data.get("channel", "develop")
            }

        return {
            "success": True,
            "has_update": False,
            "current_version": current_version,
            "latest_version": current_version,
            "current_commit": current_commit,
            "latest_commit": current_commit,
            "current_timestamp": current_timestamp,
            "latest_timestamp": current_timestamp,
            "download_url": f"{EDGE_BASE_URL}/desktop_build.html",
            "release_url": EDGE_BASE_URL,
            "release_notes": "La aplicación está en su versión más reciente (al día)."
        }

    @staticmethod
    def _is_trusted_update_url(url: str) -> bool:
        try:
            import posixpath
            from urllib.parse import urlparse
            parsed = urlparse(str(url or "").strip())
            if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
                return False
            host = (parsed.hostname or "").lower()
            norm_path = posixpath.normpath(parsed.path or "/")
            if ".." in norm_path.split("/"):
                return False
            if host in ("develop.cisco-automated.pages.dev", "cisco-automated.pages.dev"):
                return True
            if host == "raw.githubusercontent.com" and norm_path.startswith("/abs0lu7iontr-design/cisco-cotizador-intcomex/"):
                return True
            return False
        except Exception:
            return False

    def apply_desktop_update(self, download_url=None, logout_after_update=False):
        """
        Downloads and hot-replaces the portable singlefile bundle (index.html)
        into a persistent user-local bundle directory (survives PyInstaller --onefile restarts),
        with atomic rollback if version.json fails.
        """
        import urllib.request
        import shutil
        import hashlib

        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "error": "Sesión de usuario requerida para actualizar."}
        user_role = str((getattr(self._auth, "current_user", None) or {}).get("role") or "").strip().lower()
        if user_role not in ("admin", "administrador", "pm", "standard", "preventa"):
            return {"success": False, "error": "Permisos insuficientes: el perfil Solo Lectura (Viewer) no puede instalar actualizaciones."}

        # 1. Determine persistent destination path (never write inside ephemeral _MEIPASS)
        meipass_dir = os.path.realpath(getattr(sys, "_MEIPASS", "")) if hasattr(sys, "_MEIPASS") else ""
        candidate_target = get_index_html_path()
        try:
            is_in_meipass = bool(
                meipass_dir
                and candidate_target
                and os.path.commonpath([meipass_dir, os.path.realpath(candidate_target)]) == meipass_dir
            )
        except ValueError:
            is_in_meipass = False
        if getattr(sys, "frozen", False) and (is_in_meipass or not os.access(os.path.dirname(candidate_target or ""), os.W_OK)):
            target_dir = _get_persistent_bundle_dir()
            target_path = os.path.join(target_dir, "index.html")
        else:
            target_path = candidate_target
            if not target_path or not os.path.exists(target_path):
                target_dir = _get_persistent_bundle_dir()
                target_path = os.path.join(target_dir, "index.html")
            else:
                target_dir = os.path.dirname(target_path)

        os.makedirs(target_dir, exist_ok=True)

        # 2. Allowlisted HTTPS URLs only (never allow arbitrary domains or file:// schemes)
        urls_to_try = []
        if download_url and isinstance(download_url, str) and self._is_trusted_update_url(download_url):
            urls_to_try.append(download_url.strip())
        elif download_url:
            return {"success": False, "error": "URL de actualización rechazada: origen no confiable."}

        urls_to_try.extend([
            f"{EDGE_BASE_URL}/desktop_build.html",
            f"{EDGE_FALLBACK_URL}/desktop_build.html",
            "https://raw.githubusercontent.com/abs0lu7iontr-design/cisco-cotizador-intcomex/develop/dist_exe/GravityDesktop/_internal/index.html",
        ])

        expected_sha256 = None
        expected_sig_ed25519 = None
        verified_version_bytes = None
        version_manifest_urls = [
            f"{EDGE_BASE_URL}/version.json",
            f"{EDGE_FALLBACK_URL}/version.json",
            "https://raw.githubusercontent.com/abs0lu7iontr-design/cisco-cotizador-intcomex/develop/public/version.json",
        ]
        for v_url in version_manifest_urls:
            try:
                v_req = urllib.request.Request(
                    v_url,
                    headers={'User-Agent': 'CiscoAutomatedDesktop/2.37.3', 'Cache-Control': 'no-cache'}
                )
                with urllib.request.urlopen(v_req, timeout=6) as v_resp:
                    if not self._is_trusted_update_url(v_resp.geturl()):
                        continue
                    if v_resp.status == 200:
                        raw_v_bytes = v_resp.read(512 * 1024 + 1)
                        if len(raw_v_bytes) > 512 * 1024:
                            continue
                        v_meta = json.loads(raw_v_bytes.decode('utf-8'))
                        if not _verify_release_manifest(v_meta, v_resp.geturl()):
                            continue
                        current_version = self._get_local_version_metadata().get("version", APP_VERSION)
                        if _release_version(v_meta.get("version")) <= max(_release_version(current_version), _release_version(APP_VERSION)):
                            continue
                        raw_hash = v_meta.get("desktop_bundle_sha256") or v_meta.get("sha256")
                        if isinstance(raw_hash, str) and len(raw_hash.strip()) == 64:
                            expected_sha256 = raw_hash.strip().lower()
                            verified_version_bytes = raw_v_bytes
                        raw_sig = v_meta.get("desktop_bundle_sig_ed25519")
                        if isinstance(raw_sig, str) and raw_sig.strip():
                            expected_sig_ed25519 = raw_sig.strip()
                        if expected_sha256:
                            break
            except Exception:
                continue

        downloaded_bytes = None
        last_error = "No se pudo conectar a los servidores de actualización"

        for u in urls_to_try:
            try:
                content = None
                req = urllib.request.Request(
                    u,
                    headers={
                        'User-Agent': 'CiscoAutomatedDesktop/2.37.2',
                        'Cache-Control': 'no-cache',
                        'Pragma': 'no-cache'
                    }
                )
                with urllib.request.urlopen(req, timeout=30) as resp:
                    if not self._is_trusted_update_url(resp.geturl()):
                        last_error = f"Redirección a host no confiable bloqueada ({resp.geturl()})"
                        continue
                    if resp.status == 200:
                        raw_bytes = resp.read(MAX_DESKTOP_UPDATE_BYTES + 1)
                        if len(raw_bytes) > MAX_DESKTOP_UPDATE_BYTES:
                            last_error = f"Bundle descargado desde {u} excede límite máximo de {MAX_DESKTOP_UPDATE_BYTES // (1024 * 1024)} MB"
                            continue
                        content = raw_bytes

                if content:
                    if not expected_sha256:
                        last_error = "Manifiesto remoto version.json sin firma SHA-256 verificable (actualización bloqueada)."
                        break
                    actual_hash = hashlib.sha256(content).hexdigest().lower()
                    if actual_hash != expected_sha256:
                        last_error = f"Verificación SHA-256 fallida para {u}"
                        continue
                    # Optional Ed25519 signature check matching startup verification
                    pubkey_pem = _desktop_release_public_key()
                    if pubkey_pem:
                        if not expected_sig_ed25519:
                            last_error = "Firma Ed25519 requerida por política corporativa ausente en version.json."
                            break
                        try:
                            import base64
                            from cryptography.hazmat.primitives.serialization import load_pem_public_key
                            pub = load_pem_public_key(pubkey_pem.encode("utf-8"))
                            pub.verify(base64.b64decode(expected_sig_ed25519), content)
                        except Exception:
                            last_error = f"Firma criptográfica Ed25519 inválida para {u}"
                            continue
                    else:
                        last_error = "Clave pública corporativa requerida para instalar actualizaciones."
                        break
                    # Minimum sanity check: must be > 500 KB and contain html declaration
                    if len(content) > 500 * 1024:
                        head_chunk = content[:2048].decode('utf-8', errors='ignore').lower()
                        if '<!doctype html' in head_chunk or '<html' in head_chunk:
                            downloaded_bytes = content
                            break
                        else:
                            last_error = f"El archivo descargado desde {u} no contiene HTML válido"
                    else:
                        last_error = f"El archivo descargado desde {u} es demasiado pequeño ({len(content)} bytes)"
            except Exception as e:
                last_error = f"Error conectando a {u}: {str(e)}"

        if not downloaded_bytes:
            return {"success": False, "error": last_error}

        # 3. Create safety backup
        bak_path = target_path + ".bak"
        try:
            if os.path.exists(target_path):
                shutil.copy2(target_path, bak_path)
        except Exception as e:
            print(f"[DesktopUpdate] Advertencia creando backup: {e}")

        # 4. Atomic write
        tmp_path = target_path + ".tmp"
        try:
            with open(tmp_path, "wb") as f:
                f.write(downloaded_bytes)

            # Replace target
            if os.path.exists(target_path):
                try:
                    os.replace(tmp_path, target_path)
                except PermissionError:
                    # Windows file locked retry: write directly
                    with open(target_path, "wb") as f:
                        f.write(downloaded_bytes)
                    if os.path.exists(tmp_path):
                        os.remove(tmp_path)
            else:
                os.rename(tmp_path, target_path)
        except Exception as write_err:
            if os.path.exists(bak_path):
                try:
                    shutil.copy2(bak_path, target_path)
                except Exception:
                    pass
            return {"success": False, "error": f"Error escribiendo actualización: {str(write_err)}"}

        # 5. Atomically write the EXACT already-verified version.json bytes; rollback index.html on failure
        if verified_version_bytes:
            try:
                target_v_path = os.path.join(target_dir, "version.json")
                tmp_v_path = target_v_path + ".tmp"
                with open(tmp_v_path, "wb") as f_v:
                    f_v.write(verified_version_bytes)
                os.replace(tmp_v_path, target_v_path)
            except Exception as v_err:
                if os.path.exists(bak_path):
                    try:
                        shutil.copy2(bak_path, target_path)
                    except Exception:
                        pass
                return {
                    "success": False,
                    "error": f"Error escribiendo version.json (cambios revertidos por integridad): {v_err}",
                }

        # 6. Audit event
        try:
            self._db.log_audit_event(
                current_user,
                "AUTO_UPDATE_APPLIED",
                f"Actualización desktop instalada exitosamente ({len(downloaded_bytes)} bytes) en {target_path}"
            )
        except Exception:
            pass

        # 6b. If triggered during logout, clear Python session BEFORE reloading WebView so user is not auto-logged back in
        if logout_after_update:
            try:
                self._auth.logout()
            except Exception:
                pass

        # 7. Reload active window pointing directly to the updated target_path (fixes %LOCALAPPDATA% updates)
        reloaded_native = False
        if self._window:
            try:
                import pathlib
                target_uri = pathlib.Path(os.path.abspath(target_path)).as_uri()
                current_url = ""
                try:
                    current_url = str(self._window.get_current_url() or "")
                except Exception:
                    current_url = ""
                if current_url.startswith("http"):
                    self._window.evaluate_js("window.location.reload();")
                else:
                    self._window.load_url(target_uri)
                reloaded_native = True
            except Exception:
                pass

        return {
            "success": True,
            "reloaded_native": reloaded_native,
            "message": "¡Actualización instalada con éxito! La aplicación se ha recargado a la última versión.",
            "target_path": target_path,
            "bytes_updated": len(downloaded_bytes)
        }



    # -------------------------------------------------------------------------
    # 4. DATABASE & ANALYTICS
    # -------------------------------------------------------------------------
    def save_processed_estimate(self, estimate_data_json):
        """Saves estimate headers and line items into database (requires non-viewer authenticated user)."""
        try:
            current_user = self._require_non_viewer_user()
            user_id = self._auth.get_current_user_id()
            if not current_user or not user_id:
                return {"success": False, "error": "Permisos insuficientes o sesión requerida para guardar cotización."}
            data = json.loads(estimate_data_json)
            data["user_id"] = user_id
            data["_is_admin"] = self._auth.is_admin()

            est_id = self._db.save_estimate_record(data, data.get("items", []))
            return {"success": True, "estimate_id": est_id}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_dashboard_metrics(self):
        """Returns Power BI style analytics metrics for dashboard views."""
        user_id = self._auth.get_current_user_id()
        is_admin = self._auth.is_admin()
        if not is_admin and not user_id:
            return {}
        return self._analytics.generate_dashboard_metrics(user_id=user_id, is_admin=is_admin)

    def get_estimates_list(self):
        """Returns list of stored estimates filtered by role."""
        user_id = self._auth.get_current_user_id()
        is_admin = self._auth.is_admin()
        if not is_admin and not user_id:
            return []
        return self._db.get_estimates_list(user_id=user_id, is_admin=is_admin)

    def get_audit_logs(self):
        """Returns Audit Trail logs (Admin only)."""
        if not self._auth.is_admin():
            return []
        return self._db.get_audit_logs()

    # -------------------------------------------------------------------------
    # 5. USER MANAGEMENT (RBAC) - ADMIN ONLY
    # -------------------------------------------------------------------------
    def get_users(self):
        """Returns all registered users (Admin only)."""
        success, users, msg = self._auth.get_all_users()
        return {"success": success, "users": users, "message": msg}

    def create_user_admin(self, username, full_name, email, password, role):
        """Admin creates a new user."""
        success, msg = self._auth.create_user(username, full_name, email, password, role)
        return {"success": success, "message": msg}

    def delete_user_admin(self, username):
        """Admin deletes a user."""
        success, msg = self._auth.delete_user(username)
        return {"success": success, "message": msg}

    def reset_password_admin(self, username, new_password):
        """Admin resets a user password."""
        success, msg = self._auth.reset_user_password(username, new_password)
        return {"success": success, "message": msg}

    def toggle_user_status_admin(self, username, is_active):
        """Admin activates or deactivates a user."""
        success, msg = self._auth.toggle_user_status(username, is_active)
        return {"success": success, "message": msg}

    def update_user_role_admin(self, username, new_role):
        """Admin changes user role (admin, pm, preventa)."""
        success, msg = self._auth.update_user_role(username, new_role)
        return {"success": success, "message": msg}

    def update_user_admin(self, username, full_name, email, role, password=None, is_active=None):
        """Admin updates complete user profile."""
        success, msg = self._auth.update_user_full_admin(username, full_name, email, role, password, is_active)
        return {"success": success, "message": msg}

    # -------------------------------------------------------------------------
    # 5.1 SKU OVERRIDES PERSISTENCE (~/.cotizador_intcomex/overrides.json)
    # -------------------------------------------------------------------------
    def _get_overrides_filepaths(self):
        paths = []
        try:
            user_home = os.path.expanduser("~")
            config_dir = os.path.join(user_home, ".cotizador_intcomex")
            os.makedirs(config_dir, exist_ok=True)
            paths.append(os.path.join(config_dir, "overrides.json"))
        except Exception:
            pass

        if getattr(sys, "frozen", False):
            try:
                exe_dir = os.path.dirname(os.path.abspath(sys.executable))
                paths.append(os.path.join(exe_dir, "overrides.json"))
            except Exception:
                pass

        return list(dict.fromkeys(paths))

    def save_sku_override(self, sku, override_type):
        """Saves custom SKU rule override persistently to JSON files and SQLite DB."""
        try:
            current_user = self._require_non_viewer_user()
            if not current_user:
                return {"success": False, "error": "Permisos insuficientes o sesión requerida."}

            clean_sku = str(sku).strip().upper()

            # 1. Save to SQLite table
            self._db.save_sku_override_db(clean_sku, override_type)

            # 2. Save to JSON files (both in user home and alongside .exe)
            merged_data = self._db.get_sku_overrides_db()
            for path in self._get_overrides_filepaths():
                try:
                    with open(path, "w", encoding="utf-8") as f:
                        json.dump(merged_data, f, indent=2, ensure_ascii=False)
                except Exception as e:
                    print(f"Warning writing to {path}: {e}")

            self._db.log_audit_event(
                current_user,
                "SAVE_OVERRIDE",
                f"Regla personalizada para SKU {clean_sku} guardada como {override_type}"
            )
            return {"success": True, "overrides": merged_data}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_sku_overrides(self):
        """Loads all SKU rule overrides from SQLite DB and JSON files."""
        try:
            if not self._require_authenticated_user():
                return {"success": False, "error": "Sesión de usuario requerida.", "overrides": {}}
            # 1. Read from SQLite
            data = self._db.get_sku_overrides_db()

            # 2. Read and merge from JSON files
            for path in self._get_overrides_filepaths():
                if os.path.exists(path):
                    try:
                        with open(path, "r", encoding="utf-8") as f:
                            file_data = json.load(f)
                            if isinstance(file_data, dict):
                                data.update(file_data)
                    except Exception:
                        pass

            return {"success": True, "overrides": data}
        except Exception as e:
            return {"success": False, "error": str(e), "overrides": {}}

    def download_backup_zip(self, filename, file_bytes):
        """Opens native desktop save dialog to download monthly backup ZIP file."""
        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "error": "Sesión de usuario requerida."}
        if not self._window:
            return {"success": False, "error": "No window reference"}

        safe_zip_name = os.path.basename(str(filename or "backup.zip").strip()) or "backup.zip"
        file_types = ('ZIP Archive (*.zip)', 'All Files (*.*)')
        save_path = self._window.create_file_dialog(webview.SAVE_DIALOG, save_filename=safe_zip_name, file_types=file_types)

        if not save_path:
            return {"success": False, "cancelled": True}

        target_file = save_path if isinstance(save_path, str) else save_path[0]

        try:
            with open(target_file, 'wb') as f:
                f.write(self._decode_ipc_bytes(file_bytes))

            self._db.log_audit_event(
                current_user,
                "BACKUP_ZIP",
                f"Respaldo mensual descargado en: {target_file}"
            )
            return {"success": True, "filepath": target_file}
        except Exception as e:
            return {"success": False, "error": str(e)}


    # -------------------------------------------------------------------------
    # 6. CSV EXPORT & SYSTEM UTILITIES
    # -------------------------------------------------------------------------
    def export_estimates_csv(self):
        """Exports estimates history to CSV."""
        current_user = self._require_authenticated_user()
        if not current_user:
            return {"success": False, "message": "Sesión de usuario requerida."}
        if not self._window:
            return {"success": False, "error": "No window"}
        
        file_types = ('CSV Files (*.csv)', 'All Files (*.*)')
        default_name = f"Estimates_Intcomex_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
        save_path = self._window.create_file_dialog(webview.SAVE_DIALOG, save_filename=default_name, file_types=file_types)
        
        if not save_path:
            return {"success": False, "message": "Cancelado por el usuario"}
            
        target_file = save_path if isinstance(save_path, str) else save_path[0]
        
        try:
            user_id = self._auth.get_current_user_id()
            is_admin = self._auth.is_admin()
            exported_path = self._analytics.export_summary_csv(target_file, user_id=user_id, is_admin=is_admin)
            
            # Audit log
            self._db.log_audit_event(
                current_user,
                "EXPORT_CSV",
                f"Historial de estimates exportado a CSV: {exported_path}"
            )
            return {"success": True, "filepath": exported_path}
        except Exception as e:
            return {"success": False, "message": str(e)}

    def test_database_connection(self, supabase_url="", supabase_key=""):
        """Tests database connectivity (SQLite and optional Supabase)."""
        if not self._require_non_viewer_user():
            return {"success": False, "type": "auth", "message": "Sesión autenticada (Admin/PM) requerida."}
        if supabase_url and supabase_key:
            try:
                parsed = urllib.parse.urlparse(str(supabase_url).strip())
                host = (parsed.hostname or "").lower()
                if parsed.scheme != "https" or not host.endswith(".supabase.co") or parsed.username or parsed.password:
                    return {
                        "success": False,
                        "type": "sqlite",
                        "message": "URL de Supabase inválida: solo se permiten endpoints HTTPS oficiales (*.supabase.co).",
                    }
                from supabase import create_client
                client = create_client(supabase_url, supabase_key)
                return {"success": True, "type": "supabase", "message": "Conexión exitosa con Supabase PostgreSQL."}
            except Exception as e:
                return {"success": False, "type": "sqlite", "message": f"Error conectando a Supabase ({e}). Se mantiene SQLite local."}
        return {"success": True, "type": "sqlite", "message": "Motor SQLite Local operativo (gravity_database.db)."}

    def open_quoter(self):
        """Signals UI to switch to quoter tab."""
        return True

    def save_bo_sku(self, part_number: str, intcomex_sku: str, base_part_number: str = ""):
        """Saves Cisco Part Number to Intcomex SKU mapping in SQLite."""
        try:
            if not self._require_non_viewer_user():
                return {"success": False, "message": "Permisos insuficientes o sesión requerida."}
            self._db.save_bo_sku_db(part_number, intcomex_sku, base_part_number)
            return {"success": True}
        except Exception as e:
            return {"success": False, "message": str(e)}

    def get_bo_skus(self):
        """Gets all Part Number -> Intcomex SKU mappings from SQLite."""
        try:
            if not self._require_authenticated_user():
                return {}
            return self._db.get_bo_skus_db()
        except Exception as e:
            print(f"[DesktopAPI Error - get_bo_skus]: {e}")
            return {}

    # -------------------------------------------------------------------------
    # 5.2 PARTNER & GLOBAL PARAMETER PROFILES PERSISTENCE
    # -------------------------------------------------------------------------
    def _get_partner_profiles_filepaths(self):
        paths = []
        try:
            user_home = os.path.expanduser("~")
            config_dir = os.path.join(user_home, ".cotizador_intcomex")
            os.makedirs(config_dir, exist_ok=True)
            paths.append(os.path.join(config_dir, "partner_profiles.json"))
        except Exception:
            pass

        if getattr(sys, "frozen", False):
            try:
                exe_dir = os.path.dirname(os.path.abspath(sys.executable))
                paths.append(os.path.join(exe_dir, "partner_profiles.json"))
            except Exception:
                pass

        return list(dict.fromkeys(paths))

    def save_partner_profiles(self, profiles_json: str):
        """Saves Partner and Global CCW parameter profiles persistently to disk."""
        try:
            if not self._require_non_viewer_user():
                return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
            data = json.loads(profiles_json) if isinstance(profiles_json, str) else profiles_json
            if not isinstance(data, dict):
                return {"success": False, "error": "Invalid profiles payload"}

            for path in self._get_partner_profiles_filepaths():
                try:
                    with open(path, "w", encoding="utf-8") as f:
                        json.dump(data, f, indent=2, ensure_ascii=False)
                except Exception as e:
                    print(f"Warning writing partner profiles to {path}: {e}")

            return {"success": True}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_partner_profiles(self):
        """Loads Partner and Global CCW parameter profiles from disk."""
        try:
            if not self._require_authenticated_user():
                return {"success": False, "error": "Sesión de usuario requerida.", "profiles": {}}
            merged = {}
            for path in self._get_partner_profiles_filepaths():
                if os.path.exists(path):
                    try:
                        with open(path, "r", encoding="utf-8") as f:
                            file_data = json.load(f)
                            if isinstance(file_data, dict):
                                merged.update(file_data)
                    except Exception:
                        pass
            return {"success": True, "profiles": merged}
        except Exception as e:
            return {"success": False, "error": str(e), "profiles": {}}

    # -------------------------------------------------------------------------
    # 5.3 CONFIGURIATOR MULTI-AI KEYS & FAILOVER PERSISTENCE (DPAPI + USER SCOPE)
    # -------------------------------------------------------------------------
    def _get_ai_config_filepaths(self, username: Optional[str] = None, include_legacy_fallback: bool = False):
        paths = []
        try:
            user_home = os.path.expanduser("~")
            config_dir = os.path.join(user_home, ".cotizador_intcomex")
            os.makedirs(config_dir, exist_ok=True)
            safe_user = re.sub(r"[^a-zA-Z0-9_.-]+", "_", str(username or "").strip().lower())
            if safe_user:
                paths.append(os.path.join(config_dir, f"ai_config_{safe_user}.json"))
            if include_legacy_fallback or not safe_user:
                paths.append(os.path.join(config_dir, "ai_config.json"))
        except Exception:
            pass

        return list(dict.fromkeys(paths))

    @staticmethod
    def _dpapi_protect_text(plaintext: str) -> Optional[str]:
        if os.name != "nt":
            return None
        try:
            import ctypes
            import ctypes.wintypes
            import base64

            class DATA_BLOB(ctypes.Structure):
                _fields_ = [
                    ("cbData", ctypes.wintypes.DWORD),
                    ("pbData", ctypes.POINTER(ctypes.c_char)),
                ]

            raw = plaintext.encode("utf-8")
            in_buf = ctypes.create_string_buffer(raw, len(raw))
            in_blob = DATA_BLOB(len(raw), in_buf)
            out_blob = DATA_BLOB()
            if not ctypes.windll.crypt32.CryptProtectData(
                ctypes.byref(in_blob), None, None, None, None, 0x1, ctypes.byref(out_blob)
            ):
                return None
            try:
                cipher = ctypes.string_at(out_blob.pbData, out_blob.cbData)
                return base64.b64encode(cipher).decode("ascii")
            finally:
                ctypes.windll.kernel32.LocalFree(out_blob.pbData)
        except Exception:
            return None

    @staticmethod
    def _dpapi_unprotect_text(b64_cipher: str) -> Optional[str]:
        if os.name != "nt":
            return None
        try:
            import ctypes
            import ctypes.wintypes
            import base64

            class DATA_BLOB(ctypes.Structure):
                _fields_ = [
                    ("cbData", ctypes.wintypes.DWORD),
                    ("pbData", ctypes.POINTER(ctypes.c_char)),
                ]

            cipher = base64.b64decode(b64_cipher.encode("ascii"))
            in_buf = ctypes.create_string_buffer(cipher, len(cipher))
            in_blob = DATA_BLOB(len(cipher), in_buf)
            out_blob = DATA_BLOB()
            if not ctypes.windll.crypt32.CryptUnprotectData(
                ctypes.byref(in_blob), None, None, None, None, 0x1, ctypes.byref(out_blob)
            ):
                return None
            try:
                plain = ctypes.string_at(out_blob.pbData, out_blob.cbData)
                return plain.decode("utf-8")
            finally:
                ctypes.windll.kernel32.LocalFree(out_blob.pbData)
        except Exception:
            return None

    def save_ai_config(self, config_json: str):
        """Saves ConfigurIAtor Multi-API Key Pool configuration persistently (DPAPI-protected + per-user scoped)."""
        try:
            current_user = self._require_non_viewer_user()
            if not current_user:
                return {"success": False, "error": "Permisos insuficientes o sesión requerida."}
            data = json.loads(config_json) if isinstance(config_json, str) else config_json
            if not isinstance(data, dict):
                return {"success": False, "error": "Invalid AI config payload"}

            serialized = json.dumps(data, ensure_ascii=False)
            protected = self._dpapi_protect_text(serialized)
            if not protected:
                return {
                    "success": False,
                    "error": "No se pudo cifrar la configuración IA con Windows DPAPI. Guardado en texto plano bloqueado por seguridad.",
                }
            disk_payload = {"__dpapi__": protected, "v": 2}

            for path in self._get_ai_config_filepaths(current_user, include_legacy_fallback=False):
                try:
                    with open(path, "w", encoding="utf-8") as f:
                        json.dump(disk_payload, f, indent=2, ensure_ascii=False)
                except Exception as e:
                    print(f"Warning writing AI config to {path}: {e}")

            return {"success": True}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_ai_config(self):
        """Loads ConfigurIAtor Multi-API Key Pool configuration scoped to the authenticated app user."""
        try:
            current_user = self._require_non_viewer_user()
            if not current_user:
                return {"success": False, "error": "Permisos insuficientes o sesión requerida.", "config": None}
            user_role = str((getattr(self._auth, "current_user", None) or {}).get("role") or "").strip().lower()
            allow_legacy = user_role in ("admin", "administrador")
            for path in self._get_ai_config_filepaths(current_user, include_legacy_fallback=allow_legacy):
                if os.path.exists(path):
                    try:
                        with open(path, "r", encoding="utf-8") as f:
                            file_data = json.load(f)
                        if isinstance(file_data, dict):
                            if "__dpapi__" in file_data and isinstance(file_data["__dpapi__"], str):
                                plain = self._dpapi_unprotect_text(file_data["__dpapi__"])
                                if plain:
                                    unwrapped = json.loads(plain)
                                    if isinstance(unwrapped, dict):
                                        return {"success": True, "config": unwrapped}
                            else:
                                # Re-wrap plaintext config with DPAPI on Windows when possible
                                protected = self._dpapi_protect_text(json.dumps(file_data, ensure_ascii=False))
                                if protected:
                                    try:
                                        with open(path, "w", encoding="utf-8") as fw:
                                            json.dump({"__dpapi__": protected, "v": 2}, fw, indent=2)
                                    except Exception:
                                        pass
                                return {"success": True, "config": file_data}
                    except Exception:
                        pass
            return {"success": True, "config": None}
        except Exception as e:
            return {"success": False, "error": str(e), "config": None}

    # -------------------------------------------------------------------------
    # 7. CISCO DEVELOPER API SUITE (OAUTH2 M2M & APIX GATEWAY BRIDGE)
    # -------------------------------------------------------------------------
    @staticmethod
    def _is_allowed_cisco_url(raw_url: str, allowed_hosts: tuple) -> bool:
        try:
            parsed = urllib.parse.urlparse((raw_url or "").strip())
            host = (parsed.hostname or "").lower()
            return parsed.scheme == "https" and not parsed.username and not parsed.password and host in allowed_hosts
        except Exception:
            return False

    def get_cisco_token(
        self,
        client_id: str,
        client_secret: str,
        auth_url: str = "https://id.cisco.com/oauth2/default/v1/token",
    ):
        """Executes Server-to-Server OAuth2 Client Credentials request against Cisco Okta ID."""
        import urllib.request
        import urllib.parse
        import urllib.error

        try:
            if not self._require_non_viewer_user():
                return {"error": "unauthorized", "error_description": "Permisos insuficientes o sesión requerida."}
            target_url = (auth_url or "https://id.cisco.com/oauth2/default/v1/token").strip()
            allowed_auth = ("id.cisco.com", "cloudsso.cisco.com", "cloudsso1.cisco.com")
            if not self._is_allowed_cisco_url(target_url, allowed_auth):
                return {"error": "untrusted_auth_url", "error_description": "URL de autenticación Cisco no permitida."}
            payload = urllib.parse.urlencode(
                {
                    "grant_type": "client_credentials",
                    "client_id": (client_id or "").strip(),
                    "client_secret": (client_secret or "").strip(),
                }
            ).encode("utf-8")

            req = urllib.request.Request(
                target_url,
                data=payload,
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Accept": "application/json",
                    "User-Agent": "CiscoAutomated-Desktop/3.3",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw_body = resp.read().decode("utf-8", errors="ignore")
                return json.loads(raw_body)
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="ignore")
            return {"error": f"HTTP {he.code}", "error_description": err_body}
        except Exception as e:
            return {"error": "bridge_exception", "error_description": str(e)}

    def call_cisco_api(self, url: str, token: str, method: str = "GET", body_json: Optional[str] = None):
        """Calls https://apix.cisco.com and Cisco Commerce GraphQL endpoints natively from Python."""
        import urllib.request
        import urllib.parse
        import urllib.error
        import time

        start_ts = time.time()
        try:
            if not self._require_non_viewer_user():
                return {
                    "success": False,
                    "httpStatus": 403,
                    "latencyMs": 0,
                    "error": "Permisos insuficientes o sesión requerida en DesktopBridge.",
                }
            clean_token = str(token or "").strip()
            if not clean_token or any(c in clean_token for c in ("\r", "\n")):
                return {
                    "success": False,
                    "httpStatus": 400,
                    "latencyMs": 0,
                    "error": "Token OAuth inválido o malformado.",
                }
            target_url = (url or "").strip()
            allowed_api = (
                "apix.cisco.com",
                "api.cisco.com",
                "sec.cloudapps.cisco.com",
                "capitest.cisco.com",
                "capi.cisco.com",
                "it-api.cisco.com",
            )
            if not self._is_allowed_cisco_url(target_url, allowed_api):
                return {
                    "success": False,
                    "httpStatus": 400,
                    "latencyMs": 0,
                    "error": "Dominio de destino no permitido en DesktopBridge.",
                }
            clean_method = (method or "GET").upper().strip()
            if clean_method not in ("GET", "POST"):
                return {
                    "success": False,
                    "httpStatus": 405,
                    "latencyMs": 0,
                    "error": f"Método HTTP no permitido en DesktopBridge ({clean_method}).",
                }
            headers = {
                "Authorization": f"Bearer {clean_token}",
                "Accept": "application/json",
                "User-Agent": "CiscoAutomated-Desktop/2.37.3",
            }
            data_bytes = None
            if clean_method == "POST" and body_json is not None:
                if isinstance(body_json, str):
                    data_bytes = body_json.encode("utf-8")
                else:
                    data_bytes = json.dumps(body_json).encode("utf-8")
                headers["Content-Type"] = "application/json"

            req = urllib.request.Request(
                target_url,
                data=data_bytes,
                headers=headers,
                method=clean_method,
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw_body = resp.read().decode("utf-8", errors="ignore")
                latency_ms = int((time.time() - start_ts) * 1000)
                try:
                    parsed = json.loads(raw_body)
                except Exception:
                    parsed = {"raw": raw_body}
                return {
                    "success": True,
                    "httpStatus": resp.status,
                    "latencyMs": latency_ms,
                    "data": parsed,
                }
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="ignore")
            latency_ms = int((time.time() - start_ts) * 1000)
            try:
                parsed = json.loads(err_body)
            except Exception:
                parsed = {"raw": err_body}
            return {
                "success": False,
                "httpStatus": he.code,
                "latencyMs": latency_ms,
                "data": parsed,
            }
        except Exception as e:
            latency_ms = int((time.time() - start_ts) * 1000)
            return {
                "success": False,
                "httpStatus": 0,
                "latencyMs": latency_ms,
                "error": str(e),
            }


def _desktop_release_public_key() -> str:
    try:
        with open(get_resource_path("desktop-release-public.pem"), "r", encoding="ascii") as key_file:
            return key_file.read().strip()
    except OSError:
        if getattr(sys, "frozen", False):
            return ""
        return os.environ.get("CISCO_DESKTOP_ED25519_PUBKEY", "").strip()


def _release_version(value) -> tuple:
    parts = str(value or "").split(".")
    return tuple(map(int, parts)) if len(parts) == 3 and all(p.isascii() and p.isdigit() for p in parts) else (0, 0, 0)


def _verify_release_manifest(meta, source_url: str = "") -> bool:
    try:
        import base64
        from cryptography.hazmat.primitives.serialization import load_pem_public_key
        public_key = _desktop_release_public_key()
        target_url = str(source_url or EDGE_BASE_URL).strip()
        parsed_target = urllib.parse.urlparse(target_url)
        host = (parsed_target.hostname or "").lower()
        is_develop_source = (
            host == "develop.cisco-automated.pages.dev"
            or (host == "raw.githubusercontent.com" and "/develop/" in (parsed_target.path or ""))
        )
        # main/production se promueve por fast-forward desde develop con el mismo manifiesto firmado Ed25519
        allowed_channels = ("develop",) if is_develop_source else ("production", "develop")
        if (
            not public_key
            or meta.get("release_channel") not in allowed_channels
            or _release_version(meta.get("version")) < _release_version(APP_VERSION)
        ):
            return False
        metadata = json.dumps(
            [meta["version"], meta["release_channel"], meta["desktop_bundle_sha256"], meta["git_commit"]],
            separators=(",", ":"), ensure_ascii=False,
        ).encode("utf-8")
        load_pem_public_key(public_key.encode("ascii")).verify(
            base64.b64decode(meta["desktop_manifest_sig_ed25519"], validate=True), metadata,
        )
        return True
    except (ImportError, ValueError, TypeError, KeyError, AttributeError):
        return False
    except Exception:
        return False


def _verify_bundle_manifest_sha256(html_path: str, require_manifest: bool = False, require_release_signature: bool = False) -> bool:
    """
    Validates the local bundle's SHA-256 hash against its sibling version.json manifest
    (and optional Ed25519 signature when CISCO_DESKTOP_ED25519_PUBKEY is configured)
    before loading it in PyWebView. When require_manifest=True (frozen .exe builds),
    fails closed if version.json is missing or lacks a valid 64-hex SHA-256 hash.
    """
    try:
        manifest_path = os.path.join(os.path.dirname(html_path), "version.json")
        if not os.path.isfile(manifest_path):
            return not require_manifest
        with open(manifest_path, "r", encoding="utf-8") as mf:
            meta = json.load(mf)
        expected = meta.get("desktop_bundle_sha256") or meta.get("sha256")
        if not isinstance(expected, str) or len(expected.strip()) != 64:
            return not require_manifest
        import hashlib
        with open(html_path, "rb") as hf:
            bundle_bytes = hf.read()
        actual = hashlib.sha256(bundle_bytes).hexdigest().lower()
        if actual != expected.strip().lower():
            return False

        # Optional Ed25519 asymmetric signature verification (v2.37.0)
        if require_release_signature and not _verify_release_manifest(meta):
            return False
        pubkey_pem = _desktop_release_public_key() if require_release_signature else ""
        sig_b64 = meta.get("desktop_bundle_sig_ed25519")
        if pubkey_pem:
            if not isinstance(sig_b64, str) or not sig_b64.strip():
                return False
            try:
                import base64
                from cryptography.hazmat.primitives.serialization import load_pem_public_key
                pub = load_pem_public_key(pubkey_pem.encode("utf-8"))
                pub.verify(base64.b64decode(sig_b64.strip()), bundle_bytes)
            except Exception:
                return False
        return True
    except Exception:
        return False


def _get_persistent_bundle_dir() -> str:
    """Returns a persistent per-user bundle directory outside PyInstaller's ephemeral _MEIPASS."""
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
        return os.path.join(local_app, "CiscoAutomated", "bundle")
    return os.path.join(os.path.expanduser("~"), ".cotizador_intcomex", "bundle")


def get_index_html_path() -> str:
    """
    Locates the absolute path to dist/index.html across all execution modes:
      - Direct source python execution / fresh local build
      - PyInstaller onedir (_internal)
      - PyInstaller onefile (_MEIPASS + persistent LOCALAPPDATA hot-update bundle)
    """
    exe_dir = os.path.dirname(os.path.abspath(sys.executable))
    script_dir = os.path.dirname(os.path.abspath(__file__))
    cwd = os.getcwd()
    persistent_bundle_html = os.path.join(_get_persistent_bundle_dir(), "index.html")

    external_candidates = [
        os.path.join(script_dir, "..", "dist", "index.html"),
        os.path.join(cwd, "dist", "index.html"),
        os.path.join(exe_dir, "dist", "index.html"),
        os.path.join(exe_dir, "..", "dist", "index.html"),
        os.path.join(exe_dir, "_internal", "dist", "index.html"),
        os.path.join(exe_dir, "_internal", "index.html"),
        os.path.join(exe_dir, "index.html"),
        os.path.join(cwd, "index.html"),
    ]

    bundled_candidates = []
    if hasattr(sys, '_MEIPASS'):
        bundled_candidates += [
            os.path.join(sys._MEIPASS, "dist", "index.html"),
            os.path.join(sys._MEIPASS, "index.html"),
        ]

    # En binarios empaquetados (PyInstaller frozen), jamás cargar HTML arbitrario desde CWD;
    # priorizar _internal/_MEIPASS y bundle persistente en LOCALAPPDATA (verificando SHA-256 + Ed25519 si está configurado).
    if getattr(sys, "frozen", False) or hasattr(sys, "_MEIPASS"):
        has_pinned_ed25519 = bool(_desktop_release_public_key())
        trusted_frozen_paths = [
            persistent_bundle_html,
            os.path.join(exe_dir, "_internal", "dist", "index.html"),
            os.path.join(exe_dir, "_internal", "index.html"),
        ] + bundled_candidates
        if has_pinned_ed25519:
            trusted_frozen_paths.extend([
                os.path.join(exe_dir, "dist", "index.html"),
                os.path.join(exe_dir, "index.html"),
            ])
        existing_trusted = [
            os.path.abspath(p)
            for p in trusted_frozen_paths
            if os.path.exists(os.path.abspath(p))
            and _verify_bundle_manifest_sha256(os.path.abspath(p), require_manifest=True,
                                               require_release_signature=os.path.abspath(p) not in map(os.path.abspath, bundled_candidates))
        ]
        if existing_trusted:
            def _bundle_sort_key(html_path: str):
                ver_tuple = (0, 0, 0)
                try:
                    v_file = os.path.join(os.path.dirname(html_path), "version.json")
                    if os.path.exists(v_file):
                        with open(v_file, "r", encoding="utf-8") as vf:
                            v_str = str(json.load(vf).get("version") or "0.0.0").strip().lstrip("v")
                        parts = [int(p) if p.isdigit() else 0 for p in v_str.split(".")[:3]]
                        while len(parts) < 3:
                            parts.append(0)
                        ver_tuple = tuple(parts)
                except Exception:
                    pass
                return (ver_tuple, os.path.getmtime(html_path))

            return max(existing_trusted, key=_bundle_sort_key)
        raise RuntimeError(
            "Integridad SHA-256 del bundle desktop fallida o archivo principal ausente. Bloqueado por seguridad."
        )

    existing_external = [os.path.abspath(p) for p in external_candidates if os.path.exists(os.path.abspath(p))]
    existing_bundled = [os.path.abspath(p) for p in bundled_candidates if os.path.exists(os.path.abspath(p))]

    if existing_external and existing_bundled:
        best_ext = max(existing_external, key=lambda p: os.path.getmtime(p))
        best_bun = max(existing_bundled, key=lambda p: os.path.getmtime(p))
        return best_ext if os.path.getmtime(best_ext) >= os.path.getmtime(best_bun) else best_bun

    if existing_external:
        return max(existing_external, key=lambda p: os.path.getmtime(p))

    if existing_bundled:
        return existing_bundled[0]

    fallback = bundled_candidates[0] if bundled_candidates else external_candidates[0]
    return os.path.abspath(fallback)

def launch_desktop_app():
    """Launches the PyWebView desktop application with full dist/index.html UI."""
    try:
        html_path = get_index_html_path()
        file_url = pathlib.Path(os.path.abspath(html_path)).as_uri()
        bridge = DesktopBridge()
        if bridge._db.needs_local_admin_setup():
            import tkinter as tk
            from tkinter import messagebox, simpledialog
            setup = tk.Tk()
            setup.withdraw()
            try:
                while bridge._db.needs_local_admin_setup():
                    password = simpledialog.askstring(
                        "Configurar administrador local", "Elige una contraseña de al menos 12 caracteres.",
                        show="*", parent=setup,
                    )
                    if password is None:
                        break
                    repeat = simpledialog.askstring("Confirmar contraseña", "Vuelve a escribir la contraseña.",
                                                    show="*", parent=setup)
                    if password == repeat and bridge._db.provision_local_admin(password):
                        break
                    messagebox.showerror("Contraseña inválida", "Usa al menos 12 caracteres e ingresa el mismo valor.",
                                         parent=setup)
            finally:
                setup.destroy()

        window = webview.create_window(
            title="Cisco Automated - Gestor de Cotizaciones Cisco CCW | Intcomex",
            url=file_url,
            js_api=bridge,
            maximized=True,
            min_size=(950, 650),
            background_color='#0f172a'
        )
        bridge._set_window(window)

        def _deferred_db_maintenance():
            try:
                if not getattr(bridge._db, "use_supabase", False):
                    bridge._db._consolidate_and_backup_databases(bridge._db.db_path)
            except Exception as bg_err:
                print(f"[Desktop Deferred DB Maintenance Warning]: {bg_err}")

        threading.Thread(target=_deferred_db_maintenance, daemon=True).start()

        # Start native WebView window with Edge Chromium / WebView2 GUI
        webview.start(debug=False, gui='edgechromium', private_mode=False)
    except Exception as e:
        import traceback
        err_msg = f"Fatal error launching Desktop app:\n{traceback.format_exc()}"
        try:
            log_dir = os.path.join(os.path.expanduser("~"), ".cotizador_intcomex", "logs")
            os.makedirs(log_dir, exist_ok=True)
            with open(os.path.join(log_dir, "desktop_error.log"), "w", encoding="utf-8") as f:
                f.write(err_msg)
        except Exception:
            pass
        print(err_msg)

if __name__ == "__main__":
    launch_desktop_app()

