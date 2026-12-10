import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  Receipt,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import {
  Currency,
  Language,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { formatMinorAmountWithFullCurrency } from '../../core/formatting/arabicWords';
import {
  buildAccountComputedSummaries,
  calculateCurrencySummaries,
  calculateLocalActivityAnalytics,
  calculateMonthlyDebtPerformanceAnalytics,
  getActiveTransactions,
  resolveDebtTransactionStatusBadge,
  resolveEffectivePromiseStatus,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  EmptyState,
  FilterChipRow,
  StatusChip,
  WaffiLogoMark,
} from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import { LedgerTransactionEntity } from '../../domain/model/types';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';

export const HomeScreen: React.FC = () => {
  const {
    snapshot,
    openAccountModal,
    openTransactionModal,
    openAccountDetails,
    setActiveTab,
  } = useLedger();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);
  const today = getTodayIsoDate();
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);

  // Strictly per-currency summaries — never mixing currencies into one figure
  const currencySummaries = useMemo(
    () =>
      calculateCurrencySummaries(
        snapshot.accounts,
        snapshot.ledger_transactions,
        snapshot.app_settings.defaultCurrency
      ),
    [snapshot.accounts, snapshot.ledger_transactions, snapshot.app_settings.defaultCurrency]
  );

  // Hide currency card from Home screen if its balance is zero
  const visibleCurrencySummaries = useMemo(
    () =>
      currencySummaries.filter(
        (c) =>
          c.totalForMeMinor !== 0 ||
          c.totalOnMeMinor !== 0 ||
          c.netPositionMinor !== 0
      ),
    [currencySummaries]
  );

  const accountSummaries = useMemo(
    () =>
      buildAccountComputedSummaries(
        snapshot.accounts,
        snapshot.ledger_transactions,
        snapshot.payment_promises,
        today
      ),
    [snapshot.accounts, snapshot.ledger_transactions, snapshot.payment_promises, today]
  );

  const accountMap = useMemo(
    () => new Map(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const followUpAccounts = useMemo(
    () => accountSummaries.filter((a) => a.needsFollowUp),
    [accountSummaries]
  );

  const dueTodayPromises = useMemo(() => {
    return snapshot.payment_promises
      .filter((p) => {
        const eff = resolveEffectivePromiseStatus(p, today);
        return eff === PromiseStatus.DUE_TODAY || eff === PromiseStatus.OVERDUE;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [snapshot.payment_promises, today]);

  const recentTransactions = useMemo(() => {
    return getActiveTransactions(snapshot.ledger_transactions)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, 6);
  }, [snapshot.ledger_transactions]);

  const availableCurrencies = useMemo(() => {
    const set = new Set<Currency>(currencySummaries.map((c) => c.currency));
    for (const tx of getActiveTransactions(snapshot.ledger_transactions)) {
      set.add(tx.currency);
    }
    return Array.from(set);
  }, [currencySummaries, snapshot.ledger_transactions]);

  const [analyticsCurrency, setAnalyticsCurrency] = useState<Currency>(
    snapshot.app_settings.defaultCurrency
  );
  const effectiveAnalyticsCurrency = availableCurrencies.includes(analyticsCurrency)
    ? analyticsCurrency
    : availableCurrencies[0] ?? snapshot.app_settings.defaultCurrency;

  const analytics = useMemo(
    () =>
      calculateLocalActivityAnalytics(
        snapshot.ledger_transactions,
        effectiveAnalyticsCurrency,
        7,
        today
      ),
    [snapshot.ledger_transactions, effectiveAnalyticsCurrency, today]
  );

  const monthlyPerformance = useMemo(
    () =>
      calculateMonthlyDebtPerformanceAnalytics({
        accounts: snapshot.accounts,
        transactions: snapshot.ledger_transactions,
        promises: snapshot.payment_promises,
        currency: effectiveAnalyticsCurrency,
        referenceDateYmd: today,
      }),
    [
      snapshot.accounts,
      snapshot.ledger_transactions,
      snapshot.payment_promises,
      effectiveAnalyticsCurrency,
      today,
    ]
  );

  const maxBucketMinor = useMemo(() => {
    let maxVal = 1;
    for (const b of analytics.buckets) {
      maxVal = Math.max(maxVal, b.inflowMinor, b.outflowMinor, b.debtMinor);
    }
    return maxVal;
  }, [analytics.buckets]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (isAr) {
      if (hour < 12) return 'صباح الخير';
      if (hour < 18) return 'طاب يومك';
      return 'مساء الخير';
    }
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  };

  const hasAnyData =
    snapshot.accounts.length > 0 || getActiveTransactions(snapshot.ledger_transactions).length > 0;

  return (
    <div className="space-y-6">
      {/* Greeting Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <WaffiLogoMark size={44} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#0B3D2E] dark:text-white">
                وَفّي - Waffi
              </h1>
              <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-[#0B3D2E]/10 dark:bg-[#C9A227]/20 text-[#0B3D2E] dark:text-[#C9A227] border border-[#C9A227]/50">
                وفّي .. دينك واضح
              </span>
            </div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {getGreeting()}
              {snapshot.app_settings.businessName
                ? ` · ${snapshot.app_settings.businessName}`
                : isAr
                ? ' · ملخص الوضع المالي'
                : ' · Financial Overview'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 w-full sm:w-auto sm:flex sm:flex-nowrap sm:items-center shrink-0">
          <AppButton
            size="sm"
            variant="primary"
            icon={<Receipt className="w-3.5 h-3.5" />}
            title={isAr ? 'تسجيل دفعة سريعة' : 'Quick Payment'}
            className="w-full sm:w-auto sm:min-w-[88px]"
            onClick={() =>
              openTransactionModal({
                type: TransactionType.PAYMENT,
                direction: TransactionDirection.IN,
              })
            }
          >
            {isAr ? 'دفعة' : 'Pay'}
          </AppButton>
          <AppButton
            size="sm"
            variant="outline"
            icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
            title={isAr ? 'معاينة كشف الحساب' : 'Account Statement Preview'}
            className="w-full sm:w-auto sm:min-w-[88px]"
            onClick={() => setActiveTab('account_statement')}
          >
            {isAr ? 'معاينة' : 'Preview'}
          </AppButton>
          <AppButton
            size="sm"
            variant="outline"
            icon={<UserPlus className="w-3.5 h-3.5" />}
            title={isAr ? 'إضافة حساب جديد' : 'New Account'}
            className="w-full sm:w-auto sm:min-w-[88px]"
            onClick={() => openAccountModal()}
          >
            {isAr ? 'جديد' : 'New'}
          </AppButton>
        </div>
      </div>

      {/* Empty State Banner for fresh local ledger */}
      {!hasAnyData && (
        <EmptyState
          icon={<Sparkles className="w-6 h-6" />}
          title={isAr ? 'دفترك جاهز للبدء' : 'Your local ledger is ready'}
          description={
            isAr
              ? 'ابدأ بإضافة أول عميل أو مورد لتسجيل الديون والدفعات ومتابعة التحصيل وكشوفات الحساب.'
              : 'Start by adding your first customer or supplier to track debts, payments, collections, and PDF statements.'
          }
          action={
            <AppButton icon={<UserPlus className="w-4 h-4" />} onClick={() => openAccountModal()}>
              {isAr ? 'إضافة أول حساب' : 'Add First Account'}
            </AppButton>
          }
        />
      )}

      {/* Per-Currency Financial Position Cards (NEVER mixing different currencies! Zero-balance currency cards are hidden) */}
      {visibleCurrencySummaries.length > 0 && (
        <div className="space-y-4">
          {visibleCurrencySummaries.map((summary) => {
            const currCfg = CURRENCY_CONFIGS[summary.currency];
            return (
              <section key={summary.currency} aria-label={currCfg.nameAr} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isAr
                      ? `الرصيد بعملة ${currCfg.nameAr} (${summary.currency})`
                      : `${currCfg.nameEn} (${summary.currency}) Summary`}
                  </h2>
                  <span className="text-xs text-slate-400 dark:text-slate-500 font-num">
                    {isAr
                      ? `${summary.receivableAccountsCount} لك · ${summary.payableAccountsCount} عليك`
                      : `${summary.receivableAccountsCount} receivable · ${summary.payableAccountsCount} payable`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {/* Total For Me (Green) */}
                  <AppCard>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {isAr ? 'إجمالي المبالغ لك' : 'Total Owed to You'}
                      </span>
                      <ArrowDownLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    </div>
                    <AmountText
                      amountMinor={summary.totalForMeMinor}
                      currency={summary.currency}
                      language={lang}
                      tone="forMe"
                      size="xl"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                      {isAr
                        ? `مستحقة على ${summary.receivableAccountsCount} حساب`
                        : `Across ${summary.receivableAccountsCount} account(s)`}
                    </p>
                  </AppCard>

                  {/* Total On Me (Red) */}
                  <AppCard>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {isAr ? 'إجمالي المبالغ عليك' : 'Total You Owe'}
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-red-400" />
                    </div>
                    <AmountText
                      amountMinor={summary.totalOnMeMinor}
                      currency={summary.currency}
                      language={lang}
                      tone="onMe"
                      size="xl"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                      {isAr
                        ? `مستحقة لـ ${summary.payableAccountsCount} حساب`
                        : `Across ${summary.payableAccountsCount} account(s)`}
                    </p>
                  </AppCard>

                  {/* Net Financial Position */}
                  <AppCard>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {isAr ? 'صافي الوضع المالي' : 'Net Financial Position'}
                      </span>
                      <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    </div>
                    <AmountText
                      amountMinor={summary.netPositionMinor}
                      currency={summary.currency}
                      language={lang}
                      tone="auto"
                      size="xl"
                      showDirectionLabel
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                      {isAr ? 'الفرق بين المبالغ لك وعليك' : 'Receivables minus payables'}
                    </p>
                  </AppCard>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Monthly Debt vs Collection Graphical Dashboard (لوحة الأداء المالي للشهر الحالي) */}
      <AppCard className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {isAr
                    ? `لوحة الأداء المالي للشهر الحالي (${monthlyPerformance.monthLabelAr})`
                    : `Current Month Debt & Collection Dashboard (${monthlyPerformance.monthLabelEn})`}
                </h2>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                  {isAr
                    ? CURRENCY_CONFIGS[effectiveAnalyticsCurrency].nameAr
                    : CURRENCY_CONFIGS[effectiveAnalyticsCurrency].nameEn}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'ملخص بياني يقارن الديون المستحقة والديون المحصلة خلال الشهر الحالي لكل عملة بشكل مستقل'
                  : 'Graphical comparison of due debts and collected debts during the current month per currency'}
              </p>
            </div>
          </div>

          <FilterChipRow
            options={ALL_CURRENCIES.map((c) => ({
              value: c,
              label: isAr ? `${CURRENCY_CONFIGS[c].nameAr} (${c})` : `${CURRENCY_CONFIGS[c].nameEn} (${c})`,
            }))}
            selected={effectiveAnalyticsCurrency}
            onSelect={(c) => setAnalyticsCurrency(c)}
          />
        </div>

        {/* Monthly KPI Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50">
            <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              {isAr ? 'إجمالي الديون المستحقة حالياً' : 'Total Due Receivables'}
            </div>
            <div className="text-lg font-bold font-num text-amber-800 dark:text-amber-300 mt-1">
              {formatMinorAmountWithFullCurrency(
                monthlyPerformance.totalDueDebtsMinor,
                effectiveAnalyticsCurrency,
                lang
              )}
            </div>
            <div className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-0.5">
              {isAr
                ? `منها ديون مسجلة هذا الشهر: ${formatMinorAmountWithFullCurrency(
                    monthlyPerformance.newDebtsThisMonthMinor,
                    effectiveAnalyticsCurrency,
                    lang
                  )}`
                : `New this month: ${formatMinorAmountWithFullCurrency(
                    monthlyPerformance.newDebtsThisMonthMinor,
                    effectiveAnalyticsCurrency,
                    lang
                  )}`}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50">
            <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
              {isAr ? 'الديون المحصلة خلال الشهر الحالي' : 'Debts Collected This Month'}
            </div>
            <div className="text-lg font-bold font-num text-emerald-700 dark:text-emerald-400 mt-1">
              {formatMinorAmountWithFullCurrency(
                monthlyPerformance.collectedThisMonthMinor,
                effectiveAnalyticsCurrency,
                lang
              )}
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
              {isAr
                ? 'إجمالي دفعات السداد المستلمة في الشهر الحالي'
                : 'Total debt payments received in the current month'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-900 dark:text-blue-300">
                {isAr ? 'معدل التحصيل الشهري' : 'Monthly Collection Rate'}
              </span>
              <span className="text-xs font-bold font-num text-blue-700 dark:text-blue-400">
                {monthlyPerformance.collectionRatePercent}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-blue-100 dark:bg-blue-950 rounded-full overflow-hidden mt-2.5">
              <div
                style={{ width: `${monthlyPerformance.collectionRatePercent}%` }}
                className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full transition-all duration-300"
              />
            </div>
            <div className="text-[11px] text-blue-800/80 dark:text-blue-300/80 mt-1.5">
              {isAr
                ? 'نسبة المحصل الفعلي من إجمالي الديون المستحقة والمحصلة'
                : 'Collected share of total active + collected receivables'}
            </div>
          </div>
        </div>
      </AppCard>

      {/* Follow-up & Promises Due Today Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Follow-up Summary + Promises Due Today (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          {/* Accounts needing follow-up KPI */}
          <AppCard
            onClick={() => setActiveTab('collections')}
            className="flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isAr ? 'حسابات تحتاج متابعة' : 'Accounts Needing Follow-up'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr ? 'اضغط لفتح مركز التحصيل والأولويات' : 'Open Collection Center'}
                </div>
              </div>
            </div>
            <div className="text-2xl font-bold font-num text-amber-700 dark:text-amber-400 shrink-0">
              {followUpAccounts.length}
            </div>
          </AppCard>

          {/* Payment Promises Due Today & Overdue */}
          <AppCard padding="none">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isAr ? 'وعود السداد المستحقة اليوم والمتأخرة' : 'Due Today & Overdue Promises'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('collections')}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                {s.common.viewAll}
              </button>
            </div>

            {dueTodayPromises.length === 0 ? (
              <div className="px-5 py-7 text-center text-xs text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto mb-1.5" />
                {isAr
                  ? 'لا توجد وعود سداد متأخرة أو مستحقة اليوم.'
                  : 'No overdue or due-today payment promises.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {dueTodayPromises.slice(0, 4).map((promise) => {
                  const acc = accountMap.get(promise.accountId);
                  const eff = resolveEffectivePromiseStatus(promise, today);
                  return (
                    <div
                      key={promise.id}
                      className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => acc && openAccountDetails(acc.id)}
                            className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 truncate cursor-pointer"
                          >
                            {acc?.name ?? (isAr ? 'حساب محذوف' : 'Unknown')}
                          </button>
                          <StatusChip status={eff} language={lang} />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                          <span className="font-num">{formatDateDisplay(promise.dueDate, lang)}</span>
                          <span>·</span>
                          <AmountText
                            amountMinor={promise.amountMinor}
                            currency={promise.currency}
                            language={lang}
                            tone="neutral"
                            size="sm"
                          />
                        </div>
                      </div>

                      <AppButton
                        size="sm"
                        variant="success"
                        onClick={() =>
                          openTransactionModal({
                            accountId: promise.accountId,
                            type: TransactionType.PAYMENT,
                            direction: TransactionDirection.IN,
                            amountMinor: promise.amountMinor,
                            settlePromiseId: promise.id,
                          })
                        }
                      >
                        {isAr ? 'سداد' : 'Collect'}
                      </AppButton>
                    </div>
                  );
                })}
              </div>
            )}
          </AppCard>
        </div>

        {/* Local Activity Analytics Card (7 cols) */}
        <AppCard className="lg:col-span-7 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isAr ? 'تحليل النشاط المحلي (آخر 7 أيام)' : 'Local Activity Analytics (Last 7 Days)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'محسوب محلياً بالكامل من سجل الحركات لهذه العملة فقط'
                    : 'Computed locally from ledger transactions for this currency'}
                </p>
              </div>
              {availableCurrencies.length > 1 && (
                <FilterChipRow
                  options={availableCurrencies.map((c) => ({ value: c, label: c }))}
                  selected={effectiveAnalyticsCurrency}
                  onSelect={(c) => setAnalyticsCurrency(c)}
                />
              )}
            </div>

            {/* Key local metrics row */}
            <div className="grid grid-cols-3 gap-3 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'نسبة التحصيل' : 'Collection Rate'}
                </div>
                <div className="text-xl font-bold font-num text-blue-700 dark:text-blue-400 mt-0.5">
                  {analytics.collectionRatePercent}%
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'التحصيل المسجل' : 'Payments Collected'}
                </div>
                <div className="mt-0.5">
                  <AmountText
                    amountMinor={analytics.totalPaymentsCollectedMinor}
                    currency={effectiveAnalyticsCurrency}
                    language={lang}
                    tone="forMe"
                    size="sm"
                  />
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'إجمالي المصروفات' : 'Total Expenses'}
                </div>
                <div className="mt-0.5">
                  <AmountText
                    amountMinor={analytics.totalExpensesMinor}
                    currency={effectiveAnalyticsCurrency}
                    language={lang}
                    tone="onMe"
                    size="sm"
                  />
                </div>
              </div>
            </div>

            {/* Crisp SVG Bar Chart */}
            <div className="h-44 flex items-end justify-between gap-2 pt-3 px-1">
              {analytics.buckets.map((bucket) => {
                const inflowH = Math.round((bucket.inflowMinor / maxBucketMinor) * 100);
                const debtH = Math.round((bucket.debtMinor / maxBucketMinor) * 100);
                const outflowH = Math.round((bucket.outflowMinor / maxBucketMinor) * 100);

                return (
                  <div key={bucket.ymd} className="flex-1 flex flex-col items-center gap-1.5 h-full">
                    <div className="flex-1 w-full flex items-end justify-center gap-1">
                      <div
                        title={`${isAr ? 'داخل' : 'Inflow'}: ${formatMinorAmount(
                          bucket.inflowMinor,
                          effectiveAnalyticsCurrency,
                          lang
                        )}`}
                        style={{ height: `${Math.max(inflowH, bucket.inflowMinor > 0 ? 8 : 3)}%` }}
                        className="w-2.5 sm:w-3 rounded-t-md bg-emerald-600/90 dark:bg-emerald-500 transition-all"
                      />
                      <div
                        title={`${isAr ? 'ديون جديدة' : 'New Debt'}: ${formatMinorAmount(
                          bucket.debtMinor,
                          effectiveAnalyticsCurrency,
                          lang
                        )}`}
                        style={{ height: `${Math.max(debtH, bucket.debtMinor > 0 ? 8 : 3)}%` }}
                        className="w-2.5 sm:w-3 rounded-t-md bg-blue-600/85 dark:bg-blue-500 transition-all"
                      />
                      <div
                        title={`${isAr ? 'خارج' : 'Outflow'}: ${formatMinorAmount(
                          bucket.outflowMinor,
                          effectiveAnalyticsCurrency,
                          lang
                        )}`}
                        style={{ height: `${Math.max(outflowH, bucket.outflowMinor > 0 ? 8 : 3)}%` }}
                        className="w-2.5 sm:w-3 rounded-t-md bg-red-500/85 dark:bg-red-400 transition-all"
                      />
                    </div>
                    <span className="text-[11px] font-num text-slate-400 dark:text-slate-500">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
              {isAr ? 'التحصيل والدخل' : 'Inflow'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
              {isAr ? 'ديون مسجلة لك' : 'New Receivables'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
              {isAr ? 'المدفوعات والمصروفات' : 'Outflow'}
            </span>
          </div>
        </AppCard>
      </div>

      {/* Recent Transactions */}
      <AppCard padding="none">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {isAr ? 'آخر الحركات' : 'Recent Transactions'}
          </h2>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => openTransactionModal()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {isAr ? 'حركة جديدة' : 'New Entry'}
            </button>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <button
              type="button"
              onClick={() => setActiveTab('transactions')}
              className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {s.common.viewAll}
            </button>
          </div>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {isAr ? 'لم يتم تسجيل أي حركات حتى الآن.' : 'No transactions recorded yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentTransactions.map((tx) => {
              const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
              const isPositiveTone =
                tx.type === TransactionType.INCOME ||
                (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN) ||
                (tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.FOR_ME);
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
                  className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {acc ? acc.name : s.transactionTypes[tx.type]}
                      </span>
                      {statusBadge && <StatusChip status={statusBadge} language={lang} />}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-num">#{tx.sequenceNumber}</span>
                      <span>·</span>
                      <span>{s.transactionTypes[tx.type]}</span>
                      <span>·</span>
                      <span className="font-num">{formatDateDisplay(tx.occurredAt, lang)}</span>
                      {tx.note && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[200px]">{tx.note}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <AmountText
                    amountMinor={tx.amountMinor}
                    currency={tx.currency}
                    language={lang}
                    tone={
                      tx.type === TransactionType.EXPENSE ||
                      (tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.ON_ME) ||
                      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)
                        ? 'onMe'
                        : isPositiveTone
                        ? 'forMe'
                        : 'neutral'
                    }
                    size="sm"
                  />
                </div>
              );
            })}
          </div>
        )}
      </AppCard>

      <TransactionVoucherModal
        transaction={selectedVoucher}
        account={selectedVoucher?.accountId ? accountMap.get(selectedVoucher.accountId) : undefined}
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
