import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Paperclip, Trash2 } from 'lucide-react';
import {
  AccountType,
  Currency,
  Language,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatFileSize,
  getTodayIsoDate,
  minorToInputString,
  parseAmountToMinorUnits,
  toLocalDateTimeInput,
} from '../../core/formatting/formatters';
import {
  AttachmentInput,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  validateAttachment,
} from '../../domain/usecase/useCases';
import { getStrings } from '../../core/i18n/strings';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { TransactionModalPreset, useLedger } from '../../state/LedgerContext';

export const TransactionFormModal: React.FC<{
  open: boolean;
  preset?: TransactionModalPreset;
  onClose: () => void;
}> = ({ open, preset, onClose }) => {
  const { snapshot, useCases, showToast } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const editingTx = preset?.editTransactionId
    ? snapshot.ledger_transactions.find((t) => t.id === preset.editTransactionId)
    : undefined;

  const activeAccounts = useMemo(
    () => snapshot.accounts.filter((a) => !a.archived),
    [snapshot.accounts]
  );

  const [type, setType] = useState<TransactionType>(TransactionType.DEBT);
  const [direction, setDirection] = useState<TransactionDirection>(TransactionDirection.FOR_ME);
  const [accountId, setAccountId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>(snapshot.app_settings.defaultCurrency);
  const [confirmCurrencyMismatch, setConfirmCurrencyMismatch] = useState(false);
  const [occurredAt, setOccurredAt] = useState(() => toLocalDateTimeInput());
  const [note, setNote] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [attachment, setAttachment] = useState<AttachmentInput | undefined>(undefined);

  // Optional atomic payment promise creation
  const [createPromise, setCreatePromise] = useState(false);
  const [promiseDueDate, setPromiseDueDate] = useState(() => getTodayIsoDate());
  const [promiseNote, setPromiseNote] = useState('');

  const [errors, setErrors] = useState<{
    accountId?: string;
    amount?: string;
    currency?: string;
    occurredAt?: string;
    attachment?: string;
    promise?: string;
    general?: string;
  }>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setConfirmCurrencyMismatch(false);
    setAttachment(undefined);
    setCreatePromise(false);
    setPromiseDueDate(getTodayIsoDate());
    setPromiseNote('');

    if (editingTx) {
      setType(editingTx.type);
      setDirection(editingTx.direction);
      setAccountId(editingTx.accountId ?? '');
      setAmount(minorToInputString(editingTx.amountMinor));
      setCurrency(editingTx.currency);
      setOccurredAt(toLocalDateTimeInput(editingTx.occurredAt));
      setNote(editingTx.note ?? '');
      setCashAccountId(editingTx.cashAccountId ?? '');
      return;
    }

    const initialType = preset?.type ?? TransactionType.DEBT;
    const initialAccId = preset?.accountId ?? '';
    const linkedAcc = snapshot.accounts.find((a) => a.id === initialAccId);

    setType(initialType);
    if (preset?.direction) {
      setDirection(preset.direction);
    } else if (initialType === TransactionType.DEBT) {
      setDirection(
        linkedAcc?.type === AccountType.SUPPLIER
          ? TransactionDirection.ON_ME
          : TransactionDirection.FOR_ME
      );
    } else if (initialType === TransactionType.PAYMENT || initialType === TransactionType.INCOME) {
      setDirection(TransactionDirection.IN);
    } else {
      setDirection(TransactionDirection.OUT);
    }

    setAccountId(initialAccId);
    setAmount(preset?.amountMinor ? minorToInputString(preset.amountMinor) : '');
    setCurrency(linkedAcc?.currency ?? snapshot.app_settings.defaultCurrency);
    setOccurredAt(toLocalDateTimeInput());
    setNote('');
    setCashAccountId('');
  }, [open, editingTx, preset, snapshot.accounts, snapshot.app_settings.defaultCurrency]);

  const selectedAccount = useMemo(
    () => snapshot.accounts.find((a) => a.id === accountId),
    [snapshot.accounts, accountId]
  );

  const accountAllowedCurrencies = useMemo(() => {
    if (!selectedAccount) return ALL_CURRENCIES;
    return selectedAccount.enabledCurrencies && selectedAccount.enabledCurrencies.length > 0
      ? selectedAccount.enabledCurrencies
      : [selectedAccount.currency];
  }, [selectedAccount]);

  const hasCurrencyMismatch = Boolean(
    selectedAccount && !accountAllowedCurrencies.includes(currency)
  );

  const hasCashImpact =
    type === TransactionType.PAYMENT ||
    type === TransactionType.INCOME ||
    type === TransactionType.EXPENSE;

  const matchingCashAccounts = useMemo(
    () =>
      snapshot.cash_accounts.filter((c) => !c.archived && c.currency === currency),
    [snapshot.cash_accounts, currency]
  );

  const handleAccountSelect = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    setConfirmCurrencyMismatch(false);
    setErrors((p) => ({ ...p, accountId: undefined, currency: undefined }));
    const acc = snapshot.accounts.find((a) => a.id === nextAccountId);
    if (acc) {
      setCurrency(acc.currency);
      if (type === TransactionType.DEBT) {
        setDirection(
          acc.type === AccountType.SUPPLIER
            ? TransactionDirection.ON_ME
            : TransactionDirection.FOR_ME
        );
      }
      // Reset cashAccountId if its currency no longer matches
      const currentCash = snapshot.cash_accounts.find((c) => c.id === cashAccountId);
      if (currentCash && currentCash.currency !== acc.currency) {
        setCashAccountId('');
      }
    }
  };

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    if (nextType === TransactionType.DEBT) {
      setDirection(
        selectedAccount?.type === AccountType.SUPPLIER
          ? TransactionDirection.ON_ME
          : TransactionDirection.FOR_ME
      );
      setCashAccountId('');
    } else if (nextType === TransactionType.PAYMENT) {
      setDirection(TransactionDirection.IN);
    } else if (nextType === TransactionType.INCOME) {
      setDirection(TransactionDirection.IN);
    } else if (nextType === TransactionType.EXPENSE) {
      setDirection(TransactionDirection.OUT);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrors((p) => ({ ...p, attachment: undefined }));

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setErrors((p) => ({
        ...p,
        attachment: isAr
          ? 'يُسمح فقط بإرفاق صور (PNG/JPG) أو ملفات PDF.'
          : 'Only images or PDF files are supported.',
      }));
      e.target.value = '';
      return;
    }

    if (isImage && file.size > MAX_IMAGE_BYTES) {
      setErrors((p) => ({
        ...p,
        attachment: isAr
          ? 'حجم الصورة يتجاوز الحد الأقصى المسموح (3 MB).'
          : 'Image size exceeds the 3 MB limit.',
      }));
      e.target.value = '';
      return;
    }

    if (isPdf && file.size > MAX_PDF_BYTES) {
      setErrors((p) => ({
        ...p,
        attachment: isAr
          ? 'حجم ملف PDF يتجاوز الحد الأقصى المسموح (5 MB).'
          : 'PDF size exceeds the 5 MB limit.',
      }));
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const candidate: AttachmentInput = {
        fileName: file.name,
        mimeType: file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
        sizeBytes: file.size,
        dataUrl: String(reader.result || ''),
      };
      const err = validateAttachment(candidate);
      if (err) {
        setErrors((p) => ({ ...p, attachment: err }));
      } else {
        setAttachment(candidate);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: typeof errors = {};

    if ((type === TransactionType.DEBT || type === TransactionType.PAYMENT) && !accountId) {
      nextErrors.accountId = isAr
        ? 'يرجى اختيار الحساب المرتبط بهذه الحركة.'
        : 'Please select an account.';
    }

    const parsedMinor = parseAmountToMinorUnits(amount, true);
    if (!parsedMinor) {
      nextErrors.amount = isAr
        ? 'يجب إدخال مبلغ صالح أكبر من صفر.'
        : 'Please enter a valid amount greater than zero.';
    }

    if (!occurredAt || Number.isNaN(new Date(occurredAt).getTime())) {
      nextErrors.occurredAt = isAr ? 'التاريخ والوقت غير صالحين.' : 'Invalid date and time.';
    }

    if (hasCurrencyMismatch && !confirmCurrencyMismatch) {
      nextErrors.currency = isAr
        ? 'عملة الحركة تختلف عن عملة الحساب. يرجى تأكيد الموافقة أسفل الحقل.'
        : 'Transaction currency differs from account currency. Please confirm below.';
    }

    if (createPromise && !promiseDueDate) {
      nextErrors.promise = isAr ? 'يرجى تحديد تاريخ استحقاق وعد السداد.' : 'Select promise due date.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      useCases.recordTransaction({
        id: editingTx?.id,
        accountId: accountId || undefined,
        type,
        direction,
        amountMinor: parsedMinor!,
        currency,
        occurredAt: new Date(occurredAt).toISOString(),
        note,
        cashAccountId: hasCashImpact && cashAccountId ? cashAccountId : undefined,
        confirmCurrencyMismatch,
        attachment,
        createPromise:
          !editingTx && createPromise && accountId
            ? {
                dueDate: promiseDueDate,
                amountMinor: parsedMinor!,
                note: promiseNote,
              }
            : undefined,
        settlePromiseId: preset?.settlePromiseId,
      });

      onClose();
      showToast(
        editingTx
          ? isAr
            ? 'تم تعديل الحركة بنجاح'
            : 'Transaction updated'
          : isAr
          ? 'تم تسجيل الحركة بنجاح'
          : 'Transaction recorded successfully',
        'success'
      );
    } catch (err) {
      setErrors({
        general: err instanceof Error ? err.message : isAr ? 'تعذر حفظ الحركة.' : 'Failed to save.',
      });
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={
        editingTx
          ? isAr
            ? `تعديل الحركة #${editingTx.sequenceNumber}`
            : `Edit Transaction #${editingTx.sequenceNumber}`
          : isAr
          ? 'تسجيل حركة جديدة'
          : 'Record New Transaction'
      }
      subtitle={
        isAr
          ? 'سجّل ديناً أو سداداً أو دخلاً أو مصروفاً — يتم تحديث الأرصدة تلقائياً'
          : 'Record debt, payment, income, or expense — balances update automatically'
      }
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* 1. Transaction Type Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr ? 'نوع الحركة' : 'Transaction Type'}
          </label>
          <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {[
              TransactionType.DEBT,
              TransactionType.PAYMENT,
              TransactionType.INCOME,
              TransactionType.EXPENSE,
            ].map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTypeChange(t)}
                  className={`min-h-[38px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {s.transactionTypes[t]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Direction Sub-Toggle for DEBT or PAYMENT */}
        {type === TransactionType.DEBT && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection(TransactionDirection.FOR_ME)}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                direction === TransactionDirection.FOR_ME
                  ? 'bg-emerald-50 border-emerald-600 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isAr ? 'دين لك (مبلغ على الحساب)' : 'Owed to You (Receivable)'}
            </button>
            <button
              type="button"
              onClick={() => setDirection(TransactionDirection.ON_ME)}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                direction === TransactionDirection.ON_ME
                  ? 'bg-red-50 border-red-600 text-red-800 dark:bg-red-950/60 dark:border-red-500 dark:text-red-300'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isAr ? 'دين عليك (مستحق للحساب)' : 'You Owe (Payable)'}
            </button>
          </div>
        )}

        {type === TransactionType.PAYMENT && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection(TransactionDirection.IN)}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                direction === TransactionDirection.IN
                  ? 'bg-emerald-50 border-emerald-600 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isAr ? 'سداد مستلم (قبض من عميل)' : 'Payment Received (In)'}
            </button>
            <button
              type="button"
              onClick={() => setDirection(TransactionDirection.OUT)}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                direction === TransactionDirection.OUT
                  ? 'bg-red-50 border-red-600 text-red-800 dark:bg-red-950/60 dark:border-red-500 dark:text-red-300'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isAr ? 'سداد مدفوع (دفع لمورد)' : 'Payment Made (Out)'}
            </button>
          </div>
        )}

        {/* 2. Account Picker */}
        <div>
          <label
            htmlFor="tx-account"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {isAr ? 'الحساب' : 'Account'}{' '}
            {type === TransactionType.DEBT || type === TransactionType.PAYMENT ? (
              <span className="text-red-600">*</span>
            ) : (
              <span className="text-slate-400 font-normal">({s.common.optional})</span>
            )}
          </label>
          <select
            id="tx-account"
            value={accountId}
            onChange={(e) => handleAccountSelect(e.target.value)}
            className={`w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              errors.accountId ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            <option value="">
              {type === TransactionType.DEBT || type === TransactionType.PAYMENT
                ? isAr
                  ? '— اختر الحساب —'
                  : '— Select account —'
                : isAr
                ? 'بدون حساب محدد'
                : 'No specific account'}
            </option>
            {activeAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>
          {errors.accountId && (
            <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.accountId}</p>
          )}
        </div>

        {/* 3. Amount & Currency */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-7">
            <label
              htmlFor="tx-amount"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {s.common.amount} <span className="text-red-600">*</span>
            </label>
            <input
              id="tx-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (errors.amount) setErrors((p) => ({ ...p, amount: undefined }));
              }}
              placeholder="0.00"
              className={`w-full min-h-[44px] px-3.5 py-2 text-base font-bold font-num bg-white dark:bg-slate-950 border rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                errors.amount ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
              }`}
            />
            {errors.amount && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.amount}</p>
            )}
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="tx-currency"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {s.common.currency}
            </label>
            <select
              id="tx-currency"
              value={currency}
              onChange={(e) => {
                const nextCurr = e.target.value as Currency;
                setCurrency(nextCurr);
                setConfirmCurrencyMismatch(false);
                setCashAccountId('');
              }}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {ALL_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c} — {isAr ? CURRENCY_CONFIGS[c].symbolAr : CURRENCY_CONFIGS[c].symbolEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Explicit Currency Mismatch Warning & Confirmation */}
        {hasCurrencyMismatch && selectedAccount && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 space-y-2">
            <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                {isAr
                  ? `عملة الحركة المختارة (${currency}) تختلف عن عملة الحساب الافتراضية (${selectedAccount.currency}). لن يتم خلط العملتين في الرصيد.`
                  : `Selected currency (${currency}) differs from the account's currency (${selectedAccount.currency}). Currencies will remain strictly separated.`}
              </span>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-amber-950 dark:text-amber-100 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmCurrencyMismatch}
                onChange={(e) => {
                  setConfirmCurrencyMismatch(e.target.checked);
                  setErrors((p) => ({ ...p, currency: undefined }));
                }}
                className="w-4 h-4 rounded accent-amber-600"
              />
              <span>
                {isAr ? 'أؤكد تسجيل الحركة بهذه العملة المختلفة' : 'I confirm recording with a different currency'}
              </span>
            </label>
            {errors.currency && (
              <p className="text-xs text-red-600 dark:text-red-400">{errors.currency}</p>
            )}
          </div>
        )}

        {/* 4. DateTime & Cash Account (only when cash-impacting) */}
        <div className={`grid grid-cols-1 ${hasCashImpact ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <label
              htmlFor="tx-datetime"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {isAr ? 'التاريخ والوقت' : 'Date & Time'}
            </label>
            <input
              id="tx-datetime"
              type="datetime-local"
              value={occurredAt}
              onChange={(e) => {
                setOccurredAt(e.target.value);
                setErrors((p) => ({ ...p, occurredAt: undefined }));
              }}
              className="w-full min-h-[44px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {errors.occurredAt && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.occurredAt}</p>
            )}
          </div>

          {hasCashImpact && (
            <div>
              <label
                htmlFor="tx-cash-account"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {isAr ? 'الخزينة / الحساب المالي (اختياري)' : 'Cash / Bank Account (Optional)'}
              </label>
              <select
                id="tx-cash-account"
                value={cashAccountId}
                onChange={(e) => setCashAccountId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">
                  {isAr ? 'بدون ربط بخزينة' : 'Do not link cash account'}
                </option>
                {matchingCashAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* 5. Note */}
        <div>
          <label
            htmlFor="tx-note"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            {isAr ? 'ملاحظة' : 'Note'}
          </label>
          <input
            id="tx-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={isAr ? 'وصف مختصر للحركة...' : 'Short description...'}
            className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {/* 6. Attachment (Image <= 3MB or PDF <= 5MB) */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            {isAr
              ? 'إرفاق صورة أو ملف PDF (صورة حتى 3MB، ملف PDF حتى 5MB)'
              : 'Attach Image or PDF (Image <= 3MB, PDF <= 5MB)'}
          </label>
          {attachment ? (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {attachment.fileName}
                </span>
                <span className="text-xs text-slate-500 font-num shrink-0">
                  ({formatFileSize(attachment.sizeBytes)})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachment(undefined)}
                className="p-1 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/40 rounded-lg cursor-pointer"
                aria-label="Remove attachment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <label className="flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-400 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer transition-colors">
              <Paperclip className="w-4 h-4" />
              <span>{isAr ? 'اختر صورة إيصال أو ملف PDF' : 'Choose receipt image or PDF'}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          )}
          {errors.attachment && (
            <p className="text-xs text-red-600 dark:text-red-400 mt-1">{errors.attachment}</p>
          )}
        </div>

        {/* 7. Optional Atomic Payment Promise Creation */}
        {!editingTx && accountId && type === TransactionType.DEBT && direction === TransactionDirection.FOR_ME && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={createPromise}
                onChange={(e) => setCreatePromise(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-700"
              />
              <span>
                {isAr
                  ? 'إنشاء وعد سداد مرتبط بهذه الحركة في نفس المعاملة'
                  : 'Create a linked payment promise in the same transaction'}
              </span>
            </label>

            {createPromise && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'تاريخ الاستحقاق المتوقع' : 'Expected Due Date'}
                  </label>
                  <input
                    type="date"
                    value={promiseDueDate}
                    onChange={(e) => setPromiseDueDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'ملاحظة الوعد' : 'Promise Note'}
                  </label>
                  <input
                    type="text"
                    value={promiseNote}
                    onChange={(e) => setPromiseNote(e.target.value)}
                    placeholder={isAr ? 'اختياري...' : 'Optional...'}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
            {errors.promise && (
              <p className="text-xs text-red-600 dark:text-red-400">{errors.promise}</p>
            )}
          </div>
        )}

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
            {editingTx ? (isAr ? 'حفظ التعديل' : 'Save Changes') : isAr ? 'حفظ الحركة' : 'Save Transaction'}
          </AppButton>
        </div>
      </form>
    </AppModal>
  );
};
