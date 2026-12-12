import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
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
  buildArabicStatementFileName,
  buildStatementShareCaption,
  exportAccountStatementsToExcel,
  exportElementToPdf,
  exportElementToPng,
  generateElementPdfAndPngBlobs,
  generateStatementPdfFromData,
} from '../export/reportExporter';
import {
  DocumentSharePreviewModal,
  ShareDocumentPayload,
} from '../share/DocumentSharePreviewModal';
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

  const [clientQrUrl, setClientQrUrl] = useState<string | null>(null);
  const firstAccountId = statements[0]?.accountId ?? '';
  const firstAccountName = statements[0]?.accountName ?? '';
  const firstAccountPhone = statements[0]?.accountPhone ?? '';

  useEffect(() => {
    if (!firstAccountId) {
      setClientQrUrl(null);
      return;
    }
    let active = true;
    const payload = `WAFFI-CLIENT|ID:${firstAccountId}|NAME:${firstAccountName}|PHONE:${
      firstAccountPhone || '-'
    }|DATE:${today}`;
    QRCode.toDataURL(payload, {
      width: 140,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setClientQrUrl(url);
      })
      .catch(() => {
        if (active) setClientQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [firstAccountId, firstAccountName, firstAccountPhone, today]);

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
      className="bg-white text-slate-900 border-2 rounded-2xl overflow-hidden shadow-md"
    >
      {/* Top Executive Ribbon Accent */}
      <div
        style={{
          background: `linear-gradient(90deg, ${theme.primaryHex} 0%, ${theme.secondaryHex} 100%)`,
        }}
        className="h-1.5 w-full"
      />

      <div className="p-3.5 sm:p-4 space-y-3">
        {/* ============================================================
            1. COMPACT SINGLE HEADER (2 tight rows, zero duplicated info)
           ============================================================ */}
        <header className="space-y-2">
          <div
            style={{
              borderBottomColor: theme.primaryHex,
            }}
            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 pb-2 border-b-2"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <WaffiLogoMark size={36} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    style={{ color: theme.primaryHex }}
                    className="text-base sm:text-lg font-extrabold leading-snug"
                  >
                    {isAr ? 'وفّي - كشف حساب' : 'Waffi - Account Statement'}
                  </h1>
                  <span
                    style={{
                      backgroundColor: '#0B3D2E',
                      borderColor: '#C9A227',
                      color: '#C9A227',
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border leading-none"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    {s.appSubtitle}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-600 leading-tight mt-0.5 truncate">
                  {s.appName}
                  {businessName ? ` — ${businessName}` : ''}
                </div>
              </div>
            </div>

            {/* Compact Statement Ref & Print Date */}
            <div
              style={{
                backgroundColor: theme.softBgHex,
                borderColor: theme.borderHex,
              }}
              className="border rounded-xl px-3 py-1.5 text-[11px] space-y-0.5 shrink-0"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">
                  {isAr ? 'رقم الكشف:' : 'No:'}
                </span>
                <span className="font-num font-bold text-slate-900">{unifiedSerial}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">
                  {isAr ? 'تاريخ الطباعة:' : 'Printed:'}
                </span>
                <span className="font-num font-bold text-slate-900">
                  {formatDateTimeDisplay(primaryStmt.generatedAtIso, language)}
                </span>
              </div>
            </div>
          </div>

          {/* Single-Row Client, Phone, Period & Currency Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/80 text-[11px] divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-slate-200">
            <div className="px-2.5 py-1.5">
              <span className="text-[10px] font-semibold text-slate-500 block leading-tight">
                {isAr ? 'اسم العميل' : 'Client'}
              </span>
              <span className="text-xs font-extrabold text-slate-900 block truncate mt-0.5">
                {primaryStmt.accountName}
              </span>
            </div>
            <div className="px-2.5 py-1.5">
              <span className="text-[10px] font-semibold text-slate-500 block leading-tight">
                {isAr ? 'الهاتف' : 'Phone'}
              </span>
              <span dir="ltr" className="text-xs font-bold font-num text-slate-900 inline-block mt-0.5">
                {primaryStmt.accountPhone || (isAr ? 'غير مسجل' : '—')}
              </span>
            </div>
            <div className="px-2.5 py-1.5">
              <span className="text-[10px] font-semibold text-slate-500 block leading-tight">
                {isAr ? 'الفترة' : 'Period'}
              </span>
              <span className="text-[11px] font-bold font-num text-slate-900 block mt-0.5 whitespace-nowrap">
                {formattedFromDate} ← {formattedToDate}
              </span>
            </div>
            <div className="px-2.5 py-1.5">
              <span className="text-[10px] font-semibold text-slate-500 block leading-tight">
                {isAr ? 'العملة' : 'Currency'}
              </span>
              <span style={{ color: theme.primaryHex }} className="text-[11px] font-extrabold block mt-0.5 truncate">
                {displayCurrencyLabel}
              </span>
            </div>
          </div>
        </header>

        {/* ============================================================
            2. COMPACT PER-CURRENCY SECTIONS
               Banner + Compact Table with integrated Totals Footer + 1-line Tafqeet
           ============================================================ */}
        <div className="space-y-3">
          {statements.map((stmt, sectionIdx) => {
            const currencyFullName = isAr ? stmt.currencyNameAr : stmt.currencyNameEn;
            const sectionHeading = getCurrencySectionHeading(stmt.currency, language);
            const directionWord =
              stmt.finalBalanceMinor > 0
                ? s.common.forMe
                : stmt.finalBalanceMinor < 0
                ? s.common.onMe
                : s.common.settled;
            const showOpeningRow = stmt.openingBalanceMinor !== 0;

            return (
              <section
                key={stmt.currency}
                className="statement-currency-section space-y-1.5"
              >
                {/* Slim Single-Line Currency Section Banner */}
                <div
                  style={{
                    backgroundColor: theme.softBgHex,
                    borderColor: theme.borderHex,
                    borderInlineStartColor: theme.primaryHex,
                  }}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-s-4"
                >
                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: theme.primaryHex }}
                      className="w-5 h-5 rounded text-white text-[11px] font-num font-bold inline-flex items-center justify-center shrink-0"
                    >
                      {sectionIdx + 1}
                    </span>
                    <h3
                      style={{ color: theme.primaryHex }}
                      className="text-xs sm:text-sm font-extrabold"
                    >
                      {sectionHeading}
                    </h3>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 font-num">
                    <span>
                      {isAr
                        ? `الافتتاحي: ${formatMinorAmountWithFullCurrency(
                            stmt.openingBalanceMinor,
                            stmt.currency,
                            language
                          )}`
                        : `Opening: ${formatMinorAmountWithFullCurrency(
                            stmt.openingBalanceMinor,
                            stmt.currency,
                            language
                          )}`}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      {isAr
                        ? `الحركات: ${stmt.transactions.length}`
                        : `Entries: ${stmt.transactions.length}`}
                    </span>
                  </div>
                </div>

                {/* Compact Transactions Table + Integrated Totals Footer Row */}
                <div className="overflow-x-auto rounded-xl border border-slate-300">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr
                        style={{
                          backgroundColor: theme.primaryHex,
                        }}
                        className="text-white"
                      >
                        <th className="py-1.5 px-2 text-start font-bold border-e border-white/15 whitespace-nowrap">
                          {isAr ? 'القيد' : 'Ref'}
                        </th>
                        <th className="py-1.5 px-2 text-start font-bold border-e border-white/15 whitespace-nowrap">
                          {isAr ? 'التاريخ' : 'Date'}
                        </th>
                        <th className="py-1.5 px-2 text-start font-bold border-e border-white/15 whitespace-nowrap">
                          {isAr ? 'النوع والحالة' : 'Type & Status'}
                        </th>
                        <th className="py-1.5 px-2 text-start font-bold border-e border-white/15">
                          {isAr ? 'البيان' : 'Details'}
                        </th>
                        <th className="py-1.5 px-2 text-end font-bold border-e border-white/15 whitespace-nowrap">
                          {isAr ? 'مدين' : 'Debit'}
                        </th>
                        <th className="py-1.5 px-2 text-end font-bold border-e border-white/15 whitespace-nowrap">
                          {isAr ? 'دائن' : 'Credit'}
                        </th>
                        <th className="py-1.5 px-2 text-end font-bold whitespace-nowrap">
                          {isAr ? 'الرصيد' : 'Balance'}
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200">
                      {/* Only show dedicated Opening Balance row when non-zero to avoid wasted lines */}
                      {showOpeningRow && (
                        <tr className="bg-slate-100/90 font-semibold text-slate-700">
                          <td className="py-1.5 px-2 font-num text-slate-500 border-e border-slate-200 whitespace-nowrap">
                            #0000
                          </td>
                          <td className="py-1.5 px-2 font-num whitespace-nowrap border-e border-slate-200">
                            {formattedFromDate}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap border-e border-slate-200">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-800">
                              {isAr ? 'افتتاحي' : 'Opening'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-slate-700 border-e border-slate-200">
                            {isAr ? 'رصيد افتتاحي مرحّل' : 'Opening balance brought forward'}
                          </td>
                          <td className="py-1.5 px-2 text-end font-num text-slate-400 border-e border-slate-200">
                            —
                          </td>
                          <td className="py-1.5 px-2 text-end font-num text-slate-400 border-e border-slate-200">
                            —
                          </td>
                          <td className="py-1.5 px-2 text-end font-num font-extrabold text-slate-900 whitespace-nowrap">
                            {formatMinorAmountWithFullCurrency(
                              stmt.openingBalanceMinor,
                              stmt.currency,
                              language
                            )}
                          </td>
                        </tr>
                      )}

                      {stmt.transactions.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-3 text-center text-slate-500">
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
                              <td className="py-1.5 px-2 font-num font-semibold text-slate-600 border-e border-slate-200 whitespace-nowrap">
                                #{row.sequenceNumber}
                              </td>
                              <td className="py-1.5 px-2 font-num font-semibold text-slate-800 whitespace-nowrap border-e border-slate-200">
                                {formatDateDisplay(row.occurredAt, language)}
                              </td>
                              <td className="py-1.5 px-2 whitespace-nowrap border-e border-slate-200">
                                <div className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <span className="font-bold text-slate-900">
                                    {s.transactionTypes[row.type]}
                                  </span>
                                  {statusBadge && (
                                    <StatusChip status={statusBadge} language={language} />
                                  )}
                                </div>
                              </td>
                              <td className="py-1.5 px-2 text-slate-700 border-e border-slate-200">
                                {row.note || '—'}
                              </td>
                              <td className="py-1.5 px-2 text-end font-num font-bold text-emerald-700 whitespace-nowrap border-e border-slate-200">
                                {row.debitMinor > 0
                                  ? formatMinorAmountWithFullCurrency(
                                      row.debitMinor,
                                      stmt.currency,
                                      language
                                    )
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-2 text-end font-num font-bold text-red-600 whitespace-nowrap border-e border-slate-200">
                                {row.creditMinor > 0
                                  ? formatMinorAmountWithFullCurrency(
                                      row.creditMinor,
                                      stmt.currency,
                                      language
                                    )
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-2 text-end font-num font-extrabold text-slate-900 whitespace-nowrap">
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

                    {/* Integrated Totals Row — replaces 4 tall stacked summary cards */}
                    <tfoot>
                      <tr
                        style={{
                          backgroundColor: theme.softBgHex,
                          borderTopColor: theme.borderHex,
                        }}
                        className="border-t-2 font-extrabold"
                      >
                        <td
                          colSpan={4}
                          style={{ color: theme.primaryHex }}
                          className="py-1.5 px-2 text-start border-e border-slate-200"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{isAr ? `إجمالي ${currencyFullName}:` : `${currencyFullName} Totals:`}</span>
                            <span className="text-[10.5px] font-semibold text-slate-600">
                              {amountMinorToArabicWords(Math.abs(stmt.finalBalanceMinor), stmt.currency)}{' '}
                              ({directionWord})
                            </span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-end font-num font-extrabold text-emerald-700 whitespace-nowrap border-e border-slate-200">
                          {formatMinorAmountWithFullCurrency(
                            stmt.totalDebitMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-end font-num font-extrabold text-red-600 whitespace-nowrap border-e border-slate-200">
                          {formatMinorAmountWithFullCurrency(
                            stmt.totalCreditMinor,
                            stmt.currency,
                            language
                          )}
                        </td>
                        <td
                          style={{ color: theme.primaryHex }}
                          className="py-1.5 px-2 text-end font-num font-extrabold whitespace-nowrap"
                        >
                          <span>
                            {formatMinorAmountWithFullCurrency(
                              Math.abs(stmt.finalBalanceMinor),
                              stmt.currency,
                              language
                            )}
                          </span>{' '}
                          <span
                            style={{ backgroundColor: theme.primaryHex }}
                            className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded text-white align-middle"
                          >
                            {directionWord}
                          </span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            );
          })}
        </div>

        {/* ============================================================
            3. COMPACT UNIFIED FOOTER
               - Independent Grand Summary (only when >1 currency to avoid repetition)
               - Slim 3-column Signatures & Seal
               - Single-line Statement Note
           ============================================================ */}
        <footer className="statement-avoid-break space-y-2.5 pt-2.5 border-t border-slate-300">
          {statements.length > 1 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h3
                  style={{ color: theme.primaryHex }}
                  className="text-xs font-extrabold"
                >
                  {isAr
                    ? 'ملخص الأرصدة النهائية (كل عملة مستقلة دون جمع أو تحويل)'
                    : 'Final Balances Summary (Independent per Currency)'}
                </h3>
                <span className="text-[10.5px] font-semibold text-slate-500">
                  {isAr ? `${statements.length} عملات` : `${statements.length} currencies`}
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-300">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr
                      style={{
                        backgroundColor: theme.softBgHex,
                        color: theme.primaryHex,
                      }}
                      className="border-b border-slate-300"
                    >
                      <th className="py-1.5 px-2 text-start font-extrabold border-e border-slate-200 whitespace-nowrap">
                        {isAr ? 'العملة' : 'Currency'}
                      </th>
                      <th className="py-1.5 px-2 text-end font-extrabold border-e border-slate-200 whitespace-nowrap">
                        {isAr ? 'الافتتاحي' : 'Opening'}
                      </th>
                      <th className="py-1.5 px-2 text-end font-extrabold border-e border-slate-200 whitespace-nowrap">
                        {isAr ? 'مدين' : 'Debit'}
                      </th>
                      <th className="py-1.5 px-2 text-end font-extrabold border-e border-slate-200 whitespace-nowrap">
                        {isAr ? 'دائن' : 'Credit'}
                      </th>
                      <th className="py-1.5 px-2 text-end font-extrabold whitespace-nowrap">
                        {isAr ? 'الرصيد المتبقي' : 'Final Balance'}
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
                          <td className="py-1.5 px-2 font-extrabold text-slate-900 border-e border-slate-200 whitespace-nowrap">
                            {currencyFullName} ({stmt.currency})
                          </td>
                          <td className="py-1.5 px-2 text-end font-num font-semibold text-slate-700 border-e border-slate-200 whitespace-nowrap">
                            {formatMinorAmountWithFullCurrency(
                              stmt.openingBalanceMinor,
                              stmt.currency,
                              language
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-end font-num font-bold text-emerald-700 border-e border-slate-200 whitespace-nowrap">
                            {formatMinorAmountWithFullCurrency(
                              stmt.totalDebitMinor,
                              stmt.currency,
                              language
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-end font-num font-bold text-red-600 border-e border-slate-200 whitespace-nowrap">
                            {formatMinorAmountWithFullCurrency(
                              stmt.totalCreditMinor,
                              stmt.currency,
                              language
                            )}
                          </td>
                          <td
                            style={{ color: theme.primaryHex }}
                            className="py-1.5 px-2 text-end font-num font-extrabold whitespace-nowrap"
                          >
                            {formatMinorAmountWithFullCurrency(
                              Math.abs(stmt.finalBalanceMinor),
                              stmt.currency,
                              language
                            )}{' '}
                            <span className="text-[10.5px] font-bold">({directionWord})</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Compact 3-Column Signatures, Official Seal & Customer QR Code */}
          <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-dashed border-slate-300 text-[11px] text-slate-600">
            <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between">
              <div className="font-bold text-slate-800 mb-3">
                {isAr ? 'توقيع المحاسب:' : 'Accountant:'}
              </div>
              <div className="border-b border-slate-400 border-dashed w-4/5" />
            </div>

            <div className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-center gap-2.5 text-center">
              {clientQrUrl && (
                <div className="bg-white p-1 rounded-lg border border-[#C9A227]/70 shrink-0">
                  <img
                    src={clientQrUrl}
                    alt={`QR ${primaryStmt.accountName}`}
                    className="w-12 h-12 block"
                  />
                </div>
              )}
              <div
                style={{
                  borderColor: theme.borderHex,
                  color: theme.primaryHex,
                }}
                className="px-2.5 py-1 rounded-xl border border-dashed text-[9.5px] font-extrabold leading-tight opacity-95"
              >
                <div>{appName}</div>
                <div className="text-[9px] font-bold opacity-80">
                  {isAr ? 'QR رقم العميل' : 'CLIENT QR'}
                </div>
                <div className="text-[8.5px] font-num opacity-75">
                  {primaryStmt.accountId.slice(-6).toUpperCase()}
                </div>
              </div>
            </div>

            <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between">
              <div className="font-bold text-slate-800 mb-3">
                {isAr ? 'توقيع العميل:' : 'Client:'}
              </div>
              <div className="border-b border-slate-400 border-dashed w-4/5" />
            </div>
          </div>

          {/* Concise Single-Line Statement Note */}
          <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px] text-slate-600 leading-snug">
            <strong className="text-slate-800">
              {isAr ? 'ملاحظة: ' : 'Note: '}
            </strong>
            {isAr
              ? 'كشف موحّد بالتقويم الميلادي؛ أرصدة كل عملة مستقلة تماماً دون جمع أو تحويل، وللمراجعة خلال 7 أيام من تاريخ الطباعة.'
              : 'Unified Gregorian statement; each currency balance is independent without conversion. Report discrepancies within 7 days.'}
          </div>
        </footer>
      </div>
    </div>
  );
};

/**
 * StatementPdfExporter — Exports ONE unified Arabic RTL HTML/PDF Account Statement
 * containing one compact header on page 1, independent per-currency sections in the middle,
 * and one compact footer with independent grand totals & signatures on the last page.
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

        const openingRowHtml =
          stmt.openingBalanceMinor !== 0
            ? `
          <tr class="opening-row">
            <td class="num">#0000</td>
            <td class="num">${esc(formattedFromDate)}</td>
            <td><strong>${esc(isAr ? 'افتتاحي' : 'Opening')}</strong></td>
            <td>${esc(isAr ? 'رصيد افتتاحي مرحّل' : 'Opening balance brought forward')}</td>
            <td class="num">—</td>
            <td class="num">—</td>
            <td class="num"><strong>${esc(
              formatMinorAmountWithFullCurrency(stmt.openingBalanceMinor, stmt.currency, language)
            )}</strong></td>
          </tr>`
            : '';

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
                ? `الافتتاحي: ${formatMinorAmountWithFullCurrency(
                    stmt.openingBalanceMinor,
                    stmt.currency,
                    language
                  )} | الحركات: ${stmt.transactions.length}`
                : `Opening: ${formatMinorAmountWithFullCurrency(
                    stmt.openingBalanceMinor,
                    stmt.currency,
                    language
                  )} | Entries: ${stmt.transactions.length}`
            )}</div>
          </div>

          <table>
            <thead>
              <tr>
                <th>${esc(isAr ? 'القيد' : 'Ref')}</th>
                <th>${esc(isAr ? 'التاريخ' : 'Date')}</th>
                <th>${esc(isAr ? 'النوع' : 'Type')}</th>
                <th>${esc(isAr ? 'البيان' : 'Details')}</th>
                <th class="num">${esc(isAr ? 'مدين' : 'Debit')}</th>
                <th class="num">${esc(isAr ? 'دائن' : 'Credit')}</th>
                <th class="num">${esc(isAr ? 'الرصيد' : 'Balance')}</th>
              </tr>
            </thead>
            <tbody>
              ${openingRowHtml}
              ${
                rowsHtml ||
                `<tr><td colspan="7" style="text-align:center;color:#64748B;padding:10px;">${esc(
                  isAr
                    ? `لا توجد حركات مسجلة بعملة ${currencyFullName} خلال الفترة المحددة`
                    : `No transactions in ${currencyFullName} during this period`
                )}</td></tr>`
              }
            </tbody>
            <tfoot>
              <tr class="totals-row">
                <td colspan="4">
                  <strong class="final">${esc(isAr ? `إجمالي ${currencyFullName}:` : `${currencyFullName} Totals:`)}</strong>
                  <span style="color:#475569;margin-inline-start:8px;">${esc(
                    amountMinorToArabicWords(Math.abs(stmt.finalBalanceMinor), stmt.currency)
                  )} (${esc(directionWord)})</span>
                </td>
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
              </tr>
            </tfoot>
          </table>
        </section>`;
      })
      .join('');

    const grandSummaryHtml =
      statements.length > 1
        ? `
        <div class="grand-title">${esc(
          isAr
            ? 'ملخص الأرصدة النهائية (كل عملة مستقلة دون جمع أو تحويل)'
            : 'Final Balances Summary (Independent per Currency)'
        )}</div>
        <table class="grand-table">
          <thead>
            <tr>
              <th>${esc(isAr ? 'العملة' : 'Currency')}</th>
              <th class="num">${esc(isAr ? 'الافتتاحي' : 'Opening')}</th>
              <th class="num">${esc(isAr ? 'مدين' : 'Debit')}</th>
              <th class="num">${esc(isAr ? 'دائن' : 'Credit')}</th>
              <th class="num">${esc(isAr ? 'الرصيد المتبقي' : 'Final Balance')}</th>
            </tr>
          </thead>
          <tbody>
            ${statements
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
                      formatMinorAmountWithFullCurrency(
                        stmt.openingBalanceMinor,
                        stmt.currency,
                        language
                      )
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
              .join('')}
          </tbody>
        </table>`
        : '';

    return `<!doctype html>
<html lang="${language}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8" />
  <title>${esc(`وفّي - كشف حساب — ${primaryStmt.accountName}`)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { letter-spacing: 0 !important; }
    body { font-family: 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif; color: #0F172A; margin: 12px; background: #F8FAFC; }
    .unified-doc { background: #fff; border: 2px solid #C9A227; border-radius: 14px; overflow: hidden; }
    .top-ribbon { height: 6px; background: linear-gradient(90deg, #0B3D2E 0%, #C9A227 100%); }
    .sheet-body { padding: 16px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0B3D2E; padding-bottom: 8px; margin-bottom: 8px; gap: 12px; }
    .brand-row { display: flex; align-items: center; gap: 10px; }
    .brand { font-size: 17px; font-weight: 800; color: #0B3D2E; }
    .slogan { font-size: 11px; font-weight: 600; color: #475569; margin-top: 2px; }
    .ref-box { background: #F3F8F5; border: 1px solid #C9A227; border-radius: 10px; padding: 6px 10px; font-size: 11px; line-height: 1.5; min-width: 190px; }
    .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 12px; margin-bottom: 12px; font-size: 11px; background: #F8FAFC; padding: 8px 10px; border-radius: 10px; border: 1px solid #E2E8F0; }
    .meta-label { font-size: 10px; color: #64748B; font-weight: 600; }
    .meta-val { font-weight: 800; color: #0F172A; margin-top: 2px; }
    .currency-section { margin-bottom: 12px; }
    .section-banner { display: flex; justify-content: space-between; align-items: center; background: #F3F8F5; border: 1px solid #C9A227; border-${isAr ? 'right' : 'left'}: 4px solid #0B3D2E; border-radius: 8px; padding: 5px 10px; margin-bottom: 6px; }
    .section-title { font-size: 12.5px; font-weight: 800; color: #0B3D2E; display: flex; align-items: center; gap: 6px; }
    .section-badge { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; border-radius: 5px; background: #0B3D2E; color: #fff; font-size: 10.5px; font-family: monospace; }
    .section-count { font-size: 10.5px; color: #475569; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 6px; border: 1px solid #CBD5E1; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { background: #0B3D2E; color: #fff; padding: 5px 8px; text-align: ${isAr ? 'right' : 'left'}; border: 1px solid rgba(255,255,255,0.2); font-weight: 700; white-space: nowrap; }
    td { padding: 5px 8px; border: 1px solid #E2E8F0; }
    tr.opening-row { background: #F1F5F9; }
    tr.totals-row { background: #F3F8F5; border-top: 2px solid #C9A227; }
    .unified-footer { border-top: 1px solid #CBD5E1; padding-top: 10px; margin-top: 10px; }
    .grand-title { font-size: 12px; font-weight: 800; color: #0B3D2E; margin-bottom: 6px; }
    .grand-table th { background: #F3F8F5; color: #0B3D2E; border: 1px solid #CBD5E1; }
    .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; border-top: 1px dashed #CBD5E1; padding-top: 8px; margin-top: 8px; font-size: 11px; }
    .sig-card { border: 1px solid #E2E8F0; border-radius: 8px; padding: 8px 10px; background: #F8FAFC; }
    .sig-title { font-weight: 700; margin-bottom: 14px; color: #1E293B; }
    .sig-line { border-bottom: 1px dashed #94A3B8; width: 80%; }
    .note-box { margin-top: 8px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 6px 10px; font-size: 10.5px; color: #475569; line-height: 1.45; }
    .num { font-family: monospace; direction: ltr; text-align: ${isAr ? 'left' : 'right'}; white-space: nowrap; }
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
      <header>
        <div class="header">
          <div class="brand-row">
            <svg width="36" height="36" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill="#0B3D2E" stroke="#C9A227" stroke-width="2.2"/>
              <path d="M8.5 13.5L13 27.5L18.5 17.5L23.5 27.5L32 11.5" stroke="#C9A227" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M22.5 21.5L26 25L33.5 11" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="32.5" cy="10.5" r="1.8" fill="#C9A227"/>
            </svg>
            <div>
              <div class="brand">${esc(isAr ? 'وفّي - كشف حساب' : 'Waffi - Account Statement')}</div>
              <div class="slogan">${esc(s.appName)}${businessName ? ` — ${esc(businessName)}` : ''}</div>
            </div>
          </div>
          <div class="ref-box">
            <div><span>${esc(isAr ? 'رقم الكشف:' : 'No:')}</span> <strong>${esc(unifiedSerial)}</strong></div>
            <div><span>${esc(isAr ? 'تاريخ الطباعة:' : 'Printed:')}</span> <strong>${esc(
      formatDateTimeDisplay(primaryStmt.generatedAtIso, language)
    )}</strong></div>
          </div>
        </div>

        <div class="meta">
          <div>
            <div class="meta-label">${esc(isAr ? 'اسم العميل' : 'Client')}</div>
            <div class="meta-val">${esc(primaryStmt.accountName)}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'الهاتف' : 'Phone')}</div>
            <div class="meta-val" dir="ltr" style="display:inline-block;">${esc(
              primaryStmt.accountPhone || (isAr ? 'غير مسجل' : '—')
            )}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'الفترة' : 'Period')}</div>
            <div class="meta-val">${esc(formattedFromDate)} ← ${esc(formattedToDate)}</div>
          </div>
          <div>
            <div class="meta-label">${esc(isAr ? 'العملة' : 'Currency')}</div>
            <div class="meta-val" style="color:#0B3D2E;">${esc(displayCurrencyLabel)}</div>
          </div>
        </div>
      </header>

      ${currencySectionsHtml}

      <footer class="unified-footer avoid-break">
        ${grandSummaryHtml}

        <div class="signatures">
          <div class="sig-card">
            <div class="sig-title">${esc(isAr ? 'توقيع المحاسب:' : 'Accountant:')}</div>
            <div class="sig-line"></div>
          </div>
          <div class="sig-card" style="text-align:center;display:flex;flex-direction:column;justify-content:center;align-items:center;">
            <div style="border:2px dashed #C9A227;border-radius:999px;padding:4px 14px;color:#0B3D2E;font-weight:800;font-size:10.5px;">
              ${esc(appName)} · ${esc(isAr ? 'الختم الرسمي' : 'OFFICIAL SEAL')}
            </div>
          </div>
          <div class="sig-card">
            <div class="sig-title">${esc(isAr ? 'توقيع العميل:' : 'Client:')}</div>
            <div class="sig-line"></div>
          </div>
        </div>

        <div class="note-box">
          <strong>${esc(isAr ? 'ملاحظة: ' : 'Note: ')}</strong>
          ${esc(
            isAr
              ? 'كشف موحّد بالتقويم الميلادي؛ أرصدة كل عملة مستقلة تماماً دون جمع أو تحويل، وللمراجعة خلال 7 أيام من تاريخ الطباعة.'
              : 'Unified Gregorian statement; each currency balance is independent without conversion. Report discrepancies within 7 days.'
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
    const fileName = buildArabicStatementFileName(first.accountName, '.pdf');
    await exportElementToPdf(params.element, fileName, { widthPx: 1040 });
  }

  public static async downloadStatementImage(params: {
    element: HTMLElement | null;
    statements: AccountStatement[];
  }): Promise<void> {
    if (!params.element || params.statements.length === 0) return;
    const first = params.statements[0];
    const fileName = buildArabicStatementFileName(first.accountName, '.png');
    await exportElementToPng(params.element, fileName, { widthPx: 1040 });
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
  const [exportingType, setExportingType] = useState<null | 'pdf' | 'png' | 'xlsx' | 'share'>(null);
  const [sharePreviewPayload, setSharePreviewPayload] = useState<ShareDocumentPayload | null>(null);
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
    if (statements.length === 0 || exportingType) return;
    setExportingType('share');
    try {
      const primary = statements[0];
      const generated = statementDocRef.current
        ? await generateElementPdfAndPngBlobs(statementDocRef.current, { widthPx: 1040, scale: 2 })
        : await generateStatementPdfFromData({ statements, businessName, language });

      setSharePreviewPayload({
        kind: 'statement',
        title: `مشاركة كشف حساب — ${primary.accountName}`,
        primaryFileType: 'pdf',
        pdfBlob: generated.pdfBlob,
        pdfFileName: buildArabicStatementFileName(primary.accountName, '.pdf'),
        pngBlob: generated.pngBlob,
        pngFileName: buildArabicStatementFileName(primary.accountName, '.png'),
        previewImageUrl: generated.previewDataUrl,
        shareMessageText: buildStatementShareCaption(statements),
        customerPhone: primary.accountPhone,
      });
    } finally {
      setExportingType(null);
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

      <DocumentSharePreviewModal
        payload={sharePreviewPayload}
        onClose={() => setSharePreviewPayload(null)}
      />
    </AppModal>
  );
};
