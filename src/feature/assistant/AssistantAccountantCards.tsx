import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  MessageCircle,
  Printer,
  QrCode,
  ReceiptText,
} from 'lucide-react';
import {
  AccountEntity,
  Currency,
  Language,
  LedgerTransactionEntity,
  TransactionDirection,
  TransactionType,
  VoucherEntity,
} from '../../domain/model/types';
import {
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatMinorAmount,
} from '../../core/formatting/formatters';
import { amountMinorToArabicWords } from '../../core/formatting/arabicWords';
import {
  buildMultiCurrencyAccountStatements,
} from '../../core/pdf/statementGenerator';
import {
  buildStatementShareCaption,
  generateStatementPdfFromData,
} from '../../core/export/reportExporter';
import {
  DocumentSharePreviewModal,
  ShareDocumentPayload,
} from '../../core/share/DocumentSharePreviewModal';
import {
  buildVoucherSharePayload,
  downloadTransactionVoucherPng,
  getCustomerMultiCurrencyBalances,
  printTransactionVoucher,
  resolveVoucherNumber,
  resolveVoucherTitle,
  useVoucherQrDataUrl,
} from '../../core/voucher/TransactionVoucherModal';
import { useLedger } from '../../state/LedgerContext';

interface InlineAccountStatementCardProps {
  account: AccountEntity;
  transactions: LedgerTransactionEntity[];
  currencyFilter?: Currency;
  language: Language;
  onOpenFullStatement: (accountId: string) => void;
}

export const InlineAccountStatementCard: React.FC<InlineAccountStatementCardProps> = ({
  account,
  transactions,
  currencyFilter,
  language,
  onOpenFullStatement,
}) => {
  const { snapshot } = useLedger();
  const [preparingShare, setPreparingShare] = useState(false);
  const [sharePreviewPayload, setSharePreviewPayload] = useState<ShareDocumentPayload | null>(null);

  const statements = useMemo(
    () =>
      buildMultiCurrencyAccountStatements({
        account,
        transactions,
        selectedCurrency: currencyFilter ?? 'ALL',
      }),
    [account, transactions, currencyFilter]
  );

  const handleShareWhatsApp = async () => {
    if (statements.length === 0 || preparingShare) return;
    setPreparingShare(true);
    try {
      const generated = await generateStatementPdfFromData({
        statements,
        businessName: snapshot.app_settings.businessName,
        language,
      });

      setSharePreviewPayload({
        kind: 'statement',
        title: `مشاركة كشف حساب — ${account.name}`,
        primaryFileType: 'pdf',
        pdfBlob: generated.pdfBlob,
        pdfFileName: generated.pdfFileName,
        pngBlob: generated.pngBlob,
        pngFileName: generated.pngFileName,
        previewImageUrl: generated.previewDataUrl,
        shareMessageText: buildStatementShareCaption(statements),
        customerPhone: account.phone,
      });
    } finally {
      setPreparingShare(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-xl bg-[#F3F8F5] dark:bg-slate-800/90 border border-[#C9A227]/70 overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="bg-[#0B3D2E] text-white px-3 py-2 flex items-center justify-between gap-2 border-b border-[#C9A227]">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
          <span className="text-xs font-extrabold truncate">كشف حساب: {account.name}</span>
        </div>
        <span className="text-[10px] font-bold text-[#C9A227] shrink-0">وفّي</span>
      </div>

      <div className="p-2.5 space-y-2.5">
        {statements.length === 0 ? (
          <div className="text-xs text-slate-500 text-center py-2">
            لا توجد حركات مسجّلة لهذا العميل بعد.
          </div>
        ) : (
          statements.map((st) => {
            const totalDebtsMinor = st.transactions
              .filter((r) => r.type === TransactionType.DEBT)
              .reduce((acc, r) => acc + Math.max(r.debitMinor, r.creditMinor), 0);
            const totalPaidMinor = st.transactions
              .filter((r) => r.type === TransactionType.PAYMENT)
              .reduce((acc, r) => acc + Math.max(r.debitMinor, r.creditMinor), 0);

            const remainingLabel =
              st.finalBalanceMinor === 0
                ? 'مسدّد'
                : st.finalBalanceMinor > 0
                ? 'لك (عليه)'
                : 'عليك (له)';

            return (
              <div
                key={st.currency}
                className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden"
              >
                <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] font-bold">
                  <span className="text-[#0B3D2E] dark:text-[#C9A227]">
                    {CURRENCY_CONFIGS[st.currency].nameAr} ({st.currency})
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 font-num">
                    {st.transactions.length} حركة
                  </span>
                </div>

                {/* Statement Rows Table */}
                {st.transactions.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] text-right">
                      <thead className="bg-slate-50/70 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className="py-1.5 px-2 font-bold">التاريخ</th>
                          <th className="py-1.5 px-2 font-bold">العملية</th>
                          <th className="py-1.5 px-2 font-bold text-left">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {st.transactions.slice(-8).map((row) => {
                          const rowAmt = Math.max(row.debitMinor, row.creditMinor);
                          const isPay = row.type === TransactionType.PAYMENT;
                          const label =
                            row.type === TransactionType.DEBT
                              ? row.direction === TransactionDirection.FOR_ME
                                ? 'دين (عليه)'
                                : 'دين (له)'
                              : isPay
                              ? 'سداد'
                              : 'رصيد';
                          return (
                            <tr key={row.transactionId}>
                              <td className="py-1.5 px-2 font-num text-slate-500 whitespace-nowrap" dir="ltr">
                                {formatDateDisplay(row.occurredAt, language)}
                              </td>
                              <td className="py-1.5 px-2">
                                <span
                                  className={`font-bold ${
                                    isPay
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-rose-700 dark:text-rose-400'
                                  }`}
                                >
                                  {label}
                                </span>
                                {row.note && (
                                  <span className="text-[10px] text-slate-400 block truncate max-w-[120px]">
                                    {row.note}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 font-num font-bold text-left whitespace-nowrap" dir="ltr">
                                {formatMinorAmount(rowAmt, st.currency, language)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Summary Strip: الإجمالي / المسدد / المتبقي */}
                <div className="grid grid-cols-3 gap-1 p-2 bg-[#F3F8F5] dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 text-center">
                  <div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">الإجمالي</div>
                    <div className="text-[11px] font-num font-extrabold text-slate-800 dark:text-slate-100" dir="ltr">
                      {formatMinorAmount(totalDebtsMinor, st.currency, language)}
                    </div>
                  </div>
                  <div className="border-x border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">المسدد</div>
                    <div className="text-[11px] font-num font-extrabold text-emerald-700 dark:text-emerald-400" dir="ltr">
                      {formatMinorAmount(totalPaidMinor, st.currency, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      المتبقي ({remainingLabel})
                    </div>
                    <div className="text-[11px] font-num font-extrabold text-[#0B3D2E] dark:text-[#C9A227]" dir="ltr">
                      {formatMinorAmount(Math.abs(st.finalBalanceMinor), st.currency, language)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => onOpenFullStatement(account.id)}
            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border border-[#C9A227]/60 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#C9A227]" />
            <span>عرض كشف حساب كامل</span>
          </button>

          <button
            type="button"
            disabled={preparingShare}
            onClick={() => void handleShareWhatsApp()}
            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{preparingShare ? 'جارٍ تجهيز PDF...' : 'مشاركة كشف الحساب'}</span>
          </button>
        </div>
      </div>

      <DocumentSharePreviewModal
        payload={sharePreviewPayload}
        onClose={() => setSharePreviewPayload(null)}
      />
    </div>
  );
};

interface InlineVoucherCardProps {
  transaction: LedgerTransactionEntity;
  voucher?: VoucherEntity;
  account?: AccountEntity;
  remainingBalanceMinor: number;
  language: Language;
  onViewFullVoucher: () => void;
}

export const InlineVoucherCard: React.FC<InlineVoucherCardProps> = ({
  transaction,
  voucher,
  account,
  remainingBalanceMinor,
  language,
  onViewFullVoucher,
}) => {
  const { snapshot } = useLedger();
  const [busy, setBusy] = useState(false);
  const [sharePreviewPayload, setSharePreviewPayload] = useState<ShareDocumentPayload | null>(null);
  const qrUrl = useVoucherQrDataUrl(transaction, voucher, account);
  const voucherNumber = resolveVoucherNumber(transaction, voucher);
  const voucherTitle = resolveVoucherTitle(transaction, voucher, language);
  const customerName = account?.name || voucher?.accountName || 'حركة عامة';
  const paymentMethodLabel =
    (voucher?.paymentMethod ?? transaction.paymentMethod) === 'TRANSFER' ? 'تحويل' : 'نقد';

  const allCurrencyBalances = useMemo(
    () =>
      getCustomerMultiCurrencyBalances(
        account?.id || transaction.accountId,
        snapshot.ledger_transactions
      ),
    [account?.id, transaction.accountId, snapshot.ledger_transactions]
  );

  const handleDownload = async () => {
    setBusy(true);
    try {
      await downloadTransactionVoucherPng(
        transaction,
        voucher,
        account,
        language,
        allCurrencyBalances
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePrint = async () => {
    setBusy(true);
    try {
      await printTransactionVoucher(
        transaction,
        voucher,
        account,
        language,
        allCurrencyBalances
      );
    } finally {
      setBusy(false);
    }
  };

  const handleWhatsApp = async () => {
    setBusy(true);
    try {
      const payload = await buildVoucherSharePayload({
        transaction,
        voucher,
        account,
        remainingBalanceMinor,
        allCurrencyBalances,
        language,
      });
      if (payload) {
        setSharePreviewPayload(payload);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-[#C9A227]/75 shadow-sm overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Official Waffi Voucher Mini Header */}
      <div className="bg-[#0B3D2E] text-white px-3 py-2 border-b-2 border-[#C9A227] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ReceiptText className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold truncate">{voucherTitle}</div>
            <div className="text-[9.5px] text-[#C9A227] font-bold">وفّي .. دينك واضح</div>
          </div>
        </div>
        <span className="text-[10.5px] font-num font-extrabold px-2 py-0.5 rounded-md bg-[#C9A227]/20 text-[#C9A227] border border-[#C9A227]/50 shrink-0">
          {voucherNumber}
        </span>
      </div>

      {/* Body */}
      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 space-y-1 flex-1">
            <div className="text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227] truncate">
              العميل: {customerName}
            </div>
            <div className="text-base font-num font-black text-slate-900 dark:text-white" dir="ltr">
              {formatMinorAmount(transaction.amountMinor, transaction.currency, language)}
            </div>
            <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 leading-snug">
              {amountMinorToArabicWords(transaction.amountMinor, transaction.currency)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
              <span className="font-num" dir="ltr">
                {formatDateTimeDisplay(transaction.occurredAt, language)}
              </span>
              <span>·</span>
              <span>{paymentMethodLabel}</span>
            </div>
          </div>

          {/* Scannable QR Code */}
          <div className="shrink-0 p-1 rounded-lg bg-white border border-[#C9A227]/60 text-center">
            {qrUrl ? (
              <img src={qrUrl} alt={`QR ${voucherNumber}`} className="w-16 h-16" />
            ) : (
              <QrCode className="w-14 h-14 text-[#0B3D2E]" />
            )}
            <div className="text-[8.5px] font-num font-bold text-[#0B3D2E] mt-0.5">
              {voucherNumber}
            </div>
          </div>
        </div>

        {/* Signature line */}
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-dashed border-slate-200 dark:border-slate-700">
          <span>التوقيع: ..........................</span>
          <span className="font-bold text-[#0B3D2E] dark:text-[#C9A227]">سند رسمي</span>
        </div>

        {/* 4 Required Voucher Buttons: عرض / تحميل كصورة / مشاركة واتساب / طباعة */}
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={onViewFullVoucher}
            className="min-h-[32px] px-2 py-1 rounded-lg bg-[#0B3D2E] hover:bg-[#082d22] text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 border border-[#C9A227]/60 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-[#C9A227]" />
            <span>عرض</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDownload()}
            className="min-h-[32px] px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>تحميل كصورة</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleWhatsApp()}
            className="min-h-[32px] px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>مشاركة السند</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrint()}
            className="min-h-[32px] px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      <DocumentSharePreviewModal
        payload={sharePreviewPayload}
        onClose={() => setSharePreviewPayload(null)}
      />
    </div>
  );
};
