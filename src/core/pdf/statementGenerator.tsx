import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileDown,
  FileSpreadsheet,
  Image as ImageIcon,
  Printer,
  RotateCcw,
  Share2,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  exportAccountStatementsToExcel,
  exportElementToPdf,
  exportElementToPng,
} from '../export/reportExporter';
import {
  AccountEntity,
  AccountStatement,
  AccountStatementRow,
  Currency,
  Language,
  LedgerTransactionEntity,
  PaymentPromiseEntity,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatDateDisplay,
  formatDateTimeDisplay,
  getTodayIsoDate,
} from '../formatting/formatters';
import {
  amountMinorToArabicWords,
  formatMinorAmountWithFullCurrency,
} from '../formatting/arabicWords';
import {
  getAccountTransactionDelta,
  resolveDebtTransactionStatusBadge,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../i18n/strings';
import { AppButton, AppModal, StatusChip, WaffiLogoMark } from '../designsystem/components';

export interface StatementThemeStyle {
  primaryHex: string;
  secondaryHex: string;
  softBgHex: string;
  borderHex: string;
}

export const DEFAULT_STATEMENT_THEME: StatementThemeStyle = {
  primaryHex: '#0B3D2E',
  secondaryHex: '#C9A227',
  softBgHex: '#F3F8F5',
  borderHex: '#C9A227',
};

export interface StatementData {
  appName: string;
  businessName: string;
  account: AccountEntity;
  currency: Currency;
  fromDate?: string;
  toDate?: string;
  openingBalanceMinor: number;
  rows: Array<{
    tx: LedgerTransactionEntity;
    debitMinor: number;
    creditMinor: number;
    runningBalanceMinor: number;
  }>;
  totalDebitMinor: number;
  totalCreditMinor: number;
  totalPaymentsMinor: number;
  finalBalanceMinor: number;
  generatedAtIso: string;
}

export function getCurrencySectionHeading(currency: Currency, language: Language): string {
  if (language === Language.AR) {
    const arMap: Record<Currency, string> = {
      [Currency.SAR]: 'كشف بالريال السعودي (SAR)',
      [Currency.YER]: 'كشف بالريال اليمني (YER)',
      [Currency.USD]: 'كشف بالدولار الأمريكي (USD)',
    };
    return arMap[currency];
  }
  return `Statement in ${CURRENCY_CONFIGS[currency].nameEn} (${currency})`;
}

export function getDisplayCurrencySummaryLabel(
  statements: AccountStatement[],
  language: Language
): string {
  const isAr = language === Language.AR;
  if (statements.length === 0) {
    return isAr ? 'غير محدد' : 'N/A';
  }
  if (statements.length === 1) {
    const st = statements[0];
    return `${isAr ? st.currencyNameAr : st.currencyNameEn} (${st.currency})`;
  }
  const names = statements.map((st) => st.currency).join(' / ');
  return isAr ? `متعدد العملات (${names})` : `Multi-Currency (${names})`;
}

/**
 * Builds an independent `AccountStatement` for a single specified currency.
 * Never sums different currencies together (YER, SAR, USD remain 100% independent).
 */
export function buildAccountStatementForCurrency(params: {
  account: AccountEntity;
  currency: Currency;
  transactions: LedgerTransactionEntity[];
  fromDate?: string;
  toDate?: string;
}): AccountStatement {
  const { account, currency, transactions, fromDate = '', toDate = '' } = params;
  const currCfg = CURRENCY_CONFIGS[currency];

  const accountTxs = transactions
    .filter((tx) => !tx.deletedAt && tx.accountId === account.id && tx.currency === currency)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  let openingBalanceMinor = 0;
  const inRangeTxs: LedgerTransactionEntity[] = [];

  for (const tx of accountTxs) {
    const ymd = tx.occurredAt.slice(0, 10);
    if (fromDate && ymd < fromDate) {
      openingBalanceMinor += getAccountTransactionDelta(tx);
      continue;
    }
    if (toDate && ymd > toDate) {
      continue;
    }
    if (!fromDate && tx.type === TransactionType.OPENING_BALANCE) {
      openingBalanceMinor += getAccountTransactionDelta(tx);
      continue;
    }
    inRangeTxs.push(tx);
  }

  let running = openingBalanceMinor;
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;
  let totalPaymentsMinor = 0;

  const statementRows: AccountStatementRow[] = inRangeTxs.map((tx) => {
    const delta = getAccountTransactionDelta(tx);
    const debitMinor = delta > 0 ? delta : 0;
    const creditMinor = delta < 0 ? Math.abs(delta) : 0;
    totalDebitMinor += debitMinor;
    totalCreditMinor += creditMinor;
    if (tx.type === TransactionType.PAYMENT) {
      totalPaymentsMinor += tx.amountMinor;
    }
    running += delta;
    return {
      transactionId: tx.id,
      sequenceNumber: tx.sequenceNumber,
      occurredAt: tx.occurredAt,
      type: tx.type,
      direction: tx.direction,
      note: tx.note || '',
      debitMinor,
      creditMinor,
      runningBalanceMinor: running,
    };
  });

  return {
    accountId: account.id,
    accountName: account.name,
    accountPhone: account.phone,
    currency,
    currencyNameAr: currCfg.nameAr,
    currencyNameEn: currCfg.nameEn,
    fromDate,
    toDate,
    openingBalanceMinor,
    totalDebitMinor,
    totalCreditMinor,
    totalPaymentsMinor,
    finalBalanceMinor: running,
    transactions: statementRows,
    generatedAtIso: new Date().toISOString(),
  };
}

/**
 * Builds independent AccountStatement objects per currency for a given account.
 * Never combines YER, SAR, and USD into a single total.
 */
export function buildMultiCurrencyAccountStatements(params: {
  account: AccountEntity;
  transactions: LedgerTransactionEntity[];
  selectedCurrency?: 'ALL' | Currency;
  fromDate?: string;
  toDate?: string;
}): AccountStatement[] {
  const { account, transactions, selectedCurrency = 'ALL', fromDate, toDate } = params;

  if (selectedCurrency !== 'ALL') {
    return [
      buildAccountStatementForCurrency({
        account,
        currency: selectedCurrency,
        transactions,
        fromDate,
        toDate,
      }),
    ];
  }

  // Find all currencies that have activity for this account, always including the account's default currency
  const activeCurrencies = new Set<Currency>([account.currency]);
  for (const tx of transactions) {
    if (!tx.deletedAt && tx.accountId === account.id) {
      activeCurrencies.add(tx.currency);
    }
  }

  return ALL_CURRENCIES.filter((c) => activeCurrencies.has(c)).map((currency) =>
    buildAccountStatementForCurrency({
      account,
      currency,
      transactions,
      fromDate,
      toDate,
    })
  );
}

/**
 * Legacy helper maintained for existing callers & unit tests.
 */
export function buildAccountStatementData(params: {
  appName: string;
  businessName: string;
  account: AccountEntity;
  currency?: Currency;
  transactions: LedgerTransactionEntity[];
  fromDate?: string;
  toDate?: string;
}): StatementData {
  const {
    appName,
    businessName,
    account,
    currency = account.currency,
    transactions,
    fromDate,
    toDate,
  } = params;

  const accountTxs = transactions
    .filter((tx) => !tx.deletedAt && tx.accountId === account.id && tx.currency === currency)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  let openingBalanceMinor = 0;
  const inRangeTxs: LedgerTransactionEntity[] = [];

  for (const tx of accountTxs) {
    const ymd = tx.occurredAt.slice(0, 10);
    if (fromDate && ymd < fromDate) {
      openingBalanceMinor += getAccountTransactionDelta(tx);
      continue;
    }
    if (toDate && ymd > toDate) {
      continue;
    }
    if (!fromDate && tx.type === TransactionType.OPENING_BALANCE) {
      openingBalanceMinor += getAccountTransactionDelta(tx);
      continue;
    }
    inRangeTxs.push(tx);
  }

  let running = openingBalanceMinor;
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;
  let totalPaymentsMinor = 0;

  const rows = inRangeTxs.map((tx) => {
    const delta = getAccountTransactionDelta(tx);
    const debitMinor = delta > 0 ? delta : 0;
    const creditMinor = delta < 0 ? Math.abs(delta) : 0;
    totalDebitMinor += debitMinor;
    totalCreditMinor += creditMinor;
    if (tx.type === TransactionType.PAYMENT) {
      totalPaymentsMinor += tx.amountMinor;
    }
    running += delta;
    return {
      tx,
      debitMinor,
      creditMinor,
      runningBalanceMinor: running,
    };
  });

  return {
    appName,
    businessName,
    account,
    currency,
    fromDate,
    toDate,
    openingBalanceMinor,
    rows,
    totalDebitMinor,
    totalCreditMinor,
    totalPaymentsMinor,
    finalBalanceMinor: running,
    generatedAtIso: new Date().toISOString(),
  };
}

/**
 * UnifiedAccountStatementDocument — Renders ONE single unified statement document:
 * 1. ONE header at the very start (App name, client name, phone, period, statement ref, print date, display currency)
 * 2. In the middle: ONE section per currency (clear currency title + its transactions table + its summary) WITHOUT repeating client/header
 * 3. ONE footer at the very end (Grand summary per currency independently without mixing + accountant/client signatures + statement note)
 */
export const UnifiedAccountStatementDocument: React.FC<{
  statements: AccountStatement[];
  appName: string;
  businessName?: string;
  language: Language;
  theme?: StatementThemeStyle;
  allTransactions?: LedgerTransactionEntity[];
  allPromises?: PaymentPromiseEntity[];
}> = ({
  statements,
  appName,
  businessName = '',
  language,
  theme = DEFAULT_STATEMENT_THEME,
  allTransactions = [],
  allPromises = [],
}) => {
  const isAr = language === Language.AR;
  const s = getStrings(language);
  const today = getTodayIsoDate();

  const txMap = useMemo(
    () => new Map(allTransactions.map((t) => [t.id, t])),
    [allTransactions]
  );

  if (statements.length === 0) {
    return null;
  }

  const primaryStmt = statements[0];
  const displayCurrencyLabel = getDisplayCurrencySummaryLabel(statements, language);
  const unifiedSerial = `STMT-${today.replace(/-/g, '')}-${(primaryStmt.accountId || '001')
    .slice(-4)
    .toUpperCase()}`;

  const formattedFromDate = primaryStmt.fromDate
    ? formatDateDisplay(primaryStmt.fromDate, language)
    : isAr
    ? 'من بداية التعامل'
    : 'From Beginning';

  const formattedToDate = primaryStmt.toDate
    ? formatDateDisplay(primaryStmt.toDate, language)
    : formatDateDisplay(today, language);

  return (
    <div
      style={{
        borderColor: theme.borderHex,
      }}
      className="bg-white text-slate-900 border-2 rounded-3xl overflow-hidden shadow-lg"
    >
      {/* Top Executive Ribbon Accent (Page 1 only) */}
      <div
        style={{
          background: `linear-gradient(90deg, ${theme.primaryHex} 0%, ${theme.secondaryHex} 100%)`,
        }}
        className="h-3 w-full"
      />

      <div className="p-5 sm:p-7 space-y-6">
        {/* ============================================================
            1. SINGLE UNIFIED HEADER (Appears ONCE on first page only)
           ============================================================ */}
        <header className="space-y-4">
          <div
            style={{
              borderBottomColor: theme.primaryHex,
            }}
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b-2"
          >
            <div className="flex items-start gap-3.5">
              <WaffiLogoMark size={48} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    style={{ color: theme.primaryHex }}
                    className="text-lg sm:text-xl font-extrabold tracking-tight"
                  >
                    {isAr ? 'وَفّي - كشف حساب' : 'وَفّي - كشف حساب (Waffi Statement)'}
                  </h1>
                  <span
                    style={{
                      backgroundColor: '#0B3D2E',
                      borderColor: '#C9A227',
                      color: '#C9A227',
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold border"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {s.appSubtitle}
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-600 mt-0.5">
                  {s.appName}
                  {businessName ? ` — ${businessName}` : ''}
                </div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
                  {isAr
                    ? `العميل: ${primaryStmt.accountName}`
                    : `Client: ${primaryStmt.accountName}`}
                </h2>
              </div>
            </div>

            {/* Unified Statement Metadata Box: Statement Number, Print Date, Display Currency */}
            <div
              style={{
                backgroundColor: theme.softBgHex,
                borderColor: theme.borderHex,
              }}
              className="border rounded-2xl p-3.5 text-xs space-y-1.5 min-w-[250px]"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">
                  {isAr ? 'رقم الكشف:' : 'Statement No:'}
                </span>
                <span className="font-num font-bold text-slate-900">{unifiedSerial}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">
                  {isAr ? 'تاريخ الطباعة (ميلادي):' : 'Print Date:'}
                </span>
                <span className="font-num font-bold text-slate-900">
                  {formatDateTimeDisplay(primaryStmt.generatedAtIso, language)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/80">
                <span className="text-slate-500 font-medium">
                  {isAr ? 'عملة العرض:' : 'Display Currency:'}
                </span>
                <span style={{ color: theme.primaryHex }} className="font-extrabold">
                  {displayCurrencyLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Client Info & Period Strip (Shown ONCE in the unified header) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-2xl overflow-hidden bg-slate-50/80 text-xs divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200">
            <div className="p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? 'اسم العميل / الحساب' : 'Client / Account Name'}
              </div>
              <div className="text-sm font-extrabold text-slate-900 mt-1 truncate">
                {primaryStmt.accountName}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? 'رقم الهاتف' : 'Phone Number'}
              </div>
              <div dir="ltr" className="text-sm font-bold font-num text-slate-900 mt-1 text-start">
                {primaryStmt.accountPhone || (isAr ? 'غير مسجل' : 'Not registered')}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? 'الفترة (من — إلى)' : 'Period (From — To)'}
              </div>
              <div className="text-xs font-bold font-num text-slate-900 mt-1">
                {formattedFromDate} ← {formattedToDate}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-semibold text-slate-500">
                {isAr ? 'عملة العرض' : 'Display Currency'}
              </div>
              <div style={{ color: theme.primaryHex }} className="text-xs font-extrabold mt-1">
                {displayCurrencyLabel}
              </div>
            </div>
          </div>
        </header>

        {/* ============================================================
            2. PER-CURRENCY SECTIONS (Middle: Title + Table + Currency Summary ONLY)
               NO client info or header repeated here. Flows naturally without forced page breaks.
           ============================================================ */}
        <div className="space-y-7">
          {statements.map((stmt, sectionIdx) => {
            const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
            const sectionHeading = getCurrencySectionHeading(stmt.currency, language);
            const directionWord =
              stmt.finalBalanceMinor > 0
                ? s.common.forMe
                : stmt.finalBalanceMinor < 0
                ? s.common.onMe
                : s.common.settled;

            return (
              <section
                key={stmt.currency}
                className="statement-currency-section space-y-3.5"
              >
                {/* Clear Section Title for this Currency */}
                <div
                  style={{
                    backgroundColor: theme.softBgHex,
                    borderColor: theme.borderHex,
                    borderInlineStartColor: theme.primaryHex,
                  }}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-s-4"
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: theme.primaryHex }}
                      className="w-6 h-6 rounded-lg text-white text-xs font-num font-bold inline-flex items-center justify-center shrink-0"
                    >
                      {sectionIdx + 1}
                    </span>
                    <h3
                      style={{ color: theme.primaryHex }}
                      className="text-sm sm:text-base font-extrabold"
                    >
                      {sectionHeading}
                    </h3>
                  </div>
                  <span className="text-[11px] font-bold text-slate-600 font-num">
                    {isAr
                      ? `عدد الحركات: ${stmt.transactions.length}`
                      : `Transactions: ${stmt.transactions.length}`}
                  </span>
                </div>

                {/* Transactions Table for THIS currency ONLY */}
                <div className="overflow-x-auto rounded-2xl border border-slate-300 shadow-2xs">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr
                        style={{
                          backgroundColor: theme.primaryHex,
                        }}
                        className="text-white"
                      >
                        <th className="py-2.5 px-3 text-start font-bold border-e border-white/15">
                          {isAr ? 'رقم القيد' : 'Ref #'}
                        </th>
                        <th className="py-2.5 px-3 text-start font-bold border-e border-white/15">
                          {isAr ? 'التاريخ الميلادي' : 'Date'}
                        </th>
                        <th className="py-2.5 px-3 text-start font-bold border-e border-white/15">
                          {isAr ? 'نوع الحركة والحالة' : 'Type & Status'}
                        </th>
                        <th className="py-2.5 px-3 text-start font-bold border-e border-white/15">
                          {isAr ? 'البيان والتفاصيل' : 'Statement / Details'}
                        </th>
                        <th className="py-2.5 px-3 text-end font-bold border-e border-white/15">
                          {isAr
                            ? `مدين / مبيعات (${currencyFullName})`
                            : `Debit (${currencyFullName})`}
                        </th>
                        <th className="py-2.5 px-3 text-end font-bold border-e border-white/15">
                          {isAr
                            ? `دائن / مسدد (${currencyFullName})`
                            : `Credit / Paid (${currencyFullName})`}
                        </th>
                        <th className="py-2.5 px-3 text-end font-bold">
                          {isAr
                            ? `الرصيد المتبقي (${currencyFullName})`
                            : `Balance (${currencyFullName})`}
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200">
                      {/* Opening Balance Row for this currency */}
                      <tr className="bg-slate-100/90 font-semibold text-slate-700">
                        <td className="py-2 px-3 font-num text-slate-500 border-e border-slate-200">
                          #0000
                        </td>
                        <td className="py-2 px-3 font-num whitespace-nowrap border-e border-slate-200">
                          {formattedFromDate}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap border-e border-slate-200">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-200 text-slate-800">
                            {isAr ? 'رصيد افتتاحي' : 'Opening Balance'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-700 border-e border-slate-200">
                          {isAr
                            ? `الرصيد الافتتاحي المرحّل بعملة ${currencyFullName}`
                            : `Opening balance brought forward in ${currencyFullName}`}
                        </td>
                        <td className="py-2 px-3 text-end font-num text-slate-400 border-e border-slate-200">
                          —
                        </td>
                        <td className="py-2 px-3 text-end font-num text-slate-400 border-e border-slate-200">
                          —
                        </td>
                        <td className="py-2 px-3 text-end font-num font-extrabold text-slate-900 whitespace-nowrap">
                          {formatMinorAmountWithFullCurrency(
                            stmt.openingBalanceMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                      </tr>

                      {stmt.transactions.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-500">
                            {isAr
                              ? `لا توجد حركات مسجلة بعملة ${currencyFullName} خلال الفترة المحددة.`
                              : `No transactions recorded in ${currencyFullName} during this period.`}
                          </td>
                        </tr>
                      ) : (
                        stmt.transactions.map((row, rowIdx) => {
                          const rawTx = txMap.get(row.transactionId);
                          const statusBadge =
                            rawTx && allTransactions.length > 0
                              ? resolveDebtTransactionStatusBadge({
                                  tx: rawTx,
                                  promises: allPromises,
                                  transactions: allTransactions,
                                  referenceDateYmd: today,
                                })
                              : row.type === TransactionType.PAYMENT
                              ? PromiseStatus.PAID
                              : 'PENDING';

                          return (
                            <tr
                              key={row.transactionId}
                              className={
                                rowIdx % 2 === 0
                                  ? 'bg-white hover:bg-blue-50/40'
                                  : 'bg-slate-50/60 hover:bg-blue-50/40'
                              }
                            >
                              <td className="py-2 px-3 font-num font-semibold text-slate-600 border-e border-slate-200">
                                #{row.sequenceNumber}
                              </td>
                              <td className="py-2 px-3 font-num font-semibold text-slate-800 whitespace-nowrap border-e border-slate-200">
                                {formatDateDisplay(row.occurredAt, language)}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap border-e border-slate-200">
                                <div className="inline-flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900">
                                    {s.transactionTypes[row.type]}
                                  </span>
                                  {statusBadge && (
                                    <StatusChip status={statusBadge} language={language} />
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-slate-700 max-w-[260px] border-e border-slate-200">
                                {row.note || '—'}
                              </td>
                              <td className="py-2 px-3 text-end font-num font-bold text-emerald-700 whitespace-nowrap border-e border-slate-200">
                                {row.debitMinor > 0
                                  ? formatMinorAmountWithFullCurrency(
                                      row.debitMinor,
                                      stmt.currency,
                                      language
                                    )
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-end font-num font-bold text-red-600 whitespace-nowrap border-e border-slate-200">
                                {row.creditMinor > 0
                                  ? formatMinorAmountWithFullCurrency(
                                      row.creditMinor,
                                      stmt.currency,
                                      language
                                    )
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-end font-num font-extrabold text-slate-900 whitespace-nowrap">
                                {formatMinorAmountWithFullCurrency(
                                  row.runningBalanceMinor,
                                  stmt.currency,
                                  language
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Summary Strip for THIS Currency ONLY (Sales/Debit, Paid/Credit, Remaining Balance) */}
                <div className="statement-avoid-break space-y-2">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/90">
                      <div className="text-[11px] font-semibold text-slate-500">
                        {isAr ? 'الرصيد الافتتاحي' : 'Opening Balance'}
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold font-num text-slate-900 mt-1">
                        {formatMinorAmountWithFullCurrency(
                          stmt.openingBalanceMinor,
                          stmt.currency,
                          language
                        )}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/70">
                      <div className="text-[11px] font-bold text-emerald-900">
                        {isAr ? 'إجمالي المبيعات / المدين' : 'Total Sales / Debit'}
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold font-num text-emerald-700 mt-1">
                        {formatMinorAmountWithFullCurrency(
                          stmt.totalDebitMinor,
                          stmt.currency,
                          language
                        )}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-red-200 bg-red-50/70">
                      <div className="text-[11px] font-bold text-red-900">
                        {isAr ? 'إجمالي المسدد / الدائن' : 'Total Paid / Credit'}
                      </div>
                      <div className="text-xs sm:text-sm font-extrabold font-num text-red-600 mt-1">
                        {formatMinorAmountWithFullCurrency(
                          stmt.totalCreditMinor,
                          stmt.currency,
                          language
                        )}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: theme.softBgHex,
                        borderColor: theme.borderHex,
                      }}
                      className="p-3 rounded-xl border-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          style={{ color: theme.primaryHex }}
                          className="text-[11px] font-extrabold"
                        >
                          {isAr ? 'الرصيد المتبقي لهذه العملة' : 'Remaining Balance'}
                        </span>
                        <span
                          style={{ backgroundColor: theme.primaryHex }}
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white"
                        >
                          {directionWord}
                        </span>
                      </div>
                      <div
                        style={{ color: theme.primaryHex }}
                        className="text-xs sm:text-sm font-extrabold font-num mt-1"
                      >
                        {formatMinorAmountWithFullCurrency(
                          Math.abs(stmt.finalBalanceMinor),
                          stmt.currency,
                          language
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Arabic Tafqeet for this currency */}
                  <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-500 font-semibold">
                      {isAr
                        ? `الرصيد المتبقي كتابةً (${currencyFullName}):`
                        : `Remaining Balance in Words (${currencyFullName}):`}
                    </span>
                    <strong style={{ color: theme.primaryHex }} className="font-extrabold">
                      {amountMinorToArabicWords(Math.abs(stmt.finalBalanceMinor), stmt.currency)} (
                      {directionWord})
                    </strong>
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* ============================================================
            3. SINGLE UNIFIED FOOTER (Appears ONCE on the very last page)
               - Independent Grand Totals per Currency (NEVER mixed!)
               - Signatures: Accountant / Client + Seal
               - Statement Note
           ============================================================ */}
        <footer className="statement-avoid-break space-y-5 pt-5 border-t-2 border-slate-300">
          {/* Independent Grand Totals Summary Table (Strictly separated per currency) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                style={{ color: theme.primaryHex }}
                className="text-sm font-extrabold"
              >
                {isAr
                  ? 'الإجمالي العام لكل عملة بشكل مستقل (دون جمع أو تحويل بين العملات)'
                  : 'Grand Summary by Currency (Strictly Independent — No Currency Mixing)'}
              </h3>
              <span className="text-[11px] font-semibold text-slate-500">
                {isAr
                  ? `${statements.length} عملة مستقلة`
                  : `${statements.length} independent currenc${statements.length > 1 ? 'ies' : 'y'}`}
              </span>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-300">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr
                    style={{
                      backgroundColor: theme.softBgHex,
                      color: theme.primaryHex,
                    }}
                    className="border-b border-slate-300"
                  >
                    <th className="py-2.5 px-3 text-start font-extrabold border-e border-slate-200">
                      {isAr ? 'العملة' : 'Currency'}
                    </th>
                    <th className="py-2.5 px-3 text-end font-extrabold border-e border-slate-200">
                      {isAr ? 'الرصيد الافتتاحي' : 'Opening Balance'}
                    </th>
                    <th className="py-2.5 px-3 text-end font-extrabold border-e border-slate-200">
                      {isAr ? 'إجمالي المبيعات / المدين' : 'Total Sales / Debit'}
                    </th>
                    <th className="py-2.5 px-3 text-end font-extrabold border-e border-slate-200">
                      {isAr ? 'إجمالي المسدد / الدائن' : 'Total Paid / Credit'}
                    </th>
                    <th className="py-2.5 px-3 text-end font-extrabold">
                      {isAr ? 'الرصيد النهائي المتبقي' : 'Final Remaining Balance'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {statements.map((stmt) => {
                    const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
                    const directionWord =
                      stmt.finalBalanceMinor > 0
                        ? s.common.forMe
                        : stmt.finalBalanceMinor < 0
                        ? s.common.onMe
                        : s.common.settled;

                    return (
                      <tr key={stmt.currency}>
                        <td className="py-2.5 px-3 font-extrabold text-slate-900 border-e border-slate-200 whitespace-nowrap">
                          {currencyFullName} ({stmt.currency})
                        </td>
                        <td className="py-2.5 px-3 text-end font-num font-bold text-slate-700 border-e border-slate-200 whitespace-nowrap">
                          {formatMinorAmountWithFullCurrency(
                            stmt.openingBalanceMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-end font-num font-bold text-emerald-700 border-e border-slate-200 whitespace-nowrap">
                          {formatMinorAmountWithFullCurrency(
                            stmt.totalDebitMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-end font-num font-bold text-red-600 border-e border-slate-200 whitespace-nowrap">
                          {formatMinorAmountWithFullCurrency(
                            stmt.totalCreditMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                        <td
                          style={{ color: theme.primaryHex }}
                          className="py-2.5 px-3 text-end font-num font-extrabold whitespace-nowrap"
                        >
                          {formatMinorAmountWithFullCurrency(
                            Math.abs(stmt.finalBalanceMinor),
                            stmt.currency,
                            language
                          )}{' '}
                          <span className="text-[11px] font-bold">({directionWord})</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Signatures: Accountant / Seal / Client */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-dashed border-slate-300 text-xs text-slate-600">
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70">
              <div className="font-bold text-slate-800 mb-7">
                {isAr ? 'توقيع المحاسب:' : 'Accountant Signature:'}
              </div>
              <div className="border-b border-slate-400 border-dashed w-4/5" />
              <div className="text-[11px] text-slate-400 mt-1.5">
                {isAr ? 'الاسم والتوقيع' : 'Name & Signature'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col items-center justify-center text-center">
              <div
                style={{
                  borderColor: theme.borderHex,
                  color: theme.primaryHex,
                }}
                className="w-20 h-20 rounded-full border-2 border-dashed flex flex-col items-center justify-center text-[10px] font-extrabold leading-tight opacity-85"
              >
                <span>{appName}</span>
                <span>{isAr ? 'الختم الرسمي' : 'OFFICIAL SEAL'}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70">
              <div className="font-bold text-slate-800 mb-7">
                {isAr ? 'توقيع ومصادقة العميل:' : 'Client Signature:'}
              </div>
              <div className="border-b border-slate-400 border-dashed w-4/5" />
              <div className="text-[11px] text-slate-400 mt-1.5">
                {isAr ? 'أقر بصحة الأرصدة الموضحة أعلاه' : 'I confirm the balances shown above'}
              </div>
            </div>
          </div>

          {/* Statement Note */}
          <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
            <strong className="text-slate-800">
              {isAr ? 'ملاحظة الكشف: ' : 'Statement Note: '}
            </strong>
            {isAr
              ? 'يُعد هذا الكشف وثيقة مالية موحّدة ومؤرخة بالتقويم الميلادي. جميع حسابات وأرصدة كل عملة مستقلة تماماً، ولا يتم تحويل أو جمع أي عملة على عملة أخرى. في حال وجود أي ملاحظات يرجى المراجعة خلال 7 أيام من تاريخ الطباعة.'
              : 'This unified statement is dated in the Gregorian calendar. All balances and totals for each currency are completely independent without currency conversion or cross-currency summation. Please report any discrepancies within 7 days of the print date.'}
          </div>
        </footer>
      </div>
    </div>
  );
};

/**
 * StatementPdfExporter — Exports ONE unified Arabic RTL HTML/PDF Account Statement
 * containing one single header on page 1, independent per-currency sections in the middle,
 * and one single footer with independent grand totals & signatures on the last page.
 */
export class StatementPdfExporter {
  public static buildStandaloneHtml(params: {
    statements: AccountStatement[];
    appName: string;
    businessName?: string;
    language?: Language;
  }): string {
    const { statements, appName, businessName = '', language = Language.AR } = params;
    const isAr = language === Language.AR;
    const s = getStrings(language);
    const today = getTodayIsoDate();
    const esc = (str: string) =>
      (str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    if (statements.length === 0) {
      return '';
    }

    const primaryStmt = statements[0];
    const displayCurrencyLabel = getDisplayCurrencySummaryLabel(statements, language);
    const unifiedSerial = `STMT-${today.replace(/-/g, '')}-${(primaryStmt.accountId || '001')
      .slice(-4)
      .toUpperCase()}`;

    const formattedFromDate = primaryStmt.fromDate
      ? formatDateDisplay(primaryStmt.fromDate, language)
      : isAr
      ? 'من بداية التعامل'
      : 'From Beginning';

    const formattedToDate = primaryStmt.toDate
      ? formatDateDisplay(primaryStmt.toDate, language)
      : formatDateDisplay(today, language);

    const currencySectionsHtml = statements
      .map((stmt, idx) => {
        const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
        const sectionHeading = getCurrencySectionHeading(stmt.currency, language);
        const directionWord =
          stmt.finalBalanceMinor > 0
            ? s.common.forMe
            : stmt.finalBalanceMinor < 0
            ? s.common.onMe
            : s.common.settled;

        const openingRowHtml = `
          <tr class="opening-row">
            <td class="num">#0000</td>
            <td class="num">${esc(formattedFromDate)}</td>
            <td><strong>${esc(isAr ? 'رصيد افتتاحي' : 'Opening Balance')}</strong></td>
            <td>${esc(
              isAr
                ? `الرصيد الافتتاحي المرحّل بعملة ${currencyFullName}`
                : `Opening balance brought forward in ${currencyFullName}`
            )}</td>
            <td class="num">—</td>
            <td class="num">—</td>
            <td class="num"><strong>${esc(
              formatMinorAmountWithFullCurrency(stmt.openingBalanceMinor, stmt.currency, language)
            )}</strong></td>
          </tr>`;

        const rowsHtml = stmt.transactions
          .map(
            (r) => `
          <tr>
            <td class="num">#${r.sequenceNumber}</td>
            <td class="num">${esc(formatDateDisplay(r.occurredAt, language))}</td>
            <td><strong>${esc(s.transactionTypes[r.type])}</strong></td>
            <td>${esc(r.note || '—')}</td>
            <td class="num debit">${
              r.debitMinor > 0
                ? esc(formatMinorAmountWithFullCurrency(r.debitMinor, stmt.currency, language))
                : '—'
            }</td>
            <td class="num credit">${
              r.creditMinor > 0
                ? esc(formatMinorAmountWithFullCurrency(r.creditMinor, stmt.currency, language))
                : '—'
            }</td>
            <td class="num"><strong>${esc(
              formatMinorAmountWithFullCurrency(r.runningBalanceMinor, stmt.currency, language)
            )}</strong></td>
          </tr>`
          )
          .join('');

        return `
        <section class="currency-section">
          <div class="section-banner">
            <div class="section-title"><span class="section-badge">${idx + 1}</span> ${esc(
          sectionHeading
        )}</div>
            <div class="section-count">${esc(
              isAr
                ? `عدد الحركات: ${stmt.transactions.length}`
                : `Transactions: ${stmt.transactions.length}`
            )}</div>
          </div>

          <table>
            <thead>
              <tr>
                <th>${esc(isAr ? 'رقم القيد' : 'Ref #')}</th>
                <th>${esc(isAr ? 'التاريخ الميلادي' : 'Date')}</th>
                <th>${esc(isAr ? 'نوع الحركة' : 'Type')}</th>
                <th>${esc(isAr ? 'البيان والتفاصيل' : 'Statement / Details')}</th>
                <th class="num">${esc(
                  isAr ? `مدين / مبيعات (${currencyFullName})` : `Debit (${currencyFullName})`
                )}</th>
                <th class="num">${esc(
                  isAr ? `دائن / مسدد (${currencyFullName})` : `Credit / Paid (${currencyFullName})`
                )}</th>
                <th class="num">${esc(
                  isAr
                    ? `الرصيد المتبقي (${currencyFullName})`
                    : `Remaining Balance (${currencyFullName})`
                )}</th>
              </tr>
            </thead>
            <tbody>
              ${openingRowHtml}
              ${
                rowsHtml ||
                `<tr><td colspan="7" style="text-align:center;color:#64748B;padding:14px;">${esc(
                  isAr
                    ? `لا توجد حركات مسجلة بعملة ${currencyFullName} خلال الفترة المحددة`
                    : `No transactions in ${currencyFullName} during this period`
                )}</td></tr>`
              }
            </tbody>
          </table>

          <div class="currency-summary avoid-break">
            <div class="totals">
              <div class="box">
                <div class="box-label">${esc(isAr ? 'الرصيد الافتتاحي' : 'Opening Balance')}</div>
                <div class="box-val">${esc(
                  formatMinorAmountWithFullCurrency(
                    stmt.openingBalanceMinor,
                    stmt.currency,
                    language
                  )
                )}</div>
              </div>
              <div class="box debit-box">
                <div class="box-label">${esc(
                  isAr ? 'إجمالي المبيعات / المدين' : 'Total Sales / Debit'
                )}</div>
                <div class="box-val debit">${esc(
                  formatMinorAmountWithFullCurrency(stmt.totalDebitMinor, stmt.currency, language)
                )}</div>
              </div>
              <div class="box credit-box">
                <div class="box-label">${esc(
                  isAr ? 'إجمالي المسدد / الدائن' : 'Total Paid / Credit'
                )}</div>
                <div class="box-val credit">${esc(
                  formatMinorAmountWithFullCurrency(stmt.totalCreditMinor, stmt.currency, language)
                )}</div>
              </div>
              <div class="box final-box">
                <div class="box-label">${esc(
                  isAr ? 'الرصيد المتبقي لهذه العملة' : 'Remaining Balance'
                )} (${esc(directionWord)})</div>
                <div class="box-val final">${esc(
                  formatMinorAmountWithFullCurrency(
                    Math.abs(stmt.finalBalanceMinor),
                    stmt.currency,
                    language
                  )
                )}</div>
              </div>
            </div>
            <div class="tafqeet-bar">
              <span>${esc(
                isAr
                  ? `الرصيد المتبقي كتابةً (${currencyFullName}):`
                  : `Remaining Balance in Words (${currencyFullName}):`
              )}</span>
              <strong>${esc(
                amountMinorToArabicWords(Math.abs(stmt.finalBalanceMinor), stmt.currency)
              )} (${esc(directionWord)})</strong>
            </div>
          </div>
        </section>`;
      })
      .join('');

    const grandSummaryRowsHtml = statements
      .map((stmt) => {
        const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
        const directionWord =
          stmt.finalBalanceMinor > 0
            ? s.common.forMe
            : stmt.finalBalanceMinor < 0
            ? s.common.onMe
            : s.common.settled;
        return `
          <tr>
            <td><strong>${esc(currencyFullName)} (${stmt.currency})</strong></td>
            <td class="num">${esc(
              formatMinorAmountWithFullCurrency(stmt.openingBalanceMinor, stmt.currency, language)
            )}</td>
            <td class="num debit"><strong>${esc(
              formatMinorAmountWithFullCurrency(stmt.totalDebitMinor, stmt.currency, language)
            )}</strong></td>
            <td class="num credit"><strong>${esc(
              formatMinorAmountWithFullCurrency(stmt.totalCreditMinor, stmt.currency, language)
            )}</strong></td>
            <td class="num final"><strong>${esc(
              formatMinorAmountWithFullCurrency(
                Math.abs(stmt.finalBalanceMinor),
                stmt.currency,
                language
              )
            )} (${esc(directionWord)})</strong></td>
          </tr>`;
      })
      .join('');

    return `<!doctype html>
<html lang="${language}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8" />
  <title>${esc(
    isAr ? `وَفّي - كشف حساب — ${primaryStmt.accountName}` : `وَفّي - كشف حساب — ${primaryStmt.accountName}`
  )}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif; color: #0F172A; margin: 16px; background: #F8FAFC; }
    .unified-doc { background: #fff; border: 2px solid #C9A227; border-radius: 18px; overflow: hidden; }
    .top-ribbon { height: 10px; background: linear-gradient(90deg, #0B3D2E 0%, #C9A227 100%); }
    .sheet-body { padding: 24px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0B3D2E; padding-bottom: 14px; margin-bottom: 14px; gap: 16px; }
    .brand-row { display: flex; align-items: center; gap: 12px; }
    .brand { font-size: 20px; font-weight: 800; color: #0B3D2E; }
    .slogan { font-size: 12px; font-weight: 700; color: #C9A227; margin-top: 2px; }
    .stmt-title { font-size: 15px; font-weight: 800; color: #0F172A; margin-top: 6px; }
    .ref-box { background: #F3F8F5; border: 1px solid #C9A227; border-radius: 12px; padding: 10px 14px; font-size: 12px; line-height: 1.7; min-width: 220px; }
    .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px 16px; margin-bottom: 22px; font-size: 12px; background: #F8FAFC; padding: 12px 14px; border-radius: 12px; border: 1px solid #E2E8F0; }
    .meta-label { font-size: 10.5px; color: #64748B; margin-bottom: 3px; font-weight: 600; }
    .meta-val { font-weight: 800; color: #0F172A; }
    .currency-section { margin-bottom: 24px; page-break-before: auto; break-before: auto; }
    .section-banner { display: flex; justify-content: space-between; align-items: center; background: #F3F8F5; border: 1px solid #C9A227; border-${isAr ? 'right' : 'left'}: 4px solid #0B3D2E; border-radius: 10px; padding: 9px 14px; margin-bottom: 10px; }
    .section-title { font-size: 14px; font-weight: 800; color: #0B3D2E; display: flex; align-items: center; gap: 8px; }
    .section-badge { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: #0B3D2E; color: #fff; font-size: 11px; font-family: monospace; }
    .section-count { font-size: 11px; color: #475569; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 12px; border: 1px solid #CBD5E1; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { background: #0B3D2E; color: #fff; padding: 8px 10px; text-align: ${isAr ? 'right' : 'left'}; border: 1px solid rgba(255,255,255,0.2); font-weight: 700; }
    td { padding: 8px 10px; border: 1px solid #E2E8F0; }
    tr.opening-row { background: #F1F5F9; }
    .totals { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 10px; }
    .box { border: 1px solid #E2E8F0; border-radius: 10px; padding: 10px; background: #F8FAFC; }
    .debit-box { background: #ECFDF5; border-color: #A7F3D0; }
    .credit-box { background: #FEF2F2; border-color: #FECACA; }
    .final-box { background: #F3F8F5; border: 2px solid #C9A227; }
    .box-label { font-size: 10.5px; color: #475569; margin-bottom: 5px; font-weight: 700; }
    .box-val { font-size: 13px; font-weight: 800; font-family: monospace; }
    .tafqeet-bar { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 8px 12px; font-size: 11.5px; display: flex; justify-content: space-between; gap: 10px; }
    .unified-footer { border-top: 2px solid #CBD5E1; padding-top: 18px; margin-top: 20px; }
    .grand-title { font-size: 13.5px; font-weight: 800; color: #0B3D2E; margin-bottom: 10px; }
    .grand-table th { background: #F3F8F5; color: #0B3D2E; border: 1px solid #CBD5E1; }
    .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; border-top: 1px dashed #CBD5E1; padding-top: 14px; margin-top: 14px; font-size: 12px; }
    .sig-card { border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px; background: #F8FAFC; }
    .sig-title { font-weight: 700; margin-bottom: 24px; color: #1E293B; }
    .sig-line { border-bottom: 1px dashed #94A3B8; width: 80%; }
    .note-box { margin-top: 14px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 10px 14px; font-size: 11px; color: #475569; line-height: 1.65; }
    .num { font-family: monospace; direction: ltr; text-align: ${isAr ? 'left' : 'right'}; }
    .debit { color: #047857; }
    .credit { color: #DC2626; }
    .final { color: #0B3D2E; }
    .avoid-break { page-break-inside: avoid; break-inside: avoid; }
    @media print {
      body { margin: 0; background: #fff; }
      .unified-doc { border: none; border-radius: 0; }
      .sheet-body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="unified-doc">
    <div class="top-ribbon"></div>
    <div class="sheet-body">
      <!-- 1. SINGLE UNIFIED HEADER (First Page Only) -->
      <header>
        <div class="header">
          <div class="brand-row">
            <svg width="44" height="44" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill="#0B3D2E" stroke="#C9A227" stroke-width="2.2"/>
              <path d="M8.5 13.5L13 27.5L18.5 17.5L23.5 27.5L32 11.5" stroke="#C9A227" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M22.5 21.5L26 25L33.5 11" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="32.5" cy="10.5" r="1.8" fill="#C9A227"/>
            </svg>
            <div>
              <div class="brand">وَفّي - كشف حساب</div>
              <div class="slogan">${esc(s.appName)} — ${esc(s.appSubtitle)}${
      businessName ? ` · ${esc(businessName)}` : ''
    }</div>
              <div class="stmt-title">${esc(
                isAr
                  ? `العميل: ${primaryStmt.accountName}`
                  : `Client: ${primaryStmt.accountName}`
              )}</div>
            </div>
          </div>
          <div class="ref-box">
            <div><span>${esc(isAr ? 'رقم الكشف:' : 'Statement No:')}</span> <strong>${esc(
      unifiedSerial
    )}</strong></div>
            <div><span>${esc(
              isAr ? 'تاريخ الطباعة (ميلادي):' : 'Print Date:'
            )}</span> <strong>${esc(
      formatDateTimeDisplay(primaryStmt.generatedAtIso, language)
    )}</strong></div>
            <div><span>${esc(isAr ? 'عملة العرض:' : 'Display Currency:')}</span> <strong>${esc(
      displayCurrencyLabel
    )}</strong></div>
          </div>
        </div>

        <div class="meta">
          <div>
            <div class="meta-label">${esc(isAr ? 'اسم العميل' : 'Client Name')}</div>
            <div class="meta-val">${esc(primaryStmt.accountName)}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'رقم الهاتف' : 'Phone')}</div>
            <div class="meta-val">${esc(primaryStmt.accountPhone || (isAr ? 'غير مسجل' : '—'))}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'الفترة (من — إلى)' : 'Period')}</div>
            <div class="meta-val">${esc(formattedFromDate)} ← ${esc(formattedToDate)}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'عملة العرض' : 'Display Currency')}</div>
            <div class="meta-val" style="color:#0B3D2E;">${esc(displayCurrencyLabel)}</div>
          </div>
        </div>
      </header>

      <!-- 2. PER-CURRENCY SECTIONS (Middle: Title + Table + Summary ONLY) -->
      ${currencySectionsHtml}

      <!-- 3. SINGLE UNIFIED FOOTER (Last Page Only) -->
      <footer class="unified-footer avoid-break">
        <div class="grand-title">${esc(
          isAr
            ? 'الإجمالي العام لكل عملة بشكل مستقل (دون جمع أو تحويل بين العملات)'
            : 'Grand Summary by Currency (Strictly Independent — No Currency Mixing)'
        )}</div>
        <table class="grand-table">
          <thead>
            <tr>
              <th>${esc(isAr ? 'العملة' : 'Currency')}</th>
              <th class="num">${esc(isAr ? 'الرصيد الافتتاحي' : 'Opening Balance')}</th>
              <th class="num">${esc(isAr ? 'إجمالي المبيعات / المدين' : 'Total Sales / Debit')}</th>
              <th class="num">${esc(isAr ? 'إجمالي المسدد / الدائن' : 'Total Paid / Credit')}</th>
              <th class="num">${esc(isAr ? 'الرصيد النهائي المتبقي' : 'Final Remaining Balance')}</th>
            </tr>
          </thead>
          <tbody>
            ${grandSummaryRowsHtml}
          </tbody>
        </table>

        <div class="signatures">
          <div class="sig-card">
            <div class="sig-title">${esc(isAr ? 'توقيع المحاسب:' : 'Accountant Signature:')}</div>
            <div class="sig-line"></div>
          </div>
          <div class="sig-card" style="text-align:center;">
            <div class="sig-title">${esc(isAr ? 'الختم الرسمي' : 'Official Seal')}</div>
            <div style="font-size:11px;color:#64748B;">${esc(appName)}</div>
          </div>
          <div class="sig-card">
            <div class="sig-title">${esc(isAr ? 'توقيع العميل:' : 'Client Signature:')}</div>
            <div class="sig-line"></div>
          </div>
        </div>

        <div class="note-box">
          <strong>${esc(isAr ? 'ملاحظة الكشف: ' : 'Statement Note: ')}</strong>
          ${esc(
            isAr
              ? 'يُعد هذا الكشف وثيقة مالية موحّدة ومؤرخة بالتقويم الميلادي. جميع حسابات وأرصدة كل عملة مستقلة تماماً، ولا يتم تحويل أو جمع أي عملة على عملة أخرى. في حال وجود أي ملاحظات يرجى المراجعة خلال 7 أيام من تاريخ الطباعة.'
              : 'This unified statement is dated in the Gregorian calendar. All balances and totals for each currency are completely independent without currency conversion or cross-currency summation.'
          )}
        </div>
      </footer>
    </div>
  </div>
</body>
</html>`;
  }

  public static printPdf(): void {
    window.print();
  }

  public static async downloadStatementPdf(params: {
    element: HTMLElement | null;
    statements: AccountStatement[];
  }): Promise<void> {
    if (!params.element || params.statements.length === 0) return;
    const first = params.statements[0];
    const today = getTodayIsoDate();
    const fileName = `waffi-statement-${first.accountName}-${
      params.statements.length === 1 ? first.currency : 'multi-currency'
    }-${today}.pdf`;
    await exportElementToPdf(params.element, fileName, { widthPx: 880 });
  }

  public static async downloadStatementImage(params: {
    element: HTMLElement | null;
    statements: AccountStatement[];
  }): Promise<void> {
    if (!params.element || params.statements.length === 0) return;
    const first = params.statements[0];
    const today = getTodayIsoDate();
    const fileName = `waffi-statement-${first.accountName}-${
      params.statements.length === 1 ? first.currency : 'multi-currency'
    }-${today}.png`;
    await exportElementToPng(params.element, fileName, { widthPx: 880 });
  }

  public static downloadStatementExcel(params: {
    statements: AccountStatement[];
    appName: string;
    businessName?: string;
    language?: Language;
  }): void {
    if (params.statements.length === 0) return;
    exportAccountStatementsToExcel({
      statements: params.statements,
      appName: params.appName,
      businessName: params.businessName,
      language: params.language ?? Language.AR,
    });
  }

  public static downloadStatementHtml(params: {
    statements: AccountStatement[];
    appName: string;
    businessName?: string;
    language?: Language;
  }): void {
    const html = this.buildStandaloneHtml(params);
    if (!html) return;
    const first = params.statements[0];
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statement-${(first?.accountName || 'account').replace(/\s+/g, '_')}-${
      params.statements.length === 1 ? first.currency : 'multi-currency'
    }.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  public static async shareStatements(params: {
    statements: AccountStatement[];
    appName: string;
    businessName?: string;
    language?: Language;
  }): Promise<'shared' | 'copied'> {
    const { statements, appName, businessName = '', language = Language.AR } = params;
    const isAr = language === Language.AR;
    const s = getStrings(language);
    if (statements.length === 0) return 'copied';

    const primary = statements[0];
    const headerLines = [
      `وَفّي - كشف حساب (${appName}${businessName ? ` — ${businessName}` : ''})`,
      `${s.appSubtitle}`,
      `${isAr ? 'العميل:' : 'Client:'} ${primary.accountName}`,
      `${isAr ? 'الفترة:' : 'Period:'} ${
        primary.fromDate ? formatDateDisplay(primary.fromDate, language) : isAr ? 'من البداية' : 'Start'
      } -> ${
        primary.toDate
          ? formatDateDisplay(primary.toDate, language)
          : formatDateDisplay(getTodayIsoDate(), language)
      }`,
    ].join('\n');

    const blocks = statements.map((stmt) => {
      const sectionHeading = getCurrencySectionHeading(stmt.currency, language);
      const dirWord =
        stmt.finalBalanceMinor > 0
          ? s.common.forMe
          : stmt.finalBalanceMinor < 0
          ? s.common.onMe
          : s.common.settled;
      return [
        `--- ${sectionHeading} ---`,
        `${isAr ? 'الرصيد الافتتاحي:' : 'Opening Balance:'} ${formatMinorAmountWithFullCurrency(
          stmt.openingBalanceMinor,
          stmt.currency,
          language
        )}`,
        `${isAr ? 'إجمالي المبيعات / المدين:' : 'Total Sales / Debit:'} ${formatMinorAmountWithFullCurrency(
          stmt.totalDebitMinor,
          stmt.currency,
          language
        )}`,
        `${isAr ? 'إجمالي المسدد / الدائن:' : 'Total Paid / Credit:'} ${formatMinorAmountWithFullCurrency(
          stmt.totalCreditMinor,
          stmt.currency,
          language
        )}`,
        `${isAr ? 'الرصيد المتبقي:' : 'Remaining Balance:'} ${formatMinorAmountWithFullCurrency(
          Math.abs(stmt.finalBalanceMinor),
          stmt.currency,
          language
        )} (${dirWord})`,
      ].join('\n');
    });

    const fullText = `${headerLines}\n\n${blocks.join('\n\n')}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: isAr ? `كشف حساب — ${primary.accountName}` : `Account Statement — ${primary.accountName}`,
          text: fullText,
        });
        return 'shared';
      } catch {
        // Fallback to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(fullText);
    }
    return 'copied';
  }
}

export function buildStandaloneStatementHtml(data: StatementData, language: Language): string {
  const stmt = buildAccountStatementForCurrency({
    account: data.account,
    currency: data.currency,
    transactions: data.rows.map((r) => r.tx),
    fromDate: data.fromDate,
    toDate: data.toDate,
  });
  return StatementPdfExporter.buildStandaloneHtml({
    statements: [stmt],
    appName: data.appName,
    businessName: data.businessName,
    language,
  });
}

export const AccountStatementModal: React.FC<{
  open: boolean;
  onClose: () => void;
  account: AccountEntity;
  transactions: LedgerTransactionEntity[];
  businessName: string;
  language: Language;
  initialFromDate?: string;
  initialToDate?: string;
}> = ({
  open,
  onClose,
  account,
  transactions,
  businessName,
  language,
  initialFromDate = '',
  initialToDate = '',
}) => {
  const isAr = language === Language.AR;
  const s = getStrings(language);
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [selectedCurrency, setSelectedCurrency] = useState<'ALL' | Currency>('ALL');
  const [copied, setCopied] = useState(false);
  const [exportingType, setExportingType] = useState<null | 'pdf' | 'png' | 'xlsx'>(null);
  const statementDocRef = useRef<HTMLDivElement | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(() => {
    if (typeof window === 'undefined') return 90;
    if (window.innerWidth < 480) return 65;
    if (window.innerWidth < 768) return 80;
    return 95;
  });

  const allCurrencyStatements = useMemo(
    () =>
      buildMultiCurrencyAccountStatements({
        account,
        transactions,
        selectedCurrency: 'ALL',
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    [account, transactions, fromDate, toDate]
  );

  const currencyTxCounts = useMemo(() => {
    const counts: Record<'ALL' | Currency, number> = {
      ALL: 0,
      [Currency.SAR]: 0,
      [Currency.YER]: 0,
      [Currency.USD]: 0,
    };
    for (const st of allCurrencyStatements) {
      counts[st.currency] = st.transactions.length;
      counts.ALL += st.transactions.length;
    }
    return counts;
  }, [allCurrencyStatements]);

  const statements = useMemo(
    () =>
      buildMultiCurrencyAccountStatements({
        account,
        transactions,
        selectedCurrency,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    [account, transactions, selectedCurrency, fromDate, toDate]
  );

  const currencyFilterOptions: Array<{
    value: 'ALL' | Currency;
    label: string;
    count: number;
  }> = [
    {
      value: 'ALL',
      label: isAr ? 'عرض الكل معاً' : 'Show All Together',
      count: currencyTxCounts.ALL,
    },
    ...ALL_CURRENCIES.map((c) => ({
      value: c as 'ALL' | Currency,
      label: isAr
        ? `${CURRENCY_CONFIGS[c].nameAr} (${c})`
        : `${CURRENCY_CONFIGS[c].nameEn} (${c})`,
      count: currencyTxCounts[c],
    })),
  ];

  const handlePrintPdf = () => {
    StatementPdfExporter.printPdf();
  };

  const handleDownloadPdf = async () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('pdf');
    try {
      await StatementPdfExporter.downloadStatementPdf({
        element: statementDocRef.current,
        statements,
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleDownloadImage = async () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('png');
    try {
      await StatementPdfExporter.downloadStatementImage({
        element: statementDocRef.current,
        statements,
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleDownloadExcel = () => {
    if (statements.length === 0 || exportingType) return;
    setExportingType('xlsx');
    try {
      StatementPdfExporter.downloadStatementExcel({
        statements,
        appName: s.appName,
        businessName,
        language,
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleShare = async () => {
    const res = await StatementPdfExporter.shareStatements({
      statements,
      appName: s.appName,
      businessName,
      language,
    });
    if (res === 'copied') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? `وَفّي - كشف حساب — ${account.name}` : `Waffi - Account Statement — ${account.name}`}
      size="xl"
    >
      <div className="space-y-4">
        {/* Filter controls + Zoom + Export Actions */}
        <div className="no-print space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isAr ? 'تصفية حسب العملة' : 'Filter by Currency'}
                </label>
                <select
                  value={selectedCurrency}
                  onChange={(e) => setSelectedCurrency(e.target.value as 'ALL' | Currency)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                >
                  <option value="ALL">
                    {isAr
                      ? 'عرض الكل معاً (كشف موحّد لكل العملات)'
                      : 'Show All Together (Unified Statement)'}
                  </option>
                  {ALL_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {isAr ? CURRENCY_CONFIGS[c].nameAr : CURRENCY_CONFIGS[c].nameEn} ({c})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isAr ? 'من تاريخ (ميلادي)' : 'From Date'}
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isAr ? 'إلى تاريخ (ميلادي)' : 'To Date'}
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Zoom Out / Zoom In / Fit Controls */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setZoomPercent((p) => Math.max(50, p - 10))}
                  title={isAr ? 'تصغير' : 'Zoom Out'}
                  className="min-h-[28px] px-2 rounded-lg flex items-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تصغير' : '-'}</span>
                </button>
                <span className="min-w-[42px] text-center text-xs font-num font-extrabold text-blue-700 dark:text-blue-300">
                  {zoomPercent}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomPercent((p) => Math.min(150, p + 10))}
                  title={isAr ? 'تكبير' : 'Zoom In'}
                  className="min-h-[28px] px-2 rounded-lg flex items-center gap-1 text-xs font-bold cursor-pointer glass-6d-base glass-6d-surface"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تكبير' : '+'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setZoomPercent(
                      typeof window !== 'undefined' && window.innerWidth < 480
                        ? 65
                        : typeof window !== 'undefined' && window.innerWidth < 768
                        ? 80
                        : 95
                    )
                  }
                  title={isAr ? 'ملائمة للشاشة' : 'Fit to Screen'}
                  className="min-h-[28px] px-2 rounded-lg flex items-center gap-1 text-[11px] font-bold cursor-pointer glass-6d-base glass-6d-surface"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{isAr ? 'ملائمة' : 'Fit'}</span>
                </button>
              </div>

              <AppButton
                variant="primary"
                size="sm"
                disabled={exportingType !== null}
                icon={<FileDown className="w-3.5 h-3.5" />}
                onClick={() => void handleDownloadPdf()}
              >
                {exportingType === 'pdf'
                  ? isAr
                    ? 'جارٍ الحفظ...'
                    : 'Saving...'
                  : isAr
                  ? 'حفظ PDF'
                  : 'Save PDF'}
              </AppButton>
              <AppButton
                variant="outline"
                size="sm"
                disabled={exportingType !== null}
                icon={<ImageIcon className="w-3.5 h-3.5" />}
                onClick={() => void handleDownloadImage()}
              >
                {exportingType === 'png'
                  ? isAr
                    ? 'جارٍ التصدير...'
                    : 'Exporting...'
                  : isAr
                  ? 'صورة'
                  : 'Image'}
              </AppButton>
              <AppButton
                variant="outline"
                size="sm"
                disabled={exportingType !== null}
                icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                onClick={handleDownloadExcel}
              >
                {isAr ? 'إكسل' : 'Excel'}
              </AppButton>
              <AppButton
                variant="outline"
                size="sm"
                icon={<Printer className="w-3.5 h-3.5" />}
                onClick={handlePrintPdf}
              >
                {isAr ? 'طباعة' : 'Print'}
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                icon={copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                onClick={handleShare}
              >
                {copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'مشاركة' : 'Share'}
              </AppButton>
            </div>
          </div>

          {/* Quick One-Tap Currency Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mie-1">
              {isAr ? 'تصفية الحركات بالعملة:' : 'Filter by Currency:'}
            </span>
            {currencyFilterOptions.map((opt) => {
              const active = selectedCurrency === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSelectedCurrency(opt.value)}
                  className={`min-h-[30px] px-2.5 py-1 text-[11px] rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer glass-6d-base ${
                    active ? 'glass-6d-primary' : 'glass-6d-surface'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-num text-[10px] ${
                      active
                        ? 'bg-white/25 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Printable Unified Arabic RTL Statement Document */}
        <div
          ref={statementDocRef}
          id="mizan-pdf-statement"
          dir={isAr ? 'rtl' : 'ltr'}
          style={{ zoom: `${zoomPercent}%` }}
          className="transition-all duration-150"
        >
          <UnifiedAccountStatementDocument
            statements={statements}
            appName={s.appName}
            businessName={businessName}
            language={language}
            allTransactions={transactions}
          />
        </div>

        {copied && (
          <p className="no-print text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <Copy className="w-3.5 h-3.5" />
            {isAr ? 'تم نسخ ملخص كشف الحساب إلى الحافظة.' : 'Statement summary copied to clipboard.'}
          </p>
        )}
      </div>
    </AppModal>
  );
};
