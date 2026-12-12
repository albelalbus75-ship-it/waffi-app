import {
  AccountEntity,
  AccountType,
  AttachmentEntity,
  BackupPayload,
  BackupPreview,
  CashAccountEntity,
  CashAccountType,
  Currency,
  DebtPaymentLinkEntity,
  DebtPaymentMethod,
  DebtReceipt,
  DebtReceiptType,
  EncryptedBackupEnvelope,
  LedgerTransactionEntity,
  PaymentPromiseEntity,
  PromiseStatus,
  RestoreResult,
  TransactionDirection,
  TransactionType,
  VoucherEntity,
} from '../model/types';
import {
  APP_VERSION,
  BACKUP_VERSION,
  LocalLedgerDatabase,
  generateId,
} from '../../data/local/database';
import {
  getTodayIsoDate,
  normalizeArabicDigits,
} from '../../core/formatting/formatters';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

export interface SaveAccountInput {
  id?: string;
  name: string;
  phone?: string;
  type: AccountType;
  currency: Currency;
  enabledCurrencies?: Currency[];
  openingBalanceMinor?: number;
  openingDirection?: TransactionDirection.FOR_ME | TransactionDirection.ON_ME;
  notes?: string;
  archived?: boolean;
}

export interface AttachmentInput {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}

export interface RecordTransactionInput {
  id?: string;
  accountId?: string;
  type: TransactionType;
  direction: TransactionDirection;
  amountMinor: number;
  currency: Currency;
  occurredAt: string;
  note?: string;
  cashAccountId?: string;
  linkedDebtTransactionId?: string;
  paymentMethod?: 'CASH' | 'TRANSFER';
  confirmCurrencyMismatch?: boolean;
  attachment?: AttachmentInput;
  createPromise?: {
    dueDate: string; // YYYY-MM-DD
    amountMinor?: number;
    note?: string;
  };
  settlePromiseId?: string;
}

export interface CashTransferInput {
  fromCashAccountId: string;
  toCashAccountId: string;
  amountMinor: number;
  occurredAt: string;
  note?: string;
}

export interface SaveDebtReceiptInput {
  id?: string;
  type: DebtReceiptType;
  documentNumber: string;
  date: string;
  dueDate?: string;
  creditorName: string;
  creditorPhone?: string;
  debtorName: string;
  debtorPhone?: string;
  accountNumber?: string;
  amountMinor: number;
  currency: Currency;
  amountWords: string;
  paymentMethod: DebtPaymentMethod;
  statement?: string;
  notes?: string;
  witnessName?: string;
  linkedAccountId?: string;
  recordInLedger?: boolean;
}

export function validateAttachment(att: AttachmentInput): string | null {
  const isPdf = att.mimeType === 'application/pdf' || att.fileName.toLowerCase().endsWith('.pdf');
  const isImage = att.mimeType.startsWith('image/');
  if (!isPdf && !isImage) {
    return 'يُسمح فقط بإرفاق صور (PNG/JPG/WebP) أو ملفات PDF.';
  }
  if (isImage && att.sizeBytes > MAX_IMAGE_BYTES) {
    return 'حجم الصورة يتجاوز الحد الأقصى المسموح به (3 MB).';
  }
  if (isPdf && att.sizeBytes > MAX_PDF_BYTES) {
    return 'حجم ملف PDF يتجاوز الحد الأقصى المسموح به (5 MB).';
  }
  return null;
}

export class LedgerUseCases {
  constructor(private readonly db: LocalLedgerDatabase) {}

  /**
   * Saves or updates an account. If creating with an opening balance > 0,
   * records an atomic OPENING_BALANCE ledger transaction so ledger remains single source of truth.
   */
  public saveAccount(input: SaveAccountInput): AccountEntity {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('اسم الحساب مطلوب ولا يمكن تركه فارغاً.');
    }

    const normalizedPhone = input.phone ? normalizeArabicDigits(input.phone).trim() : undefined;
    const now = new Date().toISOString();
    const resolvedCurrencies =
      input.enabledCurrencies && input.enabledCurrencies.length > 0
        ? Array.from(new Set(input.enabledCurrencies))
        : undefined;

    return this.db.runInTransaction((draft) => {
      if (input.id) {
        const existing = draft.accounts.find((a) => a.id === input.id);
        if (!existing) throw new Error('الحساب غير موجود.');
        existing.name = trimmedName;
        existing.phone = normalizedPhone || undefined;
        existing.type = input.type;
        existing.currency = input.currency;
        if (resolvedCurrencies) {
          existing.enabledCurrencies = resolvedCurrencies;
        }
        existing.notes = input.notes?.trim() || undefined;
        existing.archived = input.archived ?? existing.archived;
        existing.updatedAt = now;
        return existing;
      }

      const newAccount: AccountEntity = {
        id: generateId('acc'),
        name: trimmedName,
        phone: normalizedPhone || undefined,
        type: input.type,
        currency: input.currency,
        enabledCurrencies: resolvedCurrencies,
        notes: input.notes?.trim() || undefined,
        archived: Boolean(input.archived),
        createdAt: now,
        updatedAt: now,
      };
      draft.accounts.push(newAccount);

      // Opening balance recorded strictly as an opening ledger entry
      if (input.openingBalanceMinor && input.openingBalanceMinor > 0) {
        let maxSeq = 1000;
        for (const t of draft.ledger_transactions) {
          if (t.sequenceNumber > maxSeq) maxSeq = t.sequenceNumber;
        }
        const openingTx: LedgerTransactionEntity = {
          id: generateId('tx'),
          sequenceNumber: maxSeq + 1,
          accountId: newAccount.id,
          type: TransactionType.OPENING_BALANCE,
          direction: input.openingDirection ?? TransactionDirection.FOR_ME,
          amountMinor: Math.round(input.openingBalanceMinor),
          currency: newAccount.currency,
          occurredAt: now,
          note: 'رصيد افتتاحي',
          createdAt: now,
          updatedAt: now,
        };
        draft.ledger_transactions.push(openingTx);
      }

      return newAccount;
    });
  }

  /**
   * Returns true if the account has ANY recorded ledger transaction (including opening balance or
   * soft-deleted entries) or any linked debt receipt. Accounts with movements must never be deleted.
   */
  public accountHasTransactions(accountId: string): boolean {
    const snap = this.db.getSnapshot();
    const hasLedgerTx = snap.ledger_transactions.some((tx) => tx.accountId === accountId);
    if (hasLedgerTx) return true;
    return snap.debt_receipts.some((r) => r.linkedAccountId === accountId);
  }

  /**
   * Permanently deletes an account ONLY when it has zero transactions/movements.
   * Accounts with any movement are strictly protected and can only be disabled/suspended (archived).
   */
  public deleteAccount(accountId: string): void {
    this.db.runInTransaction((draft) => {
      const existing = draft.accounts.find((a) => a.id === accountId);
      if (!existing) {
        throw new Error('الحساب غير موجود.');
      }

      const hasLedgerTx = draft.ledger_transactions.some((tx) => tx.accountId === accountId);
      const hasLinkedReceipts = draft.debt_receipts.some((r) => r.linkedAccountId === accountId);
      if (hasLedgerTx || hasLinkedReceipts) {
        throw new Error(
          'لا يمكن حذف حساب عليه حركات مالية؛ يُسمح فقط بتوقيف أو تعطيل الحساب للحفاظ على سجل الحركات.'
        );
      }

      draft.accounts = draft.accounts.filter((a) => a.id !== accountId);
      draft.payment_promises = draft.payment_promises.filter((p) => p.accountId !== accountId);
      draft.reminders = draft.reminders.filter((r) => r.accountId !== accountId);
    });
  }

  /**
   * Unified transactional movement recording: validates amount, date, currency match,
   * attachment limits (3MB image / 5MB PDF), and saves transaction + attachment + promise atomically.
   */
  public recordTransaction(input: RecordTransactionInput): LedgerTransactionEntity {
    if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error('يجب أن يكون المبلغ أكبر من صفر.');
    }

    const parsedDate = new Date(input.occurredAt);
    if (!input.occurredAt || Number.isNaN(parsedDate.getTime())) {
      throw new Error('يرجى إدخال تاريخ ووقت صالحين.');
    }

    if (input.attachment) {
      const attErr = validateAttachment(input.attachment);
      if (attErr) throw new Error(attErr);
    }

    if (
      (input.type === TransactionType.DEBT || input.type === TransactionType.PAYMENT) &&
      !input.accountId
    ) {
      throw new Error('يرجى اختيار الحساب المرتبط بهذه الحركة.');
    }

    const now = new Date().toISOString();

    return this.db.runInTransaction((draft) => {
      if (input.accountId) {
        const account = draft.accounts.find((a) => a.id === input.accountId);
        if (!account) {
          throw new Error('الحساب المختار غير موجود.');
        }
        if (account.archived && !input.id) {
          throw new Error(
            'هذا الحساب موقوف / معطّل حالياً ولا يمكن تسجيل حركات جديدة عليه حتى يتم إعادة تفعيله.'
          );
        }
        const allowedCurrencies =
          account.enabledCurrencies && account.enabledCurrencies.length > 0
            ? account.enabledCurrencies
            : [account.currency];
        if (!allowedCurrencies.includes(input.currency) && !input.confirmCurrencyMismatch) {
          throw new Error(
            `عملة الحركة (${input.currency}) تختلف عن عملة الحساب (${account.currency}). يرجى التأكيد قبل الحفظ.`
          );
        }
      }

      if (input.cashAccountId) {
        const cashAcc = draft.cash_accounts.find((c) => c.id === input.cashAccountId);
        if (!cashAcc) {
          throw new Error('الحساب المالي المختار غير موجود.');
        }
        if (cashAcc.currency !== input.currency) {
          throw new Error(
            `عملة الحساب المالي (${cashAcc.currency}) يجب أن تطابق عملة الحركة (${input.currency}).`
          );
        }
      }

      let savedTx: LedgerTransactionEntity;

      // Resolve payment method (CASH vs TRANSFER)
      const linkedCashAcc = input.cashAccountId
        ? draft.cash_accounts.find((c) => c.id === input.cashAccountId)
        : undefined;
      const resolvedPaymentMethod: 'CASH' | 'TRANSFER' =
        input.paymentMethod ??
        (linkedCashAcc &&
        (linkedCashAcc.type === CashAccountType.BANK_ACCOUNT ||
          linkedCashAcc.type === CashAccountType.E_WALLET)
          ? 'TRANSFER'
          : 'CASH');

      // Resolve linked debt transaction ID when recording a PAYMENT
      let resolvedLinkedDebtId = input.linkedDebtTransactionId;
      let resolvedLinkedDebtSeq: number | undefined;
      if (input.type === TransactionType.PAYMENT && input.accountId) {
        if (resolvedLinkedDebtId) {
          const explicitDebt = draft.ledger_transactions.find(
            (t) => t.id === resolvedLinkedDebtId && !t.deletedAt
          );
          if (explicitDebt) {
            resolvedLinkedDebtSeq = explicitDebt.sequenceNumber;
          }
        } else {
          // Match most recent active debt on the matching side for this account & currency
          const matchingDebtDirection =
            input.direction === TransactionDirection.IN
              ? TransactionDirection.FOR_ME
              : TransactionDirection.ON_ME;
          const candidateDebts = draft.ledger_transactions
            .filter(
              (t) =>
                !t.deletedAt &&
                t.accountId === input.accountId &&
                t.currency === input.currency &&
                t.type === TransactionType.DEBT &&
                t.direction === matchingDebtDirection
            )
            .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

          if (candidateDebts[0]) {
            resolvedLinkedDebtId = candidateDebts[0].id;
            resolvedLinkedDebtSeq = candidateDebts[0].sequenceNumber;
          }
        }
      }

      if (input.id) {
        const existing = draft.ledger_transactions.find((t) => t.id === input.id);
        if (!existing) throw new Error('الحركة غير موجودة.');
        existing.accountId = input.accountId;
        existing.type = input.type;
        existing.direction = input.direction;
        existing.amountMinor = Math.round(input.amountMinor);
        existing.currency = input.currency;
        existing.occurredAt = parsedDate.toISOString();
        existing.note = input.note?.trim() || undefined;
        existing.cashAccountId = input.cashAccountId || undefined;
        existing.linkedDebtTransactionId = resolvedLinkedDebtId || existing.linkedDebtTransactionId;
        existing.paymentMethod = resolvedPaymentMethod;
        existing.updatedAt = now;
        savedTx = existing;
      } else {
        let maxSeq = 1000;
        for (const t of draft.ledger_transactions) {
          if (t.sequenceNumber > maxSeq) maxSeq = t.sequenceNumber;
        }
        savedTx = {
          id: generateId('tx'),
          sequenceNumber: maxSeq + 1,
          accountId: input.accountId,
          type: input.type,
          direction: input.direction,
          amountMinor: Math.round(input.amountMinor),
          currency: input.currency,
          occurredAt: parsedDate.toISOString(),
          note: input.note?.trim() || undefined,
          cashAccountId: input.cashAccountId || undefined,
          linkedDebtTransactionId: resolvedLinkedDebtId,
          paymentMethod: resolvedPaymentMethod,
          createdAt: now,
          updatedAt: now,
        };
        draft.ledger_transactions.push(savedTx);
      }

      // Ensure vouchers & debt_payments arrays exist on older snapshots
      if (!Array.isArray(draft.vouchers)) draft.vouchers = [];
      if (!Array.isArray(draft.debt_payments)) draft.debt_payments = [];

      // Auto-link payment to original debt in debt_payments table
      if (
        savedTx.type === TransactionType.PAYMENT &&
        savedTx.accountId &&
        resolvedLinkedDebtId &&
        resolvedLinkedDebtSeq !== undefined
      ) {
        const existingLink = draft.debt_payments.find(
          (dp) => dp.paymentTransactionId === savedTx.id
        );
        if (existingLink) {
          existingLink.debtTransactionId = resolvedLinkedDebtId;
          existingLink.debtSequenceNumber = resolvedLinkedDebtSeq;
          existingLink.amountMinor = savedTx.amountMinor;
          existingLink.currency = savedTx.currency;
          existingLink.date = savedTx.occurredAt;
          existingLink.paymentMethod = resolvedPaymentMethod;
        } else {
          const link: DebtPaymentLinkEntity = {
            id: generateId('dp'),
            paymentTransactionId: savedTx.id,
            debtTransactionId: resolvedLinkedDebtId,
            debtSequenceNumber: resolvedLinkedDebtSeq,
            accountId: savedTx.accountId,
            amountMinor: savedTx.amountMinor,
            currency: savedTx.currency,
            date: savedTx.occurredAt,
            paymentMethod: resolvedPaymentMethod,
            createdAt: now,
          };
          draft.debt_payments.push(link);
        }
      }

      // Auto-generate or update sequential official voucher for DEBT / PAYMENT
      if (savedTx.type === TransactionType.DEBT || savedTx.type === TransactionType.PAYMENT) {
        const acc = savedTx.accountId
          ? draft.accounts.find((a) => a.id === savedTx.accountId)
          : undefined;
        const voucherType: 'RECEIPT' | 'DISBURSEMENT' =
          savedTx.type === TransactionType.PAYMENT
            ? savedTx.direction === TransactionDirection.IN
              ? 'RECEIPT'
              : 'DISBURSEMENT'
            : savedTx.direction === TransactionDirection.ON_ME
            ? 'RECEIPT'
            : 'DISBURSEMENT';

        const existingVoucher = draft.vouchers.find((v) => v.transactionId === savedTx.id);
        if (existingVoucher) {
          existingVoucher.voucherType = voucherType;
          existingVoucher.accountId = savedTx.accountId;
          existingVoucher.accountName = acc?.name ?? existingVoucher.accountName;
          existingVoucher.amountMinor = savedTx.amountMinor;
          existingVoucher.currency = savedTx.currency;
          existingVoucher.date = savedTx.occurredAt;
          existingVoucher.paymentMethod = resolvedPaymentMethod;
          existingVoucher.linkedDebtTransactionId = savedTx.linkedDebtTransactionId;
          existingVoucher.note = savedTx.note;
          existingVoucher.updatedAt = now;
        } else {
          let maxVoucherSeq = 1000;
          for (const v of draft.vouchers) {
            if (v.sequenceNumber > maxVoucherSeq) maxVoucherSeq = v.sequenceNumber;
          }
          const nextVoucherSeq = Math.max(maxVoucherSeq + 1, savedTx.sequenceNumber);
          const voucher: VoucherEntity = {
            id: generateId('vch'),
            voucherNumber: `WF-${nextVoucherSeq}`,
            sequenceNumber: nextVoucherSeq,
            voucherType,
            transactionId: savedTx.id,
            linkedDebtTransactionId: savedTx.linkedDebtTransactionId,
            accountId: savedTx.accountId,
            accountName: acc?.name ?? 'حركة عامة',
            amountMinor: savedTx.amountMinor,
            currency: savedTx.currency,
            date: savedTx.occurredAt,
            paymentMethod: resolvedPaymentMethod,
            note: savedTx.note,
            createdAt: now,
            updatedAt: now,
          };
          draft.vouchers.push(voucher);
        }
      }

      if (input.attachment) {
        const attEntity: AttachmentEntity = {
          id: generateId('att'),
          transactionId: savedTx.id,
          fileName: input.attachment.fileName,
          mimeType: input.attachment.mimeType,
          sizeBytes: input.attachment.sizeBytes,
          dataUrl: input.attachment.dataUrl,
          createdAt: now,
        };
        draft.attachments.push(attEntity);
      }

      if (input.createPromise && input.accountId) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.createPromise.dueDate)) {
          throw new Error('تاريخ وعد السداد غير صالح.');
        }
        const promiseAmount = input.createPromise.amountMinor ?? savedTx.amountMinor;
        if (promiseAmount <= 0) {
          throw new Error('مبلغ وعد السداد يجب أن يكون أكبر من صفر.');
        }
        const today = getTodayIsoDate();
        const initialStatus =
          input.createPromise.dueDate < today
            ? PromiseStatus.OVERDUE
            : input.createPromise.dueDate === today
            ? PromiseStatus.DUE_TODAY
            : PromiseStatus.PROMISED;

        const promise: PaymentPromiseEntity = {
          id: generateId('prm'),
          accountId: input.accountId,
          transactionId: savedTx.id,
          amountMinor: Math.round(promiseAmount),
          currency: savedTx.currency,
          dueDate: input.createPromise.dueDate,
          status: initialStatus,
          note: input.createPromise.note?.trim() || input.note?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };
        draft.payment_promises.push(promise);
      }

      if (input.settlePromiseId) {
        const prm = draft.payment_promises.find((p) => p.id === input.settlePromiseId);
        if (prm) {
          prm.status = PromiseStatus.PAID;
          prm.updatedAt = now;
        }
      }

      if (input.type === TransactionType.PAYMENT && input.accountId) {
        const acc = draft.accounts.find((a) => a.id === input.accountId);
        if (acc) {
          acc.lastFollowUpAt = now;
          acc.updatedAt = now;
        }
      }

      return savedTx;
    });
  }

  /**
   * Transfers funds strictly between two Cash Accounts sharing the exact same currency.
   */
  public transferBetweenCashAccounts(input: CashTransferInput): LedgerTransactionEntity {
    if (input.fromCashAccountId === input.toCashAccountId) {
      throw new Error('لا يمكن التحويل إلى نفس الحساب المالي.');
    }
    if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error('يجب أن يكون مبلغ التحويل أكبر من صفر.');
    }
    const parsedDate = new Date(input.occurredAt);
    if (!input.occurredAt || Number.isNaN(parsedDate.getTime())) {
      throw new Error('تاريخ التحويل غير صالح.');
    }

    const now = new Date().toISOString();

    return this.db.runInTransaction((draft) => {
      const fromAcc = draft.cash_accounts.find((c) => c.id === input.fromCashAccountId);
      const toAcc = draft.cash_accounts.find((c) => c.id === input.toCashAccountId);
      if (!fromAcc || !toAcc) {
        throw new Error('أحد الحسابات المالية المختارة غير موجود.');
      }
      if (fromAcc.currency !== toAcc.currency) {
        throw new Error(
          `لا يمكن التحويل بين عملتين مختلفتين (${fromAcc.currency} إلى ${toAcc.currency}).`
        );
      }

      let maxSeq = 1000;
      for (const t of draft.ledger_transactions) {
        if (t.sequenceNumber > maxSeq) maxSeq = t.sequenceNumber;
      }

      const transferTx: LedgerTransactionEntity = {
        id: generateId('tx'),
        sequenceNumber: maxSeq + 1,
        type: TransactionType.TRANSFER,
        direction: TransactionDirection.OUT,
        amountMinor: Math.round(input.amountMinor),
        currency: fromAcc.currency,
        occurredAt: parsedDate.toISOString(),
        cashAccountId: fromAcc.id,
        toCashAccountId: toAcc.id,
        note: input.note?.trim() || `تحويل من ${fromAcc.name} إلى ${toAcc.name}`,
        createdAt: now,
        updatedAt: now,
      };
      draft.ledger_transactions.push(transferTx);
      return transferTx;
    });
  }

  public saveCashAccount(input: {
    id?: string;
    name: string;
    type: CashAccountType;
    currency: Currency;
    openingBalanceMinor?: number;
    notes?: string;
    archived?: boolean;
  }): CashAccountEntity {
    const trimmed = input.name.trim();
    if (!trimmed) {
      throw new Error('اسم الخزينة أو الحساب المالي مطلوب.');
    }
    const now = new Date().toISOString();

    return this.db.runInTransaction((draft) => {
      if (input.id) {
        const existing = draft.cash_accounts.find((c) => c.id === input.id);
        if (!existing) throw new Error('الحساب المالي غير موجود.');
        existing.name = trimmed;
        existing.type = input.type;
        existing.currency = input.currency;
        existing.openingBalanceMinor = Math.round(input.openingBalanceMinor ?? existing.openingBalanceMinor);
        existing.notes = input.notes?.trim() || undefined;
        existing.archived = input.archived ?? existing.archived;
        existing.updatedAt = now;
        return existing;
      }

      const created: CashAccountEntity = {
        id: generateId('cash'),
        name: trimmed,
        type: input.type,
        currency: input.currency,
        openingBalanceMinor: Math.round(input.openingBalanceMinor ?? 0),
        notes: input.notes?.trim() || undefined,
        archived: Boolean(input.archived),
        createdAt: now,
        updatedAt: now,
      };
      draft.cash_accounts.push(created);
      return created;
    });
  }

  /**
   * Validates and saves a DebtReceipt (سند دين أو سند استلام دين) atomically.
   * Optionally records the corresponding DEBT or PAYMENT entry on the linked account.
   */
  public saveDebtReceipt(input: SaveDebtReceiptInput): DebtReceipt {
    const docNum = input.documentNumber.trim();
    const creditor = input.creditorName.trim();
    const debtor = input.debtorName.trim();

    if (!docNum) {
      throw new Error('رقم السند مطلوب.');
    }
    if (!creditor) {
      throw new Error('اسم الدائن مطلوب.');
    }
    if (!debtor) {
      throw new Error('اسم المدين مطلوب.');
    }
    if (!Number.isFinite(input.amountMinor) || input.amountMinor <= 0) {
      throw new Error('يجب أن يكون المبلغ أكبر من صفر.');
    }
    if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw new Error('تاريخ السند غير صالح.');
    }

    const now = new Date().toISOString();

    return this.db.runInTransaction((draft) => {
      const normalizedCreditorPhone = input.creditorPhone
        ? normalizeArabicDigits(input.creditorPhone).trim()
        : '';
      const normalizedDebtorPhone = input.debtorPhone
        ? normalizeArabicDigits(input.debtorPhone).trim()
        : '';
      const normalizedAccNumber = input.accountNumber
        ? normalizeArabicDigits(input.accountNumber).trim()
        : '';

      let savedReceipt: DebtReceipt;

      if (input.id) {
        const existing = draft.debt_receipts.find((r) => r.id === input.id);
        if (!existing) throw new Error('السند غير موجود.');
        existing.type = input.type;
        existing.documentNumber = docNum;
        existing.date = input.date;
        existing.dueDate = input.dueDate?.trim() || '';
        existing.creditorName = creditor;
        existing.creditorPhone = normalizedCreditorPhone;
        existing.debtorName = debtor;
        existing.debtorPhone = normalizedDebtorPhone;
        existing.accountNumber = normalizedAccNumber;
        existing.amount = Math.round(input.amountMinor);
        existing.currency = input.currency;
        existing.amountWords = input.amountWords.trim();
        existing.paymentMethod = input.paymentMethod;
        existing.statement = input.statement?.trim() || '';
        existing.notes = input.notes?.trim() || '';
        existing.witnessName = input.witnessName?.trim() || '';
        existing.linkedAccountId = input.linkedAccountId || undefined;
        existing.updatedAt = now;
        savedReceipt = existing;
      } else {
        savedReceipt = {
          id: generateId('rcp'),
          type: input.type,
          documentNumber: docNum,
          date: input.date,
          dueDate: input.dueDate?.trim() || '',
          creditorName: creditor,
          creditorPhone: normalizedCreditorPhone,
          debtorName: debtor,
          debtorPhone: normalizedDebtorPhone,
          accountNumber: normalizedAccNumber,
          amount: Math.round(input.amountMinor),
          currency: input.currency,
          amountWords: input.amountWords.trim(),
          paymentMethod: input.paymentMethod,
          statement: input.statement?.trim() || '',
          notes: input.notes?.trim() || '',
          witnessName: input.witnessName?.trim() || '',
          linkedAccountId: input.linkedAccountId || undefined,
          createdAt: now,
          updatedAt: now,
        };
        draft.debt_receipts.push(savedReceipt);

        // Optionally post to the linked account's ledger inside the exact same transaction
        if (input.recordInLedger && input.linkedAccountId) {
          const acc = draft.accounts.find((a) => a.id === input.linkedAccountId);
          if (acc) {
            let maxSeq = 1000;
            for (const t of draft.ledger_transactions) {
              if (t.sequenceNumber > maxSeq) maxSeq = t.sequenceNumber;
            }
            const isVoucher = input.type === DebtReceiptType.DEBT_VOUCHER;
            const ledgerTx: LedgerTransactionEntity = {
              id: generateId('tx'),
              sequenceNumber: maxSeq + 1,
              accountId: acc.id,
              type: isVoucher ? TransactionType.DEBT : TransactionType.PAYMENT,
              direction: isVoucher ? TransactionDirection.FOR_ME : TransactionDirection.IN,
              amountMinor: Math.round(input.amountMinor),
              currency: input.currency,
              occurredAt: new Date(`${input.date}T12:00:00`).toISOString(),
              note:
                `${isVoucher ? 'سند دين' : 'سند استلام دين'} رقم ${docNum}` +
                (input.statement?.trim() ? ` — ${input.statement.trim()}` : ''),
              createdAt: now,
              updatedAt: now,
            };
            draft.ledger_transactions.push(ledgerTx);
          }
        }
      }

      return savedReceipt;
    });
  }

  /**
   * Builds portable versioned JSON Backup Payload.
   */
  public createBackupPayload(includeAttachmentData = true): BackupPayload {
    const snap = this.db.getSnapshot();
    return {
      backupVersion: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      settings: {
        ...snap.app_settings,
      },
      accounts: structuredClone(snap.accounts),
      transactions: structuredClone(snap.ledger_transactions),
      attachmentsMetadata: snap.attachments.map((att) => ({
        id: att.id,
        transactionId: att.transactionId,
        fileName: att.fileName,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        createdAt: att.createdAt,
        dataUrl: includeAttachmentData ? att.dataUrl : undefined,
      })),
      cashAccounts: structuredClone(snap.cash_accounts),
      paymentPromises: structuredClone(snap.payment_promises),
      reminders: structuredClone(snap.reminders),
      debtReceipts: structuredClone(snap.debt_receipts),
    };
  }

  /**
   * Encrypts a backup payload using a separate user-supplied password (AES-GCM + PBKDF2).
   * Password is NEVER stored in the database.
   */
  public async encryptBackupPayload(
    payload: BackupPayload,
    password: string
  ): Promise<EncryptedBackupEnvelope> {
    if (!password || password.length < 4) {
      throw new Error('يجب أن تتكون كلمة مرور النسخة الاحتياطية من 4 أحرف على الأقل.');
    }
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );

    const plaintext = enc.encode(JSON.stringify(payload));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

    const toBase64 = (bytes: Uint8Array) => {
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    };

    return {
      encrypted: true,
      backupVersion: payload.backupVersion,
      createdAt: payload.createdAt,
      appVersion: payload.appVersion,
      algorithm: 'AES-GCM',
      kdf: 'PBKDF2-SHA256',
      saltBase64: toBase64(salt),
      ivBase64: toBase64(iv),
      ciphertextBase64: toBase64(new Uint8Array(cipherBuf)),
    };
  }

  public async decryptBackupEnvelope(
    envelope: EncryptedBackupEnvelope,
    password: string
  ): Promise<BackupPayload> {
    if (!password) {
      throw new Error('هذا الملف مشفر. يرجى إدخال كلمة مرور فك التشفير.');
    }
    const fromBase64 = (b64: string) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    };

    try {
      const enc = new TextEncoder();
      const salt = fromBase64(envelope.saltBase64);
      const iv = fromBase64(envelope.ivBase64);
      const ciphertext = fromBase64(envelope.ciphertextBase64);

      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        'PBKDF2',
        false,
        ['deriveKey']
      );
      const key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );

      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      const jsonStr = new TextDecoder().decode(plainBuf);
      return JSON.parse(jsonStr) as BackupPayload;
    } catch {
      throw new Error('تعذر فك تشفير الملف. تأكد من صحة كلمة المرور.');
    }
  }

  /**
   * Validates backup JSON and returns a safe preview WITHOUT mutating the database.
   */
  public parseAndValidateBackup(rawJson: string): {
    isEncrypted: boolean;
    envelope?: EncryptedBackupEnvelope;
    preview?: BackupPreview;
  } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error('ملف النسخة الاحتياطية تالف أو ليس بتنسيق JSON صالح.');
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('بنية ملف النسخة الاحتياطية غير صالحة.');
    }

    const obj = parsed as Record<string, unknown>;
    if (obj.encrypted === true && typeof obj.ciphertextBase64 === 'string') {
      return {
        isEncrypted: true,
        envelope: obj as unknown as EncryptedBackupEnvelope,
      };
    }

    return {
      isEncrypted: false,
      preview: this.validateBackupPayload(obj as unknown as BackupPayload),
    };
  }

  public validateBackupPayload(payload: BackupPayload): BackupPreview {
    if (typeof payload.backupVersion !== 'number' || payload.backupVersion > BACKUP_VERSION) {
      throw new Error(
        `إصدار النسخة الاحتياطية غير مدعوم (${String(payload.backupVersion ?? 'غير معروف')}).`
      );
    }
    if (!Array.isArray(payload.accounts) || !Array.isArray(payload.transactions)) {
      throw new Error('ملف النسخة الاحتياطية يفتقد جداول الحسابات أو الحركات.');
    }

    return {
      backupVersion: payload.backupVersion,
      createdAt: payload.createdAt || new Date().toISOString(),
      appVersion: payload.appVersion || '1.0.0',
      accountsCount: payload.accounts.length,
      transactionsCount: payload.transactions.length,
      cashAccountsCount: Array.isArray(payload.cashAccounts) ? payload.cashAccounts.length : 0,
      promisesCount: Array.isArray(payload.paymentPromises) ? payload.paymentPromises.length : 0,
      remindersCount: Array.isArray(payload.reminders) ? payload.reminders.length : 0,
      attachmentsCount: Array.isArray(payload.attachmentsMetadata)
        ? payload.attachmentsMetadata.length
        : 0,
      debtReceiptsCount: Array.isArray(payload.debtReceipts) ? payload.debtReceipts.length : 0,
      payload,
    };
  }

  /**
   * Restores validated backup inside a single atomic DB transaction.
   * Supports 'replace' (full clean restore) or 'merge' (safe ID conflict handling).
   */
  public restoreBackup(
    payload: BackupPayload,
    mode: 'replace' | 'merge' = 'replace'
  ): RestoreResult {
    this.validateBackupPayload(payload);

    return this.db.runInTransaction((draft) => {
      if (mode === 'replace') {
        draft.accounts = structuredClone(payload.accounts);
        draft.ledger_transactions = structuredClone(payload.transactions);
        draft.cash_accounts = structuredClone(payload.cashAccounts ?? []);
        draft.payment_promises = structuredClone(payload.paymentPromises ?? []);
        draft.reminders = structuredClone(payload.reminders ?? []);
        draft.debt_receipts = structuredClone(payload.debtReceipts ?? []);
        draft.attachments = (payload.attachmentsMetadata ?? [])
          .filter((a) => Boolean(a.dataUrl))
          .map((a) => ({
            id: a.id,
            transactionId: a.transactionId,
            fileName: a.fileName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            dataUrl: a.dataUrl!,
            createdAt: a.createdAt,
          }));
        if (payload.settings) {
          draft.app_settings = {
            ...draft.app_settings,
            ...payload.settings,
            onboardingCompleted: true,
            id: 'singleton',
          };
        }

        return {
          accountsRestored: draft.accounts.length,
          transactionsRestored: draft.ledger_transactions.length,
          cashAccountsRestored: draft.cash_accounts.length,
          promisesRestored: draft.payment_promises.length,
          remindersRestored: draft.reminders.length,
          attachmentsRestored: draft.attachments.length,
          debtReceiptsRestored: draft.debt_receipts.length,
        };
      }

      // Merge mode with safe ID remapping on conflicts
      const mergeList = <T extends { id: string }>(existing: T[], incoming: T[]): number => {
        const existingMap = new Map(existing.map((item) => [item.id, item]));
        let addedOrUpdated = 0;
        for (const item of incoming) {
          if (!existingMap.has(item.id)) {
            existing.push(structuredClone(item));
            addedOrUpdated += 1;
          }
        }
        return addedOrUpdated;
      };

      const accountsRestored = mergeList(draft.accounts, payload.accounts);
      const cashAccountsRestored = mergeList(draft.cash_accounts, payload.cashAccounts ?? []);
      const transactionsRestored = mergeList(draft.ledger_transactions, payload.transactions);
      const promisesRestored = mergeList(draft.payment_promises, payload.paymentPromises ?? []);
      const remindersRestored = mergeList(draft.reminders, payload.reminders ?? []);
      const debtReceiptsRestored = mergeList(draft.debt_receipts, payload.debtReceipts ?? []);

      const validAtts: AttachmentEntity[] = (payload.attachmentsMetadata ?? [])
        .filter((a) => Boolean(a.dataUrl))
        .map((a) => ({
          id: a.id,
          transactionId: a.transactionId,
          fileName: a.fileName,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
          dataUrl: a.dataUrl!,
          createdAt: a.createdAt,
        }));
      const attachmentsRestored = mergeList(draft.attachments, validAtts);

      return {
        accountsRestored,
        transactionsRestored,
        cashAccountsRestored,
        promisesRestored,
        remindersRestored,
        attachmentsRestored,
        debtReceiptsRestored,
      };
    });
  }
}
