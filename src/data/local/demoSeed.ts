import {
  AccountType,
  CashAccountType,
  Currency,
  DebtPaymentMethod,
  DebtReceiptType,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import { amountMinorToArabicWords } from '../../core/formatting/arabicWords';
import { LocalLedgerDatabase, generateId } from './database';

function daysAgoIso(days: number, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
}

function offsetYmd(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Optional Debug/Preview demo data generator (strictly user-triggered, never injected without consent).
 * Strictly contains Accounts, Debts, Payments, Income, Expenses, Promises, Reminders, and Cash Accounts — ZERO inventory!
 */
export function seedOptionalDemoData(db: LocalLedgerDatabase): void {
  const now = new Date().toISOString();

  db.runInTransaction((draft) => {
    // 1. Cash Accounts (Vault, Bank, E-Wallet)
    const cashSarId = generateId('cash');
    const bankSarId = generateId('cash');
    const walletUsdId = generateId('cash');

    draft.cash_accounts.push(
      {
        id: cashSarId,
        name: 'الخزينة الرئيسية (نقد)',
        type: CashAccountType.CASH_VAULT,
        currency: Currency.SAR,
        openingBalanceMinor: 1250000, // 12,500 SAR
        notes: 'صندوق المحل اليومي',
        archived: false,
        createdAt: daysAgoIso(20),
        updatedAt: now,
      },
      {
        id: bankSarId,
        name: 'الحساب البنكي التجاري',
        type: CashAccountType.BANK_ACCOUNT,
        currency: Currency.SAR,
        openingBalanceMinor: 3400000, // 34,000 SAR
        notes: 'تحويلات العملاء والموردين',
        archived: false,
        createdAt: daysAgoIso(20),
        updatedAt: now,
      },
      {
        id: walletUsdId,
        name: 'محفظة الدولار الإلكترونية',
        type: CashAccountType.E_WALLET,
        currency: Currency.USD,
        openingBalanceMinor: 280000, // 2,800 USD
        notes: 'مقبوضات العقود والخدمات الإلكترونية',
        archived: false,
        createdAt: daysAgoIso(18),
        updatedAt: now,
      }
    );

    // 2. Accounts (Customers, Suppliers, Personal, General) across SAR, USD & YER
    const acc1 = generateId('acc');
    const acc2 = generateId('acc');
    const acc3 = generateId('acc');
    const acc4 = generateId('acc');
    const acc5 = generateId('acc');

    draft.accounts.push(
      {
        id: acc1,
        name: 'سليمان العتيبي',
        phone: '966501234567',
        type: AccountType.CUSTOMER,
        currency: Currency.SAR,
        notes: 'عميل دائم — تسوية أسبوعية',
        archived: false,
        lastFollowUpAt: daysAgoIso(4),
        createdAt: daysAgoIso(19),
        updatedAt: now,
      },
      {
        id: acc2,
        name: 'مؤسسة النور للتجارة',
        phone: '966559876543',
        type: AccountType.CUSTOMER,
        currency: Currency.SAR,
        notes: 'فواتير آجلة لمدة 15 يوماً',
        archived: false,
        lastFollowUpAt: daysAgoIso(2),
        createdAt: daysAgoIso(15),
        updatedAt: now,
      },
      {
        id: acc3,
        name: 'شركة الوفاء للتوريد',
        phone: '966543210987',
        type: AccountType.SUPPLIER,
        currency: Currency.SAR,
        notes: 'مورد رئيسي — الدفع عبر الحساب البنكي',
        archived: false,
        createdAt: daysAgoIso(17),
        updatedAt: now,
      },
      {
        id: acc4,
        name: 'طارق المنصور',
        phone: '967771234567',
        type: AccountType.CUSTOMER,
        currency: Currency.USD,
        notes: 'تعامل بالدولار الأمريكي والريال اليمني',
        archived: false,
        lastFollowUpAt: daysAgoIso(6),
        createdAt: daysAgoIso(14),
        updatedAt: now,
      },
      {
        id: acc5,
        name: 'مكتب الأفق للخدمات',
        phone: '966530011223',
        type: AccountType.GENERAL,
        currency: Currency.SAR,
        notes: 'صيانة وخدمات تشغيلية',
        archived: false,
        createdAt: daysAgoIso(10),
        updatedAt: now,
      }
    );

    // 3. Transactions (Ledger Source of Truth)
    let seq = 1001;
    const nextSeq = () => seq++;

    const tx1Id = generateId('tx');
    const tx2Id = generateId('tx');
    const tx3Id = generateId('tx');
    const tx4Id = generateId('tx');

    draft.ledger_transactions.push(
      {
        id: tx1Id,
        sequenceNumber: nextSeq(),
        accountId: acc1,
        type: TransactionType.DEBT,
        direction: TransactionDirection.FOR_ME,
        amountMinor: 420000, // 4,200 SAR
        currency: Currency.SAR,
        occurredAt: daysAgoIso(12, 11),
        note: 'دفعة أعمال شهرية على الحساب',
        createdAt: daysAgoIso(12, 11),
        updatedAt: daysAgoIso(12, 11),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        accountId: acc1,
        type: TransactionType.PAYMENT,
        direction: TransactionDirection.IN,
        amountMinor: 150000, // 1,500 SAR paid back -> remaining 2,700 SAR
        currency: Currency.SAR,
        occurredAt: daysAgoIso(5, 14),
        note: 'دفعة نقدية جزئية',
        cashAccountId: cashSarId,
        createdAt: daysAgoIso(5, 14),
        updatedAt: daysAgoIso(5, 14),
      },
      {
        id: tx2Id,
        sequenceNumber: nextSeq(),
        accountId: acc2,
        type: TransactionType.DEBT,
        direction: TransactionDirection.FOR_ME,
        amountMinor: 680000, // 6,800 SAR
        currency: Currency.SAR,
        occurredAt: daysAgoIso(8, 9),
        note: 'مستحقات عقد توريد خدمات',
        createdAt: daysAgoIso(8, 9),
        updatedAt: daysAgoIso(8, 9),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        accountId: acc3,
        type: TransactionType.DEBT,
        direction: TransactionDirection.ON_ME,
        amountMinor: 500000, // 5,000 SAR payable
        currency: Currency.SAR,
        occurredAt: daysAgoIso(7, 16),
        note: 'مستحقات مورد — سداد على دفعتين',
        createdAt: daysAgoIso(7, 16),
        updatedAt: daysAgoIso(7, 16),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        accountId: acc3,
        type: TransactionType.PAYMENT,
        direction: TransactionDirection.OUT,
        amountMinor: 200000, // 2,000 SAR paid -> remaining 3,000 SAR payable
        currency: Currency.SAR,
        occurredAt: daysAgoIso(3, 12),
        note: 'سداد الدفعة الأولى عبر البنك',
        cashAccountId: bankSarId,
        createdAt: daysAgoIso(3, 12),
        updatedAt: daysAgoIso(3, 12),
      },
      {
        id: tx3Id,
        sequenceNumber: nextSeq(),
        accountId: acc4,
        type: TransactionType.DEBT,
        direction: TransactionDirection.FOR_ME,
        amountMinor: 125000, // 1,250 USD
        currency: Currency.USD,
        occurredAt: daysAgoIso(9, 13),
        note: 'مستحقات مشروع تصميم وبرمجة',
        createdAt: daysAgoIso(9, 13),
        updatedAt: daysAgoIso(9, 13),
      },
      {
        id: tx4Id,
        sequenceNumber: nextSeq(),
        accountId: acc4,
        type: TransactionType.DEBT,
        direction: TransactionDirection.FOR_ME,
        amountMinor: 15000000, // 150,000 YER
        currency: Currency.YER,
        occurredAt: daysAgoIso(6, 10),
        note: 'رسوم خدمات محلية بالريال اليمني',
        createdAt: daysAgoIso(6, 10),
        updatedAt: daysAgoIso(6, 10),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        type: TransactionType.INCOME,
        direction: TransactionDirection.IN,
        amountMinor: 235000, // 2,350 SAR
        currency: Currency.SAR,
        occurredAt: daysAgoIso(2, 18),
        note: 'إيرادات نقدية يومية',
        cashAccountId: cashSarId,
        createdAt: daysAgoIso(2, 18),
        updatedAt: daysAgoIso(2, 18),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        accountId: acc5,
        type: TransactionType.EXPENSE,
        direction: TransactionDirection.OUT,
        amountMinor: 85000, // 850 SAR
        currency: Currency.SAR,
        occurredAt: daysAgoIso(1, 10),
        note: 'فاتورة كهرباء وصيانة شهرية',
        cashAccountId: cashSarId,
        createdAt: daysAgoIso(1, 10),
        updatedAt: daysAgoIso(1, 10),
      },
      {
        id: generateId('tx'),
        sequenceNumber: nextSeq(),
        type: TransactionType.TRANSFER,
        direction: TransactionDirection.OUT,
        amountMinor: 300000, // 3,000 SAR transfer from vault to bank
        currency: Currency.SAR,
        occurredAt: daysAgoIso(1, 15),
        cashAccountId: cashSarId,
        toCashAccountId: bankSarId,
        note: 'إيداع نقدي من الخزينة إلى الحساب البنكي',
        createdAt: daysAgoIso(1, 15),
        updatedAt: daysAgoIso(1, 15),
      }
    );

    // 4. Payment Promises (Overdue, Due Today, Upcoming)
    draft.payment_promises.push(
      {
        id: generateId('prm'),
        accountId: acc1,
        transactionId: tx1Id,
        amountMinor: 270000,
        currency: Currency.SAR,
        dueDate: offsetYmd(-3), // 3 days overdue
        status: PromiseStatus.OVERDUE,
        note: 'وعد بسداد المتبقي نهاية الأسبوع الماضي',
        createdAt: daysAgoIso(10),
        updatedAt: now,
      },
      {
        id: generateId('prm'),
        accountId: acc2,
        transactionId: tx2Id,
        amountMinor: 340000,
        currency: Currency.SAR,
        dueDate: offsetYmd(0), // Due today
        status: PromiseStatus.DUE_TODAY,
        note: 'الدفعة الأولى المستحقة اليوم',
        createdAt: daysAgoIso(6),
        updatedAt: now,
      },
      {
        id: generateId('prm'),
        accountId: acc4,
        transactionId: tx3Id,
        amountMinor: 125000,
        currency: Currency.USD,
        dueDate: offsetYmd(4), // Upcoming
        status: PromiseStatus.PROMISED,
        note: 'سداد إلكتروني بعد استلام الدفعة',
        createdAt: daysAgoIso(4),
        updatedAt: now,
      }
    );

    // 5. Reminders
    draft.reminders.push(
      {
        id: generateId('rem'),
        accountId: acc2,
        title: 'متابعة تحصيل دفعة مؤسسة النور اليوم',
        dueAt: daysAgoIso(0, 14),
        completed: false,
        createdAt: daysAgoIso(2),
      },
      {
        id: generateId('rem'),
        accountId: acc3,
        title: 'مراجعة كشف حساب شركة الوفاء قبل السداد',
        dueAt: daysAgoIso(-2, 11),
        completed: false,
        createdAt: daysAgoIso(1),
      }
    );

    // 6. Debt Receipts (سند دين / سند استلام دين)
    draft.debt_receipts.push(
      {
        id: generateId('rcpt'),
        type: DebtReceiptType.DEBT_VOUCHER,
        documentNumber: 'SD-1001',
        date: offsetYmd(-8),
        dueDate: offsetYmd(7),
        creditorName: draft.app_settings.businessName || 'مؤسسة ميزان التجارية',
        creditorPhone: '966500000000',
        debtorName: 'مؤسسة النور للتجارة',
        debtorPhone: '966559876543',
        accountNumber: 'ACC-102',
        amount: 680000,
        currency: Currency.SAR,
        amountWords: amountMinorToArabicWords(680000, Currency.SAR),
        paymentMethod: DebtPaymentMethod.INSTALLMENTS,
        statement: 'مستحقات عقد توريد خدمات واستشارات',
        notes: 'يسدد المبلغ في تاريخ الاستحقاق المتفق عليه',
        witnessName: 'عبدالله القحطاني',
        linkedAccountId: acc2,
        createdAt: daysAgoIso(8),
        updatedAt: now,
      },
      {
        id: generateId('rcpt'),
        type: DebtReceiptType.DEBT_RECEIPT,
        documentNumber: 'SR-1002',
        date: offsetYmd(-5),
        dueDate: offsetYmd(10),
        creditorName: draft.app_settings.businessName || 'مؤسسة ميزان التجارية',
        creditorPhone: '966500000000',
        debtorName: 'طارق المنصور',
        debtorPhone: '967771234567',
        accountNumber: 'ACC-104',
        amount: 15000000,
        currency: Currency.YER,
        amountWords: amountMinorToArabicWords(15000000, Currency.YER),
        paymentMethod: DebtPaymentMethod.CASH,
        statement: 'سند استلام دين مقابل خدمات محلية بالريال اليمني',
        notes: 'تم استلام المبلغ نقداً بحضور الشاهد',
        witnessName: 'محمد الحكيمي',
        linkedAccountId: acc4,
        createdAt: daysAgoIso(5),
        updatedAt: now,
      }
    );
  });
}
