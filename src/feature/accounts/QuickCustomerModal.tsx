import React, { useState } from 'react';
import { AccountType, Currency, Language, TransactionDirection } from '../../domain/model/types';
import { ALL_CURRENCIES, CURRENCY_CONFIGS } from '../../core/formatting/formatters';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { ArabPhoneInput } from '../../core/designsystem/ArabPhoneInput';
import { useLedger } from '../../state/LedgerContext';
import { UserPlus } from 'lucide-react';

interface QuickCustomerModalProps {
  open: boolean;
  onClose: () => void;
}

export const QuickCustomerModal: React.FC<QuickCustomerModalProps> = ({ open, onClose }) => {
  const { snapshot, useCases, showToast, openAccountDetails } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+967');
  const [currency, setCurrency] = useState<Currency>(snapshot.app_settings.defaultCurrency || Currency.SAR);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError(isAr ? 'أدخل اسم العميل' : 'Enter customer name');
      return;
    }

    try {
      const saved = useCases.saveAccount({
        name: name.trim(),
        type: AccountType.CUSTOMER,
        currency,
        enabledCurrencies: [currency],
        phone: phone.trim() || undefined,
        openingBalanceMinor: undefined,
        openingDirection: TransactionDirection.FOR_ME,
        notes: '',
        archived: false,
      });

      setName('');
      setPhone('+967');
      onClose();
      openAccountDetails(saved.id);
      showToast(isAr ? 'تم إضافة العميل الجديد بنجاح' : 'New customer added successfully', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر حفظ العميل' : 'Could not save customer');
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? 'إضافة عميل سريع' : 'Quick Add Customer'}
      subtitle={isAr ? 'إضافة عميل جديد مع تحديد رقم الهاتف والعملة الافتراضية فوراً' : 'Quickly add a new customer with phone and default currency'}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr ? 'اسم العميل' : 'Customer Name'} <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isAr ? 'مثال: محمد أحمد' : 'e.g. Mohammed Ahmed'}
            className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr ? 'رقم الهاتف' : 'Phone Number'}
          </label>
          <ArabPhoneInput value={phone} onChange={setPhone} />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr ? 'العملة الافتراضية' : 'Default Currency'}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {ALL_CURRENCIES.map((c) => {
              const active = currency === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`min-h-[40px] px-3 py-2 text-xs font-bold rounded-xl border cursor-pointer transition-all ${
                    active
                      ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {c} · {isAr ? CURRENCY_CONFIGS[c].symbolAr : CURRENCY_CONFIGS[c].symbolEn}
                </button>
              );
            })}
          </div>
        </div>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex items-center gap-2.5 pt-2">
          <AppButton fullWidth variant="primary" type="submit" icon={<UserPlus className="w-4 h-4" />}>
            {isAr ? 'حفظ العميل الجديد' : 'Save New Customer'}
          </AppButton>
          <AppButton fullWidth variant="outline" onClick={onClose}>
            إلغاء
          </AppButton>
        </div>
      </form>
    </AppModal>
  );
};
