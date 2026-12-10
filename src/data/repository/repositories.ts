import {
  AccountEntity,
  AppSettingsEntity,
  AttachmentEntity,
  CashAccountEntity,
  DebtReceipt,
  LedgerTransactionEntity,
  PaymentPromiseEntity,
  PromiseStatus,
  ReminderEntity,
} from '../../domain/model/types';
import { LocalLedgerDatabase } from '../local/database';

/**
 * Clean Repository Layer decoupling UI/Domain from LocalLedgerDatabase.
 * Designed so cloud sync or shared ledgers can be added later without rewriting screens.
 */

export class AccountRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getAll(): AccountEntity[] {
    return this.db.getSnapshot().accounts;
  }

  getById(id: string): AccountEntity | undefined {
    return this.db.getSnapshot().accounts.find((a) => a.id === id);
  }

  upsert(account: AccountEntity): AccountEntity {
    return this.db.runInTransaction((draft) => {
      const idx = draft.accounts.findIndex((a) => a.id === account.id);
      if (idx >= 0) {
        draft.accounts[idx] = account;
      } else {
        draft.accounts.push(account);
      }
      return account;
    });
  }

  setArchived(id: string, archived: boolean): void {
    this.db.runInTransaction((draft) => {
      const target = draft.accounts.find((a) => a.id === id);
      if (target) {
        target.archived = archived;
        target.updatedAt = new Date().toISOString();
      }
    });
  }

  hasTransactions(id: string): boolean {
    const snap = this.db.getSnapshot();
    return (
      snap.ledger_transactions.some((tx) => tx.accountId === id) ||
      snap.debt_receipts.some((r) => r.linkedAccountId === id)
    );
  }

  markFollowedUp(id: string, isoNow: string = new Date().toISOString()): void {
    this.db.runInTransaction((draft) => {
      const target = draft.accounts.find((a) => a.id === id);
      if (target) {
        target.lastFollowUpAt = isoNow;
        target.updatedAt = isoNow;
      }
    });
  }
}

export class LedgerRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getAllTransactions(): LedgerTransactionEntity[] {
    return this.db.getSnapshot().ledger_transactions;
  }

  getAttachments(): AttachmentEntity[] {
    return this.db.getSnapshot().attachments;
  }

  getNextSequenceNumber(transactions: LedgerTransactionEntity[]): number {
    let maxSeq = 1000;
    for (const tx of transactions) {
      if (tx.sequenceNumber > maxSeq) maxSeq = tx.sequenceNumber;
    }
    return maxSeq + 1;
  }

  softDeleteTransaction(id: string): void {
    this.db.runInTransaction((draft) => {
      const tx = draft.ledger_transactions.find((t) => t.id === id);
      if (tx) {
        tx.deletedAt = new Date().toISOString();
        tx.updatedAt = tx.deletedAt;
      }
    });
  }

  updateTransaction(updated: LedgerTransactionEntity): void {
    this.db.runInTransaction((draft) => {
      const idx = draft.ledger_transactions.findIndex((t) => t.id === updated.id);
      if (idx >= 0) {
        draft.ledger_transactions[idx] = {
          ...updated,
          updatedAt: new Date().toISOString(),
        };
      }
    });
  }
}

export class CollectionRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getPromises(): PaymentPromiseEntity[] {
    return this.db.getSnapshot().payment_promises;
  }

  upsertPromise(promise: PaymentPromiseEntity): PaymentPromiseEntity {
    return this.db.runInTransaction((draft) => {
      const idx = draft.payment_promises.findIndex((p) => p.id === promise.id);
      if (idx >= 0) {
        draft.payment_promises[idx] = promise;
      } else {
        draft.payment_promises.push(promise);
      }
      return promise;
    });
  }

  updatePromiseStatus(id: string, status: PromiseStatus): void {
    this.db.runInTransaction((draft) => {
      const item = draft.payment_promises.find((p) => p.id === id);
      if (item) {
        item.status = status;
        item.updatedAt = new Date().toISOString();
      }
    });
  }

  getReminders(): ReminderEntity[] {
    return this.db.getSnapshot().reminders;
  }

  upsertReminder(reminder: ReminderEntity): ReminderEntity {
    return this.db.runInTransaction((draft) => {
      const idx = draft.reminders.findIndex((r) => r.id === reminder.id);
      if (idx >= 0) {
        draft.reminders[idx] = reminder;
      } else {
        draft.reminders.push(reminder);
      }
      return reminder;
    });
  }

  toggleReminderCompleted(id: string): void {
    this.db.runInTransaction((draft) => {
      const rem = draft.reminders.find((r) => r.id === id);
      if (rem) rem.completed = !rem.completed;
    });
  }

  deleteReminder(id: string): void {
    this.db.runInTransaction((draft) => {
      draft.reminders = draft.reminders.filter((r) => r.id !== id);
    });
  }
}

export class FinanceRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getCashAccounts(): CashAccountEntity[] {
    return this.db.getSnapshot().cash_accounts;
  }

  upsertCashAccount(cashAccount: CashAccountEntity): CashAccountEntity {
    return this.db.runInTransaction((draft) => {
      const idx = draft.cash_accounts.findIndex((c) => c.id === cashAccount.id);
      if (idx >= 0) {
        draft.cash_accounts[idx] = cashAccount;
      } else {
        draft.cash_accounts.push(cashAccount);
      }
      return cashAccount;
    });
  }

  setCashAccountArchived(id: string, archived: boolean): void {
    this.db.runInTransaction((draft) => {
      const target = draft.cash_accounts.find((c) => c.id === id);
      if (target) {
        target.archived = archived;
        target.updatedAt = new Date().toISOString();
      }
    });
  }
}

export class DebtReceiptRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getAll(): DebtReceipt[] {
    return this.db.getSnapshot().debt_receipts;
  }

  getById(id: string): DebtReceipt | undefined {
    return this.db.getSnapshot().debt_receipts.find((r) => r.id === id);
  }

  getNextDocumentNumber(): string {
    const receipts = this.db.getSnapshot().debt_receipts;
    let maxNum = 1000;
    for (const r of receipts) {
      const digits = r.documentNumber.replace(/\D+/g, '');
      const parsed = parseInt(digits, 10);
      if (!Number.isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
    return `DR-${maxNum + 1}`;
  }

  upsert(receipt: DebtReceipt): DebtReceipt {
    return this.db.runInTransaction((draft) => {
      const idx = draft.debt_receipts.findIndex((r) => r.id === receipt.id);
      if (idx >= 0) {
        draft.debt_receipts[idx] = receipt;
      } else {
        draft.debt_receipts.push(receipt);
      }
      return receipt;
    });
  }

  delete(id: string): void {
    this.db.runInTransaction((draft) => {
      draft.debt_receipts = draft.debt_receipts.filter((r) => r.id !== id);
    });
  }
}

export class SettingsRepository {
  constructor(private readonly db: LocalLedgerDatabase) {}

  getSettings(): AppSettingsEntity {
    return this.db.getSnapshot().app_settings;
  }

  updateSettings(patch: Partial<AppSettingsEntity>): AppSettingsEntity {
    return this.db.runInTransaction((draft) => {
      draft.app_settings = {
        ...draft.app_settings,
        ...patch,
        id: 'singleton',
        updatedAt: new Date().toISOString(),
      };
      return draft.app_settings;
    });
  }
}
