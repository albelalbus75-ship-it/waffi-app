import React, { useMemo, useState } from 'react';
import {
  Ban,
  Edit3,
  Lock,
  MoreVertical,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  Trash2,
  Users,
  UserPlus,
} from 'lucide-react';
import {
  AccountType,
  Currency,
  Language,
  PromiseStatus,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  formatDateDisplay,
  getTodayIsoDate,
  normalizeArabicDigits,
  sanitizePhoneForLink,
} from '../../core/formatting/formatters';
import { buildAccountComputedSummaries } from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  FilterChipRow,
  SearchBar,
  StatusChip,
} from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import { QuickCustomerModal } from './QuickCustomerModal';

type SortOption = 'priority' | 'balance' | 'recent' | 'name';

export const AccountsScreen: React.FC = () => {
  const {
    snapshot,
    accountRepo,
    useCases,
    openAccountModal,
    openAccountDetails,
    openTransactionModal,
    showToast,
  } = useLedger();

  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [query, setQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'ALL' | AccountType>('ALL');
  const [selectedCurrency, setSelectedCurrency] = useState<'ALL' | Currency>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('priority');
  const [showArchived, setShowArchived] = useState(false);
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingDeleteAccount, setPendingDeleteAccount] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const accountsWithMovements = useMemo(() => {
    const set = new Set<string>();
    for (const tx of snapshot.ledger_transactions) {
      if (tx.accountId) set.add(tx.accountId);
    }
    for (const r of snapshot.debt_receipts) {
      if (r.linkedAccountId) set.add(r.linkedAccountId);
    }
    return set;
  }, [snapshot.ledger_transactions, snapshot.debt_receipts]);

  const summaries = useMemo(
    () =>
      buildAccountComputedSummaries(
        snapshot.accounts,
        snapshot.ledger_transactions,
        snapshot.payment_promises,
        getTodayIsoDate()
      ),
    [snapshot.accounts, snapshot.ledger_transactions, snapshot.payment_promises]
  );

  const filteredSummaries = useMemo(() => {
    const q = normalizeArabicDigits(query).trim().toLowerCase();

    const list = summaries.filter((item) => {
      if (!showArchived && item.account.archived) return false;
      if (selectedType !== 'ALL' && item.account.type !== selectedType) return false;
      if (selectedCurrency !== 'ALL' && item.account.currency !== selectedCurrency) return false;
      if (q) {
        const nameMatch = item.account.name.toLowerCase().includes(q);
        const phoneMatch = item.account.phone
          ? normalizeArabicDigits(item.account.phone).includes(q)
          : false;
        if (!nameMatch && !phoneMatch) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.account.name.localeCompare(b.account.name, lang);
        case 'balance':
          return Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor);
        case 'recent':
          return (b.lastTransactionAt ?? b.account.createdAt).localeCompare(
            a.lastTransactionAt ?? a.account.createdAt
          );
        case 'priority':
        default:
          return b.priorityScore - a.priorityScore;
      }
    });
  }, [summaries, showArchived, selectedType, selectedCurrency, query, sortBy, lang]);

  const typeCounts = useMemo(() => {
    const base = summaries.filter((i) => (showArchived ? true : !i.account.archived));
    return {
      ALL: base.length,
      [AccountType.CUSTOMER]: base.filter((i) => i.account.type === AccountType.CUSTOMER).length,
      [AccountType.SUPPLIER]: base.filter((i) => i.account.type === AccountType.SUPPLIER).length,
      [AccountType.EXPENSE_ACCOUNT]: base.filter((i) => i.account.type === AccountType.EXPENSE_ACCOUNT).length,
      [AccountType.REVENUE_ACCOUNT]: base.filter((i) => i.account.type === AccountType.REVENUE_ACCOUNT).length,
    };
  }, [summaries, showArchived]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {s.nav.accounts}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-num">
            {isAr
              ? `إجمالي الحسابات المعروضة: ${filteredSummaries.length}`
              : `Showing ${filteredSummaries.length} account(s)`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <AppButton
            variant="outline"
            icon={<UserPlus className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
            onClick={() => setQuickCustomerOpen(true)}
          >
            {isAr ? 'إضافة عميل سريع' : 'Quick Customer'}
          </AppButton>
          <AppButton icon={<Plus className="w-4 h-4" />} onClick={() => openAccountModal()}>
            {isAr ? 'إضافة حساب' : 'Add Account'}
          </AppButton>
        </div>
      </div>

      {/* Search + Currency + Sort Bar */}
      <AppCard padding="sm" className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <SearchBar
            className="md:col-span-6"
            value={query}
            onChange={setQuery}
            placeholder={
              isAr
                ? 'ابحث باسم الحساب أو رقم الهاتف...'
                : 'Search by account name or phone number...'
            }
          />

          <div className="md:col-span-3">
            <select
              aria-label={s.common.currency}
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value as 'ALL' | Currency)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">{isAr ? 'جميع العملات' : 'All Currencies'}</option>
              {ALL_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label={isAr ? 'ترتيب حسب' : 'Sort by'}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="priority">{isAr ? 'الترتيب: أولوية المتابعة' : 'Sort: Follow-up Priority'}</option>
              <option value="balance">{isAr ? 'الترتيب: الأعلى رصيداً' : 'Sort: Highest Balance'}</option>
              <option value="recent">{isAr ? 'الترتيب: آخر حركة' : 'Sort: Most Recent'}</option>
              <option value="name">{isAr ? 'الترتيب: الاسم (أبجدي)' : 'Sort: Name (A-Z)'}</option>
            </select>
          </div>
        </div>

        {/* Account Type Filter Chips (4 Categories) + Show Stopped Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <FilterChipRow
            selected={selectedType}
            onSelect={setSelectedType}
            options={[
              { value: 'ALL', label: s.common.all, count: typeCounts.ALL },
              {
                value: AccountType.CUSTOMER,
                label: s.accountTypes[AccountType.CUSTOMER],
                count: typeCounts[AccountType.CUSTOMER],
              },
              {
                value: AccountType.SUPPLIER,
                label: s.accountTypes[AccountType.SUPPLIER],
                count: typeCounts[AccountType.SUPPLIER],
              },
              {
                value: AccountType.EXPENSE_ACCOUNT,
                label: s.accountTypes[AccountType.EXPENSE_ACCOUNT],
                count: typeCounts[AccountType.EXPENSE_ACCOUNT],
              },
              {
                value: AccountType.REVENUE_ACCOUNT,
                label: s.accountTypes[AccountType.REVENUE_ACCOUNT],
                count: typeCounts[AccountType.REVENUE_ACCOUNT],
              },
            ]}
          />

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-700"
            />
            <span>{isAr ? 'عرض الموقوفة' : 'Show Stopped'}</span>
          </label>
        </div>
      </AppCard>

      {/* Accounts List */}
      {filteredSummaries.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title={
            query || selectedType !== 'ALL' || selectedCurrency !== 'ALL'
              ? isAr
                ? 'لا توجد حسابات مطابقة للبحث'
                : 'No matching accounts'
              : isAr
              ? 'لا توجد حسابات بعد'
              : 'No accounts yet'
          }
          description={
            isAr
              ? 'أضف حسابات العملاء والموردين والأشخاص لتسجيل الديون والدفعات ومتابعة الأرصدة لكل عملة.'
              : 'Add customers, suppliers, or personal accounts to track balances and payments by currency.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={() => openAccountModal()}>
              {isAr ? 'إضافة حساب' : 'Add Account'}
            </AppButton>
          }
        />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredSummaries.map((item) => {
            const { account, balanceMinor, lastTransactionAt, followUpStatus, needsFollowUp } = item;
            const isMenuOpen = openMenuId === account.id;

            return (
              <div
                key={account.id}
                className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                {/* Clickable Main Info */}
                <button
                  type="button"
                  onClick={() => openAccountDetails(account.id)}
                  className="flex-1 min-w-0 text-start cursor-pointer focus-visible:outline-none"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {account.name}
                    </span>
                    {account.archived && <StatusChip status="ARCHIVED" language={lang} />}
                    {!account.archived && followUpStatus && (
                      <StatusChip status={followUpStatus} language={lang} />
                    )}
                    {!account.archived && !followUpStatus && balanceMinor !== 0 && (
                      <StatusChip status="PENDING" language={lang} />
                    )}
                    {!account.archived && !followUpStatus && balanceMinor === 0 && lastTransactionAt && (
                      <StatusChip status={PromiseStatus.PAID} language={lang} />
                    )}
                    {!account.archived && !followUpStatus && needsFollowUp && (
                      <StatusChip status="NEEDS_FOLLOW_UP" language={lang} />
                    )}
                  </div>

                  {/* Clean unboxed metadata row */}
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                    <span>{s.accountTypes[account.type]}</span>
                    <span>·</span>
                    <span className="font-num font-medium">
                      {account.enabledCurrencies && account.enabledCurrencies.length > 0
                        ? account.enabledCurrencies.join(' / ')
                        : account.currency}
                    </span>
                    {account.phone && (
                      <>
                        <span>·</span>
                        <span dir="ltr" className="font-num">
                          {account.phone}
                        </span>
                      </>
                    )}
                    {lastTransactionAt && (
                      <>
                        <span>·</span>
                        <span>
                          {isAr ? 'آخر حركة:' : 'Last:'}{' '}
                          <span className="font-num">{formatDateDisplay(lastTransactionAt, lang)}</span>
                        </span>
                      </>
                    )}
                  </div>
                </button>

                {/* Right Zone: Balance + Quick Actions */}
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => openAccountDetails(account.id)}
                    className="text-end cursor-pointer"
                  >
                    <AmountText
                      amountMinor={balanceMinor}
                      currency={account.currency}
                      language={lang}
                      size="md"
                      showDirectionLabel
                    />
                  </button>

                  {/* Quick Actions Menu Trigger */}
                  <div className="relative">
                    <button
                      type="button"
                      aria-label={isAr ? 'إجراءات سريعة' : 'Quick actions'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(isMenuOpen ? null : account.id);
                      }}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {isMenuOpen && (
                      <div
                        className="absolute end-0 top-11 z-30 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 text-sm"
                        onMouseLeave={() => setOpenMenuId(null)}
                      >
                        {!account.archived && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              openTransactionModal({
                                accountId: account.id,
                                type: TransactionType.PAYMENT,
                                direction:
                                  balanceMinor >= 0
                                    ? TransactionDirection.IN
                                    : TransactionDirection.OUT,
                              });
                            }}
                            className="w-full px-3.5 py-2 text-start flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer"
                          >
                            <Receipt className="w-4 h-4 text-emerald-600" />
                            <span>{isAr ? 'تسجيل سداد' : 'Record Payment'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            openAccountModal(account.id);
                          }}
                          className="w-full px-3.5 py-2 text-start flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4 text-blue-600" />
                          <span>{s.common.edit}</span>
                        </button>
                        {account.phone && (
                          <a
                            href={`tel:${sanitizePhoneForLink(account.phone)}`}
                            onClick={() => setOpenMenuId(null)}
                            className="w-full px-3.5 py-2 text-start flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100"
                          >
                            <Phone className="w-4 h-4 text-slate-500" />
                            <span>{isAr ? 'اتصال' : 'Call'}</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            accountRepo.setArchived(account.id, !account.archived);
                            setOpenMenuId(null);
                            showToast(
                              account.archived
                                ? isAr
                                  ? 'تم تفعيل الحساب'
                                  : 'Account enabled'
                                : isAr
                                ? 'تم توقيف الحساب'
                                : 'Account stopped',
                              'info'
                            );
                          }}
                          className="w-full px-3.5 py-2 text-start flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-amber-700 dark:text-amber-400 cursor-pointer"
                        >
                          {account.archived ? (
                            <RotateCcw className="w-4 h-4" />
                          ) : (
                            <Ban className="w-4 h-4" />
                          )}
                          <span>{account.archived ? s.common.unarchive : s.common.archive}</span>
                        </button>

                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                        {accountsWithMovements.has(account.id) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              showToast(
                                isAr ? 'توقيف' : 'Stop only',
                                'error'
                              );
                            }}
                            className="w-full px-3.5 py-2 text-start flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-not-allowed"
                          >
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isAr ? 'توقيف' : 'Stop only'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setPendingDeleteAccount({ id: account.id, name: account.name });
                            }}
                            className="w-full px-3.5 py-2 text-start flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>{isAr ? 'حذف الحساب' : 'Delete Account'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Modal (only reachable for accounts with zero transactions) */}
      <AppModal
        open={Boolean(pendingDeleteAccount)}
        onClose={() => setPendingDeleteAccount(null)}
        title={isAr ? 'تأكيد حذف الحساب' : 'Confirm Account Deletion'}
        subtitle={pendingDeleteAccount?.name}
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isAr
              ? 'هذا الحساب لا يحتوي على أي حركات مالية ويمكن حذفه نهائياً. هل أنت متأكد من المتابعة؟'
              : 'This account has no recorded transactions and can be permanently deleted. Are you sure you want to continue?'}
          </p>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <AppButton variant="outline" onClick={() => setPendingDeleteAccount(null)}>
              {s.common.cancel}
            </AppButton>
            <AppButton
              variant="danger"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => {
                if (!pendingDeleteAccount) return;
                try {
                  useCases.deleteAccount(pendingDeleteAccount.id);
                  setPendingDeleteAccount(null);
                  showToast(isAr ? 'تم حذف الحساب بنجاح' : 'Account deleted', 'info');
                } catch (err) {
                  setPendingDeleteAccount(null);
                  showToast(
                    err instanceof Error
                      ? err.message
                      : isAr
                      ? 'لا يمكن حذف هذا الحساب.'
                      : 'Cannot delete account.',
                    'error'
                  );
                }
              }}
            >
              {isAr ? 'تأكيد الحذف' : 'Confirm Delete'}
            </AppButton>
          </div>
        </div>
      </AppModal>

      <QuickCustomerModal
        open={quickCustomerOpen}
        onClose={() => setQuickCustomerOpen(false)}
      />
    </div>
  );
};
