import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Calendar,
  CalendarPlus,
  Check,
  Edit3,
  FileText,
  Lock,
  MessageCircle,
  Paperclip,
  Phone,
  PlusCircle,
  Receipt,
  RotateCcw,
  Share2,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AccountType,
  Currency,
  Language,
  LedgerTransactionEntity,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  buildWhatsAppUrl,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatFileSize,
  formatMinorAmount,
  getTodayIsoDate,
  parseAmountToMinorUnits,
  sanitizePhoneForLink,
} from '../../core/formatting/formatters';
import {
  calculateAccountBalancesByCurrency,
  getActiveTransactions,
  resolveDebtTransactionStatusBadge,
  resolveEffectivePromiseStatus,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  AppModal,
  FilterChipRow,
  StatusChip,
} from '../../core/designsystem/components';
import { AccountStatementModal } from '../../core/pdf/statementGenerator';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';
import { generateId } from '../../data/local/database';
import { useLedger } from '../../state/LedgerContext';

export const AccountDetailsScreen: React.FC<{ accountId: string }> = ({ accountId }) => {
  const {
    snapshot,
    accountRepo,
    ledgerRepo,
    collectionRepo,
    useCases,
    closeAccountDetails,
    openAccountModal,
    openTransactionModal,
    showToast,
  } = useLedger();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const today = getTodayIsoDate();

  const account = snapshot.accounts.find((a) => a.id === accountId);

  const [typeFilter, setTypeFilter] = useState<'ALL' | TransactionType>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statementOpen, setStatementOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [promiseModalOpen, setPromiseModalOpen] = useState(false);
  const [promiseAmount, setPromiseAmount] = useState('');
  const [promiseDueDate, setPromiseDueDate] = useState(today);
  const [promiseNote, setPromiseNote] = useState('');
  const [promiseError, setPromiseError] = useState('');
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);

  const hasAnyRecordedMovements = useMemo(() => {
    const hasTx = snapshot.ledger_transactions.some((tx) => tx.accountId === accountId);
    if (hasTx) return true;
    return snapshot.debt_receipts.some((r) => r.linkedAccountId === accountId);
  }, [snapshot.ledger_transactions, snapshot.debt_receipts, accountId]);

  const accountTransactions = useMemo(() => {
    return getActiveTransactions(snapshot.ledger_transactions)
      .filter((tx) => tx.accountId === accountId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [snapshot.ledger_transactions, accountId]);

  const filteredTransactions = useMemo(() => {
    return accountTransactions.filter((tx) => {
      if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
      const ymd = tx.occurredAt.slice(0, 10);
      if (fromDate && ymd < fromDate) return false;
      if (toDate && ymd > toDate) return false;
      return true;
    });
  }, [accountTransactions, typeFilter, fromDate, toDate]);

  const balancesByCurrency = useMemo(
    () => calculateAccountBalancesByCurrency(accountId, snapshot.ledger_transactions),
    [accountId, snapshot.ledger_transactions]
  );

  const accountPromises = useMemo(() => {
    return snapshot.payment_promises
      .filter((p) => p.accountId === accountId)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [snapshot.payment_promises, accountId]);

  const txIdSet = useMemo(() => new Set(accountTransactions.map((t) => t.id)), [accountTransactions]);
  const accountAttachments = useMemo(
    () => snapshot.attachments.filter((att) => txIdSet.has(att.transactionId)),
    [snapshot.attachments, txIdSet]
  );

  if (!account) {
    return (
      <AppCard className="text-center py-10">
        <p className="text-sm text-slate-500 mb-4">
          {isAr ? 'لم يتم العثور على الحساب.' : 'Account not found.'}
        </p>
        <AppButton onClick={closeAccountDetails}>{s.common.back}</AppButton>
      </AppCard>
    );
  }

  const primaryBalance = balancesByCurrency[account.currency] ?? 0;
  const secondaryCurrencies = (Object.entries(balancesByCurrency) as Array<[Currency, number]>).filter(
    ([curr, bal]) => curr !== account.currency && bal !== 0
  );

  const enabledCurrList =
    account.enabledCurrencies && account.enabledCurrencies.length > 0
      ? account.enabledCurrencies
      : [account.currency];

  const whatsappMessage = isAr
    ? `السلام عليكم ${account.name}، تذكير ودي بالرصيد الحالي (${formatMinorAmount(
        Math.abs(primaryBalance),
        account.currency,
        lang
      )}).`
    : `Hello ${account.name}, friendly reminder regarding your current balance of ${formatMinorAmount(
        Math.abs(primaryBalance),
        account.currency,
        lang
      )}.`;

  const handleCreatePromise = (e: React.FormEvent) => {
    e.preventDefault();
    setPromiseError('');
    const parsedMinor = parseAmountToMinorUnits(promiseAmount, true);
    if (!parsedMinor) {
      setPromiseError(isAr ? 'أدخل مبلغاً أكبر من صفر.' : 'Enter an amount greater than zero.');
      return;
    }
    if (!promiseDueDate) {
      setPromiseError(isAr ? 'اختر تاريخ الاستحقاق.' : 'Choose a due date.');
      return;
    }

    const now = new Date().toISOString();
    collectionRepo.upsertPromise({
      id: generateId('prm'),
      accountId: account.id,
      amountMinor: parsedMinor,
      currency: account.currency,
      dueDate: promiseDueDate,
      status:
        promiseDueDate < today
          ? PromiseStatus.OVERDUE
          : promiseDueDate === today
          ? PromiseStatus.DUE_TODAY
          : PromiseStatus.PROMISED,
      note: promiseNote.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    });

    setPromiseModalOpen(false);
    setPromiseAmount('');
    setPromiseNote('');
    showToast(isAr ? 'تمت إضافة وعد السداد بنجاح' : 'Payment promise added', 'success');
  };

  return (
    <div className="space-y-4">
      {/* Top Back & Compact Actions Row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={closeAccountDetails}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer min-h-[38px]"
        >
          {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
          <span>{s.nav.accounts}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <AppButton
            size="sm"
            variant="outline"
            icon={<Edit3 className="w-3.5 h-3.5" />}
            onClick={() => openAccountModal(account.id)}
          >
            {s.common.edit}
          </AppButton>
          <AppButton
            size="sm"
            variant="ghost"
            icon={account.archived ? <RotateCcw className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
            onClick={() => {
              accountRepo.setArchived(account.id, !account.archived);
              showToast(
                account.archived
                  ? isAr
                    ? 'تم تفعيل الحساب'
                    : 'Account enabled'
                  : isAr
                  ? 'تم توقيف الحساب'
                  : 'Account stopped',
                'info'
              );
            }}
          >
            {account.archived ? s.common.unarchive : s.common.archive}
          </AppButton>

          {hasAnyRecordedMovements ? (
            <button
              type="button"
              onClick={() =>
                showToast(
                  isAr ? 'توقيف' : 'Stop only',
                  'error'
                )
              }
              title={isAr ? 'توقيف' : 'Protected'}
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-not-allowed"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              title={s.common.delete}
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 border border-red-200 dark:border-red-900 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Condensed Account Header & Icon-Only Action Bar */}
      <AppCard padding="sm" className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          {/* Left/Right: Compact Account Identity */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                {account.name}
              </h1>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227] border border-[#0B3D2E]/20">
                {s.accountTypes[account.type]}
              </span>
              <span className="text-[11px] font-bold font-num px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                {enabledCurrList.join(' / ')}
              </span>
              {account.archived && <StatusChip status="ARCHIVED" language={lang} />}
            </div>

            {(account.phone || account.notes) && (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                {account.phone && (
                  <span dir="ltr" className="font-num font-semibold text-slate-700 dark:text-slate-300">
                    {account.phone}
                  </span>
                )}
                {account.phone && account.notes && <span>·</span>}
                {account.notes && <span className="truncate max-w-md">{account.notes}</span>}
              </div>
            )}
          </div>

          {/* Compact Current Balance Display */}
          <div className="text-end shrink-0 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'الرصيد الحالي' : 'Current Balance'}
            </div>
            <AmountText
              amountMinor={primaryBalance}
              currency={account.currency}
              language={lang}
              size="lg"
              showDirectionLabel
            />
            {secondaryCurrencies.length > 0 && (
              <div className="mt-1 flex flex-wrap justify-end gap-2">
                {secondaryCurrencies.map(([curr, bal]) => (
                  <AmountText
                    key={curr}
                    amountMinor={bal ?? 0}
                    currency={curr}
                    language={lang}
                    size="sm"
                    showDirectionLabel
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Disabled Banner (Concise: توقيف) */}
        {account.archived && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
            <span className="font-bold">{isAr ? 'توقيف' : 'Stopped'}</span>
            <button
              type="button"
              onClick={() => {
                accountRepo.setArchived(account.id, false);
                showToast(isAr ? 'تم تفعيل الحساب' : 'Account enabled', 'success');
              }}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 font-bold text-amber-900 dark:text-amber-200 border border-amber-300 cursor-pointer"
            >
              {s.common.unarchive}
            </button>
          </div>
        )}

        {/* Harmonious Icon-Only Action Buttons Row (تصغير الأزرار وترتيبها بشكل متناسق مع حذف الأسماء والاكتفاء بالرموز) */}
        <div className="flex items-center justify-start gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          {/* 1. Record Debt (تسجيل دين) */}
          <button
            type="button"
            disabled={account.archived}
            aria-label={isAr ? 'تسجيل دين' : 'Record Debt'}
            title={isAr ? 'تسجيل دين' : 'Record Debt'}
            onClick={() =>
              openTransactionModal({
                accountId: account.id,
                type: TransactionType.DEBT,
                direction:
                  account.type === AccountType.SUPPLIER
                    ? TransactionDirection.ON_ME
                    : TransactionDirection.FOR_ME,
              })
            }
            className="w-10 h-10 rounded-xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/90 text-white flex items-center justify-center shadow-xs transition-transform active:scale-95 cursor-pointer disabled:opacity-40"
          >
            <PlusCircle className="w-4 h-4 text-[#C9A227]" />
          </button>

          {/* 2. Record Payment (تسجيل سداد) */}
          <button
            type="button"
            disabled={account.archived}
            aria-label={isAr ? 'تسجيل سداد' : 'Record Payment'}
            title={isAr ? 'تسجيل سداد' : 'Record Payment'}
            onClick={() =>
              openTransactionModal({
                accountId: account.id,
                type: TransactionType.PAYMENT,
                direction:
                  primaryBalance >= 0 ? TransactionDirection.IN : TransactionDirection.OUT,
              })
            }
            className="w-10 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-xs transition-transform active:scale-95 cursor-pointer disabled:opacity-40"
          >
            <Receipt className="w-4 h-4" />
          </button>

          {/* 3. Account Statement PDF (كشف الحساب PDF) */}
          <button
            type="button"
            aria-label={isAr ? 'كشف الحساب PDF' : 'PDF Statement'}
            title={isAr ? 'كشف الحساب PDF' : 'PDF Statement'}
            onClick={() => setStatementOpen(true)}
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
          </button>

          {/* 4. Payment Promise (وعد سداد) */}
          <button
            type="button"
            aria-label={isAr ? 'إضافة وعد سداد' : 'Add Payment Promise'}
            title={isAr ? 'إضافة وعد سداد' : 'Add Payment Promise'}
            onClick={() => setPromiseModalOpen(true)}
            className="w-10 h-10 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
          </button>

          {/* 5. Phone Call (اتصال) */}
          {account.phone && (
            <a
              href={`tel:${sanitizePhoneForLink(account.phone)}`}
              aria-label={isAr ? 'اتصال' : 'Call'}
              title={isAr ? 'اتصال' : 'Call'}
              onClick={() => accountRepo.markFollowedUp(account.id)}
              className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-transform active:scale-95"
            >
              <Phone className="w-4 h-4" />
            </a>
          )}

          {/* 6. WhatsApp (واتساب) */}
          {account.phone && (
            <a
              href={buildWhatsAppUrl(account.phone, whatsappMessage)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={isAr ? 'واتساب' : 'WhatsApp'}
              title={isAr ? 'واتساب' : 'WhatsApp'}
              onClick={() => accountRepo.markFollowedUp(account.id)}
              className="w-10 h-10 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center transition-transform active:scale-95"
            >
              <MessageCircle className="w-4 h-4" />
            </a>
          )}
        </div>
      </AppCard>

      {/* Main Content Split: Ledger History (8 cols) + Promises & Attachments (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Transactions History */}
        <div className="lg:col-span-8 space-y-3">
          <AppCard padding="sm" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? `سجل الحركات (${filteredTransactions.length})` : `Ledger History (${filteredTransactions.length})`}
              </h2>

              {/* Fixed Date Range Filter Bar (إصلاح التاريخ) */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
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
                    className="text-xs font-num bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
                  <span className="text-[11px] font-bold text-slate-500">
                    {isAr ? 'إلى' : 'To'}
                  </span>
                  <input
                    type="date"
                    dir="ltr"
                    aria-label={isAr ? 'إلى تاريخ' : 'To date'}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="text-xs font-num bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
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
                    className="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <FilterChipRow
              selected={typeFilter}
              onSelect={setTypeFilter}
              options={[
                { value: 'ALL', label: s.common.all },
                { value: TransactionType.DEBT, label: s.transactionTypes[TransactionType.DEBT] },
                { value: TransactionType.PAYMENT, label: s.transactionTypes[TransactionType.PAYMENT] },
                { value: TransactionType.INCOME, label: s.transactionTypes[TransactionType.INCOME] },
                { value: TransactionType.EXPENSE, label: s.transactionTypes[TransactionType.EXPENSE] },
              ]}
            />
          </AppCard>

          <AppCard padding="none">
            {filteredTransactions.length === 0 ? (
              <div className="py-10 px-5 text-center text-sm text-slate-500 dark:text-slate-400">
                {isAr ? 'لا توجد حركات مطابقة لهذا الحساب.' : 'No transactions for this account yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTransactions.map((tx) => {
                  const hasAttachment = snapshot.attachments.some((a) => a.transactionId === tx.id);
                  const isRed =
                    tx.type === TransactionType.EXPENSE ||
                    (tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.ON_ME) ||
                    (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT);
                  const statusBadge = resolveDebtTransactionStatusBadge({
                    tx,
                    transactions: snapshot.ledger_transactions,
                    promises: snapshot.payment_promises,
                    referenceDateYmd: today,
                  });

                  return (
                    <div
                      key={tx.id}
                      onClick={() => setSelectedVoucher(tx)}
                      title={isAr ? 'انقر لعرض السند ومشاركته كصورة' : 'Click to view & share voucher image'}
                      className="px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3 hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-num font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            #{tx.sequenceNumber}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {s.transactionTypes[tx.type]}
                            {tx.type === TransactionType.DEBT &&
                              ` (${tx.direction === TransactionDirection.FOR_ME ? s.common.forMe : s.common.onMe})`}
                            {tx.type === TransactionType.PAYMENT &&
                              ` (${
                                tx.direction === TransactionDirection.IN
                                  ? isAr
                                    ? 'قبض'
                                    : 'Received'
                                  : isAr
                                  ? 'دفع'
                                  : 'Paid'
                              })`}
                          </span>
                          {statusBadge && <StatusChip status={statusBadge} language={lang} />}
                          {hasAttachment && (
                            <span
                              title={isAr ? 'يوجد مرفق' : 'Has attachment'}
                              className="inline-flex items-center text-blue-600 dark:text-blue-400"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-num" dir="ltr">
                            {formatDateTimeDisplay(tx.occurredAt, lang)}
                          </span>
                          {tx.note && (
                            <>
                              <span>·</span>
                              <span>{tx.note}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <AmountText
                          amountMinor={tx.amountMinor}
                          currency={tx.currency}
                          language={lang}
                          tone={isRed ? 'onMe' : 'forMe'}
                          size="sm"
                        />
                        <button
                          type="button"
                          onClick={() => setSelectedVoucher(tx)}
                          title={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                          aria-label={isAr ? 'مشاركة السند كصورة' : 'Share voucher as image'}
                          className="p-1.5 text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg cursor-pointer"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openTransactionModal({ editTransactionId: tx.id })}
                          aria-label={s.common.edit}
                          title={s.common.edit}
                          className="p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            ledgerRepo.softDeleteTransaction(tx.id);
                            showToast(isAr ? 'تم حذف الحركة منطقياً' : 'Transaction deleted', 'info');
                          }}
                          aria-label={s.common.delete}
                          title={s.common.delete}
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </AppCard>
        </div>

        {/* Right Column: Payment Promises + Attachments */}
        <div className="lg:col-span-4 space-y-5">
          {/* Payment Promises */}
          <AppCard padding="none">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'وعود السداد' : 'Payment Promises'}
              </h2>
              <AppButton
                size="sm"
                variant="ghost"
                icon={<CalendarPlus className="w-4 h-4" />}
                onClick={() => setPromiseModalOpen(true)}
              >
                {isAr ? 'إضافة وعد' : 'Add'}
              </AppButton>
            </div>

            {accountPromises.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'لا توجد وعود سداد لهذا الحساب.' : 'No payment promises for this account.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {accountPromises.map((prm) => {
                  const eff = resolveEffectivePromiseStatus(prm, today);
                  const isClosed = eff === PromiseStatus.PAID || eff === PromiseStatus.CANCELLED;
                  return (
                    <div key={prm.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <AmountText
                          amountMinor={prm.amountMinor}
                          currency={prm.currency}
                          language={lang}
                          tone="neutral"
                          size="sm"
                        />
                        <StatusChip status={eff} language={lang} />
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-num">
                        {isAr ? 'الاستحقاق:' : 'Due:'} {formatDateDisplay(prm.dueDate, lang)}
                      </div>
                      {prm.note && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{prm.note}</p>
                      )}
                      {!isClosed && (
                        <div className="flex items-center gap-2 pt-1">
                          <AppButton
                            size="sm"
                            variant="success"
                            icon={<Check className="w-3.5 h-3.5" />}
                            onClick={() =>
                              openTransactionModal({
                                accountId: account.id,
                                type: TransactionType.PAYMENT,
                                direction: TransactionDirection.IN,
                                amountMinor: prm.amountMinor,
                                settlePromiseId: prm.id,
                              })
                            }
                          >
                            {isAr ? 'تسجيل سداد' : 'Collect'}
                          </AppButton>
                          <AppButton
                            size="sm"
                            variant="ghost"
                            icon={<XCircle className="w-3.5 h-3.5" />}
                            onClick={() => {
                              collectionRepo.updatePromiseStatus(prm.id, PromiseStatus.CANCELLED);
                              showToast(isAr ? 'تم إلغاء الوعد' : 'Promise cancelled', 'info');
                            }}
                          >
                            {s.common.cancel}
                          </AppButton>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </AppCard>

          {/* Attachments */}
          <AppCard padding="none">
            <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? `المرفقات (${accountAttachments.length})` : `Attachments (${accountAttachments.length})`}
              </h2>
            </div>

            {accountAttachments.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'لا توجد صور أو ملفات PDF مرفقة.' : 'No images or PDF files attached.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {accountAttachments.map((att) => (
                  <div key={att.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Paperclip className="w-4 h-4 text-blue-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {att.fileName}
                        </div>
                        <div className="text-[11px] text-slate-400 font-num">
                          {formatFileSize(att.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    <a
                      href={att.dataUrl}
                      download={att.fileName}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline shrink-0"
                    >
                      {isAr ? 'تنزيل' : 'Download'}
                    </a>
                  </div>
                ))}
              </div>
            )}
          </AppCard>
        </div>
      </div>

      {/* Add Payment Promise Modal */}
      <AppModal
        open={promiseModalOpen}
        onClose={() => setPromiseModalOpen(false)}
        title={isAr ? 'إضافة وعد سداد' : 'Add Payment Promise'}
        subtitle={account.name}
      >
        <form onSubmit={handleCreatePromise} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {isAr ? `المبلغ (${account.currency})` : `Amount (${account.currency})`}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={promiseAmount}
              onChange={(e) => {
                setPromiseAmount(e.target.value);
                setPromiseError('');
              }}
              placeholder="0.00"
              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {isAr ? 'تاريخ الاستحقاق' : 'Due Date'}
            </label>
            <input
              type="date"
              value={promiseDueDate}
              onChange={(e) => setPromiseDueDate(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {s.common.notes}
            </label>
            <input
              type="text"
              value={promiseNote}
              onChange={(e) => setPromiseNote(e.target.value)}
              placeholder={isAr ? 'مثال: تحويل بنكي مساء الخميس' : 'e.g. Bank transfer on Thursday'}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>
          {promiseError && <p className="text-xs text-red-600 dark:text-red-400">{promiseError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="outline" onClick={() => setPromiseModalOpen(false)}>
              {s.common.cancel}
            </AppButton>
            <AppButton type="submit">{s.common.save}</AppButton>
          </div>
        </form>
      </AppModal>

      {/* Confirm Delete Modal (only for accounts with zero transactions) */}
      <AppModal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={isAr ? 'تأكيد حذف الحساب' : 'Confirm Account Deletion'}
        subtitle={account.name}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isAr
              ? 'هذا الحساب لا يحتوي على أي حركات مالية ويمكن حذفه نهائياً. هل أنت متأكد من المتابعة؟'
              : 'This account has no recorded transactions and can be permanently deleted. Are you sure you want to continue?'}
          </p>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <AppButton variant="outline" onClick={() => setDeleteModalOpen(false)}>
              {s.common.cancel}
            </AppButton>
            <AppButton
              variant="danger"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => {
                try {
                  useCases.deleteAccount(account.id);
                  setDeleteModalOpen(false);
                  closeAccountDetails();
                  showToast(isAr ? 'تم حذف الحساب بنجاح' : 'Account deleted', 'info');
                } catch (err) {
                  setDeleteModalOpen(false);
                  showToast(
                    err instanceof Error
                      ? err.message
                      : isAr
                      ? 'لا يمكن حذف هذا الحساب.'
                      : 'Cannot delete account.',
                    'error'
                  );
                }
              }}
            >
              {isAr ? 'تأكيد الحذف' : 'Confirm Delete'}
            </AppButton>
          </div>
        </div>
      </AppModal>

      {/* PDF Statement Modal */}
      <AccountStatementModal
        open={statementOpen}
        onClose={() => setStatementOpen(false)}
        account={account}
        transactions={snapshot.ledger_transactions}
        businessName={snapshot.app_settings.businessName}
        language={lang}
        initialFromDate={fromDate}
        initialToDate={toDate}
      />

      {/* Transaction Voucher Image Share Modal */}
      <TransactionVoucherModal
        transaction={selectedVoucher}
        account={account}
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
