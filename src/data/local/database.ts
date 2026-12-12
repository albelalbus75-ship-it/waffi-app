import {
  AppSettingsEntity,
  Currency,
  DatabaseSnapshot,
  Language,
  ThemeMode,
} from '../../domain/model/types';

export const DB_STORAGE_KEY = 'mizan_ledger_db_v1';
export const APP_VERSION = '1.0.0';
export const BACKUP_VERSION = 1;

export function createDefaultSettings(): AppSettingsEntity {
  return {
    id: 'singleton',
    onboardingCompleted: false,
    language: Language.AR,
    defaultCurrency: Currency.SAR,
    businessName: '',
    theme: ThemeMode.LIGHT,
    appLockEnabled: false,
    biometricEnabled: false,
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptySnapshot(): DatabaseSnapshot {
  return {
    accounts: [],
    ledger_transactions: [],
    attachments: [],
    cash_accounts: [],
    payment_promises: [],
    reminders: [],
    debt_receipts: [],
    vouchers: [],
    debt_payments: [],
    app_settings: createDefaultSettings(),
  };
}

/**
 * Local transactional storage adapter (equivalent to Room/SQLite local-first store).
 * Supports atomic read/write transactions and reactive subscriber notifications (Flow-like).
 * Can also run in-memory for automated unit tests without browser localStorage.
 */
export class LocalLedgerDatabase {
  private snapshot: DatabaseSnapshot;
  private listeners = new Set<(snap: DatabaseSnapshot) => void>();
  private readonly persistToStorage: boolean;

  constructor(options?: { inMemory?: boolean; initialSnapshot?: DatabaseSnapshot }) {
    this.persistToStorage = !(options?.inMemory ?? false);
    if (options?.initialSnapshot) {
      this.snapshot = structuredClone(options.initialSnapshot);
    } else if (this.persistToStorage && typeof window !== 'undefined') {
      this.snapshot = this.loadFromStorage();
    } else {
      this.snapshot = createEmptySnapshot();
    }
  }

  private loadFromStorage(): DatabaseSnapshot {
    try {
      const raw = window.localStorage.getItem(DB_STORAGE_KEY);
      if (!raw) return createEmptySnapshot();
      const parsed = JSON.parse(raw) as Partial<DatabaseSnapshot>;
      return {
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        ledger_transactions: Array.isArray(parsed.ledger_transactions)
          ? parsed.ledger_transactions
          : [],
        attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
        cash_accounts: Array.isArray(parsed.cash_accounts) ? parsed.cash_accounts : [],
        payment_promises: Array.isArray(parsed.payment_promises) ? parsed.payment_promises : [],
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
        debt_receipts: Array.isArray(parsed.debt_receipts) ? parsed.debt_receipts : [],
        vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
        debt_payments: Array.isArray(parsed.debt_payments) ? parsed.debt_payments : [],
        app_settings: parsed.app_settings
          ? { ...createDefaultSettings(), ...parsed.app_settings }
          : createDefaultSettings(),
      };
    } catch {
      return createEmptySnapshot();
    }
  }

  private saveToStorage(next: DatabaseSnapshot): void {
    if (!this.persistToStorage || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(next));
    } catch (err) {
      // Storage quota exceeded — throw explicit error so transaction rolls back
      throw new Error(
        err instanceof Error
          ? `فشل الحفظ المحلي: المساحة التخزينية ممتلئة (${err.message})`
          : 'فشل الحفظ المحلي: المساحة التخزينية ممتلئة'
      );
    }
  }

  public getSnapshot(): DatabaseSnapshot {
    return this.snapshot;
  }

  /**
   * Executes an atomic transaction on a cloned draft of the database.
   * If any exception occurs inside `mutator`, nothing is committed or persisted.
   */
  public runInTransaction<T>(mutator: (draft: DatabaseSnapshot) => T): T {
    const draft = structuredClone(this.snapshot);
    const result = mutator(draft);
    this.saveToStorage(draft);
    this.snapshot = draft;
    this.notify();
    return result;
  }

  public subscribe(listener: (snap: DatabaseSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function hashPin(pin: string): Promise<string> {
  const salted = `mizan_pin_salt_v1::${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback for non-secure contexts
  let hash = 0;
  for (let i = 0; i < salted.length; i++) {
    hash = (hash << 5) - hash + salted.charCodeAt(i);
    hash |= 0;
  }
  return `fallback_${Math.abs(hash).toString(16)}`;
}
