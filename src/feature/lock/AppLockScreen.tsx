import React, { useState } from 'react';
import { CheckCircle2, Fingerprint, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Language } from '../../domain/model/types';
import { normalizeArabicDigits } from '../../core/formatting/formatters';
import { hashPin } from '../../data/local/database';
import { verifyBiometric } from '../../core/security/biometrics';
import { AppButton, AppCard, WaffiLogoMark } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

export const AppLockScreen: React.FC = () => {
  const { snapshot, unlockApp, showToast } = useLedger();
  const settings = snapshot.app_settings;
  const isAr = settings.language === Language.AR;

  const hasBiometric = Boolean(settings.biometricEnabled);
  const hasPin = Boolean(settings.appLockPinHash);

  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [bioState, setBioState] = useState<'idle' | 'scanning' | 'verified'>('idle');
  const [showPinInput, setShowPinInput] = useState<boolean>(!hasBiometric);

  const handleBiometricUnlock = async () => {
    if (bioState === 'scanning' || bioState === 'verified') return;
    setError('');
    setBioState('scanning');

    const result = await verifyBiometric(settings.biometricCredentialId);
    if (result.verified) {
      setBioState('verified');
      window.setTimeout(() => {
        unlockApp();
        showToast(
          isAr
            ? 'تم التحقق من البصمة وفتح التطبيق بنجاح'
            : 'Biometric verification succeeded',
          'success'
        );
      }, 280);
    } else {
      setBioState('idle');
      setError(
        result.error ||
          (isAr
            ? 'تعذر التحقق من البصمة، يمكنك المحاولة مجدداً أو استخدام رمز القفل.'
            : 'Biometric check failed. Try again or use your PIN code.')
      );
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizeArabicDigits(pin).trim();
    if (!normalized) {
      setError(isAr ? 'يرجى إدخال رمز القفل.' : 'Please enter your PIN code.');
      return;
    }
    const hashed = await hashPin(normalized);
    if (hashed === settings.appLockPinHash) {
      unlockApp();
    } else {
      setError(
        isAr ? 'رمز القفل غير صحيح، حاول مرة أخرى.' : 'Incorrect PIN code. Please try again.'
      );
      setPin('');
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#F4F7FB] dark:bg-slate-950 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-6 space-y-2">
          <WaffiLogoMark size={64} />
          <div className="text-2xl font-extrabold text-[#0B3D2E] dark:text-white tracking-tight">
            وَفّي - Waffi
          </div>
          <div className="text-xs font-extrabold text-[#C9A227]">
            وفّي .. دينك واضح
          </div>
        </div>

        <AppCard className="p-6 text-center space-y-5 border-[#C9A227]/40">
          <div>
            <div className="w-12 h-12 rounded-2xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/40 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center mx-auto mb-3 border border-[#C9A227]/40">
              {hasBiometric ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              {isAr ? 'شاشة الدخول — وَفّي - Waffi' : 'Sign In — وَفّي - Waffi'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {hasBiometric && hasPin
                ? isAr
                  ? 'استخدم بصمة الإصبع (المصادقة البيومترية) أو رمز القفل PIN للمتابعة.'
                  : 'Use your fingerprint / biometrics or PIN code to unlock.'
                : hasBiometric
                ? isAr
                  ? 'اضغط على مستشعر البصمة للتحقق البيومتري وفتح تطبيق وَفّي.'
                  : 'Touch the fingerprint sensor to verify and unlock Waffi.'
                : isAr
                ? 'أدخل رمز القفل للمتابعة إلى حساباتك في وَفّي.'
                : 'Enter your PIN to access Waffi.'}
            </p>
          </div>

          {/* Biometric Fingerprint Scanner Section */}
          {hasBiometric && (
            <div className="py-2 flex flex-col items-center space-y-3">
              <button
                type="button"
                onClick={handleBiometricUnlock}
                disabled={bioState !== 'idle'}
                aria-label={isAr ? 'فتح التطبيق ببصمة الإصبع' : 'Unlock with Fingerprint'}
                className={`relative w-24 h-24 rounded-3xl flex flex-col items-center justify-center transition-all duration-200 cursor-pointer glass-6d-base ${
                  bioState === 'verified'
                    ? 'glass-6d-success scale-105'
                    : bioState === 'scanning'
                    ? 'glass-6d-primary animate-pulse scale-105'
                    : 'glass-6d-surface hover:border-blue-500 dark:hover:border-blue-400 text-blue-700 dark:text-blue-300'
                }`}
              >
                {bioState === 'verified' ? (
                  <CheckCircle2 className="w-11 h-11 text-white" />
                ) : (
                  <Fingerprint
                    className={`w-12 h-12 ${
                      bioState === 'scanning'
                        ? 'text-white'
                        : 'text-blue-700 dark:text-blue-400'
                    }`}
                  />
                )}
              </button>

              <div className="space-y-1">
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  disabled={bioState !== 'idle'}
                  className="text-xs font-bold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
                >
                  {bioState === 'verified'
                    ? isAr
                      ? 'تم التحقق بنجاح...'
                      : 'Verified...'
                    : bioState === 'scanning'
                    ? isAr
                      ? 'جارٍ التحقق من البصمة...'
                      : 'Scanning fingerprint...'
                    : isAr
                    ? 'اضغط هنا للفتح ببصمة الإصبع'
                    : 'Tap to unlock with Fingerprint'}
                </button>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isAr
                    ? 'مصادقة بيومترية آمنة على الجهاز'
                    : 'On-device biometric authentication'}
                </p>
              </div>
            </div>
          )}

          {/* Toggle between Biometric and PIN when both are enabled */}
          {hasBiometric && hasPin && !showPinInput && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowPinInput(true);
                  setError('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isAr ? 'أو الفتح باستخدام رمز PIN' : 'Or unlock with PIN code'}</span>
              </button>
            </div>
          )}

          {/* PIN Input Form */}
          {hasPin && showPinInput && (
            <form
              onSubmit={handlePinSubmit}
              className={`space-y-3.5 ${
                hasBiometric ? 'pt-3 border-t border-slate-100 dark:border-slate-800' : ''
              }`}
            >
              <input
                type="password"
                inputMode="numeric"
                autoFocus={!hasBiometric}
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  setError('');
                }}
                placeholder="••••"
                className="w-full min-h-[48px] px-4 text-center text-xl tracking-[0.5em] font-num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <AppButton type="submit" fullWidth size="lg">
                {isAr ? 'فتح برمز القفل' : 'Unlock with PIN'}
              </AppButton>
            </form>
          )}

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </AppCard>
      </div>
    </div>
  );
};
