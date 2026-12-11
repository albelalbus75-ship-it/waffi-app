import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { AccountStatement, Language } from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatDateTimeDisplay,
  getTodayIsoDate,
} from '../formatting/formatters';
import {
  amountMinorToArabicWords,
  formatMinorAmountWithFullCurrency,
} from '../formatting/arabicWords';
import { getStrings } from '../i18n/strings';

function sanitizeFileName(raw: string): string {
  const cleaned = (raw || 'waffi-report')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '_');
  return cleaned || 'waffi-report';
}

function ensureExtension(fileName: string, ext: '.pdf' | '.png' | '.xlsx'): string {
  const safe = sanitizeFileName(fileName);
  return safe.toLowerCase().endsWith(ext) ? safe : `${safe}${ext}`;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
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
  const widthPx = options?.widthPx ?? 880;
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
      wrapper.style.padding = '16px';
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
 * Exports a DOM element directly as a multi-page A4 portrait PDF file (.pdf).
 */
export async function exportElementToPdf(
  element: HTMLElement,
  fileName: string,
  options?: { widthPx?: number }
): Promise<void> {
  const canvas = await captureElementToCanvas(element, {
    widthPx: options?.widthPx ?? 880,
    scale: 2,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();
  const marginMm = 8;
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

  pdf.save(ensureExtension(fileName, '.pdf'));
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
    widthPx: options?.widthPx ?? 880,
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
