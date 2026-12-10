import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { ALL_CURRENCIES, CURRENCY_CONFIGS, normalizeArabicDigits } from '../../core/formatting/formatters';
import { AppButton, AppCard, BrandLogo } from '../../core/designsystem/components';
import { hashPin } from '../../data/local/database';
import { enrollBiometric } from '../../core/security/biometrics';
import { useLedger } from '../../state/LedgerContext';

export const OnboardingScreen: React.FC = () => {
  const { settingsRepo, showToast } = useLedger();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState<Language>(Language.AR);
  const [currency, setCurrency] = useState<Currency>(Currency.SAR);
  const [businessName, setBusinessName] = useState('');
  const [enableLockLater, setEnableLockLater] = useState(true);
  const [pin, setPin] = useState('');
  const [enableBiometric, setEnableBiometric] = useState(true);
  const [pinError, setPinError] = useState('');

  const isAr = language === Language.AR;

  const handleLanguagePick = (lang: Language) => {
    setLanguage(lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === Language.AR ? 'rtl' : 'ltr';
  };

  const handleFinish = async () => {
    setPinError('');
    let pinHash: string | undefined;
    let biometricCredentialId: string | undefined;
    let biometricActive = false;

    if (!enableLockLater) {
      const normalizedPin = normalizeArabicDigits(pin).trim();
      if (!/^\d{4,6}$/.test(normalizedPin)) {
        setPinError(
          isAr
            ? 'يرجى إدخال رمز قفل مكوّن من 4 إلى 6 أرقام.'
            : 'Please enter a 4 to 6 digit numeric PIN.'
        );
        return;
      }
      pinHash = await hashPin(normalizedPin);

      if (enableBiometric) {
        const bioRes = await enrollBiometric(businessName.trim() || 'Waffi');
        if (bioRes.success) {
          biometricActive = true;
          biometricCredentialId = bioRes.credentialId;
        }
      }
    }

    settingsRepo.updateSettings({
      onboardingCompleted: true,
      language,
      defaultCurrency: currency,
      businessName: businessName.trim(),
      appLockEnabled: !enableLockLater && (Boolean(pinHash) || biometricActive),
      appLockPinHash: pinHash,
      biometricEnabled: biometricActive,
      biometricCredentialId,
    });

    showToast(
      isAr ? 'تم إعداد تطبيق وَفّي بنجاح' : 'Waffi workspace configured successfully',
      'success'
    );
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#F4F7FB] dark:bg-slate-950 flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-xl">
        {/* Brand Header */}
        <div className="flex items-center justify-between mb-6">
          <BrandLogo language={language} />
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{isAr ? `الخطوة ${step} من 3` : `Step ${step} of 3`}</span>
          </div>
        </div>

        {/* Step progress bar */}
        <div className="grid grid-cols-3 gap-2 mb-6">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step ? 'bg-[#0B3D2E] dark:bg-[#C9A227]' : 'bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        <AppCard className="p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-[#0B3D2E] dark:text-white mb-1">
                  {isAr ? 'مرحباً بك في وَفّي - Waffi' : 'Welcome to وَفّي - Waffi'}
                </h1>
                <p className="text-xs font-extrabold text-[#C9A227] mb-2">
                  وفّي .. دينك واضح
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isAr
                    ? 'تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات محلياً على جهازك دون الحاجة لتسجيل دخول.'
                    : 'تطبيق وفّي لتحصيل الديون وإدارة حسابات العملاء متعدد العملات — Manage customer debts and multi-currency accounts locally on your device.'}
                </p>
              </div>

              {/* Language */}
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2.5">
                  {isAr ? '1. اختر لغة الواجهة' : '1. Choose Interface Language'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { code: Language.AR, title: 'العربية', sub: 'اتجاه من اليمين لليسار (RTL)' },
                    { code: Language.EN, title: 'English', sub: 'Left-to-Right (LTR)' },
                  ].map((item) => {
                    const active = language === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => handleLanguagePick(item.code)}
                        className={`p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            {item.title}
                          </span>
                          {active && <Check className="w-4 h-4 text-blue-700 dark:text-blue-400" />}
                        </div>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {item.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Default Currency */}
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2.5">
                  {isAr ? '2. اختر العملة الافتراضية' : '2. Select Default Currency'}
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {ALL_CURRENCIES.map((curr) => {
                    const cfg = CURRENCY_CONFIGS[curr];
                    const active = currency === curr;
                    return (
                      <button
                        key={curr}
                        type="button"
                        onClick={() => setCurrency(curr)}
                        className={`p-3 rounded-xl border text-center transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="font-num font-bold text-base text-slate-900 dark:text-white">
                          {curr}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {isAr ? cfg.nameAr : cfg.nameEn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <AppButton
                  onClick={() => setStep(2)}
                  size="lg"
                  icon={isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                >
                  {isAr ? 'التالي' : 'Continue'}
                </AppButton>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1.5">
                  {isAr ? 'بيانات النشاط التجاري' : 'Business Identity'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'يظهر اسم النشاط في الصفحة الرئيسية وترويسة كشوفات الحساب PDF (يمكنك تعديله لاحقاً).'
                    : 'Your business name appears on the dashboard and PDF account statements (editable anytime).'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="onboarding-biz-name"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2"
                >
                  {isAr ? 'اسم المتجر أو النشاط (اختياري)' : 'Shop or Business Name (Optional)'}
                </label>
                <input
                  id="onboarding-biz-name"
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder={isAr ? 'مثال: مؤسسة الأمانة التجارية' : 'e.g. Al-Amanah Trading'}
                  className="w-full min-h-[46px] px-4 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <AppButton variant="outline" onClick={() => setStep(1)}>
                  {isAr ? 'السابق' : 'Back'}
                </AppButton>
                <AppButton
                  onClick={() => setStep(3)}
                  size="lg"
                  icon={isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                >
                  {isAr ? 'التالي' : 'Continue'}
                </AppButton>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1.5">
                  {isAr ? 'الخصوصية وقفل التطبيق' : 'Privacy & App Lock'}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'بياناتك محفوظة محلياً على جهازك فقط. يمكنك تفعيل رمز قفل الآن أو تأجيله لاحقاً من الإعدادات.'
                    : 'Your ledger stays local on this device. You can set an optional PIN lock now or later in Settings.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEnableLockLater(true);
                    setPinError('');
                  }}
                  className={`w-full p-4 rounded-xl border text-start flex items-start gap-3 transition-colors cursor-pointer ${
                    enableLockLater
                      ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {isAr ? 'تفعيل قفل التطبيق لاحقاً' : 'Set up App Lock later'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isAr
                        ? 'افتح الشاشة الرئيسية مباشرة، ويمكنك تفعيل القفل في أي وقت من الإعدادات.'
                        : 'Go straight to the dashboard and enable PIN protection whenever you want.'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setEnableLockLater(false)}
                  className={`w-full p-4 rounded-xl border text-start flex items-start gap-3 transition-colors cursor-pointer ${
                    !enableLockLater
                      ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <Lock className="w-5 h-5 text-blue-700 dark:text-blue-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {isAr ? 'تعيين رمز قفل الآن' : 'Create a PIN lock now'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isAr
                        ? 'حماية سريعة للدخول إلى التطبيق (منفصل عن تشفير النسخة الاحتياطية).'
                        : 'Quick entry protection for the app (separate from backup encryption).'}
                    </div>
                  </div>
                </button>
              </div>

              {!enableLockLater && (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="onboarding-pin"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? 'رمز القفل (4 إلى 6 أرقام)' : 'PIN Code (4 to 6 digits)'}
                    </label>
                    <input
                      id="onboarding-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value);
                        setPinError('');
                      }}
                      placeholder="••••"
                      className="w-full min-h-[46px] px-4 py-2.5 text-center text-lg tracking-[0.5em] font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    {pinError && (
                      <p className="text-xs text-red-600 dark:text-red-400 mt-1.5">{pinError}</p>
                    )}
                  </div>

                  <label className="flex items-start gap-3 p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableBiometric}
                      onChange={(e) => setEnableBiometric(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-blue-700"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Fingerprint className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                        <span>
                          {isAr
                            ? 'تفعيل فتح التطبيق ببصمة الإصبع / المصادقة البيومترية'
                            : 'Enable Fingerprint / Biometric Unlock'}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {isAr
                          ? 'يسمح لك بفتح التطبيق سريعاً باستخدام بصمة الإصبع إلى جانب رمز القفل.'
                          : 'Allows quick unlocking via your device fingerprint sensor alongside your PIN.'}
                      </p>
                    </div>
                  </label>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-3">
                <AppButton variant="outline" onClick={() => setStep(2)}>
                  {isAr ? 'السابق' : 'Back'}
                </AppButton>
                <AppButton onClick={handleFinish} size="lg" variant="primary">
                  {isAr ? 'فتح دفتر الحسابات' : 'Open Ledger'}
                </AppButton>
              </div>
            </div>
          )}
        </AppCard>
      </div>
    </div>
  );
};
