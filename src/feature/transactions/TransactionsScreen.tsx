import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Edit3,
  Paperclip,
  ReceiptText,
  RotateCcw,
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
  formatDateTimeDisplay,
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';
import {
  calculateAccountBalanceMinor,
  getActiveTransactions,
  resolveDebtTransactionStatusBadge,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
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
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSubSection, setSelectedSubSection] = useState<string>('ALL');
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);
  const [pendingDeleteTx, setPendingDeleteTx] = useState<LedgerTransactionEntity | null>(null);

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
        if (selectedDate && tx.occurredAt.slice(0, 10) !== selectedDate) return false;
        if (selectedSubSection !== 'ALL') {
          if (selectedSubSection === 'DEBT_FOR_ME') {
            if (!(tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.FOR_ME)) return false;
          } else if (selectedSubSection === 'DEBT_ON_ME') {
            if (!(tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.ON_ME)) return false;
          } else if (selectedSubSection === 'PAYMENT_IN') {
            if (!(tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN)) return false;
          } else if (selectedSubSection === 'PAYMENT_OUT') {
            if (!(tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)) return false;
          } else if (selectedSubSection === 'INCOME') {
            if (tx.type !== TransactionType.INCOME) return false;
          } else if (selectedSubSection === 'EXPENSE') {
            if (tx.type !== TransactionType.EXPENSE) return false;
          } else if (selectedSubSection === 'TRANSFER_OPENING') {
            if (tx.type !== TransactionType.TRANSFER && tx.type !== TransactionType.OPENING_BALANCE) return false;
          }
        }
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
    selectedDate,
    selectedSubSection,
    query,
    accountMap,
  ]);

  return (
    <div className="space-y-4">
      {/* Compact Two-Row Filters Card */}
      <AppCard padding="sm" className="space-y-2.5">
        {/* Row 1: Search bar opposite Currency dropdown */}
        <div className="flex items-center gap-2">
          <SearchBar
            className="flex-1 min-w-0"
            value={query}
            onChange={setQuery}
            placeholder={
              isAr
                ? 'بحث بالاسم أو البيان أو الرقم...'
                : 'Search account, note, or #number...'
            }
          />

          <select
            aria-label={s.common.currency}
            value={selectedCurrency}
            onChange={(e) => setSelectedCurrency(e.target.value as 'ALL' | Currency)}
            className="w-28 sm:w-36 shrink-0 min-h-[44px] px-2.5 py-2 text-xs sm:text-sm font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
          >
            <option value="ALL">{isAr ? 'كل العملات' : 'All Currencies'}</option>
            {ALL_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {/* Row 2: Date picker opposite Transaction Type dropdown */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center gap-1.5 min-h-[42px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              dir="ltr"
              aria-label={isAr ? 'التاريخ' : 'Date'}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full min-w-0 text-xs sm:text-sm font-num bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
            />
            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                title={isAr ? 'مسح التاريخ' : 'Clear date'}
                aria-label={isAr ? 'مسح التاريخ' : 'Clear date'}
                className="p-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label={isAr ? 'نوع العملية' : 'Transaction type'}
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as 'ALL' | TransactionType)}
            className="w-full min-h-[42px] px-2.5 py-2 text-xs sm:text-sm font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
          >
            <option value="ALL">{s.common.all}</option>
            <option value={TransactionType.DEBT}>{s.transactionTypes[TransactionType.DEBT]}</option>
            <option value={TransactionType.PAYMENT}>
              {s.transactionTypes[TransactionType.PAYMENT]}
            </option>
            <option value={TransactionType.INCOME}>
              {s.transactionTypes[TransactionType.INCOME]}
            </option>
            <option value={TransactionType.EXPENSE}>
              {s.transactionTypes[TransactionType.EXPENSE]}
            </option>
          </select>
        </div>
      </AppCard>

      {/* Sub-Sections Filter Pill Bar (أقسام فرعية) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {[
          { id: 'ALL', labelAr: 'جميع الأقسام', labelEn: 'All Sections' },
          { id: 'DEBT_FOR_ME', labelAr: 'ديون لي (له)', labelEn: 'Debt For Me' },
          { id: 'DEBT_ON_ME', labelAr: 'ديون علي (عليه)', labelEn: 'Debt On Me' },
          { id: 'PAYMENT_IN', labelAr: 'سندات قبض', labelEn: 'Receipts In' },
          { id: 'PAYMENT_OUT', labelAr: 'سندات دفع', labelEn: 'Payments Out' },
          { id: 'INCOME', labelAr: 'الإيرادات', labelEn: 'Incomes' },
          { id: 'EXPENSE', labelAr: 'المصروفات', labelEn: 'Expenses' },
          { id: 'TRANSFER_OPENING', labelAr: 'التحويلات والأرصدة', labelEn: 'Transfers & Opening' },
        ].map((sub) => {
          const active = selectedSubSection === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setSelectedSubSection(sub.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-[#0B3D2E] text-white shadow-sm border border-[#C9A227]'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {isAr ? sub.labelAr : sub.labelEn}
            </button>
          );
        })}
      </div>

      {/* Transactions List — Structured Two-Row Lined Cards */}
      {filteredTransactions.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="w-6 h-6" />}
          title={isAr ? 'لا توجد حركات مسجلة' : 'No transactions found'}
          description={
            isAr
              ? 'سجّل الديون والسداد والدخل والمصروفات لتظهر هنا بترتيب الأحدث مع إمكانية البحث والتصفية.'
              : 'Record debts, payments, income, or expenses to see them listed here newest first.'
          }
        />
      ) : (
        <div className="space-y-2.5">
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

            const typeSubLabel =
              tx.type === TransactionType.DEBT
                ? tx.direction === TransactionDirection.FOR_ME
                  ? s.common.forMe
                  : s.common.onMe
                : tx.type === TransactionType.PAYMENT
                ? tx.direction === TransactionDirection.IN
                  ? isAr
                    ? 'مستلم'
                    : 'In'
                  : isAr
                  ? 'مدفوع'
                  : 'Out'
                : null;

            const accentBorder =
              tone === 'forMe'
                ? 'border-r-4 border-r-emerald-600'
                : tone === 'onMe'
                ? 'border-r-4 border-r-red-500'
                : 'border-r-4 border-r-slate-400';

            return (
              <div
                key={tx.id}
                onClick={() => setSelectedVoucher(tx)}
                title={isAr ? 'انقر لعرض السند ومشاركته كصورة' : 'Click to view & share voucher image'}
                className={`bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 ${accentBorder} rounded-xl shadow-xs overflow-hidden hover:border-[#0B3D2E]/40 dark:hover:border-[#C9A227]/50 transition-colors cursor-pointer divide-y divide-slate-100 dark:divide-slate-800/90`}
              >
                {/* Row 1: #Seq + Type + Person/Account + Status | Exact Amount */}
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-1.5 overflow-hidden">
                    <span className="text-[11px] font-num font-bold text-slate-400 shrink-0">
                      #{tx.sequenceNumber}
                    </span>

                    <span className="text-xs font-extrabold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 shrink-0">
                      {s.transactionTypes[tx.type]}
                      {typeSubLabel ? ` · ${typeSubLabel}` : ''}
                    </span>

                    {acc && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openAccountDetails(acc.id);
                        }}
                        className="text-sm font-bold text-[#0B3D2E] dark:text-[#C9A227] hover:underline cursor-pointer truncate min-w-0"
                      >
                        {acc.name}
                      </button>
                    )}

                    {tx.type === TransactionType.TRANSFER && cashAcc && toCashAcc && (
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate min-w-0">
                        {cashAcc.name} ← {toCashAcc.name}
                      </span>
                    )}

                    {statusBadge && (
                      <span className="hidden sm:inline-flex shrink-0">
                        <StatusChip status={statusBadge} language={lang} />
                      </span>
                    )}

                    {hasAtt && (
                      <span
                        title={isAr ? 'مرفق محفوظ' : 'Attachment saved'}
                        className="inline-flex items-center text-blue-600 dark:text-blue-400 shrink-0"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>

                  <div className="shrink-0">
                    <AmountText
                      amountMinor={tx.amountMinor}
                      currency={tx.currency}
                      language={lang}
                      tone={tone}
                      size="md"
                    />
                  </div>
                </div>

                {/* Row 2: Date & Time + Cash Account + Note | Compact Actions */}
                <div className="px-3.5 py-2 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                    <span className="font-num shrink-0" dir="ltr">
                      {formatDateTimeDisplay(tx.occurredAt, lang)}
                    </span>
                    {cashAcc && tx.type !== TransactionType.TRANSFER && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700 shrink-0">|</span>
                        <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
                          {cashAcc.name}
                        </span>
                      </>
                    )}
                    {tx.note && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700 shrink-0">|</span>
                        <span className="truncate">{tx.note}</span>
                      </>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedVoucher(tx)}
                      aria-label={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                      title={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    {tx.type !== TransactionType.TRANSFER && (
                      <button
                        type="button"
                        onClick={() => openTransactionModal({ editTransactionId: tx.id })}
                        aria-label={s.common.edit}
                        title={s.common.edit}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDeleteTx(tx)}
                      aria-label={s.common.delete}
                      title={s.common.delete}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Transaction Confirmation Modal */}
      <AppModal
        open={Boolean(pendingDeleteTx)}
        onClose={() => setPendingDeleteTx(null)}
        title={isAr ? 'تأكيد حذف العملية' : 'Confirm Delete Transaction'}
        size="md"
      >
        {pendingDeleteTx && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
              {isAr
                ? 'هل أنت متأكد من حذف هذه العملية؟ سيتم تحديث رصيد الحساب تلقائياً.'
                : 'Are you sure you want to delete this transaction? Account balances will update automatically.'}
            </p>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {isAr ? 'رقم القيد:' : 'Ref:'}
                </span>
                <span className="font-num font-bold text-slate-900 dark:text-white">
                  #{pendingDeleteTx.sequenceNumber}
                </span>
              </div>
              {pendingDeleteTx.accountId && accountMap.get(pendingDeleteTx.accountId) && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    {isAr ? 'الحساب:' : 'Account:'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {accountMap.get(pendingDeleteTx.accountId)?.name}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {isAr ? 'النوع:' : 'Type:'}
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {s.transactionTypes[pendingDeleteTx.type]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">
                  {isAr ? 'المبلغ:' : 'Amount:'}
                </span>
                <AmountText
                  amountMinor={pendingDeleteTx.amountMinor}
                  currency={pendingDeleteTx.currency}
                  language={lang}
                  tone="neutral"
                  size="sm"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <AppButton
                fullWidth
                variant="danger"
                onClick={() => {
                  ledgerRepo.softDeleteTransaction(pendingDeleteTx.id);
                  setPendingDeleteTx(null);
                  showToast(
                    isAr
                      ? 'تم حذف العملية بنجاح وتحديث الأرصدة'
                      : 'Transaction deleted and balances updated',
                    'info'
                  );
                }}
              >
                {isAr ? 'نعم، احذف العملية' : 'Yes, Delete'}
              </AppButton>
              <AppButton fullWidth variant="outline" onClick={() => setPendingDeleteTx(null)}>
                {s.common.cancel}
              </AppButton>
            </div>
          </div>
        )}
      </AppModal>

      <TransactionVoucherModal
        transaction={selectedVoucher}
        voucher={
          selectedVoucher
            ? (snapshot.vouchers ?? []).find((v) => v.transactionId === selectedVoucher.id)
            : undefined
        }
        account={selectedVoucher?.accountId ? accountMap.get(selectedVoucher.accountId) : undefined}
        remainingBalanceMinor={
          selectedVoucher?.accountId
            ? calculateAccountBalanceMinor(
                selectedVoucher.accountId,
                selectedVoucher.currency,
                snapshot.ledger_transactions
              )
            : 0
        }
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
