import React, { useMemo, useState } from 'react';
import {
  AccountEntity,
  AccountType,
  Currency,
  Language,
  LedgerTransactionEntity,
  PRIMARY_ACCOUNT_TYPES,
  TransactionType,
} from '../../domain/model/types';
import {
  buildCollectionPriorityQueue,
  calculateAccountBalancesByCurrency,
  getActiveTransactions,
} from '../../domain/calculator/ledgerCalculator';
import {
  ALL_CURRENCIES,
  formatDateTimeDisplay,
  formatMinorAmount,
  getTodayIsoDate,
} from '../../core/formatting/formatters';
import { getStrings } from '../../core/i18n/strings';
import { useLedger } from '../../state/LedgerContext';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';
import {
  FileSpreadsheet,
  PieChart,
  TrendingUp,
  AlertTriangle,
  BookOpen,
  Calendar,
  Share2,
  RotateCcw,
} from 'lucide-react';

type ReportTabId =
  | 'CATEGORY_BALANCES'
  | 'DEBT_COLLECTION_MOVEMENT'
  | 'INCOME_EXPENSE_SUMMARY'
  | 'OVERDUE_DEBTS'
  | 'VOUCHERS_JOURNAL';

export const ReportsLibraryScreen: React.FC = () => {
  const { snapshot, openAccountDetails } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [activeReport, setActiveReport] = useState<ReportTabId>('CATEGORY_BALANCES');
  const [currencyFilter, setCurrencyFilter] = useState<Currency | 'ALL'>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedVoucher, setSelectedVoucher] = useState<LedgerTransactionEntity | null>(null);

  const accountMap = useMemo(
    () => new Map<string, AccountEntity>(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const filteredTx = useMemo(() => {
    return getActiveTransactions(snapshot.ledger_transactions)
      .filter((t) => {
        if (currencyFilter !== 'ALL' && t.currency !== currencyFilter) return false;
        const ymd = t.occurredAt.slice(0, 10);
        if (dateFrom && ymd < dateFrom) return false;
        if (dateTo && ymd > dateTo) return false;
        return true;
      })
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [snapshot.ledger_transactions, currencyFilter, dateFrom, dateTo]);

  const reportTabs: Array<{
    id: ReportTabId;
    titleAr: string;
    titleEn: string;
    Icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'CATEGORY_BALANCES',
      titleAr: 'أرصدة التصنيفات',
      titleEn: 'Category Balances',
      Icon: PieChart,
    },
    {
      id: 'DEBT_COLLECTION_MOVEMENT',
      titleAr: 'حركة الديون والتحصيل',
      titleEn: 'Debt & Collection',
      Icon: FileSpreadsheet,
    },
    {
      id: 'INCOME_EXPENSE_SUMMARY',
      titleAr: 'المصروفات والإيرادات',
      titleEn: 'Income & Expenses',
      Icon: TrendingUp,
    },
    {
      id: 'OVERDUE_DEBTS',
      titleAr: 'الديون المتأخرة',
      titleEn: 'Overdue Debts',
      Icon: AlertTriangle,
    },
    {
      id: 'VOUCHERS_JOURNAL',
      titleAr: 'دفتر السندات اليومي',
      titleEn: 'Vouchers Journal',
      Icon: BookOpen,
    },
  ];

  const currenciesToShow =
    currencyFilter === 'ALL' ? ALL_CURRENCIES : [currencyFilter];

  const overdueList = useMemo(() => {
    return buildCollectionPriorityQueue(
      snapshot.accounts,
      snapshot.ledger_transactions,
      snapshot.payment_promises,
      getTodayIsoDate()
    ).filter((item) => currencyFilter === 'ALL' || item.currency === currencyFilter);
  }, [
    snapshot.accounts,
    snapshot.ledger_transactions,
    snapshot.payment_promises,
    currencyFilter,
  ]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {isAr ? 'مكتبة التقارير المتنوعة' : 'Reports Library'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'تقارير تفصيلية للأرصدة، التحصيل، المصروفات والإيرادات، وسجل السندات مع إمكانية مشاركة أي سند كصورة'
              : 'Detailed reports for balances, collection, income & expenses, and vouchers journal'}
          </p>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {reportTabs.map((tab) => {
          const Icon = tab.Icon;
          const active = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReport(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                active
                  ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#C9A227]' : 'text-slate-500'}`} />
              <span>{isAr ? tab.titleAr : tab.titleEn}</span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar: Currency + Clean Date Range */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3">
        {/* Currency Filter */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCurrencyFilter('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              currencyFilter === 'ALL'
                ? 'bg-[#0B3D2E] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {isAr ? 'كل العملات' : 'All Currencies'}
          </button>
          {ALL_CURRENCIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCurrencyFilter(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                currencyFilter === c
                  ? 'bg-[#0B3D2E] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {/* Clean Date Range Filter */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-500">
              {isAr ? 'من' : 'From'}
            </span>
            <input
              type="date"
              dir="ltr"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs font-num text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1">
            <span className="text-[11px] font-bold text-slate-500">
              {isAr ? 'إلى' : 'To'}
            </span>
            <input
              type="date"
              dir="ltr"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-xs font-num text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none"
            />
          </div>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors cursor-pointer"
              title={isAr ? 'مسح التاريخ' : 'Reset dates'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Report 1: Category Balances */}
      {activeReport === 'CATEGORY_BALANCES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PRIMARY_ACCOUNT_TYPES.map((type) => {
            const catAccounts = snapshot.accounts.filter(
              (a) =>
                !a.archived &&
                (type === AccountType.CUSTOMER
                  ? a.type === AccountType.CUSTOMER ||
                    a.type === AccountType.GENERAL ||
                    a.type === AccountType.PERSONAL
                  : a.type === type)
            );

            return (
              <div
                key={type}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                    {s.accountTypes[type]}
                  </h3>
                  <span className="text-xs font-bold font-num px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {catAccounts.length} {isAr ? 'حساب' : 'accounts'}
                  </span>
                </div>

                <div className="space-y-2">
                  {currenciesToShow.map((curr) => {
                    let forMe = 0;
                    let onMe = 0;
                    for (const acc of catAccounts) {
                      const byCurr = calculateAccountBalancesByCurrency(acc.id, filteredTx);
                      const bal = byCurr[curr] ?? 0;
                      if (bal > 0) forMe += bal;
                      else if (bal < 0) onMe += Math.abs(bal);
                    }
                    return (
                      <div
                        key={curr}
                        className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-200/60 dark:border-slate-700"
                      >
                        <span className="font-extrabold text-slate-700 dark:text-slate-200">
                          {curr}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold font-num" dir="ltr">
                            {isAr ? 'لك: ' : 'For you: '}
                            {formatMinorAmount(forMe, curr, lang)}
                          </span>
                          <span className="text-rose-700 dark:text-rose-400 font-bold font-num" dir="ltr">
                            {isAr ? 'عليك: ' : 'On you: '}
                            {formatMinorAmount(onMe, curr, lang)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 2: Debt & Collection Movement */}
      {activeReport === 'DEBT_COLLECTION_MOVEMENT' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {currenciesToShow.map((curr) => {
            const currTx = filteredTx.filter((t) => t.currency === curr);
            const totalDebts = currTx
              .filter((t) => t.type === TransactionType.DEBT)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const totalPayments = currTx
              .filter((t) => t.type === TransactionType.PAYMENT)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const collectionRate =
              totalDebts > 0 ? Math.min(100, Math.round((totalPayments / totalDebts) * 100)) : 0;

            return (
              <div
                key={curr}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227] bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg">
                    {curr}
                  </span>
                  <span className="text-xs font-bold font-num text-slate-500">
                    {isAr ? `نسبة التحصيل: ${collectionRate}%` : `Collection: ${collectionRate}%`}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1.5 px-2.5 bg-rose-50/70 dark:bg-rose-950/30 rounded-xl text-rose-800 dark:text-rose-300 font-bold">
                    <span>{isAr ? 'إجمالي الديون المسجلة' : 'Total Debts'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalDebts, curr, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 px-2.5 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl text-emerald-800 dark:text-emerald-300 font-bold">
                    <span>{isAr ? 'إجمالي السداد والتحصيل' : 'Total Collected'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalPayments, curr, lang)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 3: Income & Expenses Summary */}
      {activeReport === 'INCOME_EXPENSE_SUMMARY' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {currenciesToShow.map((curr) => {
            const currTx = filteredTx.filter((t) => t.currency === curr);
            const totalIncome = currTx
              .filter((t) => t.type === TransactionType.INCOME)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const totalExpense = currTx
              .filter((t) => t.type === TransactionType.EXPENSE)
              .reduce((acc, t) => acc + t.amountMinor, 0);
            const net = totalIncome - totalExpense;

            return (
              <div
                key={curr}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227] bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg">
                    {curr}
                  </span>
                  <span
                    dir="ltr"
                    className={`text-xs font-extrabold font-num ${
                      net >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {isAr ? 'الصافي: ' : 'Net: '}
                    {formatMinorAmount(Math.abs(net), curr, lang)}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1.5 px-2.5 bg-teal-50/70 dark:bg-teal-950/30 rounded-xl text-teal-800 dark:text-teal-300 font-bold">
                    <span>{isAr ? 'إجمالي الإيرادات' : 'Total Income'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalIncome, curr, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 px-2.5 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl text-amber-800 dark:text-amber-300 font-bold">
                    <span>{isAr ? 'إجمالي المصروفات' : 'Total Expenses'}</span>
                    <span dir="ltr" className="font-num">
                      {formatMinorAmount(totalExpense, curr, lang)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Report 4: Overdue Debts */}
      {activeReport === 'OVERDUE_DEBTS' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
          {overdueList.length === 0 ? (
            <div className="p-8 text-center text-sm font-bold text-slate-500">
              {isAr
                ? 'لا توجد ديون متأخرة أو حسابات تحتاج متابعة حالياً'
                : 'No overdue debts at the moment'}
            </div>
          ) : (
            overdueList.map((item) => (
              <div
                key={`${item.account.id}-${item.currency}`}
                onClick={() => openAccountDetails(item.account.id)}
                className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm text-slate-900 dark:text-white">
                    {item.account.name}
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold">
                    {isAr
                      ? `متأخر منذ ${item.overdueDays} يوم`
                      : `${item.overdueDays} days overdue`}
                  </p>
                </div>
                <span className="font-extrabold font-num text-sm text-rose-700 dark:text-rose-400" dir="ltr">
                  {formatMinorAmount(Math.abs(item.balanceMinor), item.currency, lang)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Report 5: Vouchers Journal (Click any voucher to share as image) */}
      {activeReport === 'VOUCHERS_JOURNAL' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
          {filteredTx.length === 0 ? (
            <div className="p-8 text-center text-sm font-bold text-slate-500">
              {isAr ? 'لا توجد سندات مطابقة للفترة المحددة' : 'No matching vouchers'}
            </div>
          ) : (
            filteredTx.map((tx) => {
              const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
              return (
                <div
                  key={tx.id}
                  onClick={() => setSelectedVoucher(tx)}
                  className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-num font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        #{tx.sequenceNumber}
                      </span>
                      <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {acc?.name ?? s.transactionTypes[tx.type]}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227]">
                        {s.transactionTypes[tx.type]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      <span className="font-num" dir="ltr">
                        {formatDateTimeDisplay(tx.occurredAt, lang)}
                      </span>
                      {tx.note ? ` · ${tx.note}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-extrabold font-num text-sm text-slate-900 dark:text-white" dir="ltr">
                      {formatMinorAmount(tx.amountMinor, tx.currency, lang)}
                    </span>
                    <span
                      className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227]"
                      title={isAr ? 'عرض ومشاركة السند كصورة' : 'View & Share Voucher Image'}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Voucher Share Modal */}
      <TransactionVoucherModal
        transaction={selectedVoucher}
        account={selectedVoucher?.accountId ? accountMap.get(selectedVoucher.accountId) : undefined}
        language={lang}
        onClose={() => setSelectedVoucher(null)}
      />
    </div>
  );
};
