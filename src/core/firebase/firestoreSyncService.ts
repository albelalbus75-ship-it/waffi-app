import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AccountEntity,
  AccountType,
  AppSettingsEntity,
  CashAccountEntity,
  CashAccountType,
  Currency,
  DatabaseSnapshot,
  Language,
  LedgerTransactionEntity,
  PaymentPromiseEntity,
  PromiseStatus,
  ReminderEntity,
  ThemeMode,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  firestoreDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';

// Blueprint-synchronized validation helpers (matches firebase-blueprint.json & firestore.rules)
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_CURRENCIES: readonly string[] = ['SAR', 'USD', 'YER'];
const VALID_ACCOUNT_TYPES: readonly string[] = [
  'CUSTOMER',
  'SUPPLIER',
  'EXPENSE_ACCOUNT',
  'REVENUE_ACCOUNT',
  'GENERAL',
  'PERSONAL',
];
const VALID_TX_TYPES: readonly string[] = [
  'DEBT',
  'PAYMENT',
  'INCOME',
  'EXPENSE',
  'TRANSFER',
  'OPENING_BALANCE',
];
const VALID_DIRECTIONS: readonly string[] = ['FOR_ME', 'ON_ME', 'IN', 'OUT'];
const VALID_CASH_TYPES: readonly string[] = ['CASH_VAULT', 'BANK_ACCOUNT', 'E_WALLET'];
const VALID_PROMISE_STATUSES: readonly string[] = [
  'DUE_TODAY',
  'OVERDUE',
  'PROMISED',
  'PAID',
  'CANCELLED',
];

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned && VALID_ID_REGEX.test(cleaned) ? cleaned : `id_${Date.now()}`;
}

function clampString(val: string | undefined, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function clampRequiredString(val: string | undefined, fallback: string, maxLen: number): string {
  const trimmed = typeof val === 'string' ? val.trim() : '';
  return (trimmed || fallback).slice(0, maxLen);
}

function toIsoString(ts: unknown, fallback: string): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string' && ts.length >= 8) {
    return ts;
  }
  return fallback;
}

export interface RemoteUserWorkspace {
  profile: {
    displayName: string;
    email: string;
    phone?: string;
    businessName?: string;
    defaultCurrency: Currency;
    language: Language;
    theme: ThemeMode;
  } | null;
  accounts: AccountEntity[];
  transactions: LedgerTransactionEntity[];
  cashAccounts: CashAccountEntity[];
  promises: PaymentPromiseEntity[];
  reminders: ReminderEntity[];
}

export interface SyncHashRegistry {
  profileHash: string;
  accounts: Map<string, string>;
  transactions: Map<string, string>;
  cashAccounts: Map<string, string>;
  promises: Map<string, string>;
  reminders: Map<string, string>;
  remotePromiseTerminalIds: Set<string>;
}

export function createEmptySyncRegistry(): SyncHashRegistry {
  return {
    profileHash: '',
    accounts: new Map(),
    transactions: new Map(),
    cashAccounts: new Map(),
    promises: new Map(),
    reminders: new Map(),
    remotePromiseTerminalIds: new Set(),
  };
}

/**
 * Ensures the parent `/users/{uid}` Master Workspace document exists in Firestore.
 * Must succeed before writing any subcollection documents (Master Gate invariant).
 */
export async function ensureUserWorkspaceProfile(
  user: User,
  settings: AppSettingsEntity,
  phone?: string
): Promise<void> {
  const uid = sanitizeId(user.uid);
  const userPath = `users/${uid}`;
  const userRef = doc(firestoreDb, 'users', uid);

  const displayName = clampRequiredString(
    user.displayName || user.email?.split('@')[0],
    'مستخدم وَفّي',
    120
  );
  const email = clampRequiredString(user.email || '', 'user@waffi.app', 160);
  const businessName = clampString(settings.businessName, 120);
  const cleanPhone = clampString(phone, 32);
  const defaultCurrency = VALID_CURRENCIES.includes(settings.defaultCurrency)
    ? settings.defaultCurrency
    : Currency.SAR;
  const language = settings.language === Language.EN ? Language.EN : Language.AR;
  const theme = settings.theme === ThemeMode.DARK ? ThemeMode.DARK : ThemeMode.LIGHT;

  let existsSnap = false;
  try {
    const snap = await getDoc(userRef);
    existsSnap = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!existsSnap) {
    const payload: Record<string, unknown> = {
      uid,
      displayName,
      email,
      role: 'owner',
      defaultCurrency,
      language,
      theme,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanPhone) payload.phone = cleanPhone;
    if (businessName) payload.businessName = businessName;

    try {
      await setDoc(userRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    const updatePayload: Record<string, unknown> = {
      displayName,
      email,
      defaultCurrency,
      language,
      theme,
      updatedAt: serverTimestamp(),
    };
    if (cleanPhone) updatePayload.phone = cleanPhone;
    if (businessName) updatePayload.businessName = businessName;

    try {
      await updateDoc(userRef, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }
}

/**
 * Pulls the authenticated user's complete workspace from Firestore using scoped,
 * limit-bounded one-time reads (`where('ownerId', '==', uid)`, `limit(400)`).
 */
export async function pullWorkspaceFromFirestore(uidRaw: string): Promise<RemoteUserWorkspace> {
  const uid = sanitizeId(uidRaw);
  const nowIso = new Date().toISOString();

  // 1. Read User Profile
  let profile: RemoteUserWorkspace['profile'] = null;
  const profilePath = `users/${uid}`;
  try {
    const profileSnap = await getDoc(doc(firestoreDb, 'users', uid));
    if (profileSnap.exists()) {
      const d = profileSnap.data();
      profile = {
        displayName: String(d.displayName || ''),
        email: String(d.email || ''),
        phone: typeof d.phone === 'string' ? d.phone : undefined,
        businessName: typeof d.businessName === 'string' ? d.businessName : undefined,
        defaultCurrency: VALID_CURRENCIES.includes(d.defaultCurrency)
          ? (d.defaultCurrency as Currency)
          : Currency.SAR,
        language: d.language === Language.EN ? Language.EN : Language.AR,
        theme: d.theme === ThemeMode.DARK ? ThemeMode.DARK : ThemeMode.LIGHT,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  // 2. Accounts
  const accountsPath = `users/${uid}/accounts`;
  let accounts: AccountEntity[] = [];
  try {
    const q = query(
      collection(firestoreDb, accountsPath),
      where('ownerId', '==', uid),
      limit(400)
    );
    const snap = await getDocs(q);
    accounts = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || ''),
        phone: typeof d.phone === 'string' ? d.phone : undefined,
        type: (VALID_ACCOUNT_TYPES.includes(d.type) ? d.type : AccountType.CUSTOMER) as AccountType,
        currency: (VALID_CURRENCIES.includes(d.currency) ? d.currency : Currency.SAR) as Currency,
        enabledCurrencies: Array.isArray(d.enabledCurrencies)
          ? (d.enabledCurrencies.filter((c: unknown) =>
              typeof c === 'string' && VALID_CURRENCIES.includes(c)
            ) as Currency[])
          : undefined,
        notes: typeof d.notes === 'string' ? d.notes : undefined,
        archived: Boolean(d.archived),
        lastFollowUpAt: typeof d.lastFollowUpAt === 'string' ? d.lastFollowUpAt : undefined,
        createdAt: toIsoString(d.createdAt, nowIso),
        updatedAt: toIsoString(d.updatedAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, accountsPath);
  }

  // 3. Transactions
  const txPath = `users/${uid}/transactions`;
  let transactions: LedgerTransactionEntity[] = [];
  try {
    const q = query(collection(firestoreDb, txPath), where('ownerId', '==', uid), limit(400));
    const snap = await getDocs(q);
    transactions = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        sequenceNumber: typeof d.sequenceNumber === 'number' ? Math.trunc(d.sequenceNumber) : 0,
        accountId: typeof d.accountId === 'string' ? d.accountId : undefined,
        type: (VALID_TX_TYPES.includes(d.type) ? d.type : TransactionType.DEBT) as TransactionType,
        direction: (VALID_DIRECTIONS.includes(d.direction)
          ? d.direction
          : TransactionDirection.FOR_ME) as TransactionDirection,
        amountMinor: typeof d.amountMinor === 'number' ? Math.max(0, Math.trunc(d.amountMinor)) : 0,
        currency: (VALID_CURRENCIES.includes(d.currency) ? d.currency : Currency.SAR) as Currency,
        occurredAt: typeof d.occurredAt === 'string' ? d.occurredAt : nowIso,
        note: typeof d.note === 'string' ? d.note : undefined,
        cashAccountId: typeof d.cashAccountId === 'string' ? d.cashAccountId : undefined,
        toCashAccountId: typeof d.toCashAccountId === 'string' ? d.toCashAccountId : undefined,
        deletedAt: typeof d.deletedAt === 'string' ? d.deletedAt : undefined,
        createdAt: toIsoString(d.createdAt, nowIso),
        updatedAt: toIsoString(d.updatedAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, txPath);
  }

  // 4. Cash Accounts
  const cashPath = `users/${uid}/cashAccounts`;
  let cashAccounts: CashAccountEntity[] = [];
  try {
    const q = query(collection(firestoreDb, cashPath), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    cashAccounts = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || ''),
        type: (VALID_CASH_TYPES.includes(d.type)
          ? d.type
          : CashAccountType.CASH_VAULT) as CashAccountType,
        currency: (VALID_CURRENCIES.includes(d.currency) ? d.currency : Currency.SAR) as Currency,
        openingBalanceMinor:
          typeof d.openingBalanceMinor === 'number' ? Math.trunc(d.openingBalanceMinor) : 0,
        notes: typeof d.notes === 'string' ? d.notes : undefined,
        archived: Boolean(d.archived),
        createdAt: toIsoString(d.createdAt, nowIso),
        updatedAt: toIsoString(d.updatedAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, cashPath);
  }

  // 5. Payment Promises
  const promisesPath = `users/${uid}/promises`;
  let promises: PaymentPromiseEntity[] = [];
  try {
    const q = query(
      collection(firestoreDb, promisesPath),
      where('ownerId', '==', uid),
      limit(300)
    );
    const snap = await getDocs(q);
    promises = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        accountId: String(d.accountId || ''),
        transactionId: typeof d.transactionId === 'string' ? d.transactionId : undefined,
        amountMinor: typeof d.amountMinor === 'number' ? Math.max(0, Math.trunc(d.amountMinor)) : 0,
        currency: (VALID_CURRENCIES.includes(d.currency) ? d.currency : Currency.SAR) as Currency,
        dueDate: typeof d.dueDate === 'string' ? d.dueDate : nowIso.slice(0, 10),
        status: (VALID_PROMISE_STATUSES.includes(d.status)
          ? d.status
          : PromiseStatus.PROMISED) as PromiseStatus,
        note: typeof d.note === 'string' ? d.note : undefined,
        createdAt: toIsoString(d.createdAt, nowIso),
        updatedAt: toIsoString(d.updatedAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, promisesPath);
  }

  // 6. Reminders
  const remindersPath = `users/${uid}/reminders`;
  let reminders: ReminderEntity[] = [];
  try {
    const q = query(
      collection(firestoreDb, remindersPath),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    reminders = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        accountId: typeof d.accountId === 'string' ? d.accountId : undefined,
        title: String(d.title || ''),
        dueAt: typeof d.dueAt === 'string' ? d.dueAt : nowIso,
        completed: Boolean(d.completed),
        createdAt: toIsoString(d.createdAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, remindersPath);
  }

  return { profile, accounts, transactions, cashAccounts, promises, reminders };
}

function buildAccountCreatePayload(uid: string, a: AccountEntity): Record<string, unknown> {
  const id = sanitizeId(a.id);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    name: clampRequiredString(a.name, 'حساب', 120),
    type: VALID_ACCOUNT_TYPES.includes(a.type) ? a.type : AccountType.CUSTOMER,
    currency: VALID_CURRENCIES.includes(a.currency) ? a.currency : Currency.SAR,
    archived: Boolean(a.archived),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const phone = clampString(a.phone, 32);
  if (phone) payload.phone = phone;
  const notes = clampString(a.notes, 500);
  if (notes) payload.notes = notes;
  const lastFollowUpAt = clampString(a.lastFollowUpAt, 40);
  if (lastFollowUpAt) payload.lastFollowUpAt = lastFollowUpAt;
  if (Array.isArray(a.enabledCurrencies) && a.enabledCurrencies.length > 0) {
    const validEnabled = Array.from(
      new Set(a.enabledCurrencies.filter((c) => VALID_CURRENCIES.includes(c)))
    ).slice(0, 3);
    if (validEnabled.length > 0) payload.enabledCurrencies = validEnabled;
  }
  return payload;
}

function buildAccountUpdatePayload(a: AccountEntity): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: clampRequiredString(a.name, 'حساب', 120),
    type: VALID_ACCOUNT_TYPES.includes(a.type) ? a.type : AccountType.CUSTOMER,
    currency: VALID_CURRENCIES.includes(a.currency) ? a.currency : Currency.SAR,
    archived: Boolean(a.archived),
    updatedAt: serverTimestamp(),
  };
  const phone = clampString(a.phone, 32);
  if (phone !== undefined) payload.phone = phone;
  const notes = clampString(a.notes, 500);
  if (notes !== undefined) payload.notes = notes;
  const lastFollowUpAt = clampString(a.lastFollowUpAt, 40);
  if (lastFollowUpAt !== undefined) payload.lastFollowUpAt = lastFollowUpAt;
  if (Array.isArray(a.enabledCurrencies) && a.enabledCurrencies.length > 0) {
    const validEnabled = Array.from(
      new Set(a.enabledCurrencies.filter((c) => VALID_CURRENCIES.includes(c)))
    ).slice(0, 3);
    if (validEnabled.length > 0) payload.enabledCurrencies = validEnabled;
  }
  return payload;
}

function buildTxCreatePayload(uid: string, tx: LedgerTransactionEntity): Record<string, unknown> {
  const id = sanitizeId(tx.id);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    sequenceNumber: Math.max(0, Math.trunc(tx.sequenceNumber || 0)),
    type: VALID_TX_TYPES.includes(tx.type) ? tx.type : TransactionType.DEBT,
    direction: VALID_DIRECTIONS.includes(tx.direction)
      ? tx.direction
      : TransactionDirection.FOR_ME,
    amountMinor: Math.max(0, Math.trunc(tx.amountMinor || 0)),
    currency: VALID_CURRENCIES.includes(tx.currency) ? tx.currency : Currency.SAR,
    occurredAt: clampRequiredString(tx.occurredAt, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const accountId = clampString(tx.accountId, 128);
  if (accountId) payload.accountId = accountId;
  const note = clampString(tx.note, 500);
  if (note) payload.note = note;
  const cashAccountId = clampString(tx.cashAccountId, 128);
  if (cashAccountId) payload.cashAccountId = cashAccountId;
  const toCashAccountId = clampString(tx.toCashAccountId, 128);
  if (toCashAccountId) payload.toCashAccountId = toCashAccountId;
  const deletedAt = clampString(tx.deletedAt, 40);
  if (deletedAt) payload.deletedAt = deletedAt;
  return payload;
}

function buildTxUpdatePayload(tx: LedgerTransactionEntity): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    sequenceNumber: Math.max(0, Math.trunc(tx.sequenceNumber || 0)),
    type: VALID_TX_TYPES.includes(tx.type) ? tx.type : TransactionType.DEBT,
    direction: VALID_DIRECTIONS.includes(tx.direction)
      ? tx.direction
      : TransactionDirection.FOR_ME,
    amountMinor: Math.max(0, Math.trunc(tx.amountMinor || 0)),
    currency: VALID_CURRENCIES.includes(tx.currency) ? tx.currency : Currency.SAR,
    occurredAt: clampRequiredString(tx.occurredAt, new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };
  const accountId = clampString(tx.accountId, 128);
  if (accountId !== undefined) payload.accountId = accountId;
  const note = clampString(tx.note, 500);
  if (note !== undefined) payload.note = note;
  const cashAccountId = clampString(tx.cashAccountId, 128);
  if (cashAccountId !== undefined) payload.cashAccountId = cashAccountId;
  const toCashAccountId = clampString(tx.toCashAccountId, 128);
  if (toCashAccountId !== undefined) payload.toCashAccountId = toCashAccountId;
  const deletedAt = clampString(tx.deletedAt, 40);
  if (deletedAt !== undefined) payload.deletedAt = deletedAt;
  return payload;
}

function buildCashCreatePayload(uid: string, c: CashAccountEntity): Record<string, unknown> {
  const id = sanitizeId(c.id);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    name: clampRequiredString(c.name, 'صندوق', 120),
    type: VALID_CASH_TYPES.includes(c.type) ? c.type : CashAccountType.CASH_VAULT,
    currency: VALID_CURRENCIES.includes(c.currency) ? c.currency : Currency.SAR,
    openingBalanceMinor: Math.trunc(c.openingBalanceMinor || 0),
    archived: Boolean(c.archived),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const notes = clampString(c.notes, 500);
  if (notes) payload.notes = notes;
  return payload;
}

function buildCashUpdatePayload(c: CashAccountEntity): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: clampRequiredString(c.name, 'صندوق', 120),
    type: VALID_CASH_TYPES.includes(c.type) ? c.type : CashAccountType.CASH_VAULT,
    currency: VALID_CURRENCIES.includes(c.currency) ? c.currency : Currency.SAR,
    openingBalanceMinor: Math.trunc(c.openingBalanceMinor || 0),
    archived: Boolean(c.archived),
    updatedAt: serverTimestamp(),
  };
  const notes = clampString(c.notes, 500);
  if (notes !== undefined) payload.notes = notes;
  return payload;
}

function buildPromiseCreatePayload(uid: string, p: PaymentPromiseEntity): Record<string, unknown> {
  const id = sanitizeId(p.id);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    accountId: clampRequiredString(p.accountId, 'unknown', 128),
    amountMinor: Math.max(0, Math.trunc(p.amountMinor || 0)),
    currency: VALID_CURRENCIES.includes(p.currency) ? p.currency : Currency.SAR,
    dueDate: clampRequiredString(p.dueDate, new Date().toISOString().slice(0, 10), 20),
    status: VALID_PROMISE_STATUSES.includes(p.status) ? p.status : PromiseStatus.PROMISED,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const transactionId = clampString(p.transactionId, 128);
  if (transactionId) payload.transactionId = transactionId;
  const note = clampString(p.note, 500);
  if (note) payload.note = note;
  return payload;
}

function buildPromiseUpdatePayload(p: PaymentPromiseEntity): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    accountId: clampRequiredString(p.accountId, 'unknown', 128),
    amountMinor: Math.max(0, Math.trunc(p.amountMinor || 0)),
    currency: VALID_CURRENCIES.includes(p.currency) ? p.currency : Currency.SAR,
    dueDate: clampRequiredString(p.dueDate, new Date().toISOString().slice(0, 10), 20),
    status: VALID_PROMISE_STATUSES.includes(p.status) ? p.status : PromiseStatus.PROMISED,
    updatedAt: serverTimestamp(),
  };
  const transactionId = clampString(p.transactionId, 128);
  if (transactionId !== undefined) payload.transactionId = transactionId;
  const note = clampString(p.note, 500);
  if (note !== undefined) payload.note = note;
  return payload;
}

function buildReminderCreatePayload(uid: string, r: ReminderEntity): Record<string, unknown> {
  const id = sanitizeId(r.id);
  const payload: Record<string, unknown> = {
    id,
    ownerId: uid,
    title: clampRequiredString(r.title, 'تذكير', 200),
    dueAt: clampRequiredString(r.dueAt, new Date().toISOString(), 40),
    completed: Boolean(r.completed),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const accountId = clampString(r.accountId, 128);
  if (accountId) payload.accountId = accountId;
  return payload;
}

function buildReminderUpdatePayload(r: ReminderEntity): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    title: clampRequiredString(r.title, 'تذكير', 200),
    dueAt: clampRequiredString(r.dueAt, new Date().toISOString(), 40),
    completed: Boolean(r.completed),
    updatedAt: serverTimestamp(),
  };
  const accountId = clampString(r.accountId, 128);
  if (accountId !== undefined) payload.accountId = accountId;
  return payload;
}

export function hashEntity(obj: unknown): string {
  return JSON.stringify(obj);
}

/**
 * Syncs only changed/added/deleted records from the local DatabaseSnapshot to Firestore.
 * Quota-efficient: skips unchanged documents completely.
 */
export async function syncDirtyEntitiesToFirestore(
  user: User,
  snapshot: DatabaseSnapshot,
  registry: SyncHashRegistry
): Promise<number> {
  const uid = sanitizeId(user.uid);
  let writes = 0;

  // 1. Sync User Profile settings if changed
  const profileKey = JSON.stringify({
    businessName: snapshot.app_settings.businessName,
    defaultCurrency: snapshot.app_settings.defaultCurrency,
    language: snapshot.app_settings.language,
    theme: snapshot.app_settings.theme,
  });
  if (registry.profileHash !== profileKey) {
    await ensureUserWorkspaceProfile(user, snapshot.app_settings);
    registry.profileHash = profileKey;
    writes++;
  }

  // Generic subcollection delta sync helper
  const syncCollection = async <T extends { id: string }>(
    subName: string,
    items: T[],
    hashMap: Map<string, string>,
    createBuilder: (item: T) => Record<string, unknown>,
    updateBuilder: (item: T) => Record<string, unknown>,
    skipUpdateIf?: (id: string) => boolean
  ) => {
    const currentIds = new Set<string>();
    for (const item of items) {
      const id = sanitizeId(item.id);
      currentIds.add(id);
      const nextHash = hashEntity(item);
      const prevHash = hashMap.get(id);
      if (prevHash === nextHash) continue;

      const docPath = `users/${uid}/${subName}/${id}`;
      const docRef = doc(firestoreDb, `users/${uid}/${subName}`, id);

      if (prevHash === undefined) {
        try {
          await setDoc(docRef, createBuilder(item));
          hashMap.set(id, nextHash);
          writes++;
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, docPath);
        }
      } else {
        if (skipUpdateIf?.(id)) {
          hashMap.set(id, nextHash);
          continue;
        }
        try {
          await updateDoc(docRef, updateBuilder(item));
          hashMap.set(id, nextHash);
          writes++;
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
    }

    // Delete removed records
    for (const oldId of Array.from(hashMap.keys())) {
      if (!currentIds.has(oldId)) {
        const docPath = `users/${uid}/${subName}/${oldId}`;
        try {
          await deleteDoc(doc(firestoreDb, `users/${uid}/${subName}`, oldId));
          hashMap.delete(oldId);
          writes++;
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      }
    }
  };

  await syncCollection(
    'accounts',
    snapshot.accounts,
    registry.accounts,
    (a) => buildAccountCreatePayload(uid, a),
    (a) => buildAccountUpdatePayload(a)
  );

  await syncCollection(
    'transactions',
    snapshot.ledger_transactions,
    registry.transactions,
    (tx) => buildTxCreatePayload(uid, tx),
    (tx) => buildTxUpdatePayload(tx)
  );

  await syncCollection(
    'cashAccounts',
    snapshot.cash_accounts,
    registry.cashAccounts,
    (c) => buildCashCreatePayload(uid, c),
    (c) => buildCashUpdatePayload(c)
  );

  await syncCollection(
    'promises',
    snapshot.payment_promises,
    registry.promises,
    (p) => buildPromiseCreatePayload(uid, p),
    (p) => buildPromiseUpdatePayload(p),
    (id) => registry.remotePromiseTerminalIds.has(id)
  );

  // Track any newly-terminal promises so we never violate terminal state locking on future edits
  for (const p of snapshot.payment_promises) {
    if (p.status === PromiseStatus.PAID || p.status === PromiseStatus.CANCELLED) {
      registry.remotePromiseTerminalIds.add(sanitizeId(p.id));
    }
  }

  await syncCollection(
    'reminders',
    snapshot.reminders,
    registry.reminders,
    (r) => buildReminderCreatePayload(uid, r),
    (r) => buildReminderUpdatePayload(r)
  );

  return writes;
}
