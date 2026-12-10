import React, { useState } from 'react';
import {
  AccountEntity,
  Language,
  LedgerTransactionEntity,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatDateTimeDisplay,
  formatMinorAmount,
} from '../formatting/formatters';
import { amountMinorToArabicWords } from '../formatting/arabicWords';
import { getStrings } from '../i18n/strings';
import { X, Share2, Download, CheckCircle2 } from 'lucide-react';

interface TransactionVoucherModalProps {
  transaction: LedgerTransactionEntity | null;
  account?: AccountEntity;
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
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800',
    accentHex: '#be123c',
  },
  [TransactionType.PAYMENT]: {
    ar: 'سند قبض / سداد',
    en: 'Payment Voucher',
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800',
    accentHex: '#0B3D2E',
  },
  [TransactionType.EXPENSE]: {
    ar: 'سند صرف مصروفات',
    en: 'Expense Voucher',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800',
    accentHex: '#b45309',
  },
  [TransactionType.INCOME]: {
    ar: 'سند قبض إيراد',
    en: 'Income Voucher',
    badgeClass: 'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-800',
    accentHex: '#0f766e',
  },
  [TransactionType.TRANSFER]: {
    ar: 'سند تحويل مالي',
    en: 'Transfer Voucher',
    badgeClass: 'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-800',
    accentHex: '#1d4ed8',
  },
  [TransactionType.OPENING_BALANCE]: {
    ar: 'سند رصيد افتتاحي',
    en: 'Opening Balance Voucher',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    accentHex: '#334155',
  },
};

function renderVoucherCanvas(
  tx: LedgerTransactionEntity,
  account: AccountEntity | undefined,
  lang: Language
): HTMLCanvasElement {
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const canvas = document.createElement('canvas');
  const width = 920;
  const height = 680;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, width, height);

  // Outer Card
  const cardX = 28;
  const cardY = 28;
  const cardW = width - 56;
  const cardH = height - 56;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 24);
  ctx.fill();
  ctx.stroke();

  // Top Header Banner (#0B3D2E Waffi Dark Green)
  ctx.fillStyle = '#0B3D2E';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, 128, [24, 24, 0, 0]);
  ctx.fill();

  // Gold Accent Strip (#C9A227)
  ctx.fillStyle = '#C9A227';
  ctx.fillRect(cardX, cardY + 124, cardW, 6);

  // Brand Title (Right)
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('وَفّي - Waffi', cardX + cardW - 36, cardY + 60);

  ctx.fillStyle = '#C9A227';
  ctx.font = 'bold 18px Tahoma, Arial, sans-serif';
  ctx.fillText('وفّي .. دينك واضح', cardX + cardW - 36, cardY + 95);

  // Voucher Title Badge (Left)
  const meta = VOUCHER_META[tx.type];
  const voucherTitle = isAr ? meta.ar : meta.en;
  ctx.fillStyle = 'rgba(201, 162, 39, 0.18)';
  ctx.strokeStyle = '#C9A227';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cardX + 36, cardY + 28, 270, 72, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 23px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(voucherTitle, cardX + 36 + 135, cardY + 60);

  ctx.fillStyle = '#C9A227';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`#${tx.sequenceNumber}`, cardX + 36 + 135, cardY + 86);

  // Amount Highlight Box
  const amountFormatted = formatMinorAmount(tx.amountMinor, tx.currency, lang);
  const wordsAr = amountMinorToArabicWords(tx.amountMinor, tx.currency);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = meta.accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cardX + 40, cardY + 152, cardW - 80, 114, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 16px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isAr ? 'المبلغ المعتمد' : 'Verified Amount', width / 2, cardY + 180);

  ctx.fillStyle = meta.accentHex;
  ctx.font = 'bold 36px Tahoma, Arial, sans-serif';
  ctx.fillText(amountFormatted, width / 2, cardY + 224);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 15px Tahoma, Arial, sans-serif';
  ctx.fillText(wordsAr, width / 2, cardY + 252);

  // Details Grid Rows
  const directionText =
    tx.type === TransactionType.DEBT
      ? tx.direction === TransactionDirection.FOR_ME
        ? s.common.forMe
        : s.common.onMe
      : tx.type === TransactionType.PAYMENT
      ? tx.direction === TransactionDirection.IN
        ? isAr
          ? 'قبض مستلم'
          : 'Received'
        : isAr
        ? 'سداد مدفوع'
        : 'Paid'
      : s.transactionTypes[tx.type];

  const rows: Array<{ label: string; value: string }> = [
    {
      label: isAr ? 'الحساب / الطرف' : 'Account',
      value: account
        ? `${account.name} (${s.accountTypes[account.type]})`
        : isAr
        ? 'حركة عامة'
        : 'General Entry',
    },
    {
      label: isAr ? 'نوع السند' : 'Voucher Type',
      value: `${s.transactionTypes[tx.type]} — ${directionText}`,
    },
    {
      label: isAr ? 'العملة' : 'Currency',
      value: `${isAr ? CURRENCY_CONFIGS[tx.currency].nameAr : CURRENCY_CONFIGS[tx.currency].nameEn} (${tx.currency})`,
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

  let currentY = cardY + 306;
  rows.forEach((row, index) => {
    if (index % 2 === 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(cardX + 40, currentY - 24, cardW - 80, 44, 10);
      ctx.fill();
    }

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 17px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(row.label, cardX + cardW - 56, currentY + 4);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px Tahoma, Arial, sans-serif';
    ctx.textAlign = 'left';
    const maxVal = row.value.length > 50 ? row.value.slice(0, 50) + '...' : row.value;
    ctx.fillText(maxVal, cardX + 56, currentY + 4);

    currentY += 48;
  });

  // Footer Divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cardX + 40, cardY + cardH - 54);
  ctx.lineTo(cardX + cardW - 40, cardY + cardH - 54);
  ctx.stroke();

  // Footer Stamp
  ctx.fillStyle = '#0B3D2E';
  ctx.font = 'bold 15px Tahoma, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isAr
      ? `سند إلكتروني صادر من تطبيق وَفّي (Waffi) — رقم السند #${tx.sequenceNumber}`
      : `Electronic Voucher issued by Waffi App — Voucher #${tx.sequenceNumber}`,
    width / 2,
    cardY + cardH - 22
  );

  return canvas;
}

export const TransactionVoucherModal: React.FC<TransactionVoucherModalProps> = ({
  transaction,
  account,
  language,
  onClose,
}) => {
  const [sharing, setSharing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!transaction) return null;

  const isAr = language === Language.AR;
  const s = getStrings(language);
  const meta = VOUCHER_META[transaction.type];
  const voucherTitle = isAr ? meta.ar : meta.en;

  const generateBlob = (): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const canvas = renderVoucherCanvas(transaction, account, language);
      canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
    });
  };

  const handleDownloadImage = async () => {
    setSharing(true);
    try {
      const blob = await generateBlob();
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `waffi-voucher-${transaction.sequenceNumber}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusMessage(isAr ? 'تم حفظ صورة السند بنجاح' : 'Voucher image saved');
    } finally {
      setSharing(false);
    }
  };

  const handleShareImage = async () => {
    setSharing(true);
    try {
      const blob = await generateBlob();
      if (!blob) return;
      const fileName = `waffi-voucher-${transaction.sequenceNumber}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${voucherTitle} #${transaction.sequenceNumber}`,
          text: `${voucherTitle} - ${account?.name ?? ''} - ${formatMinorAmount(
            transaction.amountMinor,
            transaction.currency,
            language
          )}`,
          files: [file],
        });
        setStatusMessage(isAr ? 'تمت مشاركة صورة السند' : 'Voucher shared');
      } else {
        await handleDownloadImage();
      }
    } catch {
      await handleDownloadImage();
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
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
                  #{transaction.sequenceNumber}
                </span>
              </div>
              <p className="text-xs text-[#C9A227] font-bold">وَفّي — وفّي .. دينك واضح</p>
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
        <div className="p-5 space-y-4">
          {/* Amount Highlight */}
          <div className={`rounded-2xl p-4 border text-center ${meta.badgeClass}`}>
            <p className="text-xs font-bold opacity-80 mb-1">
              {isAr ? 'المبلغ المعتمد' : 'Verified Amount'}
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold font-num tracking-tight" dir="ltr">
              {formatMinorAmount(transaction.amountMinor, transaction.currency, language)}
            </p>
            <p className="text-xs font-bold mt-1.5 opacity-90">
              {amountMinorToArabicWords(transaction.amountMinor, transaction.currency)}
            </p>
          </div>

          {/* Info Rows */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-700 divide-y divide-slate-200/70 dark:divide-slate-700 text-xs sm:text-sm">
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'الحساب' : 'Account'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {account
                  ? `${account.name} (${s.accountTypes[account.type]})`
                  : isAr
                  ? 'حركة عامة'
                  : 'General'}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'نوع السند' : 'Type'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {s.transactionTypes[transaction.type]}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'العملة' : 'Currency'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {isAr
                  ? CURRENCY_CONFIGS[transaction.currency].nameAr
                  : CURRENCY_CONFIGS[transaction.currency].nameEn}{' '}
                ({transaction.currency})
              </span>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'التاريخ' : 'Date'}
              </span>
              <span className="font-bold text-slate-900 dark:text-white font-num" dir="ltr">
                {formatDateTimeDisplay(transaction.occurredAt, language)}
              </span>
            </div>
            <div className="py-2 flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isAr ? 'البيان / الملاحظة' : 'Note'}
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700">
                {transaction.note?.trim() || (isAr ? 'بدون ملاحظة' : 'No note')}
              </span>
            </div>
          </div>

          {statusMessage && (
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl py-2 px-3">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Share / Download as Image Actions */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={sharing}
              onClick={handleShareImage}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/90 text-white font-bold text-xs sm:text-sm shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <Share2 className="w-4 h-4 text-[#C9A227]" />
              <span>{isAr ? 'مشاركة كصورة' : 'Share Image'}</span>
            </button>
            <button
              type="button"
              disabled={sharing}
              onClick={handleDownloadImage}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <span>{isAr ? 'حفظ صورة PNG' : 'Save PNG'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
