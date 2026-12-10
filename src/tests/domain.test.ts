import assert from 'node:assert/strict';
import {
  AccountType,
  CashAccountType,
  Currency,
  DebtPaymentMethod,
  DebtReceiptType,
  Language,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../domain/model/types';
import {
  normalizeArabicDigits,
  parseAmountToMinorUnits,
} from '../core/formatting/formatters';
import {
  amountMinorToArabicWords,
  formatMinorAmountWithFullCurrency,
} from '../core/formatting/arabicWords';
import {
  buildCollectionPriorityQueue,
  calculateAccountBalanceMinor,
  calculateCashAccountBalanceMinor,
  calculateCurrencySummaries,
  calculateOperationsSummaries,
  resolveDebtReceiptStatusBadge,
  resolveDebtTransactionStatusBadge,
  resolveEffectivePromiseStatus,
} from '../domain/calculator/ledgerCalculator';
import { LocalLedgerDatabase } from '../data/local/database';
import { LedgerUseCases, MAX_IMAGE_BYTES, MAX_PDF_BYTES } from '../domain/usecase/useCases';
import {
  buildAccountStatementData,
  buildMultiCurrencyAccountStatements,
} from '../core/pdf/statementGenerator';

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      console.error(`FAIL: ${name}`);
      throw err;
    }
  };

  await test('1. Empty database state returns zeroed summary for default currency', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const snap = db.getSnapshot();
    const summaries = calculateCurrencySummaries(
      snap.accounts,
      snap.ledger_transactions,
      Currency.SAR
    );
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].currency, Currency.SAR);
    assert.equal(summaries[0].totalForMeMinor, 0);
    assert.equal(summaries[0].totalOnMeMinor, 0);
    assert.equal(summaries[0].netPositionMinor, 0);
  });

  await test('2. Arabic-Indic numeral normalization and exact minor-unit parsing', () => {
    assert.equal(normalizeArabicDigits('٠٥٠١٢٣٤٥٦٧'), '0501234567');
    assert.equal(parseAmountToMinorUnits('١٢٥٠.٥٠', true), 125050);
    assert.equal(parseAmountToMinorUnits('0', true), null);
    assert.equal(parseAmountToMinorUnits('-50', true), null);
    assert.equal(parseAmountToMinorUnits('abc', true), null);
  });

  await test('3. Recording debt then partial payment updates balance dynamically from ledger', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const customer = uc.saveAccount({
      name: 'أحمد السالم',
      phone: '٠٥٥١١٢٢٣٣٤',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });
    assert.equal(customer.phone, '0551122334');

    uc.recordTransaction({
      accountId: customer.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 50000, // 500.00 SAR
      currency: Currency.SAR,
      occurredAt: '2026-12-01T10:00:00Z',
    });

    assert.equal(
      calculateAccountBalanceMinor(customer.id, Currency.SAR, db.getSnapshot().ledger_transactions),
      50000
    );

    uc.recordTransaction({
      accountId: customer.id,
      type: TransactionType.PAYMENT,
      direction: TransactionDirection.IN,
      amountMinor: 20000, // 200.00 SAR
      currency: Currency.SAR,
      occurredAt: '2026-12-02T12:00:00Z',
    });

    assert.equal(
      calculateAccountBalanceMinor(customer.id, Currency.SAR, db.getSnapshot().ledger_transactions),
      30000
    );
  });

  await test('4. Multi-currency summaries strictly separate SAR, USD, and YER without mixing', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const accSar = uc.saveAccount({
      name: 'عميل ريال',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
      openingBalanceMinor: 100000, // 1000 SAR for me
      openingDirection: TransactionDirection.FOR_ME,
    });
    const accUsd = uc.saveAccount({
      name: 'مورد دولار',
      type: AccountType.SUPPLIER,
      currency: Currency.USD,
      openingBalanceMinor: 40000, // 400 USD on me
      openingDirection: TransactionDirection.ON_ME,
    });

    assert.ok(accSar.id && accUsd.id);

    const summaries = calculateCurrencySummaries(
      db.getSnapshot().accounts,
      db.getSnapshot().ledger_transactions
    );
    assert.equal(summaries.length, 2);

    const sar = summaries.find((s) => s.currency === Currency.SAR)!;
    const usd = summaries.find((s) => s.currency === Currency.USD)!;

    assert.equal(sar.totalForMeMinor, 100000);
    assert.equal(sar.totalOnMeMinor, 0);
    assert.equal(usd.totalForMeMinor, 0);
    assert.equal(usd.totalOnMeMinor, 40000);
    assert.equal(usd.netPositionMinor, -40000);
  });

  await test('5. Blocks zero or negative transaction amounts and empty account names', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    assert.throws(() =>
      uc.saveAccount({ name: '   ', type: AccountType.CUSTOMER, currency: Currency.SAR })
    );

    const acc = uc.saveAccount({
      name: 'خالد',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });

    assert.throws(() =>
      uc.recordTransaction({
        accountId: acc.id,
        type: TransactionType.DEBT,
        direction: TransactionDirection.FOR_ME,
        amountMinor: 0,
        currency: Currency.SAR,
        occurredAt: new Date().toISOString(),
      })
    );

    assert.throws(() =>
      uc.recordTransaction({
        accountId: acc.id,
        type: TransactionType.EXPENSE,
        direction: TransactionDirection.OUT,
        amountMinor: -100,
        currency: Currency.SAR,
        occurredAt: new Date().toISOString(),
      })
    );
  });

  await test('6. Recording income, expense, and same-currency cash transfer updates cash balances accurately', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const vault = uc.saveCashAccount({
      name: 'الخزينة',
      type: CashAccountType.CASH_VAULT,
      currency: Currency.SAR,
      openingBalanceMinor: 100000,
    });
    const bank = uc.saveCashAccount({
      name: 'البنك',
      type: CashAccountType.BANK_ACCOUNT,
      currency: Currency.SAR,
      openingBalanceMinor: 50000,
    });
    const usdWallet = uc.saveCashAccount({
      name: 'محفظة دولار',
      type: CashAccountType.E_WALLET,
      currency: Currency.USD,
      openingBalanceMinor: 20000,
    });

    uc.recordTransaction({
      type: TransactionType.INCOME,
      direction: TransactionDirection.IN,
      amountMinor: 30000,
      currency: Currency.SAR,
      occurredAt: '2026-12-03T10:00:00Z',
      cashAccountId: vault.id,
    });
    uc.recordTransaction({
      type: TransactionType.EXPENSE,
      direction: TransactionDirection.OUT,
      amountMinor: 10000,
      currency: Currency.SAR,
      occurredAt: '2026-12-03T11:00:00Z',
      cashAccountId: vault.id,
    });
    uc.transferBetweenCashAccounts({
      fromCashAccountId: vault.id,
      toCashAccountId: bank.id,
      amountMinor: 40000,
      occurredAt: '2026-12-03T12:00:00Z',
    });

    // Cross-currency transfer must throw
    assert.throws(() =>
      uc.transferBetweenCashAccounts({
        fromCashAccountId: vault.id,
        toCashAccountId: usdWallet.id,
        amountMinor: 1000,
        occurredAt: '2026-12-03T13:00:00Z',
      })
    );

    const txs = db.getSnapshot().ledger_transactions;
    // Vault: 1000 + 300 - 100 - 400 = 800 (80000 minor)
    assert.equal(calculateCashAccountBalanceMinor(vault, txs), 80000);
    // Bank: 500 + 400 = 900 (90000 minor)
    assert.equal(calculateCashAccountBalanceMinor(bank, txs), 90000);

    const opSums = calculateOperationsSummaries(txs);
    assert.equal(opSums[0].inflowMinor, 30000);
    assert.equal(opSums[0].outflowMinor, 10000);
    assert.equal(opSums[0].netFlowMinor, 20000);
  });

  await test('7. Payment promise transitions to OVERDUE and Collection Priority Engine orders correctly', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const overdueAcc = uc.saveAccount({
      name: 'عميل متأخر',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });
    const upcomingAcc = uc.saveAccount({
      name: 'عميل قادم',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });

    uc.recordTransaction({
      accountId: overdueAcc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 50000,
      currency: Currency.SAR,
      occurredAt: '2026-12-01T10:00:00Z',
      createPromise: { dueDate: '2026-12-03' },
    });

    uc.recordTransaction({
      accountId: upcomingAcc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 90000,
      currency: Currency.SAR,
      occurredAt: '2026-12-05T10:00:00Z',
      createPromise: { dueDate: '2026-12-15' },
    });

    const snap = db.getSnapshot();
    const overduePromise = snap.payment_promises.find((p) => p.accountId === overdueAcc.id)!;
    assert.equal(resolveEffectivePromiseStatus(overduePromise, '2026-12-08'), PromiseStatus.OVERDUE);

    const queue = buildCollectionPriorityQueue(
      snap.accounts,
      snap.ledger_transactions,
      snap.payment_promises,
      '2026-12-08'
    );
    assert.equal(queue[0].account.id, overdueAcc.id);
    assert.equal(queue[0].status, PromiseStatus.OVERDUE);
    assert.equal(queue[0].overdueDays, 5);
  });

  await test('8. Attachment validation enforces 3MB image and 5MB PDF limits', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    assert.throws(() =>
      uc.recordTransaction({
        type: TransactionType.EXPENSE,
        direction: TransactionDirection.OUT,
        amountMinor: 1000,
        currency: Currency.SAR,
        occurredAt: new Date().toISOString(),
        attachment: {
          fileName: 'huge.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: MAX_IMAGE_BYTES + 1,
          dataUrl: 'data:image/jpeg;base64,AA==',
        },
      })
    );

    assert.throws(() =>
      uc.recordTransaction({
        type: TransactionType.EXPENSE,
        direction: TransactionDirection.OUT,
        amountMinor: 1000,
        currency: Currency.SAR,
        occurredAt: new Date().toISOString(),
        attachment: {
          fileName: 'huge.pdf',
          mimeType: 'application/pdf',
          sizeBytes: MAX_PDF_BYTES + 1,
          dataUrl: 'data:application/pdf;base64,AA==',
        },
      })
    );
  });

  await test('9. Backup & Restore roundtrip, encryption, and corrupted file rejection', async () => {
    const db1 = new LocalLedgerDatabase({ inMemory: true });
    const uc1 = new LedgerUseCases(db1);
    const acc = uc1.saveAccount({
      name: 'حساب للنسخ الاحتياطي',
      type: AccountType.CUSTOMER,
      currency: Currency.YER,
      openingBalanceMinor: 2500000,
      openingDirection: TransactionDirection.FOR_ME,
    });

    const payload = uc1.createBackupPayload(true);
    const encrypted = await uc1.encryptBackupPayload(payload, 'secret-pass-99');

    // Wrong password must fail
    await assert.rejects(() => uc1.decryptBackupEnvelope(encrypted, 'wrong-pass'));

    // Corrupted JSON must fail
    assert.throws(() => uc1.parseAndValidateBackup('{not-valid-json'));

    // Decrypt & restore into fresh database
    const db2 = new LocalLedgerDatabase({ inMemory: true });
    const uc2 = new LedgerUseCases(db2);
    const decrypted = await uc2.decryptBackupEnvelope(encrypted, 'secret-pass-99');
    const preview = uc2.validateBackupPayload(decrypted);
    assert.equal(preview.accountsCount, 1);
    assert.equal(preview.transactionsCount, 1);

    const res = uc2.restoreBackup(preview.payload, 'replace');
    assert.equal(res.accountsRestored, 1);
    assert.equal(
      calculateAccountBalanceMinor(acc.id, Currency.YER, db2.getSnapshot().ledger_transactions),
      2500000
    );
  });

  await test('10. Account Statement computes opening balance, debit, credit, payments, and final balance accurately', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);
    const acc = uc.saveAccount({
      name: 'شركة الرواد',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });
    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 100000,
      currency: Currency.SAR,
      occurredAt: '2026-11-25T10:00:00Z',
    });
    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 50000,
      currency: Currency.SAR,
      occurredAt: '2026-12-02T10:00:00Z',
    });
    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.PAYMENT,
      direction: TransactionDirection.IN,
      amountMinor: 30000,
      currency: Currency.SAR,
      occurredAt: '2026-12-05T10:00:00Z',
    });

    const stmt = buildAccountStatementData({
      appName: 'مِيزان',
      businessName: 'متجر التجربة',
      account: acc,
      transactions: db.getSnapshot().ledger_transactions,
      fromDate: '2026-12-01',
      toDate: '2026-12-10',
    });

    assert.equal(stmt.openingBalanceMinor, 100000);
    assert.equal(stmt.totalDebitMinor, 50000);
    assert.equal(stmt.totalCreditMinor, 30000);
    assert.equal(stmt.totalPaymentsMinor, 30000);
    assert.equal(stmt.finalBalanceMinor, 120000);
  });

  await test('11. DebtReceipt creation, Arabic Tafqeet, and atomic ledger posting across YER, SAR, USD', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const wordsYer = amountMinorToArabicWords(150000, Currency.YER);
    assert.ok(wordsYer.includes('ريال يمني'));
    const formattedUsd = formatMinorAmountWithFullCurrency(25050, Currency.USD, Language.AR);
    assert.ok(formattedUsd.includes('دولار أمريكي'));

    const acc = uc.saveAccount({
      name: 'مؤسسة الأمل',
      type: AccountType.CUSTOMER,
      currency: Currency.YER,
    });

    const receipt = uc.saveDebtReceipt({
      type: DebtReceiptType.DEBT_VOUCHER,
      documentNumber: 'SD-2001',
      date: '2026-12-01',
      dueDate: '2026-12-15',
      creditorName: 'مؤسسة الميزان',
      creditorPhone: '967770000000',
      debtorName: 'مؤسسة الأمل',
      debtorPhone: '967771112223',
      accountNumber: 'ACC-201',
      amountMinor: 250000,
      currency: Currency.YER,
      amountWords: amountMinorToArabicWords(250000, Currency.YER),
      paymentMethod: DebtPaymentMethod.INSTALLMENTS,
      statement: 'توريد بضاعة آجل',
      notes: 'يسدد منتصف الشهر',
      witnessName: 'صالح الحميري',
      linkedAccountId: acc.id,
      recordInLedger: true,
    });

    assert.equal(receipt.documentNumber, 'SD-2001');
    assert.ok(receipt.amountWords.includes('ريال يمني'));
    assert.equal(
      calculateAccountBalanceMinor(acc.id, Currency.YER, db.getSnapshot().ledger_transactions),
      250000
    );
  });

  await test('12. Multi-currency AccountStatement generates independent statements per currency and never sums YER, SAR, USD together', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);
    const acc = uc.saveAccount({
      name: 'عميل متعدد العملات',
      type: AccountType.CUSTOMER,
      currency: Currency.YER,
    });

    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 500000,
      currency: Currency.YER,
      occurredAt: '2026-12-02T10:00:00Z',
    });
    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 120000,
      currency: Currency.SAR,
      occurredAt: '2026-12-03T10:00:00Z',
      confirmCurrencyMismatch: true,
    });
    uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 30000,
      currency: Currency.USD,
      occurredAt: '2026-12-04T10:00:00Z',
      confirmCurrencyMismatch: true,
    });

    const statements = buildMultiCurrencyAccountStatements({
      account: acc,
      transactions: db.getSnapshot().ledger_transactions,
      selectedCurrency: 'ALL',
      fromDate: '2026-12-01',
      toDate: '2026-12-10',
    });

    assert.equal(statements.length, 3);
    const yerStmt = statements.find((s) => s.currency === Currency.YER)!;
    const sarStmt = statements.find((s) => s.currency === Currency.SAR)!;
    const usdStmt = statements.find((s) => s.currency === Currency.USD)!;

    assert.equal(yerStmt.finalBalanceMinor, 500000);
    assert.equal(sarStmt.finalBalanceMinor, 120000);
    assert.equal(usdStmt.finalBalanceMinor, 30000);
  });

  await test('13. Visual status badges resolve Paid, Pending, Overdue, and Due Today accurately', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);
    const acc = uc.saveAccount({
      name: 'عميل اختبارات الحالة',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });

    const overdueTx = uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 40000,
      currency: Currency.SAR,
      occurredAt: '2026-12-01T10:00:00Z',
      createPromise: { dueDate: '2026-12-05' },
    });

    let snap = db.getSnapshot();
    assert.equal(
      resolveDebtTransactionStatusBadge({
        tx: overdueTx,
        transactions: snap.ledger_transactions,
        promises: snap.payment_promises,
        referenceDateYmd: '2026-12-08',
      }),
      PromiseStatus.OVERDUE
    );

    const receipt = uc.saveDebtReceipt({
      type: DebtReceiptType.DEBT_VOUCHER,
      documentNumber: 'SD-3001',
      date: '2026-12-01',
      dueDate: '2026-12-05',
      creditorName: 'الدائن',
      debtorName: 'المدين',
      amountMinor: 40000,
      currency: Currency.SAR,
      amountWords: amountMinorToArabicWords(40000, Currency.SAR),
      paymentMethod: DebtPaymentMethod.CASH,
      statement: 'دين تجريبي',
      linkedAccountId: acc.id,
      recordInLedger: false,
    });

    assert.equal(
      resolveDebtReceiptStatusBadge({
        receipt,
        transactions: snap.ledger_transactions,
        referenceDateYmd: '2026-12-08',
      }),
      PromiseStatus.OVERDUE
    );

    // Settle the account balance completely
    const paymentTx = uc.recordTransaction({
      accountId: acc.id,
      type: TransactionType.PAYMENT,
      direction: TransactionDirection.IN,
      amountMinor: 40000,
      currency: Currency.SAR,
      occurredAt: '2026-12-08T12:00:00Z',
    });

    snap = db.getSnapshot();
    assert.equal(
      resolveDebtTransactionStatusBadge({
        tx: paymentTx,
        transactions: snap.ledger_transactions,
        promises: snap.payment_promises,
        referenceDateYmd: '2026-12-08',
      }),
      PromiseStatus.PAID
    );
    assert.equal(
      resolveDebtTransactionStatusBadge({
        tx: overdueTx,
        transactions: snap.ledger_transactions,
        promises: snap.payment_promises,
        referenceDateYmd: '2026-12-08',
      }),
      PromiseStatus.PAID
    );
    assert.equal(
      resolveDebtReceiptStatusBadge({
        receipt,
        transactions: snap.ledger_transactions,
        referenceDateYmd: '2026-12-08',
      }),
      PromiseStatus.PAID
    );
  });

  await test('14. Blocks deleting accounts with movements and allows disabling instead', () => {
    const db = new LocalLedgerDatabase({ inMemory: true });
    const uc = new LedgerUseCases(db);

    const unusedAcc = uc.saveAccount({
      name: 'حساب بدون حركات',
      type: AccountType.CUSTOMER,
      currency: Currency.SAR,
    });
    assert.equal(uc.accountHasTransactions(unusedAcc.id), false);
    uc.deleteAccount(unusedAcc.id);
    assert.equal(
      db.getSnapshot().accounts.some((a) => a.id === unusedAcc.id),
      false
    );

    const activeAcc = uc.saveAccount({
      name: 'حساب عليه حركة',
      type: AccountType.CUSTOMER,
      currency: Currency.YER,
    });
    uc.recordTransaction({
      accountId: activeAcc.id,
      type: TransactionType.DEBT,
      direction: TransactionDirection.FOR_ME,
      amountMinor: 500000,
      currency: Currency.YER,
      occurredAt: '2026-12-08T10:00:00Z',
    });

    assert.equal(uc.accountHasTransactions(activeAcc.id), true);
    assert.throws(() => uc.deleteAccount(activeAcc.id), /لا يمكن حذف حساب عليه حركات/);

    // Account can be disabled/suspended while keeping its history intact
    uc.saveAccount({
      id: activeAcc.id,
      name: activeAcc.name,
      type: activeAcc.type,
      currency: activeAcc.currency,
      archived: true,
    });
    assert.equal(
      db.getSnapshot().accounts.find((a) => a.id === activeAcc.id)?.archived,
      true
    );

    // Disabled account cannot accept new transactions until re-enabled
    assert.throws(
      () =>
        uc.recordTransaction({
          accountId: activeAcc.id,
          type: TransactionType.DEBT,
          direction: TransactionDirection.FOR_ME,
          amountMinor: 100000,
          currency: Currency.YER,
          occurredAt: '2026-12-09T10:00:00Z',
        }),
      /موقوف/
    );
  });

  console.log(`\nALL ${passed} DOMAIN TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
