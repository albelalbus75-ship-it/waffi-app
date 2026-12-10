import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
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
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AccountType,
  Language,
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
  const secondaryCurrencies = Object.entries(balancesByCurrency).filter(
    ([curr, bal]) => curr !== account.currency && bal !== 0
  );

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
    <div className="space-y-5">
      {/* Top Back & Edit Row */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={closeAccountDetails}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer min-h-[40px]"
        >
          {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
          <span>{s.nav.accounts}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            size="sm"
            variant="outline"
            icon={<Edit3 className="w-4 h-4" />}
            onClick={() => openAccountModal(account.id)}
          >
            {s.common.edit}
          </AppButton>
          <AppButton
            size="sm"
            variant="ghost"
            icon={account.archived ? <RotateCcw className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
            onClick={() => {
              accountRepo.setArchived(account.id, !account.archived);
              showToast(
                account.archived
                  ? isAr
                    ? 'تم إعادة تفعيل الحساب'
                    : 'Account re-enabled'
                  : isAr
                  ? 'تم توقيف / تعطيل الحساب مع الاحتفاظ بسجل حركاته'
                  : 'Account disabled while preserving ledger history',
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
                  isAr
                    ? 'لا يمكن حذف حساب عليه حركات مالية؛ يمكنك توقيف أو تعطيل الحساب فقط.'
                    : 'Accounts with transactions cannot be deleted; disable the account instead.',
                  'error'
                )
              }
              title={
                isAr
                  ? 'لا يمكن حذف حساب عليه حركات — استخدم توقيف / تعطيل'
                  : 'Cannot delete an account with movements — use Disable'
              }
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-not-allowed"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isAr ? 'محمي من الحذف' : 'Delete Protected'}
              </span>
            </button>
          ) : (
            <AppButton
              size="sm"
              variant="danger"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => setDeleteModalOpen(true)}
            >
              {s.common.delete}
            </AppButton>
          )}
        </div>
      </div>

      {/* Account Hero Balance Card */}
      <AppCard className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                {account.name}
              </h1>
              {account.archived && <StatusChip status="ARCHIVED" language={lang} />}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2">
              <span>{s.accountTypes[account.type]}</span>
              <span>·</span>
              <span className="font-num font-semibold">{account.currency}</span>
              {account.phone && (
                <>
                  <span>·</span>
                  <span dir="ltr" className="font-num">
                    {account.phone}
                  </span>
                </>
              )}
            </div>
            {account.notes && (
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-2">{account.notes}</p>
            )}
          </div>

          <div className="sm:text-end shrink-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              {isAr ? 'الرصيد الحالي' : 'Current Balance'}
            </div>
            <AmountText
              amountMinor={primaryBalance}
              currency={account.currency}
              language={lang}
              size="xl"
              showDirectionLabel
            />
            {secondaryCurrencies.length > 0 && (
              <div className="mt-2 space-y-1">
                {secondaryCurrencies.map(([curr, bal]) => (
                  <div key={curr} className="text-xs">
                    <AmountText
                      amountMinor={bal ?? 0}
                      currency={curr as typeof account.currency}
                      language={lang}
                      size="sm"
                      showDirectionLabel
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Disabled Account Banner */}
        {account.archived && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                {isAr
                  ? 'هذا الحساب موقوف / معطّل حالياً مع الاحتفاظ بكامل سجل حركاته وكشف حسابه. أعد تفعيله لتسجيل حركات جديدة.'
                  : 'This account is currently disabled while preserving all ledger history. Re-enable it to record new entries.'}
              </span>
            </div>
            <AppButton
              size="sm"
              variant="outline"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                accountRepo.setArchived(account.id, false);
                showToast(isAr ? 'تم إعادة تفعيل الحساب' : 'Account re-enabled', 'success');
              }}
            >
              {s.common.unarchive}
            </AppButton>
          </div>
        )}

        {/* Action Buttons Bar: Debt, Payment, Call, WhatsApp, PDF Statement */}
        <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <AppButton
            variant="primary"
            disabled={account.archived}
            icon={<PlusCircle className="w-4 h-4" />}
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
          >
            {isAr ? 'تسجيل دين' : 'Record Debt'}
          </AppButton>

          <AppButton
            variant="success"
            disabled={account.archived}
            icon={<Receipt className="w-4 h-4" />}
            onClick={() =>
              openTransactionModal({
                accountId: account.id,
                type: TransactionType.PAYMENT,
                direction:
                  primaryBalance >= 0 ? TransactionDirection.IN : TransactionDirection.OUT,
              })
            }
          >
            {isAr ? 'تسجيل سداد' : 'Record Payment'}
          </AppButton>

          <AppButton
            variant="outline"
            icon={<FileText className="w-4 h-4" />}
            onClick={() => setStatementOpen(true)}
          >
            {isAr ? 'كشف الحساب PDF' : 'PDF Statement'}
          </AppButton>

          {account.phone && (
            <>
              <a
                href={`tel:${sanitizePhoneForLink(account.phone)}`}
                onClick={() => accountRepo.markFollowedUp(account.id)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4" />
                <span>{isAr ? 'اتصال' : 'Call'}</span>
              </a>

              <a
                href={buildWhatsAppUrl(account.phone, whatsappMessage)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => accountRepo.markFollowedUp(account.id)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
              </a>
            </>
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

              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label={isAr ? 'من تاريخ' : 'From date'}
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="min-h-[36px] px-2.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                />
                <span className="text-xs text-slate-400">←</span>
                <input
                  type="date"
                  aria-label={isAr ? 'إلى تاريخ' : 'To date'}
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="min-h-[36px] px-2.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                />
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
                      className="px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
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
                          <span className="font-num">#{tx.sequenceNumber}</span>
                          <span>·</span>
                          <span className="font-num">{formatDateTimeDisplay(tx.occurredAt, lang)}</span>
                          {tx.note && (
                            <>
                              <span>·</span>
                              <span>{tx.note}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <AmountText
                          amountMinor={tx.amountMinor}
                          currency={tx.currency}
                          language={lang}
                          tone={isRed ? 'onMe' : 'forMe'}
                          size="sm"
                        />
                        <button
                          type="button"
                          onClick={() => openTransactionModal({ editTransactionId: tx.id })}
                          aria-label={s.common.edit}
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
    </div>
  );
};
