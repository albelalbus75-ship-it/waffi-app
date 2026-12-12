import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AccountEntity,
  Currency,
  Language,
  LedgerTransactionEntity,
  TransactionType,
  VoucherEntity,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  buildWhatsAppUrl,
  formatDateTimeDisplay,
  formatMinorAmount,
} from '../formatting/formatters';
import { amountMinorToArabicWords } from '../formatting/arabicWords';
import { calculateAccountBalancesByCurrency } from '../../domain/calculator/ledgerCalculator';
import { canvasToPdfBlob } from '../export/reportExporter';
import {
  DocumentSharePreviewModal,
  ShareDocumentPayload,
} from '../share/DocumentSharePreviewModal';
import { getStrings } from '../i18n/strings';
import { useLedger } from '../../state/LedgerContext';
import {
  X,
  Share2,
  Download,
  CheckCircle2,
  Printer,
  MessageCircle,
  QrCode,
} from 'lucide-react';

export interface CustomerCurrencyBalance {
  currency: Currency;
  remainingMinor: number;
}

interface TransactionVoucherModalProps {
  transaction: LedgerTransactionEntity | null;
  voucher?: VoucherEntity;
  account?: AccountEntity;
  remainingBalanceMinor?: number;
  allCurrencyBalances?: CustomerCurrencyBalance[];
  language: Language;
  onClose: () => void;
}

const VOUCHER_META: Record<
  TransactionType,
  { ar: string; en: string; badgeClass: string; accentHex: string }
> = {
  [TransactionType.DEBT]: {
    ar: 'سند قيد دين',
    en: 'Debt Voucher',
    badgeClass:
      'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800',
    accentHex: '#be123c',
  },
  [TransactionType.PAYMENT]: {
    ar: 'سند قبض / سداد',
    en: 'Payment Voucher',
    badgeClass:
      'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800',
    accentHex: '#0B3D2E',
  },
  [TransactionType.EXPENSE]: {
    ar: 'سند صرف مصروفات',
    en: 'Expense Voucher',
    badgeClass:
      'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800',
    accentHex: '#b45309',
  },
  [TransactionType.INCOME]: {
    ar: 'سند قبض إيراد',
    en: 'Income Voucher',
    badgeClass:
      'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-800',
    accentHex: '#0f766e',
  },
  [TransactionType.TRANSFER]: {
    ar: 'سند تحويل مالي',
    en: 'Transfer Voucher',
    badgeClass:
      'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-800',
    accentHex: '#1d4ed8',
  },
  [TransactionType.OPENING_BALANCE]: {
    ar: 'سند رصيد افتتاحي',
    en: 'Opening Balance Voucher',
    badgeClass:
      'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    accentHex: '#334155',
  },
};

export function resolveVoucherNumber(
  tx: LedgerTransactionEntity,
  voucher?: VoucherEntity
): string {
  return voucher?.voucherNumber || `WF-${tx.sequenceNumber}`;
}

export function buildArabicVoucherFileName(
  tx: LedgerTransactionEntity,
  voucher?: VoucherEntity,
  ext: '.png' | '.pdf' = '.png'
): string {
  const numPart = voucher?.sequenceNumber ?? tx.sequenceNumber;
  return `سند-${numPart}${ext}`;
}

export function getCustomerMultiCurrencyBalances(
  accountId: string | undefined,
  transactions: LedgerTransactionEntity[]
): CustomerCurrencyBalance[] {
  if (!accountId) return [];
  const byCurr = calculateAccountBalancesByCurrency(accountId, transactions);
  const items: CustomerCurrencyBalance[] = [];
  for (const c of ALL_CURRENCIES) {
    const val = byCurr[c];
    if (typeof val === 'number' && val !== 0) {
      items.push({ currency: c, remainingMinor: val });
    }
  }
  // Order SAR first then YER then USD for clear dual-currency presentation
  items.sort((a, b) => {
    const rank = (c: Currency) => (c === Currency.SAR ? 0 : c === Currency.YER ? 1 : 2);
    return rank(a.currency) - rank(b.currency);
  });
  return items;
}

export function resolveVoucherTitle(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  lang: Language
): string {
  const isAr = lang === Language.AR;
  if (voucher) {
    if (tx.type === TransactionType.PAYMENT) {
      return voucher.voucherType === 'RECEIPT'
        ? isAr
          ? 'سند قبض'
          : 'Receipt Voucher'
        : isAr
        ? 'سند صرف'
        : 'Disbursement Voucher';
    }
    if (tx.type === TransactionType.DEBT) {
      return voucher.voucherType === 'RECEIPT'
        ? isAr
          ? 'سند قبض (دين)'
          : 'Debt Receipt'
        : isAr
        ? 'سند صرف (دين)'
        : 'Debt Disbursement';
    }
  }
  const meta = VOUCHER_META[tx.type];
  return isAr ? meta.ar : meta.en;
}

export function buildVoucherQrPayload(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  account: AccountEntity | undefined
): string {
  const num = resolveVoucherNumber(tx, voucher);
  const amt = (tx.amountMinor / 100).toFixed(tx.currency === Currency.YER ? 0 : 2);
  const name = account?.name || voucher?.accountName || 'Waffi';
  return `WAFFI-VOUCHER|NO:${num}|CLIENT:${name}|AMT:${amt} ${tx.currency}|DATE:${tx.occurredAt.slice(0, 10)}`;
}

export function useVoucherQrDataUrl(
  tx: LedgerTransactionEntity | null,
  voucher?: VoucherEntity,
  account?: AccountEntity
): string | null {
  const [qrUrl, setQrUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!tx) {
      setQrUrl(null);
      return;
    }
    let active = true;
    const payload = buildVoucherQrPayload(tx, voucher, account);
    QRCode.toDataURL(payload, {
      width: 180,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [tx, voucher, account]);

  return qrUrl;
}

export function buildCustomerWhatsAppMessage(params: {
  customerName: string;
  docKind: 'statement' | 'voucher';
  remainingMinor: number;
  currency: Currency;
  voucherNumber?: string;
  voucherAmountMinor?: number;
  extraLines?: string[];
}): string {
  const currName = CURRENCY_CONFIGS[params.currency].nameAr;
  const remFormatted = formatMinorAmount(Math.abs(params.remainingMinor), params.currency, Language.AR, {
    hideSymbol: true,
  });
  const remStatus =
    params.remainingMinor === 0
      ? '0 (مسدّد بالكامل)'
      : params.remainingMinor > 0
      ? `${remFormatted} ${currName}`
      : `${remFormatted} ${currName} (لك)`;

  const docLabel = params.docKind === 'statement' ? 'كشف حسابك' : 'سندك';
  const lines: string[] = [
    `السلام عليكم ${params.customerName}، هذا ${docLabel} من وفّي، المتبقي عليك: ${remStatus}`,
  ];

  if (params.docKind === 'voucher' && params.voucherNumber) {
    const amtText =
      typeof params.voucherAmountMinor === 'number'
        ? formatMinorAmount(params.voucherAmountMinor, params.currency, Language.AR)
        : '';
    lines.push(`رقم السند: ${params.voucherNumber}${amtText ? ` | المبلغ: ${amtText}` : ''}`);
  }

  if (params.extraLines && params.extraLines.length > 0) {
    lines.push(...params.extraLines);
  }

  lines.push('— تطبيق وفّي .. دينك واضح');
  return lines.join('\n');
}

export function openWhatsAppShareLink(phone: string | undefined, message: string): void {
  const url = phone && phone.trim()
    ? buildWhatsAppUrl(phone, message)
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

async function renderVoucherCanvasAsync(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  account: AccountEntity | undefined,
  lang: Language,
  allCurrencyBalances: CustomerCurrencyBalance[] = []
): Promise<HTMLCanvasElement> {
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const hasMultiCurrency = allCurrencyBalances.length > 1;
  const canvas = document.createElement('canvas');
  const width = 940;
  const height = hasMultiCurrency ? 845 : 780;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Pure White Background (خلفية بيضاء نظيفة للمشاركة)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Outer Card with Waffi Gold Border
  const cardX = 24;
  const cardY = 24;
  const cardW = width - 48;
  const cardH = height - 48;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#C9A227';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 22);
  ctx.fill();
  ctx.stroke();

  // Top Header Banner (#0B3D2E Waffi Dark Green)
  ctx.fillStyle = '#0B3D2E';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, 128, [22, 22, 0, 0]);
  ctx.fill();

  // Gold Accent Strip (#C9A227)
  ctx.fillStyle = '#C9A227';
  ctx.fillRect(cardX, cardY + 124, cardW, 6);

  // Brand Title (Right)
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('وَفّي - Waffi', cardX + cardW - 36, cardY + 58);

  ctx.fillStyle = '#C9A227';
  ctx.font = 'bold 19px Tahoma, Arial, sans-serif';
  ctx.fillText('وفّي .. دينك واضح', cardX + cardW - 36, cardY + 94);

  // Voucher Title Badge (Left)
  const meta = VOUCHER_META[tx.type];
  const voucherTitle = resolveVoucherTitle(tx, voucher, lang);
  const voucherNumber = resolveVoucherNumber(tx, voucher);

  ctx.fillStyle = 'rgba(201, 162, 39, 0.18)';
  ctx.strokeStyle = '#C9A227';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cardX + 36, cardY + 26, 280, 76, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 23px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(voucherTitle, cardX + 36 + 140, cardY + 58);

  ctx.fillStyle = '#C9A227';
  ctx.font = 'bold 17px monospace';
  ctx.fillText(voucherNumber, cardX + 36 + 140, cardY + 86);

  // Amount Highlight Box
  const amountFormatted = formatMinorAmount(tx.amountMinor, tx.currency, lang);
  const wordsAr = amountMinorToArabicWords(tx.amountMinor, tx.currency);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = meta.accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cardX + 40, cardY + 150, cardW - 80, 114, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 16px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isAr ? 'المبلغ المعتمد بالأرقام والحروف' : 'Verified Amount', width / 2, cardY + 178);

  ctx.fillStyle = meta.accentHex;
  ctx.font = 'bold 36px Tahoma, Arial, sans-serif';
  ctx.fillText(amountFormatted, width / 2, cardY + 222);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 15px Tahoma, Arial, sans-serif';
  ctx.fillText(wordsAr, width / 2, cardY + 250);

  // Details Grid Rows
  const paymentMethodLabel =
    (voucher?.paymentMethod ?? tx.paymentMethod) === 'TRANSFER'
      ? isAr
        ? 'تحويل بنكي / محفظة'
        : 'Transfer'
      : isAr
      ? 'نقد'
      : 'Cash';

  const rows: Array<{ label: string; value: string }> = [
    {
      label: isAr ? 'اسم العميل' : 'Customer',
      value: account?.name || voucher?.accountName || (isAr ? 'حركة عامة' : 'General Entry'),
    },
    {
      label: isAr ? 'رقم السند / القيد' : 'Voucher / Ref',
      value: `${voucherNumber}  (#${tx.sequenceNumber})`,
    },
    {
      label: isAr ? 'نوع السند وطريقة الدفع' : 'Type & Method',
      value: `${voucherTitle} — ${paymentMethodLabel}`,
    },
    {
      label: isAr ? 'التاريخ والوقت' : 'Date & Time',
      value: formatDateTimeDisplay(tx.occurredAt, lang),
    },
    {
      label: isAr ? 'البيان / الملاحظة' : 'Description / Note',
      value: tx.note?.trim() || (isAr ? 'بدون ملاحظات إضافية' : 'No additional notes'),
    },
  ];

  let currentY = cardY + 302;
  rows.forEach((row, index) => {
    if (index % 2 === 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(cardX + 40, currentY - 24, cardW - 80, 42, 10);
      ctx.fill();
    }

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 16px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(row.label, cardX + cardW - 56, currentY + 3);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 17px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'left';
    const maxVal = row.value.length > 52 ? row.value.slice(0, 52) + '...' : row.value;
    ctx.fillText(maxVal, cardX + 56, currentY + 3);

    currentY += 45;
  });

  // Optional Dual-Currency Balance Summary Strip (YER & SAR together when customer has both)
  let bottomBoxY = cardY + 542;
  if (hasMultiCurrency) {
    const stripY = cardY + 530;
    ctx.fillStyle = '#F3F8F5';
    ctx.strokeStyle = '#C9A227';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cardX + 40, stripY, cardW - 80, 56, 12);
    ctx.fill();
    ctx.stroke();

    const summaryItems = allCurrencyBalances.map((b) => {
      const currName = CURRENCY_CONFIGS[b.currency].nameAr;
      const amtStr = formatMinorAmount(Math.abs(b.remainingMinor), b.currency, lang);
      const tag = b.remainingMinor > 0 ? 'عليه' : b.remainingMinor < 0 ? 'له' : 'مسدّد';
      return `${currName}: ${amtStr} (${tag})`;
    });

    ctx.fillStyle = '#0B3D2E';
    ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isAr ? 'الرصيد المتبقي للعميل بكل عملة:' : 'Customer Balance by Currency:',
      width / 2,
      stripY + 21
    );
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px Tahoma, Arial, sans-serif';
    ctx.fillText(summaryItems.join('   |   '), width / 2, stripY + 44);

    bottomBoxY = cardY + 602;
  }

  // Signature area (Right)
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cardX + cardW - 340, bottomBoxY, 300, 122, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0B3D2E';
  ctx.font = 'bold 16px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isAr ? 'التوقيع والختم' : 'Signature & Stamp', cardX + cardW - 190, bottomBoxY + 30);

  ctx.strokeStyle = '#94a3b8';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(cardX + cardW - 310, bottomBoxY + 86);
  ctx.lineTo(cardX + cardW - 70, bottomBoxY + 86);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#64748b';
  ctx.font = '13px Tahoma, Arial, sans-serif';
  ctx.fillText('وفّي .. دينك واضح', cardX + cardW - 190, bottomBoxY + 108);

  // QR Code Box (Left)
  const qrPayload = buildVoucherQrPayload(tx, voucher, account);
  try {
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      width: 112,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    });
    const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = qrDataUrl;
    });

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#C9A227';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cardX + 40, bottomBoxY, 260, 122, 14);
    ctx.fill();
    ctx.stroke();

    ctx.drawImage(qrImg, cardX + 52, bottomBoxY + 8, 106, 106);

    ctx.fillStyle = '#0B3D2E';
    ctx.font = 'bold 15px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('باركود التحقق', cardX + 286, bottomBoxY + 46);
    ctx.fillStyle = '#C9A227';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(voucherNumber, cardX + 286, bottomBoxY + 74);
    ctx.fillStyle = '#64748b';
    ctx.font = '12px Tahoma, Arial, sans-serif';
    ctx.fillText(s.appName, cardX + 286, bottomBoxY + 98);
  } catch {
    // skip QR image draw error gracefully
  }

  // Footer Stamp
  ctx.fillStyle = '#0B3D2E';
  ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isAr
      ? `سند إلكتروني معتمد من تطبيق وَفّي — ${voucherNumber}`
      : `Official Waffi Electronic Voucher — ${voucherNumber}`,
    width / 2,
    cardY + cardH - 18
  );

  return canvas;
}

export async function generateTransactionVoucherBlob(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  account: AccountEntity | undefined,
  lang: Language,
  allCurrencyBalances: CustomerCurrencyBalance[] = []
): Promise<Blob | null> {
  const canvas = await renderVoucherCanvasAsync(tx, voucher, account, lang, allCurrencyBalances);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
  });
}

export async function buildVoucherSharePayload(params: {
  transaction: LedgerTransactionEntity;
  voucher?: VoucherEntity;
  account?: AccountEntity;
  remainingBalanceMinor: number;
  allCurrencyBalances?: CustomerCurrencyBalance[];
  language: Language;
}): Promise<ShareDocumentPayload | null> {
  const {
    transaction,
    voucher,
    account,
    remainingBalanceMinor,
    allCurrencyBalances = [],
    language,
  } = params;

  const canvas = await renderVoucherCanvasAsync(
    transaction,
    voucher,
    account,
    language,
    allCurrencyBalances
  );
  const pngBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0)
  );
  if (!pngBlob) return null;

  const pdfBlob = canvasToPdfBlob(canvas);
  const previewImageUrl = canvas.toDataURL('image/png');
  const voucherNumber = resolveVoucherNumber(transaction, voucher);
  const voucherTitle = resolveVoucherTitle(transaction, voucher, language);
  const customerName = account?.name || voucher?.accountName || 'العميل';

  // Dual-currency lines: show primary remaining balance + other currencies if customer has both YER & SAR
  const primaryBalItem =
    allCurrencyBalances.find((b) => b.currency === transaction.currency) ??
    allCurrencyBalances[0];
  const primaryCurrency = primaryBalItem?.currency ?? transaction.currency;
  const primaryRemaining = primaryBalItem?.remainingMinor ?? remainingBalanceMinor;

  const extraLines = allCurrencyBalances
    .filter((b) => b.currency !== primaryCurrency)
    .map((b) => {
      const currName = CURRENCY_CONFIGS[b.currency].nameAr;
      const amtStr = formatMinorAmount(Math.abs(b.remainingMinor), b.currency, Language.AR);
      const tag = b.remainingMinor > 0 ? 'عليك' : b.remainingMinor < 0 ? 'لك' : 'مسدّد';
      return `• ${currName}: ${amtStr} (${tag})`;
    });

  const shareMessageText = buildCustomerWhatsAppMessage({
    customerName,
    docKind: 'voucher',
    remainingMinor: primaryRemaining,
    currency: primaryCurrency,
    voucherNumber,
    voucherAmountMinor: transaction.amountMinor,
    extraLines,
  });

  return {
    kind: 'voucher',
    title: `مشاركة ${voucherTitle} — ${voucherNumber}`,
    primaryFileType: 'png',
    pngBlob,
    pngFileName: buildArabicVoucherFileName(transaction, voucher, '.png'),
    pdfBlob,
    pdfFileName: buildArabicVoucherFileName(transaction, voucher, '.pdf'),
    previewImageUrl,
    shareMessageText,
    customerPhone: account?.phone,
  };
}

export async function downloadTransactionVoucherPng(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  account: AccountEntity | undefined,
  lang: Language,
  allCurrencyBalances: CustomerCurrencyBalance[] = []
): Promise<boolean> {
  const blob = await generateTransactionVoucherBlob(
    tx,
    voucher,
    account,
    lang,
    allCurrencyBalances
  );
  if (!blob) return false;
  const fileName = buildArabicVoucherFileName(tx, voucher, '.png');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export async function printTransactionVoucher(
  tx: LedgerTransactionEntity,
  voucher: VoucherEntity | undefined,
  account: AccountEntity | undefined,
  lang: Language,
  allCurrencyBalances: CustomerCurrencyBalance[] = []
): Promise<void> {
  const canvas = await renderVoucherCanvasAsync(tx, voucher, account, lang, allCurrencyBalances);
  const dataUrl = canvas.toDataURL('image/png');
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8" />
  <title>${resolveVoucherNumber(tx, voucher)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { margin: 0; display: flex; justify-content: center; align-items: flex-start; background: #fff; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
  <img src="${dataUrl}" alt="Waffi Voucher" />
</body>
</html>`);
  doc.close();

  const img = doc.querySelector('img');
  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) document.body.removeChild(iframe);
      }, 1500);
    }
  };

  if (img && !img.complete) {
    img.onload = triggerPrint;
    img.onerror = triggerPrint;
  } else {
    window.setTimeout(triggerPrint, 200);
  }
}

export const TransactionVoucherModal: React.FC<TransactionVoucherModalProps> = ({
  transaction,
  voucher,
  account,
  remainingBalanceMinor = 0,
  allCurrencyBalances,
  language,
  onClose,
}) => {
  const { snapshot } = useLedger();
  const [sharing, setSharing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [sharePreviewPayload, setSharePreviewPayload] = useState<ShareDocumentPayload | null>(null);
  const qrDataUrl = useVoucherQrDataUrl(transaction, voucher, account);

  const effectiveCurrencyBalances = useMemo(() => {
    if (allCurrencyBalances && allCurrencyBalances.length > 0) {
      return allCurrencyBalances;
    }
    const targetAccId = account?.id || transaction?.accountId;
    return getCustomerMultiCurrencyBalances(targetAccId, snapshot.ledger_transactions);
  }, [allCurrencyBalances, account?.id, transaction?.accountId, snapshot.ledger_transactions]);

  if (!transaction) return null;

  const isAr = language === Language.AR;
  const s = getStrings(language);
  const meta = VOUCHER_META[transaction.type];
  const voucherTitle = resolveVoucherTitle(transaction, voucher, language);
  const voucherNumber = resolveVoucherNumber(transaction, voucher);
  const paymentMethodLabel =
    (voucher?.paymentMethod ?? transaction.paymentMethod) === 'TRANSFER'
      ? isAr
        ? 'تحويل'
        : 'Transfer'
      : isAr
      ? 'نقد'
      : 'Cash';

  const handleDownloadImage = async () => {
    setSharing(true);
    try {
      const ok = await downloadTransactionVoucherPng(
        transaction,
        voucher,
        account,
        language,
        effectiveCurrencyBalances
      );
      if (ok) {
        setStatusMessage(
          isAr
            ? `تم حفظ صورة السند (${buildArabicVoucherFileName(transaction, voucher, '.png')})`
            : 'Voucher image saved'
        );
      }
    } finally {
      setSharing(false);
    }
  };

  const openVoucherSharePreview = async () => {
    setSharing(true);
    try {
      const payload = await buildVoucherSharePayload({
        transaction,
        voucher,
        account,
        remainingBalanceMinor,
        allCurrencyBalances: effectiveCurrencyBalances,
        language,
      });
      if (payload) {
        setSharePreviewPayload(payload);
      }
    } finally {
      setSharing(false);
    }
  };

  const handleShareWhatsApp = () => {
    void openVoucherSharePreview();
  };

  const handleShareImage = () => {
    void openVoucherSharePreview();
  };

  const handlePrint = async () => {
    setSharing(true);
    try {
      await printTransactionVoucher(
        transaction,
        voucher,
        account,
        language,
        effectiveCurrencyBalances
      );
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Official Waffi Header */}
        <div className="bg-[#0B3D2E] text-white px-5 py-4 border-b-4 border-[#C9A227] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-[#C9A227]/60 flex items-center justify-center font-black text-base text-[#C9A227]">
              W✓
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base text-white">{voucherTitle}</h3>
                <span className="text-xs font-num font-bold px-2 py-0.5 rounded-md bg-[#C9A227]/20 text-[#C9A227] border border-[#C9A227]/40">
                  {voucherNumber}
                </span>
              </div>
              <p className="text-xs text-[#C9A227] font-bold">وفّي .. دينك واضح</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Voucher Body */}
        <div className="p-4 sm:p-5 space-y-3.5 max-h-[82dvh] overflow-y-auto">
          {/* Amount Highlight */}
          <div className={`rounded-2xl p-3.5 border text-center ${meta.badgeClass}`}>
            <p className="text-[11px] font-bold opacity-80 mb-1">
              {isAr ? 'المبلغ بالأرقام والحروف' : 'Verified Amount'}
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold font-num tracking-tight" dir="ltr">
              {formatMinorAmount(transaction.amountMinor, transaction.currency, language)}
            </p>
            <p className="text-xs font-bold mt-1 opacity-90">
              {amountMinorToArabicWords(transaction.amountMinor, transaction.currency)}
            </p>
          </div>

          {/* Info Rows */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-700 divide-y divide-slate-200/70 dark:divide-slate-700 text-xs">
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'اسم العميل' : 'Customer'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {account
                  ? `${account.name} (${s.accountTypes[account.type]})`
                  : voucher?.accountName || (isAr ? 'حركة عامة' : 'General')}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'نوع السند / الدفع' : 'Type & Method'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {voucherTitle} · {paymentMethodLabel}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'التاريخ' : 'Date'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white font-num" dir="ltr">
                {formatDateTimeDisplay(transaction.occurredAt, language)}
              </span>
            </div>
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'البيان' : 'Note'}
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[65%]">
                {transaction.note?.trim() || (isAr ? 'بدون ملاحظة' : 'No note')}
              </span>
            </div>
          </div>

          {/* Dual-Currency Customer Remaining Balances (when customer has both YER & SAR) */}
          {effectiveCurrencyBalances.length > 1 && (
            <div className="rounded-xl bg-[#F3F8F5] dark:bg-slate-800/80 border border-[#C9A227]/60 p-2.5 space-y-1">
              <div className="text-[10.5px] font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                {isAr ? 'الرصيد المتبقي للعميل بالعملات:' : 'Customer Balances:'}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {effectiveCurrencyBalances.map((b) => (
                  <span
                    key={b.currency}
                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100"
                  >
                    {CURRENCY_CONFIGS[b.currency].nameAr}:{' '}
                    <span className="font-num text-[#0B3D2E] dark:text-[#C9A227]" dir="ltr">
                      {formatMinorAmount(Math.abs(b.remainingMinor), b.currency, language)}
                    </span>{' '}
                    <span className="text-[10px] text-slate-500">
                      ({b.remainingMinor > 0 ? 'عليه' : b.remainingMinor < 0 ? 'له' : 'مسدّد'})
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Signature + QR Verification Row */}
          <div className="grid grid-cols-2 gap-2.5 items-stretch">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-2.5 flex flex-col justify-between text-center">
              <div className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227]">
                {isAr ? 'التوقيع والختم' : 'Signature'}
              </div>
              <div className="my-3 border-b border-dashed border-slate-400 dark:border-slate-500" />
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                وفّي .. دينك واضح
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-950 border border-[#C9A227]/60 p-2 flex items-center justify-center gap-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR ${voucherNumber}`}
                  className="w-16 h-16 rounded-md border border-slate-200"
                />
              ) : (
                <QrCode className="w-12 h-12 text-[#0B3D2E] dark:text-[#C9A227]" />
              )}
              <div className="text-center">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">QR السند</div>
                <div className="text-[11px] font-num font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                  {voucherNumber}
                </div>
              </div>
            </div>
          </div>

          {statusMessage && (
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl py-2 px-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* 4 Action Buttons: Share Voucher PNG Preview, Download PNG, Print, WhatsApp PNG Share */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={sharing}
              onClick={handleShareWhatsApp}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{isAr ? 'مشاركة السند (صورة)' : 'Share PNG'}</span>
            </button>

            <button
              type="button"
              disabled={sharing}
              onClick={handleDownloadImage}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white border border-[#C9A227]/60 font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[#C9A227]" />
              <span>{isAr ? 'تحميل كصورة' : 'Save PNG'}</span>
            </button>

            <button
              type="button"
              disabled={sharing}
              onClick={handlePrint}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>{isAr ? 'طباعة السند' : 'Print'}</span>
            </button>

            <button
              type="button"
              disabled={sharing}
              onClick={handleShareImage}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>{isAr ? 'معاينة ومشاركة' : 'Preview & Share'}</span>
            </button>
          </div>
        </div>
      </div>

      <DocumentSharePreviewModal
        payload={sharePreviewPayload}
        onClose={() => setSharePreviewPayload(null)}
      />
    </div>
  );
};
