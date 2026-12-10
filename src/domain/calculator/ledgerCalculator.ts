import {
  AccountComputedSummary,
  AccountEntity,
  CashAccountEntity,
  CollectionPriorityItem,
  Currency,
  CurrencySummary,
  DebtReceipt,
  DebtReceiptType,
  LedgerTransactionEntity,
  OperationsCurrencySummary,
  PaymentPromiseEntity,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../model/types';
import { diffDaysFromToday, getTodayIsoDate } from '../../core/formatting/formatters';

/**
 * Pure Domain Ledger Calculator.
 * Source of truth is strictly the active (non-soft-deleted) ledger_transactions.
 * Never mixes different currencies into a single number.
 */

export function getActiveTransactions(
  transactions: LedgerTransactionEntity[]
): LedgerTransactionEntity[] {
  return transactions.filter((tx) => !tx.deletedAt);
}

/**
 * Computes the signed balance impact of a single transaction on its linked account.
 * Positive (+) => Owed TO the user (لك / Receivable)
 * Negative (-) => Owed BY the user (عليك / Payable)
 */
export function getAccountTransactionDelta(tx: LedgerTransactionEntity): number {
  if (tx.deletedAt) return 0;
  switch (tx.type) {
    case TransactionType.DEBT:
    case TransactionType.OPENING_BALANCE:
      return tx.direction === TransactionDirection.FOR_ME ? tx.amountMinor : -tx.amountMinor;
    case TransactionType.PAYMENT:
      // PAYMENT IN: customer pays user -> reduces what customer owes user (-amount)
      // PAYMENT OUT: user pays supplier -> reduces what user owes supplier (+amount)
      return tx.direction === TransactionDirection.IN ? -tx.amountMinor : tx.amountMinor;
    case TransactionType.INCOME:
    case TransactionType.EXPENSE:
    case TransactionType.TRANSFER:
    default:
      return 0;
  }
}

/**
 * Computes balance for a specific account strictly in its own currency (or filtered by currency).
 */
export function calculateAccountBalanceMinor(
  accountId: string,
  currency: Currency,
  transactions: LedgerTransactionEntity[]
): number {
  let total = 0;
  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    if (tx.accountId !== accountId) continue;
    if (tx.currency !== currency) continue;
    total += getAccountTransactionDelta(tx);
  }
  return total;
}

/**
 * Computes all currency balances for an account (in case user explicitly confirmed a multi-currency tx).
 */
export function calculateAccountBalancesByCurrency(
  accountId: string,
  transactions: LedgerTransactionEntity[]
): Partial<Record<Currency, number>> {
  const map: Partial<Record<Currency, number>> = {};
  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    if (tx.accountId !== accountId) continue;
    const delta = getAccountTransactionDelta(tx);
    if (delta === 0) continue;
    map[tx.currency] = (map[tx.currency] ?? 0) + delta;
  }
  return map;
}

/**
 * Resolves the effective live status of a payment promise relative to a reference date (YYYY-MM-DD).
 */
export function resolveEffectivePromiseStatus(
  promise: PaymentPromiseEntity,
  referenceDateYmd: string = getTodayIsoDate()
): PromiseStatus {
  if (promise.status === PromiseStatus.PAID || promise.status === PromiseStatus.CANCELLED) {
    return promise.status;
  }
  const overdueDays = diffDaysFromToday(promise.dueDate, referenceDateYmd);
  if (overdueDays > 0) return PromiseStatus.OVERDUE;
  if (overdueDays === 0) return PromiseStatus.DUE_TODAY;
  return PromiseStatus.PROMISED;
}

/**
 * Computes dashboard summaries strictly grouped by currency.
 * Never sums amounts across different currencies.
 */
export function calculateCurrencySummaries(
  accounts: AccountEntity[],
  transactions: LedgerTransactionEntity[],
  defaultCurrency?: Currency
): CurrencySummary[] {
  const activeAccounts = accounts.filter((a) => !a.archived);
  const byCurrency = new Map<Currency, CurrencySummary>();

  const ensureCurrency = (curr: Currency): CurrencySummary => {
    let existing = byCurrency.get(curr);
    if (!existing) {
      existing = {
        currency: curr,
        totalForMeMinor: 0,
        totalOnMeMinor: 0,
        netPositionMinor: 0,
        receivableAccountsCount: 0,
        payableAccountsCount: 0,
      };
      byCurrency.set(curr, existing);
    }
    return existing;
  };

  for (const account of activeAccounts) {
    ensureCurrency(account.currency);
    const balances = calculateAccountBalancesByCurrency(account.id, transactions);
    for (const [currKey, bal] of Object.entries(balances)) {
      const balance = bal ?? 0;
      if (balance === 0) continue;
      const summary = ensureCurrency(currKey as Currency);
      if (balance > 0) {
        summary.totalForMeMinor += balance;
        summary.receivableAccountsCount += 1;
      } else if (balance < 0) {
        summary.totalOnMeMinor += Math.abs(balance);
        summary.payableAccountsCount += 1;
      }
      summary.netPositionMinor = summary.totalForMeMinor - summary.totalOnMeMinor;
    }
  }

  if (byCurrency.size === 0 && defaultCurrency) {
    ensureCurrency(defaultCurrency);
  }

  return Array.from(byCurrency.values());
}

/**
 * Computes Operations screen totals (Inflow, Outflow, Net) strictly grouped per currency.
 */
export function calculateOperationsSummaries(
  transactions: LedgerTransactionEntity[],
  defaultCurrency?: Currency
): OperationsCurrencySummary[] {
  const active = getActiveTransactions(transactions);
  const map = new Map<Currency, OperationsCurrencySummary>();

  const ensure = (currency: Currency): OperationsCurrencySummary => {
    let entry = map.get(currency);
    if (!entry) {
      entry = {
        currency,
        inflowMinor: 0,
        outflowMinor: 0,
        netFlowMinor: 0,
        debtForMeMinor: 0,
        debtOnMeMinor: 0,
        count: 0,
      };
      map.set(currency, entry);
    }
    return entry;
  };

  for (const tx of active) {
    if (tx.type === TransactionType.TRANSFER) continue;
    const entry = ensure(tx.currency);
    entry.count += 1;

    if (
      tx.type === TransactionType.INCOME ||
      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN)
    ) {
      entry.inflowMinor += tx.amountMinor;
    } else if (
      tx.type === TransactionType.EXPENSE ||
      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)
    ) {
      entry.outflowMinor += tx.amountMinor;
    } else if (tx.type === TransactionType.DEBT) {
      if (tx.direction === TransactionDirection.FOR_ME) {
        entry.debtForMeMinor += tx.amountMinor;
      } else {
        entry.debtOnMeMinor += tx.amountMinor;
      }
    }

    entry.netFlowMinor = entry.inflowMinor - entry.outflowMinor;
  }

  if (map.size === 0 && defaultCurrency) {
    ensure(defaultCurrency);
  }

  return Array.from(map.values());
}

/**
 * Computes the live balance of a Cash / Bank / E-Wallet account strictly in its own currency.
 */
export function calculateCashAccountBalanceMinor(
  cashAccount: CashAccountEntity,
  transactions: LedgerTransactionEntity[]
): number {
  let balance = cashAccount.openingBalanceMinor;

  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    if (tx.currency !== cashAccount.currency) continue;

    if (tx.type === TransactionType.TRANSFER) {
      if (tx.cashAccountId === cashAccount.id) {
        balance -= tx.amountMinor;
      }
      if (tx.toCashAccountId === cashAccount.id) {
        balance += tx.amountMinor;
      }
      continue;
    }

    if (tx.cashAccountId !== cashAccount.id) continue;

    if (
      tx.type === TransactionType.INCOME ||
      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN)
    ) {
      balance += tx.amountMinor;
    } else if (
      tx.type === TransactionType.EXPENSE ||
      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)
    ) {
      balance -= tx.amountMinor;
    }
  }

  return balance;
}

/**
 * Domain Priority Engine for Collection Center & Account Follow-up sorting.
 * Considers: Overdue days (highest weight), Receivable amount, and Days since last follow-up.
 */
export function computeCollectionPriorityScore(params: {
  overdueDays: number;
  isDueToday: boolean;
  balanceMinor: number;
  lastFollowUpAt?: string;
  referenceDateYmd?: string;
}): number {
  const refDate = params.referenceDateYmd ?? getTodayIsoDate();
  let score = 0;

  // 1. Overdue urgency (strongest factor)
  if (params.overdueDays > 0) {
    score += 10000 + Math.min(params.overdueDays, 365) * 150;
  } else if (params.isDueToday) {
    score += 7500;
  }

  // 2. Receivable magnitude (normalized by log-like tier so large debts rise within same urgency)
  if (params.balanceMinor > 0) {
    score += Math.min(Math.floor(params.balanceMinor / 100), 5000);
  }

  // 3. Stale follow-up boost
  if (params.lastFollowUpAt) {
    const followUpYmd = params.lastFollowUpAt.slice(0, 10);
    const daysSinceFollowUp = Math.max(0, diffDaysFromToday(followUpYmd, refDate));
    score += Math.min(daysSinceFollowUp * 25, 1500);
  } else if (params.balanceMinor > 0) {
    score += 400; // Never followed up
  }

  return score;
}

export function buildAccountComputedSummaries(
  accounts: AccountEntity[],
  transactions: LedgerTransactionEntity[],
  promises: PaymentPromiseEntity[],
  referenceDateYmd: string = getTodayIsoDate()
): AccountComputedSummary[] {
  const activeTx = getActiveTransactions(transactions);

  return accounts.map((account) => {
    const accountTxs = activeTx.filter(
      (tx) => tx.accountId === account.id && tx.currency === account.currency
    );
    const balanceMinor = calculateAccountBalanceMinor(account.id, account.currency, activeTx);

    let lastTransactionAt: string | undefined;
    for (const tx of accountTxs) {
      if (!lastTransactionAt || tx.occurredAt > lastTransactionAt) {
        lastTransactionAt = tx.occurredAt;
      }
    }

    const accountPromises = promises.filter((p) => p.accountId === account.id);
    let overduePromisesCount = 0;
    let dueTodayPromisesCount = 0;
    let activePromisesCount = 0;
    let maxOverdueDays = 0;

    for (const p of accountPromises) {
      const eff = resolveEffectivePromiseStatus(p, referenceDateYmd);
      if (eff === PromiseStatus.OVERDUE) {
        overduePromisesCount += 1;
        activePromisesCount += 1;
        maxOverdueDays = Math.max(maxOverdueDays, diffDaysFromToday(p.dueDate, referenceDateYmd));
      } else if (eff === PromiseStatus.DUE_TODAY) {
        dueTodayPromisesCount += 1;
        activePromisesCount += 1;
      } else if (eff === PromiseStatus.PROMISED) {
        activePromisesCount += 1;
      }
    }

    // Also flag accounts with positive receivable balance and no payment in > 14 days
    let staleDebtDays = 0;
    if (balanceMinor > 0 && lastTransactionAt) {
      staleDebtDays = diffDaysFromToday(lastTransactionAt.slice(0, 10), referenceDateYmd);
    }

    const needsFollowUp =
      !account.archived &&
      (overduePromisesCount > 0 ||
        dueTodayPromisesCount > 0 ||
        (balanceMinor > 0 && staleDebtDays >= 14));

    let followUpStatus: PromiseStatus | undefined;
    if (overduePromisesCount > 0) {
      followUpStatus = PromiseStatus.OVERDUE;
    } else if (dueTodayPromisesCount > 0) {
      followUpStatus = PromiseStatus.DUE_TODAY;
    } else if (activePromisesCount > 0) {
      followUpStatus = PromiseStatus.PROMISED;
    } else if (balanceMinor === 0 && accountTxs.length > 0) {
      followUpStatus = PromiseStatus.PAID;
    }

    const priorityScore = computeCollectionPriorityScore({
      overdueDays: maxOverdueDays,
      isDueToday: dueTodayPromisesCount > 0,
      balanceMinor,
      lastFollowUpAt: account.lastFollowUpAt,
      referenceDateYmd,
    });

    return {
      account,
      balanceMinor,
      lastTransactionAt,
      transactionCount: accountTxs.length,
      overduePromisesCount,
      dueTodayPromisesCount,
      activePromisesCount,
      needsFollowUp,
      followUpStatus,
      priorityScore,
    };
  });
}

/**
 * Builds the prioritized Collection Center queue strictly in Domain layer.
 */
export function buildCollectionPriorityQueue(
  accounts: AccountEntity[],
  transactions: LedgerTransactionEntity[],
  promises: PaymentPromiseEntity[],
  referenceDateYmd: string = getTodayIsoDate()
): CollectionPriorityItem[] {
  const activeAccounts = accounts.filter((a) => !a.archived);
  const items: CollectionPriorityItem[] = [];

  for (const account of activeAccounts) {
    const balanceMinor = calculateAccountBalanceMinor(account.id, account.currency, transactions);
    const accountPromises = promises
      .filter((p) => p.accountId === account.id)
      .map((p) => ({
        promise: p,
        effectiveStatus: resolveEffectivePromiseStatus(p, referenceDateYmd),
      }))
      .filter(
        (x) =>
          x.effectiveStatus === PromiseStatus.OVERDUE ||
          x.effectiveStatus === PromiseStatus.DUE_TODAY ||
          x.effectiveStatus === PromiseStatus.PROMISED
      )
      .sort((a, b) => a.promise.dueDate.localeCompare(b.promise.dueDate));

    if (balanceMinor <= 0 && accountPromises.length === 0) continue;

    const nearest = accountPromises[0];
    const overdueDays = nearest
      ? Math.max(0, diffDaysFromToday(nearest.promise.dueDate, referenceDateYmd))
      : 0;

    let status: PromiseStatus = PromiseStatus.PROMISED;
    if (nearest) {
      status = nearest.effectiveStatus;
    } else if (balanceMinor > 0) {
      // Receivable with no promise set yet
      const accountTxs = getActiveTransactions(transactions)
        .filter((tx) => tx.accountId === account.id)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      const daysIdle = accountTxs[0]
        ? diffDaysFromToday(accountTxs[0].occurredAt.slice(0, 10), referenceDateYmd)
        : 0;
      status = daysIdle > 14 ? PromiseStatus.OVERDUE : PromiseStatus.PROMISED;
    }

    const priorityScore = computeCollectionPriorityScore({
      overdueDays,
      isDueToday: status === PromiseStatus.DUE_TODAY,
      balanceMinor,
      lastFollowUpAt: account.lastFollowUpAt,
      referenceDateYmd,
    });

    items.push({
      account,
      balanceMinor,
      currency: account.currency,
      status,
      overdueDays,
      nextDueDate: nearest?.promise.dueDate,
      nearestPromise: nearest?.promise,
      lastFollowUpAt: account.lastFollowUpAt,
      priorityScore,
    });
  }

  return items.sort((a, b) => b.priorityScore - a.priorityScore);
}

export interface LocalActivityDayBucket {
  ymd: string;
  label: string;
  inflowMinor: number;
  outflowMinor: number;
  debtMinor: number;
}

/**
 * Local-only 7-day activity analytics for a single selected currency (no external server).
 */
export function calculateLocalActivityAnalytics(
  transactions: LedgerTransactionEntity[],
  currency: Currency,
  days = 7,
  referenceDateYmd: string = getTodayIsoDate()
): {
  buckets: LocalActivityDayBucket[];
  collectionRatePercent: number;
  totalDebtAddedMinor: number;
  totalPaymentsCollectedMinor: number;
  totalExpensesMinor: number;
} {
  const active = getActiveTransactions(transactions).filter((t) => t.currency === currency);
  const buckets: LocalActivityDayBucket[] = [];
  const refDate = new Date(`${referenceDateYmd}T12:00:00`);

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(refDate);
    d.setDate(d.getDate() - i);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    buckets.push({
      ymd,
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      inflowMinor: 0,
      outflowMinor: 0,
      debtMinor: 0,
    });
  }

  const bucketMap = new Map(buckets.map((b) => [b.ymd, b]));

  let totalDebtAddedMinor = 0;
  let totalPaymentsCollectedMinor = 0;
  let totalExpensesMinor = 0;

  for (const tx of active) {
    const ymd = tx.occurredAt.slice(0, 10);
    const bucket = bucketMap.get(ymd);

    if (tx.type === TransactionType.DEBT && tx.direction === TransactionDirection.FOR_ME) {
      totalDebtAddedMinor += tx.amountMinor;
      if (bucket) bucket.debtMinor += tx.amountMinor;
    } else if (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN) {
      totalPaymentsCollectedMinor += tx.amountMinor;
      if (bucket) bucket.inflowMinor += tx.amountMinor;
    } else if (tx.type === TransactionType.INCOME) {
      if (bucket) bucket.inflowMinor += tx.amountMinor;
    } else if (
      tx.type === TransactionType.EXPENSE ||
      (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.OUT)
    ) {
      if (tx.type === TransactionType.EXPENSE) totalExpensesMinor += tx.amountMinor;
      if (bucket) bucket.outflowMinor += tx.amountMinor;
    }
  }

  const collectionRatePercent =
    totalDebtAddedMinor > 0
      ? Math.min(100, Math.round((totalPaymentsCollectedMinor / totalDebtAddedMinor) * 100))
      : totalPaymentsCollectedMinor > 0
      ? 100
      : 0;

  return {
    buckets,
    collectionRatePercent,
    totalDebtAddedMinor,
    totalPaymentsCollectedMinor,
    totalExpensesMinor,
  };
}

export type DebtVisualStatus = PromiseStatus | 'PENDING';

/**
 * Resolves the visual status badge ('PAID' | 'OVERDUE' | 'DUE_TODAY' | 'PENDING')
 * for a ledger transaction based on linked payment promises, due dates, and account settlement status.
 */
export function resolveDebtTransactionStatusBadge(params: {
  tx: LedgerTransactionEntity;
  promises: PaymentPromiseEntity[];
  transactions: LedgerTransactionEntity[];
  referenceDateYmd?: string;
}): DebtVisualStatus | undefined {
  const { tx, promises, transactions, referenceDateYmd = getTodayIsoDate() } = params;

  if (tx.type === TransactionType.PAYMENT) {
    return PromiseStatus.PAID;
  }

  if (tx.type !== TransactionType.DEBT && tx.type !== TransactionType.OPENING_BALANCE) {
    return undefined;
  }

  // 1. Check if the account's balance in this currency is already settled
  if (tx.accountId) {
    const currentBal = calculateAccountBalanceMinor(tx.accountId, tx.currency, transactions);
    if (
      (tx.direction === TransactionDirection.FOR_ME && currentBal <= 0) ||
      (tx.direction === TransactionDirection.ON_ME && currentBal >= 0)
    ) {
      return PromiseStatus.PAID;
    }
  }

  // 2. Check if there is a payment promise directly linked to this transaction
  const directPromise = promises.find((p) => p.transactionId === tx.id);
  if (directPromise) {
    const eff = resolveEffectivePromiseStatus(directPromise, referenceDateYmd);
    return eff === PromiseStatus.PROMISED ? 'PENDING' : eff;
  }

  // 3. Check nearest active promise on the account
  if (tx.accountId) {
    const accountPromises = promises
      .filter((p) => p.accountId === tx.accountId && p.currency === tx.currency)
      .map((p) => resolveEffectivePromiseStatus(p, referenceDateYmd));

    if (accountPromises.includes(PromiseStatus.OVERDUE)) return PromiseStatus.OVERDUE;
    if (accountPromises.includes(PromiseStatus.DUE_TODAY)) return PromiseStatus.DUE_TODAY;
  }

  // 4. Check age of debt (if older than 14 days and unpaid, mark OVERDUE, else PENDING)
  const daysOld = diffDaysFromToday(tx.occurredAt.slice(0, 10), referenceDateYmd);
  if (daysOld > 14) {
    return PromiseStatus.OVERDUE;
  }
  return 'PENDING';
}

/**
 * Resolves the visual status badge ('PAID' | 'OVERDUE' | 'DUE_TODAY' | 'PENDING')
 * for a DebtReceipt record based on its type, dueDate, and linked account balance.
 */
export function resolveDebtReceiptStatusBadge(params: {
  receipt: DebtReceipt;
  transactions: LedgerTransactionEntity[];
  referenceDateYmd?: string;
}): DebtVisualStatus {
  const { receipt, transactions, referenceDateYmd = getTodayIsoDate() } = params;

  if (receipt.type === DebtReceiptType.DEBT_RECEIPT) {
    return PromiseStatus.PAID;
  }

  if (receipt.linkedAccountId) {
    const bal = calculateAccountBalanceMinor(
      receipt.linkedAccountId,
      receipt.currency,
      transactions
    );
    if (bal <= 0) {
      return PromiseStatus.PAID;
    }
  }

  if (receipt.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(receipt.dueDate)) {
    const overdueDays = diffDaysFromToday(receipt.dueDate, referenceDateYmd);
    if (overdueDays > 0) return PromiseStatus.OVERDUE;
    if (overdueDays === 0) return PromiseStatus.DUE_TODAY;
  }

  return 'PENDING';
}

export interface MonthlyDebtWeekBucket {
  weekIndex: number;
  labelAr: string;
  labelEn: string;
  rangeLabel: string;
  dueDebtMinor: number;
  collectedMinor: number;
}

export interface MonthlyDebtPerformanceAnalytics {
  currency: Currency;
  monthPrefix: string; // YYYY-MM
  monthLabelAr: string;
  monthLabelEn: string;
  /** Total active receivables owed to the user in this currency */
  totalDueDebtsMinor: number;
  /** Debts newly recorded during the current calendar month */
  newDebtsThisMonthMinor: number;
  /** Debt payments collected (PAYMENT IN) during the current calendar month */
  collectedThisMonthMinor: number;
  /** Breakdown of current due debts by urgency */
  overdueDebtsMinor: number;
  dueTodayDebtsMinor: number;
  pendingDebtsMinor: number;
  /** Percentage of collected vs total (collected + remaining due) */
  collectionRatePercent: number;
  /** 4 weekly comparison buckets for the current month */
  weeklyBuckets: MonthlyDebtWeekBucket[];
}

const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const ENGLISH_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Computes current-month graphical dashboard analytics comparing due/outstanding debts
 * vs collected debts strictly for a single currency (never mixing currencies).
 */
export function calculateMonthlyDebtPerformanceAnalytics(params: {
  accounts: AccountEntity[];
  transactions: LedgerTransactionEntity[];
  promises: PaymentPromiseEntity[];
  currency: Currency;
  referenceDateYmd?: string;
}): MonthlyDebtPerformanceAnalytics {
  const {
    accounts,
    transactions,
    promises,
    currency,
    referenceDateYmd = getTodayIsoDate(),
  } = params;

  const monthPrefix = referenceDateYmd.slice(0, 7); // YYYY-MM
  const [yearStr, monthStr] = monthPrefix.split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(monthStr) - 1));
  const monthLabelAr = `${ARABIC_MONTH_NAMES[monthIdx]} ${yearStr}`;
  const monthLabelEn = `${ENGLISH_MONTH_NAMES[monthIdx]} ${yearStr}`;

  const activeTxs = getActiveTransactions(transactions).filter((t) => t.currency === currency);

  const weeklyBuckets: MonthlyDebtWeekBucket[] = [
    {
      weekIndex: 1,
      labelAr: 'الأسبوع 1',
      labelEn: 'Week 1',
      rangeLabel: '01–07',
      dueDebtMinor: 0,
      collectedMinor: 0,
    },
    {
      weekIndex: 2,
      labelAr: 'الأسبوع 2',
      labelEn: 'Week 2',
      rangeLabel: '08–14',
      dueDebtMinor: 0,
      collectedMinor: 0,
    },
    {
      weekIndex: 3,
      labelAr: 'الأسبوع 3',
      labelEn: 'Week 3',
      rangeLabel: '15–21',
      dueDebtMinor: 0,
      collectedMinor: 0,
    },
    {
      weekIndex: 4,
      labelAr: 'الأسبوع 4',
      labelEn: 'Week 4',
      rangeLabel: '22–31',
      dueDebtMinor: 0,
      collectedMinor: 0,
    },
  ];

  const getWeekBucket = (dayOfMonth: number): MonthlyDebtWeekBucket => {
    if (dayOfMonth <= 7) return weeklyBuckets[0];
    if (dayOfMonth <= 14) return weeklyBuckets[1];
    if (dayOfMonth <= 21) return weeklyBuckets[2];
    return weeklyBuckets[3];
  };

  let newDebtsThisMonthMinor = 0;
  let collectedThisMonthMinor = 0;

  for (const tx of activeTxs) {
    const ymd = tx.occurredAt.slice(0, 10);
    if (!ymd.startsWith(monthPrefix)) continue;
    const day = Number(ymd.slice(8, 10)) || 1;
    const bucket = getWeekBucket(day);

    if (
      (tx.type === TransactionType.DEBT || tx.type === TransactionType.OPENING_BALANCE) &&
      tx.direction === TransactionDirection.FOR_ME
    ) {
      newDebtsThisMonthMinor += tx.amountMinor;
      bucket.dueDebtMinor += tx.amountMinor;
    } else if (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN) {
      collectedThisMonthMinor += tx.amountMinor;
      bucket.collectedMinor += tx.amountMinor;
    }
  }

  // Compute total active due receivables and urgency breakdown for this currency
  let totalDueDebtsMinor = 0;
  let overdueDebtsMinor = 0;
  let dueTodayDebtsMinor = 0;
  let pendingDebtsMinor = 0;

  const activeAccounts = accounts.filter((a) => !a.archived);
  for (const acc of activeAccounts) {
    const bal = calculateAccountBalanceMinor(acc.id, currency, activeTxs);
    if (bal <= 0) continue;

    totalDueDebtsMinor += bal;

    const accPromises = promises
      .filter((p) => p.accountId === acc.id && p.currency === currency)
      .map((p) => ({
        promise: p,
        status: resolveEffectivePromiseStatus(p, referenceDateYmd),
      }));

    const hasOverdue = accPromises.some((p) => p.status === PromiseStatus.OVERDUE);
    const hasDueToday = accPromises.some((p) => p.status === PromiseStatus.DUE_TODAY);

    if (hasOverdue) {
      overdueDebtsMinor += bal;
    } else if (hasDueToday) {
      dueTodayDebtsMinor += bal;
    } else {
      // Check if latest transaction on account is older than 14 days
      const accTxs = activeTxs
        .filter((t) => t.accountId === acc.id)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      const daysIdle = accTxs[0]
        ? diffDaysFromToday(accTxs[0].occurredAt.slice(0, 10), referenceDateYmd)
        : 0;
      if (daysIdle > 14) {
        overdueDebtsMinor += bal;
      } else {
        pendingDebtsMinor += bal;
      }
    }
  }

  const totalPool = collectedThisMonthMinor + totalDueDebtsMinor;
  const collectionRatePercent =
    totalPool > 0 ? Math.min(100, Math.round((collectedThisMonthMinor / totalPool) * 100)) : 0;

  return {
    currency,
    monthPrefix,
    monthLabelAr,
    monthLabelEn,
    totalDueDebtsMinor,
    newDebtsThisMonthMinor,
    collectedThisMonthMinor,
    overdueDebtsMinor,
    dueTodayDebtsMinor,
    pendingDebtsMinor,
    collectionRatePercent,
    weeklyBuckets,
  };
}

