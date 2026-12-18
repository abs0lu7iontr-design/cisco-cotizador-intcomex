// ============================================================================
// CISCO AUTOMATED v2.7 - ESTIMATE & BO EMAIL CLIPBOARD HELPER (OUTLOOK / GMAIL)
// Unifies rich HTML + plain-text clipboard copying with customizable PM signatures
// ============================================================================

import { ProcessedEstimateResult, EstimateHeaderInfo } from './types';
import { resolveEstimateItemLeadTime } from './calculations';
import { isValidSimpleEmail } from '../utils/exportSanitizers';
import {
  EmailSignatureProfile,
  DEFAULT_EMAIL_SIGNATURE,
  getSavedEmailSignature,
} from './emailSignatureProfile';

export type ClipboardCopyMode = 'rich' | 'plain' | 'none';

export interface ClipboardCopyDetailedResult {
  success: boolean;
  mode: ClipboardCopyMode;
  message: string;
  error?: string;
}

/**
 * Unifies rich HTML + plain-text clipboard copying across Quote Summary, BO, and Deal Reminders.
 */
export async function copyHtmlAndTextToClipboard(
  htmlContent: string,
  plainText: string
): Promise<ClipboardCopyDetailedResult> {
  let lastError = '';

  // 1. Modern Clipboard API with ClipboardItem (HTML + Plain Text)
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      const blobHtml = new Blob([htmlContent], { type: 'text/html' });
      const blobText = new Blob([plainText], { type: 'text/plain' });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blobHtml,
          'text/plain': blobText,
        }),
      ]);
      return {
        success: true,
        mode: 'rich',
        message: 'Copia enriquecida (HTML para Outlook/Gmail + texto plano) realizada con éxito.',
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. Legacy rich HTML copy via ClipboardEvent listener + verified execCommand('copy')
  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    let listener: ((e: ClipboardEvent) => void) | null = null;
    let tempContainer: HTMLDivElement | null = null;
    try {
      const { sanitizeRichClipboardHtml } = await import('../utils/exportSanitizers');
      const sanitizedHtml = sanitizeRichClipboardHtml(htmlContent);
      let intercepted = false;
      listener = (e: ClipboardEvent) => {
        if (e.clipboardData) {
          e.preventDefault();
          e.clipboardData.setData('text/html', sanitizedHtml);
          e.clipboardData.setData('text/plain', plainText);
          intercepted = true;
        }
      };

      if (document.body) {
        tempContainer = document.createElement('div');
        tempContainer.contentEditable = 'true';
        tempContainer.style.position = 'fixed';
        tempContainer.style.left = '-9999px';
        tempContainer.style.top = '0';
        tempContainer.style.opacity = '0';
        tempContainer.innerHTML = sanitizedHtml;
        document.body.appendChild(tempContainer);

        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(tempContainer);
        if (selection) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }

      document.addEventListener('copy', listener);
      const successful = document.execCommand('copy');
      document.removeEventListener('copy', listener);

      if (successful || intercepted) {
        return {
          success: true,
          mode: 'rich',
          message: 'Copia enriquecida (vía eventos HTML) completada con éxito.',
        };
      }
      if (!lastError) {
        lastError = 'document.execCommand("copy") devolvió false sin interceptar datos.';
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    } finally {
      if (listener) {
        try {
          document.removeEventListener('copy', listener);
        } catch {}
      }
      if (tempContainer && tempContainer.parentNode) {
        try {
          tempContainer.parentNode.removeChild(tempContainer);
        } catch {}
      }
    }
  }

  // 3. Modern writeText fallback
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(plainText);
      return {
        success: true,
        mode: 'plain',
        message: 'Copia en texto plano completada (formato HTML no soportado por el navegador).',
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // 4. Legacy textarea fallback
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    let textarea: HTMLTextAreaElement | null = null;
    try {
      textarea = document.createElement('textarea');
      textarea.value = plainText;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      textarea.style.opacity = '0';

      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);

      const successful = document.execCommand('copy');
      if (successful) {
        return {
          success: true,
          mode: 'plain',
          message: 'Copia en texto plano (modo compatible) completada.',
        };
      }
      if (!lastError) {
        lastError = 'document.execCommand("copy") en texto plano devolvió false.';
      }
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    } finally {
      if (textarea && textarea.parentNode) {
        try {
          textarea.parentNode.removeChild(textarea);
        } catch {}
      }
    }
  }

  return {
    success: false,
    mode: 'none',
    message: 'No se pudo copiar al portapapeles.',
    error: lastError || 'El navegador o entorno bloqueó el acceso al portapapeles.',
  };
}

/**
 * Obtiene el saludo dinámico según la hora local del sistema.
 */
export function getTimeBasedGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  return hour < 12 ? 'Buenos días' : 'Buenas tardes';
}

function formatUsdCurrency(val: number): string {
  return Number(val || 0).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Extrae el nombre del Partner y Cliente Final a partir de la convención de nombres:
 * [partner]_[clientefinal]_[resto...].xlsx
 * Si el nombre no cumple ese patrón o la primera parte es genérica ("estimate", "cisco", etc.),
 * recurre a los valores de respaldo de la cotización.
 */
export function extractPartnerAndClientFromFilename(
  filename?: string,
  fallbackPartner?: string,
  fallbackClient?: string
): { partnerName: string; clientName: string } {
  let partnerName = '';
  let clientName = '';

  if (filename) {
    const baseName = filename.split(/[\\/]/).pop() || filename;
    const clean = baseName.replace(/\.[^/.]+$/, '').trim();
    const parts = clean.split('_').map((p) => p.trim()).filter(Boolean);

    const isGeneric = (str: string) => /^(estimate|cotizacion|cisco|deal|bom|\d+)$/i.test(str);

    if (parts.length >= 2 && !isGeneric(parts[0])) {
      partnerName = parts[0];
      if (!isGeneric(parts[1])) {
        clientName = parts[1];
      }
    } else if (parts.length === 1 && !isGeneric(parts[0])) {
      partnerName = parts[0];
    }
  }

  if (!partnerName) {
    partnerName = fallbackPartner || 'Intcomex Partner';
  }
  if (!clientName) {
    clientName = fallbackClient || 'Cliente Final';
  }

  return { partnerName, clientName };
}

export interface EstimateEmailOptions {
  includeSignature?: boolean;
}

/**
 * Genera la plantilla HTML corporativa con estilos inline garantizados para Outlook,
 * adaptada con total fidelidad a la vista oficial del "Estimate Customizado" de 7 columnas.
 * Excluye etiquetas internas de margen/arancel/licencia y omite la firma personal
 * por defecto para respetar la firma predeterminada que el usuario ya tiene configurada en Outlook.
 */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateEstimateEmailHtml(
  data: ProcessedEstimateResult,
  detectedPartner?: string,
  targetDate?: Date,
  signatureProfile?: EmailSignatureProfile,
  options?: EstimateEmailOptions
): string {
  const greeting = getTimeBasedGreeting(targetDate);
  const header = (data.headerInfo || {}) as Partial<EstimateHeaderInfo>;
  const { partnerName, clientName } = extractPartnerAndClientFromFilename(
    data.fileName,
    detectedPartner || header.companyName,
    header.customerName || header.endUser
  );
  const dealId = header.dealId || 'N/A';
  const estimateId = header.quoteName || header.estimateId || 'N/A';

  const today = targetDate || new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fechaStr = `${pad(today.getDate())}/${pad(today.getMonth() + 1)}/${today.getFullYear()}`;

  const activeItems = (data.items || []).filter(
    (item) => !item.isInfoRow && (item.precioVentaExtendido > 0 || item.precioVentaUnitario > 0 || item.qty > 0)
  );

  const totalNeto = data.calculatedProductTotal || data.financialSummary?.totalVentaUSD || 0;

  const rowsHtml = activeItems
    .map((item, idx) => {
      const isEven = idx % 2 === 0;
      const bg = isEven ? '#ffffff' : '#f8fafc';
      const isSub = String(item.lineNumber || '').includes('.');
      const indent = isSub ? 'padding-left: 12px;' : '';
      const leadTime = escapeHtml(resolveEstimateItemLeadTime(item) || (item.isIntangible ? 'Entrega digital' : 'Estándar'));

      // Descripción oficial Cisco limpia (sin etiquetas internas como "(Licencia)" o "(Arancel 6%)")
      const cleanDesc = escapeHtml((item.description || '-').trim());

      return `
      <tr style="background-color: ${bg}; font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 9pt; color: #1e293b;">
        <td width="36" style="border: 1px solid #cbd5e1; padding: 5px 3px; width: 36px; text-align: center; color: #64748b; font-size: 8.5pt;">${escapeHtml(item.lineNumber || String(idx + 1))}</td>
        <td width="135" style="border: 1px solid #cbd5e1; padding: 5px 8px; width: 135px; font-weight: bold; color: #0f172a; font-family: Consolas, 'Courier New', monospace; word-wrap: break-word; ${indent}">${escapeHtml(item.partNumber)}</td>
        <td width="245" style="border: 1px solid #cbd5e1; padding: 5px 8px; width: 245px; text-align: left; word-wrap: break-word; overflow-wrap: break-word; ${indent}">${cleanDesc}</td>
        <td width="84" style="border: 1px solid #cbd5e1; padding: 5px 4px; width: 84px; text-align: center; color: #4338ca; font-size: 8pt; font-weight: 600; white-space: nowrap;">${leadTime}</td>
        <td width="35" style="border: 1px solid #cbd5e1; padding: 5px 3px; width: 35px; text-align: center; font-weight: bold;">${Number(item.qty) || 0}</td>
        <td width="95" style="border: 1px solid #cbd5e1; padding: 5px 8px; width: 95px; text-align: right; white-space: nowrap;">${escapeHtml(formatUsdCurrency(item.precioVentaUnitario))}</td>
        <td width="100" style="border: 1px solid #cbd5e1; padding: 5px 8px; width: 100px; text-align: right; font-weight: bold; color: #0f172a; white-space: nowrap;">${escapeHtml(formatUsdCurrency(item.precioVentaExtendido))}</td>
      </tr>`;
    })
    .join('');

  // Firma opcional (sólo se incluye si se solicita explícitamente en options.includeSignature)
  let signatureBlock = '';
  if (options?.includeSignature && signatureProfile) {
    const safeSenderName = escapeHtml(signatureProfile.senderName);
    const safeJobTitle = escapeHtml(signatureProfile.jobTitle);
    const safePhone = escapeHtml(signatureProfile.phone);
    const safeEmail = escapeHtml(signatureProfile.email);
    const safeDisclaimer = escapeHtml(
      signatureProfile.disclaimerText || DEFAULT_EMAIL_SIGNATURE.disclaimerText
    );
    signatureBlock = `
  <!-- Firma Personalizada del PM -->
  <table width="730" border="0" cellpadding="0" cellspacing="0" style="width: 730px; max-width: 730px; border-collapse: collapse; font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 9.5pt; color: #334155; margin-top: 14px;">
    <tr>
      <td style="padding-right: 12px; border-right: 2px solid #4338ca; vertical-align: top; width: 240px;">
        <strong style="color: #0f172a; font-size: 10.5pt; display: block;">${safeSenderName}</strong>
        <span style="color: #4338ca; font-weight: bold; font-size: 9pt; display: block;">${safeJobTitle}</span>
        <span style="color: #64748b; font-size: 8.5pt; display: block;">Intcomex Chile &bull; Cisco Division</span>
      </td>
      <td style="padding-left: 12px; vertical-align: top; font-size: 8.5pt; color: #475569;">
        ${signatureProfile.phone ? `<span>📞 ${safePhone}</span><br/>` : ''}
        ${signatureProfile.email ? (isValidSimpleEmail(signatureProfile.email) ? `<span>✉️ <a href="mailto:${safeEmail}" style="color: #4338ca; text-decoration: none;">${safeEmail}</a></span><br/>` : `<span>✉️ ${safeEmail}</span><br/>`) : ''}
        <span style="color: #94a3b8; font-size: 8pt;">${safeDisclaimer}</span>
      </td>
    </tr>
  </table>`;
  }

  return `
<table width="730" border="0" cellpadding="0" cellspacing="0" style="width: 730px; max-width: 730px; border-collapse: collapse; margin: 0; padding: 0; font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; color: #1e293b; line-height: 1.45;">
  <tr>
    <td style="padding: 0; margin: 0;">
      <p style="margin: 0 0 4px 0; font-size: 11pt; color: #1e293b;">Estimados,</p>
      <p style="margin: 0 0 14px 0; font-size: 11pt; color: #1e293b;">${escapeHtml(greeting)}, adjunto cotización solicitada.</p>

      <!-- Encabezado Oficial Price Estimate Cisco CCW -->
      <table width="730" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; width: 730px; max-width: 730px; margin-bottom: 6px; background-color: #f8fafc; border-radius: 6px; border: 1px solid #cbd5e1; font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 9pt;">
        <tr>
          <td width="420" style="padding: 8px 12px; width: 420px; vertical-align: top;">
            <div style="font-size: 12pt; font-weight: bold; color: #0f172a; margin-bottom: 1px;">Price Estimate</div>
            <div style="font-size: 9pt; font-weight: bold; color: #64748b; text-transform: uppercase;">INTCOMEX CHILE SA</div>
            <div style="font-size: 8.5pt; color: #475569; margin-top: 3px;"><strong>Partner:</strong> ${escapeHtml(partnerName)} &bull; <strong>Cliente Final:</strong> ${escapeHtml(clientName)}</div>
          </td>
          <td width="310" style="padding: 8px 12px; width: 310px; vertical-align: top; text-align: right;">
            <span style="color: #64748b; font-size: 8pt; text-transform: uppercase; font-weight: bold; display: block;">Datos de Cotización</span>
            <div style="margin-top: 2px;">
              <span style="color: #64748b; font-size: 8.5pt;">Estimate ID:</span> <strong style="color: #4338ca; font-family: Consolas, monospace; font-size: 9.5pt;">${escapeHtml(estimateId)}${data.versionTag ? ` (${escapeHtml(data.versionTag)})` : ''}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 8.5pt;">Deal ID:</span> <strong style="color: #0f172a; font-family: Consolas, monospace; font-size: 9.5pt;">${escapeHtml(dealId)}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 8.5pt;">Fecha / Date:</span> <span style="color: #334155; font-size: 8.5pt;">${escapeHtml(fechaStr)}</span>
            </div>
          </td>
        </tr>
      </table>

      <!-- Cisco Official Red Notice Banner -->
      <table width="730" border="0" cellpadding="0" cellspacing="0" style="width: 730px; max-width: 730px; margin-bottom: 4px;">
        <tr>
          <td style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 4px; padding: 5px 10px; font-size: 8pt; font-weight: bold; color: #be123c; text-align: center;">
            Price Estimate for planning and information purposes only and is not a binding offer from Cisco.
          </td>
        </tr>
        <tr>
          <td style="text-align: right; padding-top: 4px; font-size: 8pt; font-style: italic; color: #64748b;">
            All prices are shown in USD
          </td>
        </tr>
      </table>

      <!-- Tabla Oficial 7 Columnas del Estimate Customizado (Diseño Fijo Compacto 730px) -->
      <table width="730" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; width: 730px; max-width: 730px; table-layout: fixed; border: 1px solid #cbd5e1; margin-bottom: 10px; font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 9pt;">
        <thead>
          <tr style="background-color: #0f172a; color: #ffffff; text-align: center; font-weight: bold; font-size: 8.5pt;">
            <th width="36" style="border: 1px solid #0f172a; padding: 6px 3px; width: 36px; text-align: center;">Line</th>
            <th width="135" style="border: 1px solid #0f172a; padding: 6px 8px; width: 135px; text-align: left;">Part Number</th>
            <th width="245" style="border: 1px solid #0f172a; padding: 6px 8px; width: 245px; text-align: left;">Description</th>
            <th width="84" style="border: 1px solid #0f172a; padding: 6px 4px; width: 84px; text-align: center;">Lead Time</th>
            <th width="35" style="border: 1px solid #0f172a; padding: 6px 3px; width: 35px; text-align: center;">Qty</th>
            <th width="95" style="border: 1px solid #0f172a; padding: 6px 8px; width: 95px; text-align: right;">Unit Net Price</th>
            <th width="100" style="border: 1px solid #0f172a; padding: 6px 8px; width: 100px; text-align: right;">Extended Net Price</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <!-- Fila de Total General -->
          <tr style="background-color: #f1f5f9; font-weight: bold; border-top: 2px solid #0f172a;">
            <td colspan="5" width="535" style="border: 1px solid #cbd5e1; padding: 7px 10px; width: 535px; text-align: right; font-size: 9.5pt; font-weight: bold; color: #0f172a;">
              Total Price:
            </td>
            <td colspan="2" width="195" style="border: 1px solid #cbd5e1; padding: 7px 10px; width: 195px; text-align: right; font-size: 10.5pt; font-weight: bold; color: #0f172a; white-space: nowrap;">
              ${formatUsdCurrency(totalNeto)} USD
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Condiciones Comerciales Oficiales del Estimate (Formato Compacto en Cursiva) -->
      <table width="730" border="0" cellpadding="0" cellspacing="0" style="width: 730px; max-width: 730px; margin-top: 8px; font-size: 8.5pt; color: #475569; line-height: 1.45; font-family: Calibri, 'Segoe UI', Arial, sans-serif;">
        <tr>
          <td style="padding-bottom: 5px;">
            <strong style="color: #1e293b;">Validez de la Oferta:</strong> <span style="font-style: italic;">Esta cotización tiene una validez de <strong style="color: #b91c1c; font-style: normal;">14 días corridos</strong> a contar de su fecha de emisión.</span>
          </td>
        </tr>
        <tr>
          <td style="padding-bottom: 5px;">
            <strong style="color: #1e293b;">Plazo de entrega:</strong> <span style="font-style: italic;">El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden.</span>
          </td>
        </tr>
        <tr>
          <td style="padding-bottom: 6px;">
            <strong style="color: #1e293b;">Validación Técnica y Responsabilidad:</strong> <span style="font-style: italic;">La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner.</span>
          </td>
        </tr>
      </table>
      ${signatureBlock}
    </td>
  </tr>
</table>
`;
}

/**
 * Genera el texto plano en formato tabulado (fallback),
 * adaptado a la estructura de 7 columnas del Estimate Customizado.
 */
export function generateEstimatePlainText(
  data: ProcessedEstimateResult,
  detectedPartner?: string,
  targetDate?: Date,
  signatureProfile?: EmailSignatureProfile,
  options?: EstimateEmailOptions
): string {
  const greeting = getTimeBasedGreeting(targetDate);
  const header = (data.headerInfo || {}) as Partial<EstimateHeaderInfo>;
  const { partnerName, clientName } = extractPartnerAndClientFromFilename(
    data.fileName,
    detectedPartner || header.companyName,
    header.customerName || header.endUser
  );
  const dealId = header.dealId || 'N/A';
  const estimateId = header.quoteName || header.estimateId || 'N/A';

  const activeItems = (data.items || []).filter(
    (item) => !item.isInfoRow && (item.precioVentaExtendido > 0 || item.precioVentaUnitario > 0 || item.qty > 0)
  );

  const totalNeto = data.calculatedProductTotal || data.financialSummary?.totalVentaUSD || 0;

  const linesText = activeItems
    .map(
      (item, idx) =>
        `${item.lineNumber || idx + 1}\t${item.partNumber}\t${(item.description || '-').trim()}\t${resolveEstimateItemLeadTime(item) || (item.isIntangible ? 'Entrega digital' : 'Estándar')}\t${item.qty}\t${formatUsdCurrency(
          item.precioVentaUnitario
        )}\t${formatUsdCurrency(item.precioVentaExtendido)}`
    )
    .join('\n');

  let text = `Estimados,
${greeting}, adjunto cotización solicitada.

Price Estimate - INTCOMEX CHILE SA
Partner: ${partnerName} | Cliente Final: ${clientName}
Estimate ID: ${estimateId}${data.versionTag ? ` (${data.versionTag})` : ''} | Deal ID: ${dealId}
[Price Estimate for planning and information purposes only and is not a binding offer from Cisco.]
All prices are shown in USD

Line\tPart Number\tDescription\tLead Time\tQty\tUnit Net Price\tExtended Net Price
${linesText}

Total Price:\t\t\t\t\t\t${formatUsdCurrency(totalNeto)} USD

Validez de la Oferta: Esta cotización tiene una validez de 14 días corridos a contar de su fecha de emisión.
Plazo de entrega: El tiempo final de despacho está determinado por el producto con mayor tiempo de espera (lead time) de la orden.
Validación Técnica y Responsabilidad: La presente cotización constituye una propuesta referencial de preventa basada en los requerimientos informados. Es responsabilidad exclusiva del Partner revisar y validar técnicamente la compatibilidad, completitud y exactitud de todos los números de parte (BOM) y licenciamiento antes de formalizar la orden de compra. Intcomex no asumirá costos ni mermas derivados de omisiones o inconsistencias en compras de productos a pedido no validadas previamente por el Partner.
`;

  if (options?.includeSignature && signatureProfile) {
    text += `\nSaludos cordiales,
${signatureProfile.senderName}
${signatureProfile.jobTitle}
${signatureProfile.phone ? `Tel: ${signatureProfile.phone}\n` : ''}${signatureProfile.email ? `Email: ${signatureProfile.email}\n` : ''}${signatureProfile.disclaimerText || ''}\n`;
  }

  return text;
}

/**
 * Copia el resumen de cotización al portapapeles con el formato oficial del Estimate Customizado.
 * Por defecto no incluye firma personal para respetar la firma nativa configurada en Outlook.
 */
export async function copyEstimateEmailSummaryWithDetail(
  data: ProcessedEstimateResult,
  detectedPartner?: string,
  customSignature?: EmailSignatureProfile,
  options?: EstimateEmailOptions
): Promise<ClipboardCopyDetailedResult> {
  const sig = customSignature || (await getSavedEmailSignature());
  const htmlContent = generateEstimateEmailHtml(data, detectedPartner, new Date(), sig, options);
  const plainText = generateEstimatePlainText(data, detectedPartner, new Date(), sig, options);
  return copyHtmlAndTextToClipboard(htmlContent, plainText);
}

/**
 * Copia el HTML con formato directamente al portapapeles con soporte dual.
 */
export async function copyEstimateEmailSummaryToClipboard(
  data: ProcessedEstimateResult,
  detectedPartner?: string,
  options?: EstimateEmailOptions
): Promise<boolean> {
  const res = await copyEstimateEmailSummaryWithDetail(data, detectedPartner, undefined, options);
  return res.success;
}
