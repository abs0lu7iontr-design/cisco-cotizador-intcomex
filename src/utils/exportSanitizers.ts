// ============================================================================
// CISCO AUTOMATED - SHARED EXPORT & CLIPBOARD SANITIZATION HELPERS
// ============================================================================

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeExcelText(value: unknown): string {
  const text = String(value ?? '');
  if (!text) return '';
  const trimmedStart = text.trimStart();
  const isPlainNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmedStart);
  if (!isPlainNegativeNumber && (/^[\t\r]/.test(text) || /^[=+\-@]/.test(trimmedStart))) {
    return `'${text}`;
  }
  return text;
}

/**
 * Neutraliza fórmulas peligrosas (CSV Formula Injection: =, +, -, @, TAB, CR)
 * excepto números negativos puros (ej. -123.45), escapa comillas y entrecomilla.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `"${value}"` : '""';
  }
  let text = String(value ?? '');
  const trimmedStart = text.trimStart();
  const isPlainNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmedStart);
  if (!isPlainNegativeNumber && (/^[\t\r]/.test(text) || /^[=+\-@]/.test(trimmedStart))) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Sanitiza HTML antes de insertarlo temporalmente en el DOM para el fallback
 * de copia en portapapeles, eliminando etiquetas activas y atributos `on*`.
 */
export function sanitizeRichClipboardHtml(rawHtml: string): string {
  const input = String(rawHtml ?? '');
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      const blockedTags = 'script,iframe,object,embed,link,meta,base,svg,math,form,input,button,textarea,select,style';
      doc.querySelectorAll(blockedTags).forEach((el) => el.remove());

      doc.body?.querySelectorAll('*').forEach((el) => {
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
            el.removeAttribute(attr.name);
            continue;
          }
          if (name === 'href' || name === 'src') {
            const val = attr.value.trim();
            const lower = val.toLowerCase();
            if (lower.startsWith('mailto:')) {
              el.setAttribute(attr.name, sanitizeSafeMailtoUrl(val));
            } else {
              const safeHttp = sanitizeSafeHttpUrl(val);
              if (safeHttp) {
                el.setAttribute(attr.name, safeHttp);
              } else {
                el.removeAttribute(attr.name);
              }
            }
          }
        }
      });
      return doc.body ? doc.body.innerHTML : '';
    } catch {
      // Fall through to deterministic sanitizer below
    }
  }

  let cleaned = input;
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(/<(script|iframe|svg|math|style|form)[\s\S]*?<\/\1>/gi, '')
      .replace(/<(object|embed|link|meta|base|input|button|textarea|select)[^>]*>/gi, '')
      .replace(/\s(?:on[a-z]+|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(?:javascript|vbscript|data\s*:\s*(?:text\/html|image\/svg\+xml))\s*:/gi, 'blocked:');
  }
  return cleaned;
}

const EMAIL_VALIDATION_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

/**
 * Valida URLs dinámicas antes de asignarlas a `<a href>` (bloquea javascript:, data:, vbscript:, file:, etc.).
 */
export function sanitizeSafeHttpUrl(
  rawUrl?: string | null,
  allowedHostSuffixes?: readonly string[]
): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (parsed.username || parsed.password) {
      return '';
    }
    if (allowedHostSuffixes && allowedHostSuffixes.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const allowed = allowedHostSuffixes.some((rawSuffix) => {
        const suffix = rawSuffix.toLowerCase().replace(/^\.+/, '');
        return host === suffix || host.endsWith(`.${suffix}`);
      });
      if (!allowed) return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Valida enlaces `mailto:` para impedir esquemas alternativos o inyección de encabezados.
 */
export function sanitizeSafeMailtoUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed || !trimmed.toLowerCase().startsWith('mailto:')) return '#';
  if (/[\r\n]|%0[ad]/i.test(trimmed)) return '#';
  const afterScheme = trimmed.slice(7);
  const qIdx = afterScheme.indexOf('?');
  const recipient = (qIdx >= 0 ? afterScheme.slice(0, qIdx) : afterScheme).trim();
  if (recipient) {
    let recipients: string[] = [];
    try {
      recipients = recipient.split(',').map((r) => decodeURIComponent(r.trim())).filter(Boolean);
    } catch {
      return '#';
    }
    if (recipients.some((r) => !isValidSimpleEmail(r))) {
      return '#';
    }
  }
  if (qIdx >= 0) {
    const queryStr = afterScheme.slice(qIdx + 1);
    const allowedParams = new Set(['subject', 'body', 'cc', 'bcc']);
    try {
      const sp = new URLSearchParams(queryStr);
      for (const [k, v] of sp.entries()) {
        const lowerKey = k.toLowerCase();
        if (!allowedParams.has(lowerKey)) return '#';
        if (/[\r\n]/.test(v)) return '#';
        if ((lowerKey === 'cc' || lowerKey === 'bcc') && v.trim()) {
          const addrs = v.split(',').map((a) => a.trim()).filter(Boolean);
          if (addrs.some((a) => !isValidSimpleEmail(a))) return '#';
        }
      }
    } catch {
      return '#';
    }
  }
  return trimmed;
}

const SAFE_RASTER_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * Permite únicamente imágenes raster seguras (PNG/JPEG/WEBP/GIF en Base64 o HTTPS),
 * bloqueando `data:image/svg+xml` y esquemas activos (`javascript:`).
 */
export function sanitizeSafeImageDataUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (SAFE_RASTER_IMAGE_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return sanitizeSafeHttpUrl(trimmed);
}

/**
 * Valida formato de correo electrónico simple antes de generar enlaces mailto:.
 */
export function isValidSimpleEmail(email?: string | null): boolean {
  const trimmed = String(email ?? '').trim();
  return EMAIL_VALIDATION_REGEX.test(trimmed);
}
