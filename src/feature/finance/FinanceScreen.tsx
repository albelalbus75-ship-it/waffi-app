import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Building2,
  Edit3,
  Landmark,
  Plus,
  Smartphone,
  Wallet,
} from 'lucide-react';
import {
  CashAccountEntity,
  CashAccountType,
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatDateTimeDisplay,
  minorToInputString,
  parseAmountToMinorUnits,
  toLocalDateTimeInput,
} from '../../core/formatting/formatters';
import {
  calculateCashAccountBalanceMinor,
  getActiveTransactions,
} from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import {
  AmountText,
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
  StatusChip,
} from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

export const FinanceScreen: React.FC = () => {
  const { snapshot, financeRepo, useCases, showToast } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const [showArchived, setShowArchived] = useState(false);

  // Add/Edit Cash Account Modal State
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [editingCash, setEditingCash] = useState<CashAccountEntity | null>(null);
  const [cashName, setCashName] = useState('');
  const [cashType, setCashType] = useState<CashAccountType>(CashAccountType.CASH_VAULT);
  const [cashCurrency, setCashCurrency] = useState<Currency>(snapshot.app_settings.defaultCurrency);
  const [cashOpening, setCashOpening] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [cashError, setCashError] = useState('');

  // Same-Currency Transfer Modal State
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [fromCashId, setFromCashId] = useState('');
  const [toCashId, setToCashId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(() => toLocalDateTimeInput());
  const [transferNote, setTransferNote] = useState('');
  const [transferError, setTransferError] = useState('');

  const cashAccountsWithBalances = useMemo(() => {
    return snapshot.cash_accounts
      .filter((c) => (showArchived ? true : !c.archived))
      .map((cash) => ({
        cash,
        balanceMinor: calculateCashAccountBalanceMinor(cash, snapshot.ledger_transactions),
      }));
  }, [snapshot.cash_accounts, snapshot.ledger_transactions, showArchived]);

  // Strict per-currency totals across active cash accounts (never mixed!)
  const totalsByCurrency = useMemo(() => {
    const map = new Map<Currency, number>();
    for (const item of cashAccountsWithBalances) {
      if (item.cash.archived) continue;
      map.set(item.cash.currency, (map.get(item.cash.currency) ?? 0) + item.balanceMinor);
    }
    return Array.from(map.entries());
  }, [cashAccountsWithBalances]);

  const cashMap = useMemo(
    () => new Map(snapshot.cash_accounts.map((c) => [c.id, c])),
    [snapshot.cash_accounts]
  );

  // Financial movements log: transfers + cash-linked transactions only
  const financialMovements = useMemo(() => {
    return getActiveTransactions(snapshot.ledger_transactions)
      .filter((tx) => tx.type === TransactionType.TRANSFER || Boolean(tx.cashAccountId))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [snapshot.ledger_transactions]);

  const activeCashAccounts = useMemo(
    () => snapshot.cash_accounts.filter((c) => !c.archived),
    [snapshot.cash_accounts]
  );

  const selectedFromCash = activeCashAccounts.find((c) => c.id === fromCashId);
  const eligibleToCashAccounts = useMemo(
    () =>
      activeCashAccounts.filter(
        (c) => c.id !== fromCashId && (!selectedFromCash || c.currency === selectedFromCash.currency)
      ),
    [activeCashAccounts, fromCashId, selectedFromCash]
  );

  const openAddCashModal = () => {
    setEditingCash(null);
    setCashName('');
    setCashType(CashAccountType.CASH_VAULT);
    setCashCurrency(snapshot.app_settings.defaultCurrency);
    setCashOpening('');
    setCashNotes('');
    setCashError('');
    setCashModalOpen(true);
  };

  const openEditCashModal = (cash: CashAccountEntity) => {
    setEditingCash(cash);
    setCashName(cash.name);
    setCashType(cash.type);
    setCashCurrency(cash.currency);
    setCashOpening(minorToInputString(cash.openingBalanceMinor));
    setCashNotes(cash.notes ?? '');
    setCashError('');
    setCashModalOpen(true);
  };

  const handleSaveCash = (e: React.FormEvent) => {
    e.preventDefault();
    setCashError('');
    if (!cashName.trim()) {
      setCashError(isAr ? 'اسم الخزينة أو الحساب المالي مطلوب.' : 'Account name is required.');
      return;
    }
    let openingMinor = 0;
    if (cashOpening.trim()) {
      const parsed = parseAmountToMinorUnits(cashOpening, false);
      if (parsed === null || parsed < 0) {
        setCashError(isAr ? 'أدخل رصيداً افتتاحياً صالحاً.' : 'Enter a valid non-negative balance.');
        return;
      }
      openingMinor = parsed;
    }

    try {
      useCases.saveCashAccount({
        id: editingCash?.id,
        name: cashName,
        type: cashType,
        currency: cashCurrency,
        openingBalanceMinor: openingMinor,
        notes: cashNotes,
      });
      setCashModalOpen(false);
      showToast(
        editingCash
          ? isAr
            ? 'تم تحديث الحساب المالي'
            : 'Cash account updated'
          : isAr
          ? 'تمت إضافة الحساب المالي بنجاح'
          : 'Cash account created',
        'success'
      );
    } catch (err) {
      setCashError(err instanceof Error ? err.message : 'Error');
    }
  };

  const openTransferDialog = () => {
    const first = activeCashAccounts[0];
    setFromCashId(first?.id ?? '');
    const match = activeCashAccounts.find(
      (c) => first && c.id !== first.id && c.currency === first.currency
    );
    setToCashId(match?.id ?? '');
    setTransferAmount('');
    setTransferDate(toLocalDateTimeInput());
    setTransferNote('');
    setTransferError('');
    setTransferModalOpen(true);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTransferError('');
    const parsedMinor = parseAmountToMinorUnits(transferAmount, true);
    if (!parsedMinor) {
      setTransferError(isAr ? 'أدخل مبلغ تحويل أكبر من صفر.' : 'Enter a positive transfer amount.');
      return;
    }
    if (!fromCashId || !toCashId) {
      setTransferError(
        isAr
          ? 'اختر حساب المصدر وحساب الوجهة بنفس العملة.'
          : 'Select both source and destination accounts with matching currency.'
      );
      return;
    }

    try {
      useCases.transferBetweenCashAccounts({
        fromCashAccountId: fromCashId,
        toCashAccountId: toCashId,
        amountMinor: parsedMinor,
        occurredAt: new Date(transferDate).toISOString(),
        note: transferNote,
      });
      setTransferModalOpen(false);
      showToast(isAr ? 'تم تنفيذ التحويل المالي بنجاح' : 'Transfer completed', 'success');
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  const renderCashIcon = (type: CashAccountType) => {
    switch (type) {
      case CashAccountType.BANK_ACCOUNT:
        return <Landmark className="w-5 h-5" />;
      case CashAccountType.E_WALLET:
        return <Smartphone className="w-5 h-5" />;
      case CashAccountType.CASH_VAULT:
      default:
        return <Wallet className="w-5 h-5" />;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {isAr ? 'المالية والخزائن' : 'Finance & Cash Accounts'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'خزائن نقدية، حسابات بنكية، ومحافظ إلكترونية — مفصولة تماماً عن حسابات العملاء والموردين'
              : 'Cash vaults, bank accounts, and e-wallets — cleanly separated from customer/supplier ledgers'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            variant="outline"
            icon={<ArrowLeftRight className="w-4 h-4" />}
            onClick={openTransferDialog}
            disabled={activeCashAccounts.length < 2}
          >
            {isAr ? 'تحويل بين خزائن' : 'Transfer'}
          </AppButton>
          <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAddCashModal}>
            {isAr ? 'إضافة حساب مالي' : 'Add Cash Account'}
          </AppButton>
        </div>
      </div>

      {/* Per-currency Cash Liquidity Totals */}
      {totalsByCurrency.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {totalsByCurrency.map(([curr, totalMinor]) => {
            const cfg = CURRENCY_CONFIGS[curr];
            return (
              <AppCard key={curr} padding="sm">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {isAr
                    ? `إجمالي السيولة (${cfg.nameAr})`
                    : `Total Liquidity (${cfg.nameEn})`}
                </div>
                <AmountText
                  amountMinor={totalMinor}
                  currency={curr}
                  language={lang}
                  tone={totalMinor >= 0 ? 'forMe' : 'onMe'}
                  size="xl"
                />
              </AppCard>
            );
          })}
        </div>
      )}

      {/* Cash Accounts Grid */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {isAr ? 'الخزائن والبنوك والمحافظ' : 'Vaults, Banks & Wallets'}
        </h2>
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="w-4 h-4 rounded accent-blue-700"
          />
          <span>{isAr ? 'عرض المؤرشفة' : 'Show Archived'}</span>
        </label>
      </div>

      {cashAccountsWithBalances.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-6 h-6" />}
          title={isAr ? 'لا توجد خزائن أو حسابات مالية بعد' : 'No cash accounts yet'}
          description={
            isAr
              ? 'أضف خزينتك النقدية أو حسابك البنكي أو محفظتك الإلكترونية لربط السداد والمصروفات والدخل بها.'
              : 'Add a cash vault, bank account, or e-wallet to link cash-impacting transactions and transfers.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAddCashModal}>
              {isAr ? 'إضافة أول خزينة' : 'Add First Cash Account'}
            </AppButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {cashAccountsWithBalances.map(({ cash, balanceMinor }) => (
            <AppCard key={cash.id} className="flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                    {renderCashIcon(cash.type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {cash.name}
                      </h3>
                      {cash.archived && <StatusChip status="ARCHIVED" language={lang} />}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {s.cashAccountTypes[cash.type]} · <span className="font-num">{cash.currency}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditCashModal(cash)}
                    aria-label={s.common.edit}
                    className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      financeRepo.setCashAccountArchived(cash.id, !cash.archived);
                      showToast(
                        cash.archived
                          ? isAr
                            ? 'تم إلغاء الأرشفة'
                            : 'Restored'
                          : isAr
                          ? 'تمت الأرشفة'
                          : 'Archived',
                        'info'
                      );
                    }}
                    aria-label={s.common.archive}
                    className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">
                    {isAr ? 'الرصيد المتاح' : 'Current Balance'}
                  </div>
                  <AmountText
                    amountMinor={balanceMinor}
                    currency={cash.currency}
                    language={lang}
                    tone={balanceMinor >= 0 ? 'neutral' : 'onMe'}
                    size="lg"
                  />
                </div>
                {cash.notes && (
                  <span className="text-[11px] text-slate-400 truncate max-w-[140px]">
                    {cash.notes}
                  </span>
                )}
              </div>
            </AppCard>
          ))}
        </div>
      )}

      {/* Cash Movements & Transfers Log */}
      <AppCard padding="none">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {isAr ? 'سجل التحويلات والحركات النقدية' : 'Transfers & Cash Movements Log'}
          </h2>
        </div>

        {financialMovements.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {isAr
              ? 'لا توجد تحويلات أو حركات مرتبطة بالخزائن حتى الآن.'
              : 'No cash movements or transfers recorded yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {financialMovements.slice(0, 20).map((tx) => {
              const fromAcc = tx.cashAccountId ? cashMap.get(tx.cashAccountId) : undefined;
              const toAcc = tx.toCashAccountId ? cashMap.get(tx.toCashAccountId) : undefined;
              const isInflow =
                tx.type === TransactionType.INCOME ||
                (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN);

              return (
                <div
                  key={tx.id}
                  className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {tx.type === TransactionType.TRANSFER
                        ? `${isAr ? 'تحويل:' : 'Transfer:'} ${fromAcc?.name ?? ''} ← ${toAcc?.name ?? ''}`
                        : `${s.transactionTypes[tx.type]} · ${fromAcc?.name ?? ''}`}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-num">#{tx.sequenceNumber}</span>
                      <span>·</span>
                      <span className="font-num">{formatDateTimeDisplay(tx.occurredAt, lang)}</span>
                      {tx.note && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-xs">{tx.note}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <AmountText
                    amountMinor={tx.amountMinor}
                    currency={tx.currency}
                    language={lang}
                    tone={
                      tx.type === TransactionType.TRANSFER
                        ? 'neutral'
                        : isInflow
                        ? 'forMe'
                        : 'onMe'
                    }
                    size="sm"
                  />
                </div>
              );
            })}
          </div>
        )}
      </AppCard>

      {/* Add / Edit Cash Account Modal */}
      <AppModal
        open={cashModalOpen}
        onClose={() => setCashModalOpen(false)}
        title={
          editingCash
            ? isAr
              ? 'تعديل الحساب المالي'
              : 'Edit Cash Account'
            : isAr
            ? 'إضافة حساب مالي / خزينة'
            : 'Add Cash Account'
        }
      >
        <form onSubmit={handleSaveCash} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {isAr ? 'اسم الخزينة أو البنك' : 'Account Name'} *
            </label>
            <input
              type="text"
              value={cashName}
              onChange={(e) => {
                setCashName(e.target.value);
                setCashError('');
              }}
              placeholder={isAr ? 'مثال: الخزينة النقدية أو بنك الراجحي' : 'e.g. Main Cash Vault'}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {isAr ? 'النوع' : 'Type'}
              </label>
              <select
                value={cashType}
                onChange={(e) => setCashType(e.target.value as CashAccountType)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              >
                {Object.values(CashAccountType).map((t) => (
                  <option key={t} value={t}>
                    {s.cashAccountTypes[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {s.common.currency}
              </label>
              <select
                value={cashCurrency}
                onChange={(e) => setCashCurrency(e.target.value as Currency)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              >
                {ALL_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {isAr ? 'الرصيد الافتتاحي' : 'Opening Balance'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={cashOpening}
              onChange={(e) => setCashOpening(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {s.common.notes}
            </label>
            <input
              type="text"
              value={cashNotes}
              onChange={(e) => setCashNotes(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          {cashError && <p className="text-xs text-red-600 dark:text-red-400">{cashError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="outline" onClick={() => setCashModalOpen(false)}>
              {s.common.cancel}
            </AppButton>
            <AppButton type="submit">{s.common.save}</AppButton>
          </div>
        </form>
      </AppModal>

      {/* Transfer Between Two Same-Currency Cash Accounts Modal */}
      <AppModal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        title={isAr ? 'تحويل مبلغ بين خزائن' : 'Transfer Between Cash Accounts'}
        subtitle={
          isAr
            ? 'يُسمح بالتحويل فقط بين حسابين ماليين بنفس العملة'
            : 'Transfers are strictly permitted between cash accounts of the same currency'
        }
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {isAr ? 'من حساب' : 'From Account'}
              </label>
              <select
                value={fromCashId}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setFromCashId(nextFrom);
                  const src = activeCashAccounts.find((c) => c.id === nextFrom);
                  const nextTarget = activeCashAccounts.find(
                    (c) => src && c.id !== src.id && c.currency === src.currency
                  );
                  setToCashId(nextTarget?.id ?? '');
                  setTransferError('');
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              >
                {activeCashAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {isAr ? 'إلى حساب (نفس العملة)' : 'To Account (Same Currency)'}
              </label>
              <select
                value={toCashId}
                onChange={(e) => {
                  setToCashId(e.target.value);
                  setTransferError('');
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              >
                {eligibleToCashAccounts.length === 0 ? (
                  <option value="">
                    {isAr ? 'لا يوجد حساب آخر بنفس العملة' : 'No matching currency account'}
                  </option>
                ) : (
                  eligibleToCashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.currency})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {s.common.amount} {selectedFromCash ? `(${selectedFromCash.currency})` : ''}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={transferAmount}
                onChange={(e) => {
                  setTransferAmount(e.target.value);
                  setTransferError('');
                }}
                placeholder="0.00"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {isAr ? 'التاريخ والوقت' : 'Date & Time'}
              </label>
              <input
                type="datetime-local"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {s.common.notes}
            </label>
            <input
              type="text"
              value={transferNote}
              onChange={(e) => setTransferNote(e.target.value)}
              placeholder={isAr ? 'مثال: إيداع بنكي يومي' : 'e.g. Daily bank deposit'}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
          </div>

          {transferError && (
            <p className="text-xs text-red-600 dark:text-red-400">{transferError}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="outline" onClick={() => setTransferModalOpen(false)}>
              {s.common.cancel}
            </AppButton>
            <AppButton type="submit" disabled={eligibleToCashAccounts.length === 0}>
              {isAr ? 'تأكيد التحويل' : 'Confirm Transfer'}
            </AppButton>
          </div>
        </form>
      </AppModal>
    </div>
  );
};
