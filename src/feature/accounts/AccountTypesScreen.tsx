import React, { useState } from 'react';
import {
  AccountType,
  Currency,
  Language,
  PRIMARY_ACCOUNT_TYPES,
} from '../../domain/model/types';
import { calculateAccountBalancesByCurrency } from '../../domain/calculator/ledgerCalculator';
import { formatMinorAmount } from '../../core/formatting/formatters';
import { getStrings } from '../../core/i18n/strings';
import { useLedger } from '../../state/LedgerContext';
import {
  Users,
  Truck,
  TrendingDown,
  TrendingUp,
  Plus,
  Edit2,
  Eye,
  Coins,
} from 'lucide-react';

const CATEGORY_META: Record<
  AccountType,
  {
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
    badgeBg: string;
    iconBg: string;
    iconColor: string;
    Icon: React.FC<{ className?: string }>;
  }
> = {
  [AccountType.CUSTOMER]: {
    titleAr: 'العملاء',
    titleEn: 'Customers',
    descAr: 'حسابات العملاء، المبيعات الآجلة، وتحصيل الديون',
    descEn: 'Customer accounts, credit sales, and debt collection',
    badgeBg: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    iconBg: 'bg-emerald-100/80 dark:bg-emerald-950',
    iconColor: 'text-[#0B3D2E] dark:text-emerald-400',
    Icon: Users,
  },
  [AccountType.SUPPLIER]: {
    titleAr: 'الموردين',
    titleEn: 'Suppliers',
    descAr: 'حسابات الموردين، المشتريات الآجلة، والمستحقات',
    descEn: 'Supplier accounts, credit purchases, and payables',
    badgeBg: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    iconBg: 'bg-amber-100/80 dark:bg-amber-950',
    iconColor: 'text-amber-700 dark:text-amber-400',
    Icon: Truck,
  },
  [AccountType.EXPENSE_ACCOUNT]: {
    titleAr: 'المصروفات',
    titleEn: 'Expenses',
    descAr: 'حسابات المصروفات التشغيلية، الإيجارات، والرواتب',
    descEn: 'Operating expenses, rent, and payroll accounts',
    badgeBg: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    iconBg: 'bg-rose-100/80 dark:bg-rose-950',
    iconColor: 'text-rose-700 dark:text-rose-400',
    Icon: TrendingDown,
  },
  [AccountType.REVENUE_ACCOUNT]: {
    titleAr: 'الإيرادات',
    titleEn: 'Revenues',
    descAr: 'حسابات الإيرادات المتنوعة، المبيعات، والعوائد',
    descEn: 'Revenue accounts, direct income, and returns',
    badgeBg: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
    iconBg: 'bg-teal-100/80 dark:bg-teal-950',
    iconColor: 'text-teal-700 dark:text-teal-400',
    Icon: TrendingUp,
  },
  [AccountType.GENERAL]: {
    titleAr: 'عام',
    titleEn: 'General',
    descAr: 'حسابات عامة متنوعة',
    descEn: 'General miscellaneous accounts',
    badgeBg: 'bg-slate-100 text-slate-700 border-slate-200',
    iconBg: 'bg-slate-200',
    iconColor: 'text-slate-700',
    Icon: Users,
  },
  [AccountType.PERSONAL]: {
    titleAr: 'شخصي',
    titleEn: 'Personal',
    descAr: 'حسابات شخصية',
    descEn: 'Personal accounts',
    badgeBg: 'bg-slate-100 text-slate-700 border-slate-200',
    iconBg: 'bg-slate-200',
    iconColor: 'text-slate-700',
    Icon: Users,
  },
};

export const AccountTypesScreen: React.FC = () => {
  const { snapshot, openAccountDetails, openAccountModal } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [selectedCategory, setSelectedCategory] = useState<AccountType | 'ALL'>('ALL');

  const activeAccounts = snapshot.accounts.filter((a) => !a.archived);

  const getAccountsForType = (type: AccountType) =>
    activeAccounts.filter((a) =>
      type === AccountType.CUSTOMER
        ? a.type === AccountType.CUSTOMER ||
          a.type === AccountType.GENERAL ||
          a.type === AccountType.PERSONAL
        : a.type === type
    );

  const displayedAccounts =
    selectedCategory === 'ALL'
      ? activeAccounts
      : getAccountsForType(selectedCategory);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {isAr ? 'شاشة نوع الحساب وتصنيف الحسابات' : 'Account Types & Classification'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'تصنيف الحسابات إلى عملاء، موردين، مصروفات، وإيرادات مع دعم تعدد العملات لكل حساب'
              : 'Classify accounts into Customers, Suppliers, Expenses, and Revenues with multi-currency support'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => openAccountModal()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#0B3D2E]/90 text-white text-xs font-bold cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4 text-[#C9A227]" />
          <span>{isAr ? 'إضافة حساب جديد' : 'Add Account'}</span>
        </button>
      </div>

      {/* 4 Primary Category Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {PRIMARY_ACCOUNT_TYPES.map((type) => {
          const meta = CATEGORY_META[type];
          const Icon = meta.Icon;
          const typeAccounts = getAccountsForType(type);
          const isSelected = selectedCategory === type;

          // Aggregate balances per currency across accounts in this category
          const currencyNet = new Map<Currency, number>();
          for (const acc of typeAccounts) {
            const byCurr = calculateAccountBalancesByCurrency(
              acc.id,
              snapshot.ledger_transactions
            );
            for (const [curr, bal] of Object.entries(byCurr) as Array<[Currency, number]>) {
              if (bal !== 0) {
                currencyNet.set(curr, (currencyNet.get(curr) ?? 0) + bal);
              }
            }
          }

          return (
            <div
              key={type}
              onClick={() => setSelectedCategory(isSelected ? 'ALL' : type)}
              className={`cursor-pointer rounded-2xl p-4 border transition-all flex flex-col justify-between ${
                isSelected
                  ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-md ring-2 ring-[#C9A227]/40'
                  : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-slate-200/90 dark:border-slate-800 hover:border-[#0B3D2E]/40 shadow-xs'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      isSelected
                        ? 'bg-white/15 text-[#C9A227]'
                        : `${meta.iconBg} ${meta.iconColor}`
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span
                    className={`text-xs font-extrabold px-2.5 py-1 rounded-lg font-num ${
                      isSelected
                        ? 'bg-[#C9A227] text-[#0B3D2E]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {typeAccounts.length} {isAr ? 'حساب' : 'acc'}
                  </span>
                </div>

                <h3 className="font-extrabold text-base">
                  {isAr ? meta.titleAr : meta.titleEn}
                </h3>
                <p
                  className={`text-[11px] mt-0.5 line-clamp-2 ${
                    isSelected ? 'text-white/75' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isAr ? meta.descAr : meta.descEn}
                </p>
              </div>

              <div className="mt-3 pt-2.5 border-t border-current/10 flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {Array.from(currencyNet.entries()).map(([curr, net]) => (
                    <span
                      key={curr}
                      dir="ltr"
                      className={`text-[11px] font-bold font-num px-1.5 py-0.5 rounded ${
                        isSelected
                          ? 'bg-white/15 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {formatMinorAmount(Math.abs(net), curr, lang)}
                    </span>
                  ))}
                  {currencyNet.size === 0 && (
                    <span
                      className={`text-[11px] ${
                        isSelected ? 'text-white/60' : 'text-slate-400'
                      }`}
                    >
                      {isAr ? 'لا يوجد رصيد' : 'No balance'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openAccountModal();
                  }}
                  title={isAr ? `إضافة ${meta.titleAr}` : `Add ${meta.titleEn}`}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#C9A227] text-[#0B3D2E] hover:bg-[#C9A227]/90'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-100'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            selectedCategory === 'ALL'
              ? 'bg-[#0B3D2E] text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
          }`}
        >
          {isAr ? `الكل (${activeAccounts.length})` : `All (${activeAccounts.length})`}
        </button>
        {PRIMARY_ACCOUNT_TYPES.map((type) => {
          const meta = CATEGORY_META[type];
          const count = getAccountsForType(type).length;
          return (
            <button
              key={type}
              type="button"
              onClick={() => setSelectedCategory(type)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                selectedCategory === type
                  ? 'bg-[#0B3D2E] text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
              }`}
            >
              {isAr ? meta.titleAr : meta.titleEn} ({count})
            </button>
          );
        })}
      </div>

      {/* Accounts List under Selected Category */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
        {displayedAccounts.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-bold text-slate-500 dark:text-slate-400">
              {isAr
                ? 'لا توجد حسابات في هذا التصنيف حالياً'
                : 'No accounts in this category yet'}
            </p>
            <button
              type="button"
              onClick={() => openAccountModal()}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B3D2E] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#C9A227]" />
              <span>{isAr ? 'إضافة حساب جديد' : 'Add New Account'}</span>
            </button>
          </div>
        ) : (
          displayedAccounts.map((acc) => {
            const meta = CATEGORY_META[acc.type] ?? CATEGORY_META[AccountType.CUSTOMER];
            const currencies =
              acc.enabledCurrencies && acc.enabledCurrencies.length > 0
                ? acc.enabledCurrencies
                : [acc.currency];
            const byCurr = calculateAccountBalancesByCurrency(
              acc.id,
              snapshot.ledger_transactions
            );

            return (
              <div
                key={acc.id}
                onClick={() => openAccountDetails(acc.id)}
                className="p-3.5 hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                      {acc.name}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${meta.badgeBg}`}
                    >
                      {s.accountTypes[acc.type]}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      <Coins className="w-3 h-3 text-[#C9A227]" />
                      {currencies.length === 3
                        ? isAr
                          ? 'كل العملات (SAR/YER/USD)'
                          : 'All Currencies'
                        : currencies.join(' · ')}
                    </span>
                  </div>
                  {(acc.phone || acc.notes) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {[acc.phone, acc.notes].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-end">
                    {(Object.entries(byCurr) as Array<[Currency, number]>)
                      .filter(([, b]) => b !== 0)
                      .map(([curr, b]) => (
                        <div
                          key={curr}
                          dir="ltr"
                          className={`text-xs font-extrabold font-num ${
                            b > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {formatMinorAmount(Math.abs(b), curr, lang)}
                        </div>
                      ))}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openAccountModal(acc.id);
                    }}
                    title={isAr ? 'تعديل التصنيف والعملات' : 'Edit Category & Currencies'}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openAccountDetails(acc.id);
                    }}
                    title={isAr ? 'عرض الحساب' : 'View Account'}
                    className="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 text-[#0B3D2E] dark:text-[#C9A227] transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
