import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { AccountStatement, Currency, Language } from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatMinorAmount,
  getTodayIsoDate,
} from '../formatting/formatters';
import {
  amountMinorToArabicWords,
  formatMinorAmountWithFullCurrency,
} from '../formatting/arabicWords';
import { getStrings } from '../i18n/strings';

export function sanitizeFileName(raw: string): string {
  const cleaned = (raw || 'waffi-report')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-');
  return cleaned || 'waffi-report';
}

export function buildArabicStatementFileName(accountName: string, ext: '.pdf' | '.png' = '.pdf'): string {
  const cleanName = sanitizeFileName(accountName || 'العميل');
  return `كشف-حساب-${cleanName}${ext}`;
}

export function ensureExtension(fileName: string, ext: '.pdf' | '.png' | '.xlsx'): string {
  const safe = sanitizeFileName(fileName);
  return safe.toLowerCase().endsWith(ext) ? safe : `${safe}${ext}`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Captures any DOM element (even if zoomed, dark-mode, or positioned offscreen)
 * into a crisp, high-DPI light-mode canvas suitable for PDF and PNG export.
 */
export async function captureElementToCanvas(
  element: HTMLElement,
  options?: { widthPx?: number; scale?: number }
): Promise<HTMLCanvasElement> {
  const widthPx = options?.widthPx ?? 1040;
  const scale = options?.scale ?? 2;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading wait errors
    }
  }

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    scrollX: 0,
    scrollY: 0,
    windowWidth: widthPx + 48,
    onclone: (clonedDoc, clonedEl) => {
      // Always render exported reports & statements in crisp print light-mode
      clonedDoc.documentElement.classList.remove('dark');
      clonedDoc.body.style.background = '#ffffff';
      clonedDoc.body.style.margin = '0';
      clonedDoc.body.style.padding = '0';

      // Prevent html2canvas from breaking Arabic ligatures/shaping when letter-spacing is non-zero
      const arabicFixStyle = clonedDoc.createElement('style');
      arabicFixStyle.textContent = `
        * {
          letter-spacing: 0 !important;
          word-spacing: normal !important;
        }
      `;
      clonedDoc.head.appendChild(arabicFixStyle);

      // Hide other nodes in the cloned document so nothing interferes with layout
      Array.from(clonedDoc.body.children).forEach((child) => {
        (child as HTMLElement).style.display = 'none';
      });

      const wrapper = clonedDoc.createElement('div');
      wrapper.setAttribute(
        'dir',
        clonedEl.getAttribute('dir') || clonedDoc.documentElement.dir || 'rtl'
      );
      wrapper.style.position = 'absolute';
      wrapper.style.top = '0';
      wrapper.style.left = '0';
      wrapper.style.width = `${widthPx}px`;
      wrapper.style.background = '#ffffff';
      wrapper.style.color = '#0f172a';
      wrapper.style.padding = '12px';
      wrapper.style.boxSizing = 'border-box';

      // Remove print-hidden controls inside the cloned element
      clonedEl.querySelectorAll('.no-print').forEach((node) => {
        (node as HTMLElement).style.display = 'none';
      });

      clonedEl.style.display = 'block';
      clonedEl.style.position = 'static';
      clonedEl.style.left = 'auto';
      clonedEl.style.top = 'auto';
      clonedEl.style.opacity = '1';
      clonedEl.style.visibility = 'visible';
      clonedEl.style.zoom = '100%';
      clonedEl.style.transform = 'none';
      clonedEl.style.width = '100%';
      clonedEl.style.maxWidth = 'none';
      clonedEl.style.margin = '0';
      clonedEl.style.overflow = 'visible';

      wrapper.appendChild(clonedEl);
      clonedDoc.body.appendChild(wrapper);
    },
  });

  return canvas;
}

/**
 * Converts a rendered HTMLCanvasElement into a multi-page A4 portrait PDF Blob.
 */
export function canvasToPdfBlob(canvas: HTMLCanvasElement): Blob {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();
  const marginMm = 7;
  const printableWidthMm = pageWidthMm - marginMm * 2;
  const printableHeightMm = pageHeightMm - marginMm * 2;

  const pxPerMm = canvas.width / printableWidthMm;
  const pageSliceHeightPx = Math.max(1, Math.floor(printableHeightMm * pxPerMm));

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(pageSliceHeightPx, canvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    if (pageIndex > 0) {
      pdf.addPage();
    }

    const sliceHeightMm = sliceHeightPx / pxPerMm;
    const imgData = sliceCanvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', marginMm, marginMm, printableWidthMm, sliceHeightMm, undefined, 'FAST');

    offsetY += sliceHeightPx;
    pageIndex += 1;
  }

  return pdf.output('blob');
}

/**
 * Generates both PDF Blob, PNG Blob, and a preview data URL from any DOM element.
 */
export async function generateElementPdfAndPngBlobs(
  element: HTMLElement,
  options?: { widthPx?: number; scale?: number }
): Promise<{ pdfBlob: Blob; pngBlob: Blob | null; previewDataUrl: string }> {
  const canvas = await captureElementToCanvas(element, {
    widthPx: options?.widthPx ?? 1040,
    scale: options?.scale ?? 2,
  });
  const pdfBlob = canvasToPdfBlob(canvas);
  const pngBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
  );
  const previewDataUrl = canvas.toDataURL('image/png');
  return { pdfBlob, pngBlob, previewDataUrl };
}

/**
 * Exports a DOM element directly as a multi-page A4 portrait PDF file (.pdf).
 */
export async function exportElementToPdf(
  element: HTMLElement,
  fileName: string,
  options?: { widthPx?: number }
): Promise<void> {
  const canvas = await captureElementToCanvas(element, {
    widthPx: options?.widthPx ?? 1040,
    scale: 2,
  });
  const blob = canvasToPdfBlob(canvas);
  triggerBlobDownload(blob, ensureExtension(fileName, '.pdf'));
}

/**
 * Exports a DOM element directly as a high-resolution PNG image (.png).
 */
export async function exportElementToPng(
  element: HTMLElement,
  fileName: string,
  options?: { widthPx?: number }
): Promise<void> {
  const canvas = await captureElementToCanvas(element, {
    widthPx: options?.widthPx ?? 1040,
    scale: 2,
  });

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
  );
  if (!blob) {
    throw new Error('Failed to generate PNG image');
  }
  triggerBlobDownload(blob, ensureExtension(fileName, '.png'));
}

/**
 * Builds the standardized Arabic WhatsApp / Share caption for a customer's Account Statement,
 * showing BOTH SAR and YER (and USD if present) when the customer has multiple currencies.
 */
export function buildStatementShareCaption(statements: AccountStatement[]): string {
  if (statements.length === 0) return '';

  // Prioritize non-zero balances; prefer SAR first if both SAR & YER exist (matches user's exact example)
  const ordered = [...statements].sort((a, b) => {
    const aNonZero = a.finalBalanceMinor !== 0 ? 1 : 0;
    const bNonZero = b.finalBalanceMinor !== 0 ? 1 : 0;
    if (aNonZero !== bNonZero) return bNonZero - aNonZero;
    const rank = (c: Currency) => (c === Currency.SAR ? 0 : c === Currency.YER ? 1 : 2);
    return rank(a.currency) - rank(b.currency);
  });

  const primary = ordered[0];
  const primaryCurrName = CURRENCY_CONFIGS[primary.currency].nameAr;
  const primaryNum = formatMinorAmount(Math.abs(primary.finalBalanceMinor), primary.currency, Language.AR, {
    hideSymbol: true,
  });
  const primaryStatus =
    primary.finalBalanceMinor === 0
      ? `0 ${primaryCurrName} (مسدّد بالكامل)`
      : primary.finalBalanceMinor > 0
      ? `${primaryNum} ${primaryCurrName}`
      : `${primaryNum} ${primaryCurrName} (لك)`;

  const lines: string[] = [
    `السلام عليكم ${primary.accountName}، هذا كشف حسابك من وفّي، المتبقي عليك: ${primaryStatus}`,
  ];

  for (const st of ordered.slice(1)) {
    const currName = CURRENCY_CONFIGS[st.currency].nameAr;
    const formattedWithSymbol = formatMinorAmount(Math.abs(st.finalBalanceMinor), st.currency, Language.AR);
    const tag =
      st.finalBalanceMinor > 0 ? 'عليك' : st.finalBalanceMinor < 0 ? 'لك' : 'مسدّد';
    lines.push(`• ${currName}: ${formattedWithSymbol} (${tag})`);
  }

  lines.push('— تطبيق وفّي .. دينك واضح');
  return lines.join('\n');
}

function escapeHtmlSafe(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone professional multi-currency Account Statement PDF & PNG directly
 * from AccountStatement data (even when the full statement screen isn't mounted — e.g. from Waffi Assistant chat).
 * Includes: "وفّي .. دينك واضح" header, customer name & phone, debts & payments tables per currency (YER / SAR / USD),
 * independent totals & remaining balance, date, and scannable Customer QR code.
 */
export async function generateStatementPdfFromData(params: {
  statements: AccountStatement[];
  businessName?: string;
  language?: Language;
}): Promise<{
  pdfBlob: Blob;
  pngBlob: Blob | null;
  previewDataUrl: string;
  pdfFileName: string;
  pngFileName: string;
}> {
  const { statements, businessName = '', language = Language.AR } = params;
  if (statements.length === 0) {
    throw new Error('لا توجد بيانات لإنشاء كشف الحساب');
  }

  const primary = statements[0];
  const today = getTodayIsoDate();
  const qrPayload = `WAFFI-CLIENT|ID:${primary.accountId}|NAME:${primary.accountName}|PHONE:${
    primary.accountPhone || '-'
  }|DATE:${today}`;

  let qrDataUrl = '';
  try {
    qrDataUrl = await QRCode.toDataURL(qrPayload, {
      width: 140,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    });
  } catch {
    qrDataUrl = '';
  }

  const sectionsHtml = statements
    .map((st, idx) => {
      const currName = CURRENCY_CONFIGS[st.currency].nameAr;
      const rowsHtml =
        st.transactions.length === 0
          ? `<tr><td colspan="5" style="text-align:center;padding:12px;color:#64748b;">لا توجد حركات مسجلة بهذه العملة</td></tr>`
          : st.transactions
              .map((r) => {
                const isDebt = r.type === 'DEBT' || r.type === 'OPENING_BALANCE';
                const typeText = isDebt ? 'دين' : 'سداد';
                const debitStr =
                  r.debitMinor > 0
                    ? formatMinorAmount(r.debitMinor, st.currency, language)
                    : '—';
                const creditStr =
                  r.creditMinor > 0
                    ? formatMinorAmount(r.creditMinor, st.currency, language)
                    : '—';
                const balStr = formatMinorAmount(Math.abs(r.runningBalanceMinor), st.currency, language);
                return `
                  <tr style="border-bottom:1px solid #e2e8f0;">
                    <td style="padding:7px 8px;font-family:monospace;white-space:nowrap;">${formatDateDisplay(
                      r.occurredAt,
                      language
                    )}</td>
                    <td style="padding:7px 8px;font-weight:700;color:${
                      isDebt ? '#be123c' : '#047857'
                    };white-space:nowrap;">${typeText} (#${r.sequenceNumber})</td>
                    <td style="padding:7px 8px;color:#1e293b;">${escapeHtmlSafe(
                      r.note || (isDebt ? 'قيد دين' : 'سداد دفعة')
                    )}</td>
                    <td style="padding:7px 8px;text-align:left;font-family:monospace;font-weight:700;color:#be123c;white-space:nowrap;">${debitStr}</td>
                    <td style="padding:7px 8px;text-align:left;font-family:monospace;font-weight:700;color:#047857;white-space:nowrap;">${creditStr}</td>
                    <td style="padding:7px 8px;text-align:left;font-family:monospace;font-weight:800;color:#0B3D2E;white-space:nowrap;">${balStr}</td>
                  </tr>
                `;
              })
              .join('');

      const dirTag =
        st.finalBalanceMinor > 0 ? 'عليه لك' : st.finalBalanceMinor < 0 ? 'له عليك' : 'مسدّد';

      return `
        <div style="margin-top:16px;border:1.5px solid #cbd5e1;border-radius:14px;overflow:hidden;">
          <div style="background:#0B3D2E;color:#ffffff;padding:9px 14px;display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #C9A227;">
            <span style="font-weight:800;font-size:14px;">${idx + 1}. كشف حساب — ${currName} (${st.currency})</span>
            <span style="font-size:12px;color:#C9A227;font-weight:700;">عدد الحركات: ${st.transactions.length}</span>
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:12px;background:#ffffff;">
            <thead>
              <tr style="background:#F3F8F5;color:#0B3D2E;border-bottom:1.5px solid #C9A227;">
                <th style="padding:8px;text-align:right;font-weight:800;">التاريخ</th>
                <th style="padding:8px;text-align:right;font-weight:800;">النوع</th>
                <th style="padding:8px;text-align:right;font-weight:800;">البيان</th>
                <th style="padding:8px;text-align:left;font-weight:800;">عليه / دين</th>
                <th style="padding:8px;text-align:left;font-weight:800;">مسدّد / له</th>
                <th style="padding:8px;text-align:left;font-weight:800;">الرصيد</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div style="display:flex;justify-content:space-between;gap:10px;padding:10px 14px;background:#F8FAFC;border-top:1.5px solid #e2e8f0;font-size:12px;">
            <div><strong>إجمالي الديون:</strong> <span style="color:#be123c;font-weight:800;">${formatMinorAmountWithFullCurrency(
              st.totalDebitMinor,
              st.currency,
              language
            )}</span></div>
            <div><strong>إجمالي المسدد:</strong> <span style="color:#047857;font-weight:800;">${formatMinorAmountWithFullCurrency(
              st.totalCreditMinor,
              st.currency,
              language
            )}</span></div>
            <div><strong>المتبقي (${dirTag}):</strong> <span style="color:#0B3D2E;font-weight:900;">${formatMinorAmountWithFullCurrency(
              Math.abs(st.finalBalanceMinor),
              st.currency,
              language
            )}</span></div>
          </div>
        </div>
      `;
    })
    .join('');

  const summaryRowsHtml = statements
    .map((st) => {
      const currName = CURRENCY_CONFIGS[st.currency].nameAr;
      const dirTag =
        st.finalBalanceMinor > 0 ? 'عليه لك' : st.finalBalanceMinor < 0 ? 'له عليك' : 'مسدّد';
      return `
        <tr style="border-bottom:1px solid #e2e8f0;">
          <td style="padding:7px 10px;font-weight:800;color:#0B3D2E;">${currName} (${st.currency})</td>
          <td style="padding:7px 10px;text-align:left;font-weight:700;color:#be123c;">${formatMinorAmountWithFullCurrency(
            st.totalDebitMinor,
            st.currency,
            language
          )}</td>
          <td style="padding:7px 10px;text-align:left;font-weight:700;color:#047857;">${formatMinorAmountWithFullCurrency(
            st.totalCreditMinor,
            st.currency,
            language
          )}</td>
          <td style="padding:7px 10px;text-align:left;font-weight:900;color:#0B3D2E;">${formatMinorAmountWithFullCurrency(
            Math.abs(st.finalBalanceMinor),
            st.currency,
            language
          )} (${dirTag})</td>
        </tr>
      `;
    })
    .join('');

  const host = document.createElement('div');
  host.setAttribute('dir', 'rtl');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = '980px';
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.fontFamily = 'Tahoma, Arial, sans-serif';
  host.innerHTML = `
    <div style="background:#ffffff;border:2px solid #C9A227;border-radius:18px;overflow:hidden;padding:0;">
      <div style="background:#0B3D2E;color:#ffffff;padding:18px 22px;border-bottom:4px solid #C9A227;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:24px;font-weight:900;">وفّي .. دينك واضح</div>
          <div style="font-size:13px;color:#C9A227;font-weight:700;margin-top:3px;">${escapeHtmlSafe(
            businessName ? `كشف حساب رسمي — ${businessName}` : 'كشف حساب رسمي معتمد'
          )}</div>
        </div>
        <div style="text-align:left;font-size:12px;">
          <div style="color:#C9A227;font-weight:800;">تاريخ الإصدار</div>
          <div style="font-weight:700;margin-top:2px;">${formatDateTimeDisplay(
            new Date().toISOString(),
            language
          )}</div>
        </div>
      </div>

      <div style="padding:18px 22px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;background:#F3F8F5;border:1.5px solid #C9A227;border-radius:14px;padding:12px 16px;">
          <div style="space-y:4px;">
            <div style="font-size:18px;font-weight:900;color:#0B3D2E;">العميل: ${escapeHtmlSafe(
              primary.accountName
            )}</div>
            <div style="font-size:13px;color:#334155;margin-top:4px;">رقم الجوال: <strong>${escapeHtmlSafe(
              primary.accountPhone || 'غير مسجل'
            )}</strong></div>
            <div style="font-size:12px;color:#64748b;margin-top:2px;">رقم العميل: ${escapeHtmlSafe(
              primary.accountId.slice(0, 12)
            )}</div>
          </div>
          ${
            qrDataUrl
              ? `<div style="background:#ffffff;border:1.5px solid #C9A227;border-radius:10px;padding:6px;text-align:center;">
                   <img src="${qrDataUrl}" style="width:76px;height:76px;display:block;" />
                   <div style="font-size:9px;font-weight:800;color:#0B3D2E;margin-top:2px;">QR العميل</div>
                 </div>`
              : ''
          }
        </div>

        ${sectionsHtml}

        <div style="margin-top:16px;border:1.5px solid #0B3D2E;border-radius:14px;overflow:hidden;">
          <div style="background:#F3F8F5;color:#0B3D2E;padding:8px 14px;font-weight:900;font-size:13px;border-bottom:1px solid #C9A227;">
            ملخص الأرصدة المتبقية حسب العملة (دون جمع بين العملات)
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="background:#f8fafc;color:#475569;border-bottom:1px solid #cbd5e1;">
                <th style="padding:7px 10px;text-align:right;">العملة</th>
                <th style="padding:7px 10px;text-align:left;">إجمالي الديون</th>
                <th style="padding:7px 10px;text-align:left;">إجمالي المسدد</th>
                <th style="padding:7px 10px;text-align:left;">المتبقي النهائي</th>
              </tr>
            </thead>
            <tbody>${summaryRowsHtml}</tbody>
          </table>
        </div>

        <div style="margin-top:14px;padding-top:10px;border-top:1px dashed #cbd5e1;display:flex;justify-content:space-between;font-size:11px;color:#64748b;">
          <span>تطبيق وفّي .. دينك واضح — كشف حساب معتمد</span>
          <span>التوقيع: ............................</span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);
  try {
    const { pdfBlob, pngBlob, previewDataUrl } = await generateElementPdfAndPngBlobs(host, {
      widthPx: 980,
      scale: 2,
    });
    return {
      pdfBlob,
      pngBlob,
      previewDataUrl,
      pdfFileName: buildArabicStatementFileName(primary.accountName, '.pdf'),
      pngFileName: buildArabicStatementFileName(primary.accountName, '.png'),
    };
  } finally {
    if (host.parentNode) {
      document.body.removeChild(host);
    }
  }
}

/**
 * Exports Account Statement(s) as a multi-sheet RTL Excel workbook (.xlsx)
 * preserving strict currency separation (one sheet per currency + Grand Summary).
 */
export function exportAccountStatementsToExcel(params: {
  statements: AccountStatement[];
  appName: string;
  businessName?: string;
  language: Language;
  fileName?: string;
}): void {
  const { statements, appName, businessName = '', language, fileName } = params;
  if (statements.length === 0) return;

  const isAr = language === Language.AR;
  const s = getStrings(language);
  const today = getTodayIsoDate();
  const primary = statements[0];

  const wb = XLSX.utils.book_new();

  // Sheet 1: Grand Summary (strictly independent per currency)
  const summaryRows: Array<Array<string | number>> = [
    [isAr ? `وَفّي - كشف حساب (${appName})` : `Waffi - Account Statement (${appName})`],
    [isAr ? 'النشاط التجاري' : 'Business', businessName || appName],
    [isAr ? 'اسم العميل / الحساب' : 'Client / Account', primary.accountName],
    [isAr ? 'رقم الهاتف' : 'Phone', primary.accountPhone || (isAr ? 'غير مسجل' : '—')],
    [
      isAr ? 'الفترة' : 'Period',
      `${primary.fromDate ? formatDateDisplay(primary.fromDate, language) : isAr ? 'من البداية' : 'Start'} → ${
        primary.toDate ? formatDateDisplay(primary.toDate, language) : formatDateDisplay(today, language)
      }`,
    ],
    [isAr ? 'تاريخ التصدير' : 'Exported At', formatDateTimeDisplay(new Date().toISOString(), language)],
    [],
    [
      isAr ? 'العملة' : 'Currency',
      isAr ? 'الرصيد الافتتاحي' : 'Opening Balance',
      isAr ? 'إجمالي المدين / المبيعات' : 'Total Debit / Sales',
      isAr ? 'إجمالي الدائن / المسدد' : 'Total Credit / Paid',
      isAr ? 'الرصيد المتبقي' : 'Remaining Balance',
      isAr ? 'اتجاه الرصيد' : 'Status',
    ],
  ];

  for (const stmt of statements) {
    const cfg = CURRENCY_CONFIGS[stmt.currency];
    const divisor = Math.pow(10, cfg.decimals);
    const directionWord =
      stmt.finalBalanceMinor > 0
        ? s.common.forMe
        : stmt.finalBalanceMinor < 0
        ? s.common.onMe
        : s.common.settled;

    summaryRows.push([
      `${isAr ? stmt.currencyNameAr : stmt.currencyNameEn} (${stmt.currency})`,
      Number((stmt.openingBalanceMinor / divisor).toFixed(cfg.decimals)),
      Number((stmt.totalDebitMinor / divisor).toFixed(cfg.decimals)),
      Number((stmt.totalCreditMinor / divisor).toFixed(cfg.decimals)),
      Number((Math.abs(stmt.finalBalanceMinor) / divisor).toFixed(cfg.decimals)),
      directionWord,
    ]);
  }

  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [
    { wch: 26 },
    { wch: 20 },
    { wch: 22 },
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
  ];
  summarySheet['!views'] = [{ rightToLeft: isAr }];
  XLSX.utils.book_append_sheet(wb, summarySheet, isAr ? 'الملخص العام' : 'Summary');

  // Individual sheets per currency
  for (const stmt of statements) {
    const cfg = CURRENCY_CONFIGS[stmt.currency];
    const divisor = Math.pow(10, cfg.decimals);
    const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
    const directionWord =
      stmt.finalBalanceMinor > 0
        ? s.common.forMe
        : stmt.finalBalanceMinor < 0
        ? s.common.onMe
        : s.common.settled;

    const rows: Array<Array<string | number>> = [
      [
        isAr
          ? `كشف حساب ${stmt.accountName} — ${currencyFullName} (${stmt.currency})`
          : `Statement for ${stmt.accountName} — ${currencyFullName} (${stmt.currency})`,
      ],
      [],
      [
        isAr ? 'رقم القيد' : 'Ref #',
        isAr ? 'التاريخ الميلادي' : 'Date',
        isAr ? 'نوع الحركة' : 'Type',
        isAr ? 'البيان والتفاصيل' : 'Details',
        isAr ? `مدين (${stmt.currency})` : `Debit (${stmt.currency})`,
        isAr ? `دائن (${stmt.currency})` : `Credit (${stmt.currency})`,
        isAr ? `الرصيد المتبقي (${stmt.currency})` : `Balance (${stmt.currency})`,
      ],
      [
        '#0000',
        stmt.fromDate
          ? formatDateDisplay(stmt.fromDate, language)
          : isAr
          ? 'من البداية'
          : 'Start',
        isAr ? 'رصيد افتتاحي' : 'Opening Balance',
        isAr
          ? `الرصيد الافتتاحي المرحّل بعملة ${currencyFullName}`
          : `Opening balance in ${currencyFullName}`,
        0,
        0,
        Number((stmt.openingBalanceMinor / divisor).toFixed(cfg.decimals)),
      ],
    ];

    for (const r of stmt.transactions) {
      rows.push([
        `#${r.sequenceNumber}`,
        formatDateDisplay(r.occurredAt, language),
        s.transactionTypes[r.type],
        r.note || '—',
        Number((r.debitMinor / divisor).toFixed(cfg.decimals)),
        Number((r.creditMinor / divisor).toFixed(cfg.decimals)),
        Number((r.runningBalanceMinor / divisor).toFixed(cfg.decimals)),
      ]);
    }

    rows.push([]);
    rows.push([
      isAr ? 'الإجمالي' : 'Totals',
      '',
      '',
      `${directionWord} — ${formatMinorAmountWithFullCurrency(
        Math.abs(stmt.finalBalanceMinor),
        stmt.currency,
        language
      )}`,
      Number((stmt.totalDebitMinor / divisor).toFixed(cfg.decimals)),
      Number((stmt.totalCreditMinor / divisor).toFixed(cfg.decimals)),
      Number((Math.abs(stmt.finalBalanceMinor) / divisor).toFixed(cfg.decimals)),
    ]);
    rows.push([
      isAr ? 'المبلغ كتابةً' : 'In Words',
      `${amountMinorToArabicWords(Math.abs(stmt.finalBalanceMinor), stmt.currency)} (${directionWord})`,
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 16 },
      { wch: 18 },
      { wch: 38 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
    ];
    ws['!views'] = [{ rightToLeft: isAr }];
    XLSX.utils.book_append_sheet(wb, ws, `${stmt.currency}`);
  }

  const defaultName = `waffi-statement-${primary.accountName}-${
    statements.length === 1 ? primary.currency : 'all'
  }-${today}`;
  XLSX.writeFile(wb, ensureExtension(fileName || defaultName, '.xlsx'));
}

/**
 * Exports any structured tabular report (e.g. from Reports Library) into an RTL Excel workbook (.xlsx).
 */
export function exportTabularReportToExcel(params: {
  title: string;
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  metaRows?: Array<[string, string]>;
  fileName: string;
  isAr: boolean;
}): void {
  const { title, sheetName, headers, rows, metaRows = [], fileName, isAr } = params;
  const wb = XLSX.utils.book_new();

  const sheetRows: Array<Array<string | number>> = [
    [title],
    ...metaRows.map(([k, v]) => [k, v]),
    [],
    headers,
    ...rows,
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = headers.map((h, idx) => {
    const maxDataLen = rows.reduce((max, r) => {
      const cellStr = String(r[idx] ?? '');
      return Math.max(max, cellStr.length);
    }, h.length);
    return { wch: Math.min(44, Math.max(14, maxDataLen + 6)) };
  });
  ws['!views'] = [{ rightToLeft: isAr }];

  const safeSheetName = sheetName.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  XLSX.writeFile(wb, ensureExtension(fileName, '.xlsx'));
}
