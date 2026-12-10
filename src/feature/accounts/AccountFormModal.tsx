import React, { useEffect, useState } from 'react';
import {
  AccountType,
  Currency,
  Language,
  PRIMARY_ACCOUNT_TYPES,
  TransactionDirection,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  parseAmountToMinorUnits,
} from '../../core/formatting/formatters';
import { getStrings } from '../../core/i18n/strings';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';
import { Check } from 'lucide-react';

export const AccountFormModal: React.FC<{
  open: boolean;
  editAccountId?: string;
  onClose: () => void;
}> = ({ open, editAccountId, onClose }) => {
  const { snapshot, useCases, showToast, openAccountDetails } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const editingAccount = editAccountId
    ? snapshot.accounts.find((a) => a.id === editAccountId)
    : undefined;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<AccountType>(AccountType.CUSTOMER);
  const [currency, setCurrency] = useState<Currency>(snapshot.app_settings.defaultCurrency);
  const [enabledCurrencies, setEnabledCurrencies] = useState<Currency[]>([
    snapshot.app_settings.defaultCurrency,
  ]);
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingDirection, setOpeningDirection] = useState<
    TransactionDirection.FOR_ME | TransactionDirection.ON_ME
  >(TransactionDirection.FOR_ME);
  const [notes, setNotes] = useState('');
  const [archived, setArchived] = useState(false);

  const [errors, setErrors] = useState<{ name?: string; openingBalance?: string; general?: string }>({});

  useEffect(() => {
    if (!open) return;
    if (editingAccount) {
      setName(editingAccount.name);
      setPhone(editingAccount.phone ?? '');
      setType(editingAccount.type);
      setCurrency(editingAccount.currency);
      setEnabledCurrencies(
        editingAccount.enabledCurrencies && editingAccount.enabledCurrencies.length > 0
          ? editingAccount.enabledCurrencies
          : [editingAccount.currency]
      );
      setOpeningBalance('');
      setOpeningDirection(TransactionDirection.FOR_ME);
      setNotes(editingAccount.notes ?? '');
      setArchived(editingAccount.archived);
    } else {
      setName('');
      setPhone('');
      setType(AccountType.CUSTOMER);
      const defCurr = snapshot.app_settings.defaultCurrency;
      setCurrency(defCurr);
      setEnabledCurrencies([defCurr]);
      setOpeningBalance('');
      setOpeningDirection(TransactionDirection.FOR_ME);
      setNotes('');
      setArchived(false);
    }
    setErrors({});
  }, [open, editingAccount, snapshot.app_settings.defaultCurrency]);

  const toggleCurrency = (c: Currency) => {
    setEnabledCurrencies((prev) => {
      const exists = prev.includes(c);
      if (exists) {
        if (prev.length === 1) return prev;
        const next = prev.filter((item) => item !== c);
        if (currency === c) {
          setCurrency(next[0]);
        }
        return next;
      } else {
        return [...prev, c];
      }
    });
  };

  const selectAllCurrencies = () => {
    setEnabledCurrencies([...ALL_CURRENCIES]);
  };

  const isAllCurrenciesSelected = enabledCurrencies.length === ALL_CURRENCIES.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { name?: string; openingBalance?: string; general?: string } = {};

    if (!name.trim()) {
      nextErrors.name = isAr
        ? 'اسم الحساب إلزامي ولا يمكن تركه فارغاً.'
        : 'Account name is required.';
    }

    let openingMinor: number | undefined;
    if (!editingAccount && openingBalance.trim()) {
      const parsed = parseAmountToMinorUnits(openingBalance, false);
      if (parsed === null || parsed < 0) {
        nextErrors.openingBalance = isAr
          ? 'يرجى إدخال مبلغ افتتاحي صالح (أرقام فقط، يدعم الأرقام العربية).'
          : 'Please enter a valid non-negative opening amount.';
      } else if (parsed > 0) {
        openingMinor = parsed;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const finalCurrencies = Array.from(new Set([currency, ...enabledCurrencies]));

    try {
      const saved = useCases.saveAccount({
        id: editingAccount?.id,
        name,
        phone,
        type,
        currency,
        enabledCurrencies: finalCurrencies,
        openingBalanceMinor: openingMinor,
        openingDirection,
        notes,
        archived,
      });

      onClose();
      openAccountDetails(saved.id);
      showToast(
        editingAccount
          ? isAr
            ? 'تم تحديث بيانات الحساب بنجاح'
            : 'Account updated successfully'
          : isAr
          ? 'تم إنشاء الحساب بنجاح'
          : 'Account created successfully',
        'success'
      );
    } catch (err) {
      setErrors({
        general: err instanceof Error ? err.message : isAr ? 'حدث خطأ أثناء الحفظ.' : 'Save failed.',
      });
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={
        editingAccount
          ? isAr
            ? 'تعديل الحساب'
            : 'Edit Account'
          : isAr
          ? 'إضافة حساب جديد'
          : 'Add New Account'
      }
      subtitle={
        isAr
          ? 'صنّف الحساب إلى عملاء، موردين، مصروفات، أو إيرادات مع اختيار عملة واحدة أو كل العملات'
          : 'Classify account into customer, supplier, expense, or revenue with multi-currency support'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* Account Name */}
        <div>
          <label
            htmlFor="acc-name"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {isAr ? 'اسم الحساب' : 'Account Name'} <span className="text-red-600">*</span>
          </label>
          <input
            id="acc-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((p) => ({ ...p, name: undefined }));
            }}
            placeholder={isAr ? 'مثال: سليمان العتيبي أو شركة النور' : 'e.g. Sulaiman Al-Otaibi'}
            className={`w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              errors.name
                ? 'border-red-500 dark:border-red-500'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          />
          {errors.name && (
            <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.name}</p>
          )}
        </div>

        {/* Account Type Classification (4 Primary Categories: عملاء، موردين، مصروفات، إيرادات) */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr ? 'تصنيف ونوع الحساب' : 'Account Category & Type'}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PRIMARY_ACCOUNT_TYPES.map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setType(t);
                    if (!editingAccount) {
                      setOpeningDirection(
                        t === AccountType.SUPPLIER || t === AccountType.EXPENSE_ACCOUNT
                          ? TransactionDirection.ON_ME
                          : TransactionDirection.FOR_ME
                      );
                    }
                  }}
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-xs'
                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {s.accountTypes[t]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Multi-Currency Selector (Allow choosing one, multiple, or ALL currencies) */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {isAr ? 'عملات الحساب المتاحة (اختر عملة أو أكثر أو كل العملات)' : 'Enabled Account Currencies'}
            </label>
            <button
              type="button"
              onClick={selectAllCurrencies}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                isAllCurrenciesSelected
                  ? 'bg-[#0B3D2E] text-[#C9A227]'
                  : 'bg-white dark:bg-slate-900 text-[#0B3D2E] dark:text-[#C9A227] border border-slate-300 dark:border-slate-700'
              }`}
            >
              {isAr ? 'كل العملات' : 'All Currencies'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {ALL_CURRENCIES.map((c) => {
              const checked = enabledCurrencies.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleCurrency(c)}
                  className={`min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    checked
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-[#0B3D2E] dark:border-[#C9A227] text-[#0B3D2E] dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                  <span>
                    {c} ({isAr ? CURRENCY_CONFIGS[c].symbolAr : CURRENCY_CONFIGS[c].symbolEn})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr ? 'العملة الأساسية الافتراضية:' : 'Primary Currency:'}
            </span>
            <select
              id="acc-currency"
              value={currency}
              onChange={(e) => {
                const nextCurr = e.target.value as Currency;
                setCurrency(nextCurr);
                if (!enabledCurrencies.includes(nextCurr)) {
                  setEnabledCurrencies((prev) => [...prev, nextCurr]);
                }
              }}
              className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {enabledCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c} — {isAr ? CURRENCY_CONFIGS[c].nameAr : CURRENCY_CONFIGS[c].nameEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Phone Number */}
        <div>
          <label
            htmlFor="acc-phone"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {isAr ? 'رقم الهاتف (اختياري)' : 'Phone Number (Optional)'}
          </label>
          <input
            id="acc-phone"
            type="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+966 50 123 4567"
            className="w-full min-h-[44px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 text-end"
          />
        </div>

        {/* Optional Opening Balance (Create mode only) */}
        {!editingAccount && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <label
              htmlFor="acc-opening"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {isAr ? 'رصيد افتتاحي اختياري' : 'Optional Opening Balance'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                id="acc-opening"
                type="text"
                inputMode="decimal"
                value={openingBalance}
                onChange={(e) => {
                  setOpeningBalance(e.target.value);
                  if (errors.openingBalance)
                    setErrors((p) => ({ ...p, openingBalance: undefined }));
                }}
                placeholder="0.00"
                className={`w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  errors.openingBalance
                    ? 'border-red-500'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              <div className="grid grid-cols-2 gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setOpeningDirection(TransactionDirection.FOR_ME)}
                  className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    openingDirection === TransactionDirection.FOR_ME
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isAr ? 'رصيد لك' : 'Owed to you'}
                </button>
                <button
                  type="button"
                  onClick={() => setOpeningDirection(TransactionDirection.ON_ME)}
                  className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    openingDirection === TransactionDirection.ON_ME
                      ? 'bg-red-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isAr ? 'رصيد عليك' : 'You owe'}
                </button>
              </div>
            </div>
            {errors.openingBalance && (
              <p className="text-xs text-red-600 dark:text-red-400">{errors.openingBalance}</p>
            )}
          </div>
        )}

        {/* Notes */}
        <div>
          <label
            htmlFor="acc-notes"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {s.common.notes}
          </label>
          <textarea
            id="acc-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isAr ? 'ملاحظات إضافية...' : 'Additional notes...'}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {/* Shortened Stop/Disable Option: strictly "توقيف" */}
        <div className="pt-1">
          <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
              className="w-4 h-4 rounded accent-[#0B3D2E]"
            />
            <span>{isAr ? 'توقيف' : 'Stop'}</span>
          </label>
        </div>

        {errors.general && (
          <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">
            {errors.general}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
          <AppButton variant="outline" onClick={onClose}>
            {s.common.cancel}
          </AppButton>
          <AppButton type="submit" variant="primary">
            {editingAccount ? (isAr ? 'حفظ التعديلات' : 'Save Changes') : isAr ? 'حفظ الحساب' : 'Create Account'}
          </AppButton>
        </div>
      </form>
    </AppModal>
  );
};

