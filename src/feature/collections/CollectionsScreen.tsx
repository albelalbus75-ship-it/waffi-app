import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  MessageCircle,
  Phone,
  Receipt,
  XCircle,
} from 'lucide-react';
import {
  Language,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  buildWhatsAppUrl,
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
  parseAmountToMinorUnits,
  sanitizePhoneForLink,
} from '../../core/formatting/formatters';
import {
  buildCollectionPriorityQueue,
  resolveEffectivePromiseStatus,
} from '../../domain/calculator/ledgerCalculator';
import { generateId } from '../../data/local/database';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  FilterChipRow,
  StatusChip,
} from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

type CollectionViewFilter = 'PRIORITY' | 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING' | 'ALL_PROMISES';

export const CollectionsScreen: React.FC = () => {
  const {
    snapshot,
    accountRepo,
    collectionRepo,
    openAccountDetails,
    openTransactionModal,
    showToast,
  } = useLedger();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const today = getTodayIsoDate();

  const [viewFilter, setViewFilter] = useState<CollectionViewFilter>('PRIORITY');
  const [promiseModalAccountId, setPromiseModalAccountId] = useState<string | null>(null);
  const [promiseAmount, setPromiseAmount] = useState('');
  const [promiseDueDate, setPromiseDueDate] = useState(today);
  const [promiseNote, setPromiseNote] = useState('');
  const [promiseError, setPromiseError] = useState('');

  const accountMap = useMemo(
    () => new Map(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  // Domain-calculated collection queue (never sorted inside JSX!)
  const priorityQueue = useMemo(
    () =>
      buildCollectionPriorityQueue(
        snapshot.accounts,
        snapshot.ledger_transactions,
        snapshot.payment_promises,
        today
      ),
    [snapshot.accounts, snapshot.ledger_transactions, snapshot.payment_promises, today]
  );

  const overdueItems = useMemo(
    () => priorityQueue.filter((item) => item.status === PromiseStatus.OVERDUE),
    [priorityQueue]
  );

  const dueTodayItems = useMemo(
    () => priorityQueue.filter((item) => item.status === PromiseStatus.DUE_TODAY),
    [priorityQueue]
  );

  const upcomingItems = useMemo(
    () => priorityQueue.filter((item) => item.status === PromiseStatus.PROMISED),
    [priorityQueue]
  );

  const allPromisesList = useMemo(() => {
    return [...snapshot.payment_promises]
      .map((p) => ({
        promise: p,
        effectiveStatus: resolveEffectivePromiseStatus(p, today),
        account: accountMap.get(p.accountId),
      }))
      .sort((a, b) => a.promise.dueDate.localeCompare(b.promise.dueDate));
  }, [snapshot.payment_promises, today, accountMap]);

  const activeQueue =
    viewFilter === 'OVERDUE'
      ? overdueItems
      : viewFilter === 'DUE_TODAY'
      ? dueTodayItems
      : viewFilter === 'UPCOMING'
      ? upcomingItems
      : priorityQueue;

  const openPromiseDialog = (accId?: string) => {
    const firstActiveAcc = snapshot.accounts.find((a) => !a.archived);
    setPromiseModalAccountId(accId ?? firstActiveAcc?.id ?? '');
    setPromiseAmount('');
    setPromiseDueDate(today);
    setPromiseNote('');
    setPromiseError('');
  };

  const handleSavePromise = (e: React.FormEvent) => {
    e.preventDefault();
    setPromiseError('');
    if (!promiseModalAccountId) {
      setPromiseError(isAr ? 'اختر الحساب أولاً.' : 'Select an account first.');
      return;
    }
    const acc = accountMap.get(promiseModalAccountId);
    if (!acc) return;

    const amountMinor = parseAmountToMinorUnits(promiseAmount, true);
    if (!amountMinor) {
      setPromiseError(isAr ? 'أدخل مبلغاً أكبر من صفر.' : 'Enter an amount greater than zero.');
      return;
    }

    const now = new Date().toISOString();
    collectionRepo.upsertPromise({
      id: generateId('prm'),
      accountId: acc.id,
      amountMinor,
      currency: acc.currency,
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

    setPromiseModalAccountId(null);
    showToast(isAr ? 'تمت إضافة وعد السداد بنجاح' : 'Payment promise saved', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {isAr ? 'مركز التحصيل' : 'Collection Center'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'مرتبة تلقائياً حسب التأخير وقيمة المبلغ وتاريخ آخر متابعة'
              : 'Prioritized automatically by overdue days, amount, and last follow-up'}
          </p>
        </div>

        <AppButton
          icon={<CalendarPlus className="w-4 h-4" />}
          onClick={() => openPromiseDialog()}
          disabled={snapshot.accounts.filter((a) => !a.archived).length === 0}
        >
          {isAr ? 'إضافة وعد سداد' : 'Add Payment Promise'}
        </AppButton>
      </div>

      {/* 3 Quick KPI Summary Strip */}
      <div className="grid grid-cols-3 gap-3">
        <AppCard padding="sm" onClick={() => setViewFilter('OVERDUE')}>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'متأخرة' : 'Overdue'}
          </div>
          <div className="text-2xl font-bold font-num text-red-600 dark:text-red-400 mt-1">
            {overdueItems.length}
          </div>
        </AppCard>
        <AppCard padding="sm" onClick={() => setViewFilter('DUE_TODAY')}>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'مستحقة اليوم' : 'Due Today'}
          </div>
          <div className="text-2xl font-bold font-num text-amber-700 dark:text-amber-400 mt-1">
            {dueTodayItems.length}
          </div>
        </AppCard>
        <AppCard padding="sm" onClick={() => setViewFilter('UPCOMING')}>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'وعود قادمة' : 'Upcoming'}
          </div>
          <div className="text-2xl font-bold font-num text-blue-700 dark:text-blue-400 mt-1">
            {upcomingItems.length}
          </div>
        </AppCard>
      </div>

      {/* Filter Tabs */}
      <FilterChipRow
        selected={viewFilter}
        onSelect={setViewFilter}
        options={[
          {
            value: 'PRIORITY',
            label: isAr ? 'المبالغ ذات الأولوية' : 'Priority Queue',
            count: priorityQueue.length,
          },
          {
            value: 'OVERDUE',
            label: isAr ? 'الحسابات المتأخرة' : 'Overdue',
            count: overdueItems.length,
          },
          {
            value: 'DUE_TODAY',
            label: isAr ? 'مستحقة اليوم' : 'Due Today',
            count: dueTodayItems.length,
          },
          {
            value: 'UPCOMING',
            label: isAr ? 'الوعود القادمة' : 'Upcoming',
            count: upcomingItems.length,
          },
          {
            value: 'ALL_PROMISES',
            label: isAr ? 'سجل كل الوعود' : 'All Promises',
            count: allPromisesList.length,
          },
        ]}
      />

      {/* All Promises History Mode */}
      {viewFilter === 'ALL_PROMISES' ? (
        allPromisesList.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-6 h-6" />}
            title={isAr ? 'لا توجد وعود سداد مسجلة' : 'No payment promises yet'}
            description={
              isAr
                ? 'أضف وعود سداد للعملاء لتظهر حالتها تلقائياً (مستحق اليوم، متأخر، تم السداد، ملغي).'
                : 'Add payment promises to track DUE_TODAY, OVERDUE, PROMISED, PAID, and CANCELLED states.'
            }
          />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {allPromisesList.map(({ promise, effectiveStatus, account }) => {
              const isClosed =
                effectiveStatus === PromiseStatus.PAID ||
                effectiveStatus === PromiseStatus.CANCELLED;
              return (
                <div
                  key={promise.id}
                  className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => account && openAccountDetails(account.id)}
                        className="text-sm font-bold text-slate-900 dark:text-slate-100 hover:text-blue-700 cursor-pointer"
                      >
                        {account?.name ?? (isAr ? 'حساب محذوف' : 'Deleted Account')}
                      </button>
                      <StatusChip status={effectiveStatus} language={lang} />
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                      <span>
                        {isAr ? 'تاريخ الاستحقاق:' : 'Due:'}{' '}
                        <span className="font-num">{formatDateDisplay(promise.dueDate, lang)}</span>
                      </span>
                      {promise.note && (
                        <>
                          <span>·</span>
                          <span>{promise.note}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <AmountText
                      amountMinor={promise.amountMinor}
                      currency={promise.currency}
                      language={lang}
                      tone="neutral"
                      size="md"
                    />
                    {!isClosed && account && (
                      <div className="flex items-center gap-1.5">
                        <AppButton
                          size="sm"
                          variant="success"
                          onClick={() =>
                            openTransactionModal({
                              accountId: account.id,
                              type: TransactionType.PAYMENT,
                              direction: TransactionDirection.IN,
                              amountMinor: promise.amountMinor,
                              settlePromiseId: promise.id,
                            })
                          }
                        >
                          {isAr ? 'سداد' : 'Collect'}
                        </AppButton>
                        <button
                          type="button"
                          aria-label={s.common.cancel}
                          onClick={() => {
                            collectionRepo.updatePromiseStatus(promise.id, PromiseStatus.CANCELLED);
                            showToast(isAr ? 'تم إلغاء الوعد' : 'Promise cancelled', 'info');
                          }}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeQueue.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="w-6 h-6" />}
          title={isAr ? 'لا توجد حسابات مطلوبة للتحصيل في هذا القسم' : 'All clear in this view'}
          description={
            isAr
              ? 'جميع الحسابات في هذا التصنيف مسددة أو لا توجد وعود سداد متأخرة حالياً.'
              : 'There are no overdue or pending receivables matching this filter.'
          }
        />
      ) : (
        <div className="space-y-3">
          {activeQueue.map((item) => {
            const { account, balanceMinor, status, overdueDays, nextDueDate, nearestPromise, lastFollowUpAt } =
              item;
            const waText = isAr
              ? `السلام عليكم ${account.name}، نذكّركم بلطف بالمبلغ المستحق (${formatMinorAmount(
                  Math.max(balanceMinor, nearestPromise?.amountMinor ?? 0),
                  account.currency,
                  lang
                )}). شاكرين تعاونكم.`
              : `Hello ${account.name}, a friendly reminder regarding your due balance of ${formatMinorAmount(
                  Math.max(balanceMinor, nearestPromise?.amountMinor ?? 0),
                  account.currency,
                  lang
                )}.`;

            return (
              <AppCard key={account.id} className="space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAccountDetails(account.id)}
                        className="text-base font-bold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
                      >
                        {account.name}
                      </button>
                      <StatusChip status={status} language={lang} />
                      {overdueDays > 0 && (
                        <span className="text-xs font-semibold text-red-600 dark:text-red-400 font-num">
                          {isAr ? `متأخر ${overdueDays} يوم` : `${overdueDays}d overdue`}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                      {nextDueDate && (
                        <span>
                          {isAr ? 'موعد الوعد:' : 'Due:'}{' '}
                          <span className="font-num">{formatDateDisplay(nextDueDate, lang)}</span>
                        </span>
                      )}
                      {nextDueDate && <span>·</span>}
                      <span>
                        {isAr ? 'آخر متابعة:' : 'Last follow-up:'}{' '}
                        <span className="font-num">
                          {lastFollowUpAt
                            ? formatDateDisplay(lastFollowUpAt, lang)
                            : isAr
                            ? 'لم تتم بعد'
                            : 'Never'}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="sm:text-end shrink-0">
                    <AmountText
                      amountMinor={balanceMinor}
                      currency={account.currency}
                      language={lang}
                      tone="forMe"
                      size="lg"
                      showDirectionLabel
                    />
                  </div>
                </div>

                {/* Action Row: Pay, Call, WhatsApp (click only), Add Promise */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <AppButton
                    size="sm"
                    variant="success"
                    icon={<Receipt className="w-4 h-4" />}
                    onClick={() =>
                      openTransactionModal({
                        accountId: account.id,
                        type: TransactionType.PAYMENT,
                        direction: TransactionDirection.IN,
                        amountMinor: nearestPromise?.amountMinor ?? (balanceMinor > 0 ? balanceMinor : undefined),
                        settlePromiseId: nearestPromise?.id,
                      })
                    }
                  >
                    {isAr ? 'تسجيل دفعة' : 'Record Payment'}
                  </AppButton>

                  <AppButton
                    size="sm"
                    variant="outline"
                    icon={<CalendarPlus className="w-4 h-4" />}
                    onClick={() => openPromiseDialog(account.id)}
                  >
                    {isAr ? 'إضافة وعد سداد' : 'Add Promise'}
                  </AppButton>

                  {account.phone && (
                    <>
                      <a
                        href={`tel:${sanitizePhoneForLink(account.phone)}`}
                        onClick={() => accountRepo.markFollowedUp(account.id)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{isAr ? 'اتصال' : 'Call'}</span>
                      </a>

                      <a
                        href={buildWhatsAppUrl(account.phone, waText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => accountRepo.markFollowedUp(account.id)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                      </a>
                    </>
                  )}
                </div>
              </AppCard>
            );
          })}
        </div>
      )}

      {/* Add Payment Promise Modal */}
      <AppModal
        open={promiseModalAccountId !== null}
        onClose={() => setPromiseModalAccountId(null)}
        title={isAr ? 'إضافة وعد سداد جديد' : 'Add Payment Promise'}
      >
        <form onSubmit={handleSavePromise} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {isAr ? 'الحساب' : 'Account'}
            </label>
            <select
              value={promiseModalAccountId ?? ''}
              onChange={(e) => setPromiseModalAccountId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            >
              {snapshot.accounts
                .filter((a) => !a.archived)
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {s.common.amount}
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
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {s.common.notes}
            </label>
            <input
              type="text"
              value={promiseNote}
              onChange={(e) => setPromiseNote(e.target.value)}
              placeholder={isAr ? 'تفاصيل الاتفاق...' : 'Agreement note...'}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          {promiseError && <p className="text-xs text-red-600 dark:text-red-400">{promiseError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="outline" onClick={() => setPromiseModalAccountId(null)}>
              {s.common.cancel}
            </AppButton>
            <AppButton type="submit">{s.common.save}</AppButton>
          </div>
        </form>
      </AppModal>
    </div>
  );
};
