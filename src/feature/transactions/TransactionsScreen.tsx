import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Edit3,
  Paperclip,
  Plus,
  ReceiptText,
  RotateCcw,
  Scale,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  Currency,
  Language,
  LedgerTransactionEntity,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatDateTimeDisplay,
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import {
  calculateOperationsSummaries,
  getActiveTransactions,
  resolveDebtTransactionStatusBadge,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  EmptyState,
  FilterChipRow,
  SearchBar,
  StatusChip,
} from '../../core/designsystem/components';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';
import { useLedger } from '../../state/LedgerContext';

export const TransactionsScreen: React.FC = () => {
  const {
    snapshot,
    ledgerRepo,
    openTransactionModal,
    openAccountDetails,
    showToast,
  } = useLedger();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [query, setQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'ALL' | TransactionType>('ALL');
  const [selectedCurrency, setSelectedCurrency] = useState<'ALL' | Currency>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);

  const accountMap = useMemo(
    () => new Map(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const cashMap = useMemo(
    () => new Map(snapshot.cash_accounts.map((c) => [c.id, c])),
    [snapshot.cash_accounts]
  );

  const attachmentTxIds = useMemo(
    () => new Set(snapshot.attachments.map((a) => a.transactionId)),
    [snapshot.attachments]
  );

  const filteredTransactions = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();
    return getActiveTransactions(snapshot.ledger_transactions)
      .filter((tx) => {
        if (selectedType !== 'ALL' && tx.type !== selectedType) return false;
        if (selectedCurrency !== 'ALL' && tx.currency !== selectedCurrency) return false;
        const ymd = tx.occurredAt.slice(0, 10);
        if (fromDate && ymd < fromDate) return false;
        if (toDate && ymd > toDate) return false;
        if (q) {
          const accName = tx.accountId ? accountMap.get(tx.accountId)?.name ?? '' : '';
          const note = tx.note ?? '';
          const seq = String(tx.sequenceNumber);
          return (
            accName.toLowerCase().includes(q) ||
            note.toLowerCase().includes(q) ||
            seq.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [
    snapshot.ledger_transactions,
    selectedType,
    selectedCurrency,
    fromDate,
    toDate,
    query,
    accountMap,
  ]);

  const summaries = useMemo(
    () =>
      calculateOperationsSummaries(
        filteredTransactions,
        selectedCurrency !== 'ALL' ? selectedCurrency : snapshot.app_settings.defaultCurrency
      ),
    [filteredTransactions, selectedCurrency, snapshot.app_settings.defaultCurrency]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {s.nav.transactions}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-num">
            {isAr
              ? `عدد الحركات المعروضة: ${filteredTransactions.length}`
              : `${filteredTransactions.length} transaction(s)`}
          </p>
        </div>

        <AppButton icon={<Plus className="w-4 h-4" />} onClick={() => openTransactionModal()}>
          {isAr ? 'تسجيل حركة' : 'Record Transaction'}
        </AppButton>
      </div>

      {/* Per-currency Inflow / Outflow / Net Summary Cards */}
      <div className="space-y-3">
        {summaries.map((sum) => {
          const cfg = CURRENCY_CONFIGS[sum.currency];
          return (
            <div key={sum.currency} className="space-y-2">
              {summaries.length > 1 && (
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {isAr ? `${cfg.nameAr} (${sum.currency})` : `${cfg.nameEn} (${sum.currency})`}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <AppCard padding="sm">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {isAr ? 'إجمالي الداخل' : 'Total Inflow'}
                    </span>
                    <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                  </div>
                  <AmountText
                    amountMinor={sum.inflowMinor}
                    currency={sum.currency}
                    language={lang}
                    tone="forMe"
                    size="lg"
                  />
                </AppCard>

                <AppCard padding="sm">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {isAr ? 'إجمالي الخارج' : 'Total Outflow'}
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-red-600" />
                  </div>
                  <AmountText
                    amountMinor={sum.outflowMinor}
                    currency={sum.currency}
                    language={lang}
                    tone="onMe"
                    size="lg"
                  />
                </AppCard>

                <AppCard padding="sm">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {isAr ? 'صافي الحركة النقدية' : 'Net Cash Flow'}
                    </span>
                    <Scale className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  </div>
                  <AmountText
                    amountMinor={sum.netFlowMinor}
                    currency={sum.currency}
                    language={lang}
                    tone="auto"
                    size="lg"
                    showSign
                  />
                </AppCard>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filters Card */}
      <AppCard padding="sm" className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <SearchBar
            className="md:col-span-5"
            value={query}
            onChange={setQuery}
            placeholder={
              isAr
                ? 'ابحث في الملاحظات أو اسم الحساب أو رقم الحركة...'
                : 'Search notes, account name, or #number...'
            }
          />

          <div className="md:col-span-3">
            <select
              aria-label={s.common.currency}
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value as 'ALL' | Currency)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">{isAr ? 'جميع العملات' : 'All Currencies'}</option>
              {ALL_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 flex items-center gap-1.5 flex-wrap">
            <div className="flex-1 flex items-center gap-1.5 min-h-[44px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-[11px] font-bold text-slate-500">
                {isAr ? 'من' : 'From'}
              </span>
              <input
                type="date"
                dir="ltr"
                aria-label={isAr ? 'من تاريخ' : 'From date'}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full text-xs font-num bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
              />
            </div>
            <div className="flex-1 flex items-center gap-1.5 min-h-[44px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5">
              <span className="text-[11px] font-bold text-slate-500">
                {isAr ? 'إلى' : 'To'}
              </span>
              <input
                type="date"
                dir="ltr"
                aria-label={isAr ? 'إلى تاريخ' : 'To date'}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full text-xs font-num bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
              />
            </div>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                title={isAr ? 'مسح التاريخ' : 'Reset dates'}
                className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <FilterChipRow
          selected={selectedType}
          onSelect={setSelectedType}
          options={[
            { value: 'ALL', label: s.common.all },
            { value: TransactionType.DEBT, label: s.transactionTypes[TransactionType.DEBT] },
            { value: TransactionType.PAYMENT, label: s.transactionTypes[TransactionType.PAYMENT] },
            { value: TransactionType.INCOME, label: s.transactionTypes[TransactionType.INCOME] },
            { value: TransactionType.EXPENSE, label: s.transactionTypes[TransactionType.EXPENSE] },
          ]}
        />
      </AppCard>

      {/* Transactions List */}
      {filteredTransactions.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="w-6 h-6" />}
          title={isAr ? 'لا توجد حركات مسجلة' : 'No transactions found'}
          description={
            isAr
              ? 'سجّل الديون والسداد والدخل والمصروفات لتظهر هنا بترتيب الأحدث مع إمكانية البحث والتصفية.'
              : 'Record debts, payments, income, or expenses to see them listed here newest first.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={() => openTransactionModal()}>
              {isAr ? 'تسجيل أول حركة' : 'Record Transaction'}
            </AppButton>
          }
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredTransactions.map((tx) => {
            const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
            const cashAcc = tx.cashAccountId ? cashMap.get(tx.cashAccountId) : undefined;
            const toCashAcc = tx.toCashAccountId ? cashMap.get(tx.toCashAccountId) : undefined;
            const hasAtt = attachmentTxIds.has(tx.id);

            const tone =
              tx.type === TransactionType.TRANSFER
                ? 'neutral'
                : tx.type === TransactionType.EXPENSE ||
                  (tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.ON_ME) ||
                  (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)
                ? 'onMe'
                : 'forMe';

            const statusBadge = resolveDebtTransactionStatusBadge({
              tx,
              transactions: snapshot.ledger_transactions,
              promises: snapshot.payment_promises,
              referenceDateYmd: getTodayIsoDate(),
            });

            return (
              <div
                key={tx.id}
                onClick={() => setSelectedVoucher(tx)}
                title={isAr ? 'انقر لعرض السند ومشاركته كصورة' : 'Click to view & share voucher image'}
                className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-num font-semibold text-slate-400">
                      #{tx.sequenceNumber}
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {s.transactionTypes[tx.type]}
                    </span>
                    {tx.type === TransactionType.DEBT && (
                      <span className="text-xs text-slate-500">
                        ({tx.direction === TransactionDirection.FOR_ME ? s.common.forMe : s.common.onMe})
                      </span>
                    )}
                    {tx.type === TransactionType.PAYMENT && (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                        {tx.direction === TransactionDirection.IN
                          ? isAr
                            ? '· سداد مستلم'
                            : '· Received'
                          : isAr
                          ? '· سداد مدفوع'
                          : '· Paid'}
                      </span>
                    )}
                    {statusBadge && <StatusChip status={statusBadge} language={lang} />}
                    {acc && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAccountDetails(acc.id);
                          }}
                          className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer truncate max-w-[200px]"
                        >
                          {acc.name}
                        </button>
                      </>
                    )}
                    {tx.type === TransactionType.TRANSFER && cashAcc && toCashAcc && (
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        {cashAcc.name} ← {toCashAcc.name}
                      </span>
                    )}
                    {hasAtt && (
                      <span
                        title={isAr ? 'مرفق محفوظ' : 'Attachment saved'}
                        className="inline-flex items-center text-blue-600 dark:text-blue-400"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="font-num" dir="ltr">{formatDateTimeDisplay(tx.occurredAt, lang)}</span>
                    {cashAcc && tx.type !== TransactionType.TRANSFER && (
                      <>
                        <span>·</span>
                        <span>{cashAcc.name}</span>
                      </>
                    )}
                    {tx.note && (
                      <>
                        <span>·</span>
                        <span className="truncate max-w-md">{tx.note}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <AmountText
                    amountMinor={tx.amountMinor}
                    currency={tx.currency}
                    language={lang}
                    tone={tone}
                    size="md"
                  />

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedVoucher(tx)}
                      aria-label={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                      title={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    {tx.type !== TransactionType.TRANSFER && (
                      <button
                        type="button"
                        onClick={() => openTransactionModal({ editTransactionId: tx.id })}
                        aria-label={s.common.edit}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        ledgerRepo.softDeleteTransaction(tx.id);
                        showToast(
                          isAr
                            ? 'تم حذف الحركة منطقياً وتحديث الأرصدة'
                            : 'Transaction deleted and balances updated',
                          'info'
                        );
                      }}
                      aria-label={s.common.delete}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <TransactionVoucherModal
        transaction={selectedVoucher}
        account={selectedVoucher?.accountId ? accountMap.get(selectedVoucher.accountId) : undefined}
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
