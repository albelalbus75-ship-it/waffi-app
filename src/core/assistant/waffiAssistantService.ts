import {
  AccountType,
  Currency,
  DatabaseSnapshot,
  Language,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
  VoucherEntity,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatMinorAmount,
  getTodayIsoDate,
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../formatting/formatters';
import {
  calculateAccountBalancesByCurrency,
  calculateCurrencySummaries,
  resolveEffectivePromiseStatus,
} from '../../domain/calculator/ledgerCalculator';
import { LedgerUseCases } from '../../domain/usecase/useCases';
import { LocalLedgerDatabase } from '../../data/local/database';

export interface ProposedAssistantAction {
  actionType: 'ADD_DEBT' | 'RECORD_PAYMENT' | 'EDIT_TRANSACTION';
  editTransactionId?: string;
  sequenceNumber?: number;
  previousAmount?: number;
  transactionType?: 'DEBT' | 'PAYMENT';
  occurredAt?: string;
  accountName: string;
  matchedAccountId?: string;
  amount: number;
  currency: Currency;
  debtDirection: 'FOR_ME' | 'ON_ME';
  paymentDirection: 'IN' | 'OUT';
  paymentMethod?: 'CASH' | 'TRANSFER';
  note: string;
}

export interface AssistantUiAction {
  type: 'SHOW_STATEMENT' | 'SHOW_VOUCHER';
  accountId?: string;
  accountName?: string;
  currency?: Currency;
  voucherId?: string;
  transactionId?: string;
}

export interface AssistantTransactionRef {
  transactionId: string;
  sequenceNumber: number;
  accountId?: string;
  accountName: string;
  type: 'DEBT' | 'PAYMENT';
  direction: 'FOR_ME' | 'ON_ME' | 'IN' | 'OUT';
  amount: number;
  currency: Currency;
  occurredAt: string;
  note?: string;
}

export interface AssistantVoucherRef {
  voucherId: string;
  voucherNumber: string;
  sequenceNumber: number;
  voucherType: 'RECEIPT' | 'DISBURSEMENT';
  transactionId: string;
  accountId?: string;
  accountName: string;
  amount: number;
  currency: Currency;
  date: string;
  paymentMethod: 'CASH' | 'TRANSFER';
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAtIso: string;
  proposedAction?: ProposedAssistantAction | null;
  actionStatus?: 'pending' | 'executed' | 'cancelled' | 'superseded';
  uiAction?: AssistantUiAction | null;
  isError?: boolean;
  isNotice?: boolean;
  isQueued?: boolean;
}

export class AssistantApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'AssistantApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface AssistantStatusResponse {
  configured: boolean;
  model: string;
  message: string;
}

export interface AssistantChatResponse {
  reply: string;
  proposedAction: ProposedAssistantAction | null;
  uiAction: AssistantUiAction | null;
}

/**
 * In Waffi's ledger database, ALL currencies (YER, SAR, USD) store minor units as `major * 100`.
 * `CURRENCY_CONFIGS[c].decimals` is ONLY for display formatting (e.g., hiding `.00` for YER).
 * Always use these exact helpers to prevent 100x scaling errors (such as 5000 becoming 50).
 */
export function majorToMinorUnits(majorAmount: number): number {
  const exact = parseAmountToMinorUnits(String(majorAmount), true);
  if (exact !== null) return exact;
  return Math.round(majorAmount * 100);
}

export function minorToMajorUnits(amountMinor: number): number {
  return Number((amountMinor / 100).toFixed(2));
}

export function normalizeArabicName(input: string): string {
  return (input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function isShortAffirmativeArabicReply(text: string): boolean {
  const digitsNormalized = normalizeArabicDigits(text);
  if (/\d/.test(digitsNormalized)) return false;
  if (/(وليس|ليس|مو|مش|مب|غلط|خطأ|خطا|أقصد|اقصد|بدل|صحح|عدّل|عدل)/.test(digitsNormalized)) {
    return false;
  }

  const norm = normalizeArabicName(digitsNormalized).replace(/[!.,؟?]/g, '').trim();
  const affirmatives = new Set([
    'نعم',
    'ايوه',
    'ايوة',
    'ايوا',
    'ايه',
    'موافق',
    'اضفه',
    'ضيفه',
    'سجله',
    'سجل',
    'اعتمد',
    'اعتمده',
    'اكيد',
    'نعم اضفه',
    'نعم سجله',
    'نعم سجل',
    'نعم اعتمد',
    'نعم اعتمده',
    'ايوه اضفه',
    'ايوه سجله',
    'ايوه سجل',
    'yes',
  ]);
  return affirmatives.has(norm);
}

export function isShortNegativeArabicReply(text: string): boolean {
  const digitsNormalized = normalizeArabicDigits(text);
  if (/\d/.test(digitsNormalized)) return false;

  const norm = normalizeArabicName(digitsNormalized).replace(/[!.,؟?]/g, '').trim();
  const negatives = new Set(['لا', 'لالا', 'الغاء', 'الغي', 'تراجع', 'بطلت', 'مش الان', 'no', 'cancel']);
  return negatives.has(norm);
}

export function getLatestEditableTransaction(
  snapshot: DatabaseSnapshot
): AssistantTransactionRef | null {
  const accountById = new Map(snapshot.accounts.map((a) => [a.id, a]));
  const editable = snapshot.ledger_transactions.filter(
    (t) =>
      !t.deletedAt &&
      (t.type === TransactionType.DEBT || t.type === TransactionType.PAYMENT) &&
      Boolean(t.accountId) &&
      (t.direction === TransactionDirection.FOR_ME ||
        t.direction === TransactionDirection.ON_ME ||
        t.direction === TransactionDirection.IN ||
        t.direction === TransactionDirection.OUT)
  );

  if (editable.length === 0) return null;

  editable.sort((a, b) => {
    const timeDiff =
      new Date(b.updatedAt || b.createdAt).getTime() -
      new Date(a.updatedAt || a.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.sequenceNumber - a.sequenceNumber;
  });

  const latest = editable[0];
  const account = latest.accountId ? accountById.get(latest.accountId) : undefined;
  if (!account) return null;

  return {
    transactionId: latest.id,
    sequenceNumber: latest.sequenceNumber,
    accountId: account.id,
    accountName: account.name,
    type: latest.type === TransactionType.DEBT ? 'DEBT' : 'PAYMENT',
    direction: latest.direction as 'FOR_ME' | 'ON_ME' | 'IN' | 'OUT',
    amount: minorToMajorUnits(latest.amountMinor),
    currency: latest.currency,
    occurredAt: latest.occurredAt,
    note: latest.note,
  };
}

function buildRecentVouchersList(snapshot: DatabaseSnapshot): AssistantVoucherRef[] {
  const activeTxMap = new Map(
    snapshot.ledger_transactions.filter((t) => !t.deletedAt).map((t) => [t.id, t])
  );
  const accountMap = new Map(snapshot.accounts.map((a) => [a.id, a]));
  const seenTxIds = new Set<string>();
  const list: AssistantVoucherRef[] = [];

  // 1. Include stored sequential vouchers first (newest first)
  const sortedVouchers = [...(snapshot.vouchers ?? [])].sort((a, b) =>
    b.date.localeCompare(a.date) || b.sequenceNumber - a.sequenceNumber
  );

  for (const v of sortedVouchers) {
    if (!activeTxMap.has(v.transactionId)) continue;
    seenTxIds.add(v.transactionId);
    list.push({
      voucherId: v.id,
      voucherNumber: v.voucherNumber,
      sequenceNumber: v.sequenceNumber,
      voucherType: v.voucherType,
      transactionId: v.transactionId,
      accountId: v.accountId,
      accountName: v.accountName,
      amount: minorToMajorUnits(v.amountMinor),
      currency: v.currency,
      date: v.date,
      paymentMethod: v.paymentMethod,
    });
  }

  // 2. Include older DEBT/PAYMENT transactions created before the vouchers table existed
  const legacyTxs = snapshot.ledger_transactions
    .filter(
      (t) =>
        !t.deletedAt &&
        !seenTxIds.has(t.id) &&
        (t.type === TransactionType.DEBT || t.type === TransactionType.PAYMENT)
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  for (const tx of legacyTxs.slice(0, 30)) {
    const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
    const voucherType: 'RECEIPT' | 'DISBURSEMENT' =
      tx.type === TransactionType.PAYMENT
        ? tx.direction === TransactionDirection.IN
          ? 'RECEIPT'
          : 'DISBURSEMENT'
        : tx.direction === TransactionDirection.ON_ME
        ? 'RECEIPT'
        : 'DISBURSEMENT';

    list.push({
      voucherId: `legacy_${tx.id}`,
      voucherNumber: `WF-${tx.sequenceNumber}`,
      sequenceNumber: tx.sequenceNumber,
      voucherType,
      transactionId: tx.id,
      accountId: tx.accountId,
      accountName: acc?.name ?? 'حركة عامة',
      amount: minorToMajorUnits(tx.amountMinor),
      currency: tx.currency,
      date: tx.occurredAt,
      paymentMethod: tx.paymentMethod ?? 'CASH',
    });
  }

  return list.slice(0, 40);
}

export function buildLedgerAssistantContext(
  snapshot: DatabaseSnapshot,
  options?: {
    lastSavedTransaction?: AssistantTransactionRef | null;
    pendingProposal?: ProposedAssistantAction | null;
  }
) {
  const today = getTodayIsoDate();
  const activeAccounts = snapshot.accounts.filter((a) => !a.archived);
  const currencySummaries = calculateCurrencySummaries(
    snapshot.accounts,
    snapshot.ledger_transactions,
    snapshot.app_settings.defaultCurrency
  );

  const currencyTotals = currencySummaries.map((cs) => {
    const cfg = CURRENCY_CONFIGS[cs.currency];
    return {
      currency: cs.currency,
      currencyNameAr: cfg.nameAr,
      totalForMe: minorToMajorUnits(cs.totalForMeMinor),
      totalOnMe: minorToMajorUnits(cs.totalOnMeMinor),
      netPosition: minorToMajorUnits(cs.netPositionMinor),
      receivableAccountsCount: cs.receivableAccountsCount,
      payableAccountsCount: cs.payableAccountsCount,
    };
  });

  const accounts = activeAccounts.slice(0, 60).map((acc) => {
    const byCurr = calculateAccountBalancesByCurrency(acc.id, snapshot.ledger_transactions);
    const balances: Array<{
      currency: string;
      amount: number;
      direction: 'FOR_ME' | 'ON_ME' | 'SETTLED';
    }> = [];

    for (const c of ALL_CURRENCIES) {
      const minor = byCurr[c] ?? 0;
      if (minor !== 0 || c === acc.currency) {
        balances.push({
          currency: c,
          amount: minorToMajorUnits(Math.abs(minor)),
          direction: minor > 0 ? 'FOR_ME' : minor < 0 ? 'ON_ME' : 'SETTLED',
        });
      }
    }

    return {
      id: acc.id,
      name: acc.name,
      phone: acc.phone,
      defaultCurrency: acc.currency,
      balances,
    };
  });

  const overduePromisesCount = snapshot.payment_promises.filter(
    (p) => resolveEffectivePromiseStatus(p, today) === PromiseStatus.OVERDUE
  ).length;

  return {
    businessName: snapshot.app_settings.businessName || '',
    defaultCurrency: snapshot.app_settings.defaultCurrency,
    totalAccountsCount: activeAccounts.length,
    overduePromisesCount,
    currencyTotals,
    accounts,
    recentVouchers: buildRecentVouchersList(snapshot),
    lastSavedTransaction:
      options?.lastSavedTransaction ?? getLatestEditableTransaction(snapshot),
    pendingProposal: options?.pendingProposal ?? null,
  };
}

export async function fetchAssistantStatus(): Promise<AssistantStatusResponse> {
  try {
    const res = await fetch('/api/assistant/status');
    if (!res.ok) {
      return {
        configured: false,
        model: 'gemini-2.5-flash',
        message: 'المساعد غير مفعل، أضف مفتاح Gemini في الإعدادات',
      };
    }
    return (await res.json()) as AssistantStatusResponse;
  } catch {
    return {
      configured: false,
      model: 'gemini-2.5-flash',
      message: 'تعذر التحقق من اتصال المساعد حالياً.',
    };
  }
}

export async function sendWaffiAssistantMessage(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  snapshot: DatabaseSnapshot;
  lastSavedTransaction?: AssistantTransactionRef | null;
  pendingProposal?: ProposedAssistantAction | null;
}): Promise<AssistantChatResponse> {
  const response = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      ledgerContext: buildLedgerAssistantContext(params.snapshot, {
        lastSavedTransaction: params.lastSavedTransaction,
        pendingProposal: params.pendingProposal,
      }),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    reply?: string;
    proposedAction?: ProposedAssistantAction | null;
    uiAction?: AssistantUiAction | null;
    error?: string;
    code?: string;
    retryAfterSeconds?: number;
  };

  if (!response.ok) {
    const isQuota = response.status === 429 || data.code === 'QUOTA_EXCEEDED';
    const message = isQuota
      ? 'انتظر ثواني، المساعد مضغوط شوي...'
      : data.error || 'تعذر الاتصال بمساعد وفّي حالياً، حاول مرة أخرى.';
    throw new AssistantApiError(
      message,
      response.status,
      isQuota ? 'QUOTA_EXCEEDED' : data.code || 'UPSTREAM_ERROR',
      isQuota ? data.retryAfterSeconds ?? 20 : undefined
    );
  }

  return {
    reply: data.reply || 'حاضرين يا غالي، كيف أقدر أساعدك في حساباتك؟',
    proposedAction: data.proposedAction ?? null,
    uiAction: data.uiAction ?? null,
  };
}

function formatRemainingBalanceLabel(
  remainingMinor: number,
  currency: Currency,
  language: Language
): string {
  if (remainingMinor === 0) {
    return `0 ${CURRENCY_CONFIGS[currency].symbolAr} (مسدّد بالكامل)`;
  }
  const absFormatted = formatMinorAmount(Math.abs(remainingMinor), currency, language);
  const statusTag = remainingMinor > 0 ? 'لك' : 'عليك';
  return `${absFormatted} (${statusTag})`;
}

export function executeAssistantAction(params: {
  action: ProposedAssistantAction;
  useCases: LedgerUseCases;
  db: LocalLedgerDatabase;
  snapshot: DatabaseSnapshot;
  language: Language;
}): {
  transactionId: string;
  voucher?: VoucherEntity;
  accountId: string;
  accountName: string;
  createdNewAccount: boolean;
  sequenceNumber: number;
  savedTransactionRef: AssistantTransactionRef;
  confirmationText: string;
} {
  const { action, useCases, db, snapshot, language } = params;
  const activeAccounts = snapshot.accounts.filter((a) => !a.archived);

  if (!(action.amount > 0) || !Number.isFinite(action.amount)) {
    throw new Error('المبلغ غير صالح، يرجى تحديد مبلغ صحيح أكبر من الصفر.');
  }

  const amountMinor = majorToMinorUnits(action.amount);
  const nowIso = new Date().toISOString();

  // Case 1: EDIT_TRANSACTION (in-place update, auto-updates its linked voucher)
  if (action.actionType === 'EDIT_TRANSACTION') {
    if (!action.editTransactionId) {
      throw new Error('تعذر العثور على رقم القيد المطلوب تعديله.');
    }

    const existingTx = snapshot.ledger_transactions.find((t) => t.id === action.editTransactionId);
    if (!existingTx) {
      throw new Error('القيد السابق لم يعد موجوداً في الدفتر.');
    }

    const existingAccount = existingTx.accountId
      ? snapshot.accounts.find((a) => a.id === existingTx.accountId)
      : undefined;
    if (!existingAccount) {
      throw new Error('تعذر العثور على الحساب المرتبط بالقيد السابق.');
    }

    const preserveCashAccountId =
      existingTx.cashAccountId && existingTx.currency === action.currency
        ? existingTx.cashAccountId
        : undefined;

    const savedTx = useCases.recordTransaction({
      id: existingTx.id,
      accountId: existingAccount.id,
      type: existingTx.type,
      direction: existingTx.direction,
      amountMinor,
      currency: action.currency,
      occurredAt: existingTx.occurredAt || nowIso,
      note: action.note || existingTx.note,
      cashAccountId: preserveCashAccountId,
      paymentMethod: action.paymentMethod ?? existingTx.paymentMethod ?? 'CASH',
      confirmCurrencyMismatch: true,
    });

    const freshSnap = db.getSnapshot();
    const balances = calculateAccountBalancesByCurrency(
      existingAccount.id,
      freshSnap.ledger_transactions
    );
    const remainingMinor = balances[action.currency] ?? 0;
    const voucher = (freshSnap.vouchers ?? []).find((v) => v.transactionId === savedTx.id);

    const formattedAmount = formatMinorAmount(amountMinor, action.currency, language);
    const remainingText = formatRemainingBalanceLabel(remainingMinor, action.currency, language);

    const savedTransactionRef: AssistantTransactionRef = {
      transactionId: savedTx.id,
      sequenceNumber: savedTx.sequenceNumber,
      accountId: existingAccount.id,
      accountName: existingAccount.name,
      type: savedTx.type === TransactionType.DEBT ? 'DEBT' : 'PAYMENT',
      direction: savedTx.direction as 'FOR_ME' | 'ON_ME' | 'IN' | 'OUT',
      amount: minorToMajorUnits(savedTx.amountMinor),
      currency: savedTx.currency,
      occurredAt: savedTx.occurredAt,
      note: savedTx.note,
    };

    return {
      transactionId: savedTx.id,
      voucher,
      accountId: existingAccount.id,
      accountName: existingAccount.name,
      createdNewAccount: false,
      sequenceNumber: savedTx.sequenceNumber,
      savedTransactionRef,
      confirmationText: [
        'تم تعديل القيد بنجاح:',
        `القيد رقم: #${savedTx.sequenceNumber}${voucher ? ` | السند: ${voucher.voucherNumber}` : ''}`,
        `الشخص: ${existingAccount.name}`,
        `المبلغ: ${formattedAmount}`,
        `المتبقي: ${remainingText}`,
      ].join('\n'),
    };
  }

  // Case 2: ADD_DEBT or RECORD_PAYMENT (auto-generates sequential voucher & debt link!)
  let targetAccount = action.matchedAccountId
    ? activeAccounts.find((a) => a.id === action.matchedAccountId)
    : undefined;

  if (!targetAccount) {
    const targetNorm = normalizeArabicName(action.accountName);
    targetAccount =
      activeAccounts.find((a) => normalizeArabicName(a.name) === targetNorm) ??
      activeAccounts.find(
        (a) =>
          normalizeArabicName(a.name).includes(targetNorm) ||
          targetNorm.includes(normalizeArabicName(a.name))
      );
  }

  let createdNewAccount = false;
  if (!targetAccount) {
    targetAccount = useCases.saveAccount({
      name: action.accountName.trim(),
      type: AccountType.CUSTOMER,
      currency: action.currency,
      enabledCurrencies: [action.currency],
      notes: 'أُضيف عبر مساعد وفّي',
    });
    createdNewAccount = true;
  }

  const isDebt = action.actionType === 'ADD_DEBT';
  const txType = isDebt ? TransactionType.DEBT : TransactionType.PAYMENT;
  const direction = isDebt
    ? action.debtDirection === 'FOR_ME'
      ? TransactionDirection.FOR_ME
      : TransactionDirection.ON_ME
    : action.paymentDirection === 'IN'
    ? TransactionDirection.IN
    : TransactionDirection.OUT;

  const savedTx = useCases.recordTransaction({
    accountId: targetAccount.id,
    type: txType,
    direction,
    amountMinor,
    currency: action.currency,
    occurredAt: nowIso,
    paymentMethod: action.paymentMethod ?? 'CASH',
    note:
      action.note ||
      (isDebt
        ? `دين عبر مساعد وفّي (${targetAccount.name})`
        : `سداد عبر مساعد وفّي (${targetAccount.name})`),
    confirmCurrencyMismatch: true,
  });

  const freshSnap = db.getSnapshot();
  const balances = calculateAccountBalancesByCurrency(
    targetAccount.id,
    freshSnap.ledger_transactions
  );
  const remainingMinor = balances[action.currency] ?? 0;
  const voucher = (freshSnap.vouchers ?? []).find((v) => v.transactionId === savedTx.id);

  const formattedAmount = formatMinorAmount(amountMinor, action.currency, language);
  const remainingText = formatRemainingBalanceLabel(remainingMinor, action.currency, language);

  const savedTransactionRef: AssistantTransactionRef = {
    transactionId: savedTx.id,
    sequenceNumber: savedTx.sequenceNumber,
    accountId: targetAccount.id,
    accountName: targetAccount.name,
    type: isDebt ? 'DEBT' : 'PAYMENT',
    direction: direction as 'FOR_ME' | 'ON_ME' | 'IN' | 'OUT',
    amount: minorToMajorUnits(savedTx.amountMinor),
    currency: savedTx.currency,
    occurredAt: savedTx.occurredAt,
    note: savedTx.note,
  };

  return {
    transactionId: savedTx.id,
    voucher,
    accountId: targetAccount.id,
    accountName: targetAccount.name,
    createdNewAccount,
    sequenceNumber: savedTx.sequenceNumber,
    savedTransactionRef,
    confirmationText: [
      isDebt ? 'تم تسجيل الدين وإصدار السند بنجاح:' : 'تم تسجيل السداد وإصدار السند بنجاح:',
      `القيد رقم: #${savedTx.sequenceNumber}${voucher ? ` | السند: ${voucher.voucherNumber}` : ''}`,
      `الشخص: ${targetAccount.name}${createdNewAccount ? ' (حساب جديد)' : ''}`,
      `المبلغ: ${formattedAmount}`,
      `المتبقي: ${remainingText}`,
    ].join('\n'),
  };
}
