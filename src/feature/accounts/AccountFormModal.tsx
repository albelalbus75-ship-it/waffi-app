import React, { useEffect, useState } from 'react';
import {
  AccountType,
  Currency,
  Language,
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
      setOpeningBalance('');
      setOpeningDirection(TransactionDirection.FOR_ME);
      setNotes(editingAccount.notes ?? '');
      setArchived(editingAccount.archived);
    } else {
      setName('');
      setPhone('');
      setType(AccountType.CUSTOMER);
      setCurrency(snapshot.app_settings.defaultCurrency);
      setOpeningBalance('');
      setOpeningDirection(TransactionDirection.FOR_ME);
      setNotes('');
      setArchived(false);
    }
    setErrors({});
  }, [open, editingAccount, snapshot.app_settings.defaultCurrency]);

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

    try {
      const saved = useCases.saveAccount({
        id: editingAccount?.id,
        name,
        phone,
        type,
        currency,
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
          ? 'أضف عميلاً أو مورداً أو حساباً شخصياً لمتابعة المديونيات والسداد'
          : 'Create a customer, supplier, general, or personal account'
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
            placeholder={isAr ? 'مثال: محمد الأحمد أو شركة النور' : 'e.g. Mohammed Al-Ahmad'}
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

        {/* Phone Number (supports Arabic digits) */}
        <div>
          <label
            htmlFor="acc-phone"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {isAr ? 'رقم الهاتف (اختياري — يدعم الأرقام العربية)' : 'Phone Number (Optional)'}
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

        {/* Account Type & Currency */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="acc-type"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {isAr ? 'نوع الحساب' : 'Account Type'}
            </label>
            <select
              id="acc-type"
              value={type}
              onChange={(e) => {
                const nextType = e.target.value as AccountType;
                setType(nextType);
                if (!editingAccount) {
                  setOpeningDirection(
                    nextType === AccountType.SUPPLIER
                      ? TransactionDirection.ON_ME
                      : TransactionDirection.FOR_ME
                  );
                }
              }}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {Object.values(AccountType).map((t) => (
                <option key={t} value={t}>
                  {s.accountTypes[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="acc-currency"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {s.common.currency}
            </label>
            <select
              id="acc-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {ALL_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c} — {isAr ? CURRENCY_CONFIGS[c].nameAr : CURRENCY_CONFIGS[c].nameEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Optional Opening Balance (Create mode only — recorded in ledger as single source of truth) */}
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
            placeholder={isAr ? 'ملاحظات إضافية عن شروط السداد أو التواصل...' : 'Additional notes...'}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {/* Disable / Suspend Option */}
        <div className="space-y-1.5 pt-1">
          <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-700"
            />
            <span>
              {isAr
                ? 'توقيف / تعطيل الحساب (إيقافه وإخفاؤه من القائمة النشطة مع الاحتفاظ بسجل حركاته)'
                : 'Disable / suspend account (hide from active list while preserving ledger history)'}
            </span>
          </label>
          {editingAccount &&
            (snapshot.ledger_transactions.some((tx) => tx.accountId === editingAccount.id) ||
              snapshot.debt_receipts.some((r) => r.linkedAccountId === editingAccount.id)) && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                {isAr
                  ? 'ملاحظة: هذا الحساب عليه حركات مالية، لذلك لا يُسمح بحذفه ويمكن فقط توقيفه أو تعطيله.'
                  : 'Note: This account has transactions, so it cannot be deleted — only disabled.'}
              </p>
            )}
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
