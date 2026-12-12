import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Cloud,
  Delete,
  Eye,
  EyeOff,
  Fingerprint,
  Headphones,
  KeyRound,
  Lock,
  MessageCircle,
  PhoneCall,
  Share2,
  ShieldCheck,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { shareWaffiApp } from '../../core/share/shareApp';
import {
  AppUser,
  DEFAULT_DEVELOPER_PROFILE,
  getStoredUsers,
  hashSecret,
  saveActiveSessionUser,
  saveStoredUsers,
} from '../../core/auth/localAuthStore';
import { signInWithFirebaseGoogle } from '../../core/firebase/firebaseClient';
import { verifyBiometric } from '../../core/security/biometrics';
import { WaffiLogoMark } from '../../core/designsystem/components';
import { DeveloperContactScreen } from './DeveloperContactScreen';

export interface WaffiLoginScreenProps {
  businessName?: string;
  biometricEnabled?: boolean;
  biometricCredentialId?: string;
  onLoginSuccess: (user: AppUser) => void;
}

export const WaffiLoginScreen: React.FC<WaffiLoginScreenProps> = ({
  businessName,
  biometricEnabled = false,
  biometricCredentialId,
  onLoginSuccess,
}) => {
  const [showDeveloperScreen, setShowDeveloperScreen] = useState(false);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [isSetupMode, setIsSetupMode] = useState<boolean>(false);

  // Login mode state
  const [loginMethod, setLoginMethod] = useState<'password' | 'pin'>('password');
  const [selectedUser, setSelectedUser] = useState<string>('admin');
  const [usernameInput, setUsernameInput] = useState<string>('admin');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [pinDigits, setPinDigits] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState<boolean>(false);
  const [bioState, setBioState] = useState<'idle' | 'scanning' | 'verified'>('idle');
  const [isForgotModalOpen, setIsForgotModalOpen] = useState<boolean>(false);
  const [shareToast, setShareToast] = useState<string | null>(null);

  const handleShareApp = async () => {
    const result = await shareWaffiApp();
    if (result === 'copied') {
      setShareToast('تم نسخ رابط التحميل');
      window.setTimeout(() => setShareToast(null), 3000);
    }
  };

  // First-Run Setup Wizard state
  const [setupFullName, setSetupFullName] = useState<string>('مدير النظام');
  const [setupUsername, setSetupUsername] = useState<string>('admin');
  const [setupPhone, setSetupPhone] = useState<string>('');
  const [setupPassword, setSetupPassword] = useState<string>('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState<string>('');
  const [setupPin, setSetupPin] = useState<string>('1234');
  const [setupShowPassword, setSetupShowPassword] = useState<boolean>(false);

  useEffect(() => {
    const loadedUsers = getStoredUsers();
    setUsers(loadedUsers);
    if (loadedUsers.length === 0) {
      setIsSetupMode(true);
    } else {
      setIsSetupMode(false);
      setSelectedUser(loadedUsers[0]?.username || 'admin');
      setUsernameInput(loadedUsers[0]?.username || 'admin');
    }
  }, []);

  if (showDeveloperScreen) {
    return <DeveloperContactScreen onBack={() => setShowDeveloperScreen(false)} />;
  }

  // Firebase Google Sign-In
  const handleFirebaseGoogleSignIn = async () => {
    setErrorMessage(null);
    setIsGoogleLoading(true);
    try {
      const fbUser = await signInWithFirebaseGoogle();
      const cloudUser: AppUser = {
        id: fbUser.uid,
        firebaseUid: fbUser.uid,
        name: fbUser.displayName || fbUser.email?.split('@')[0] || 'مستخدم وَفّي',
        username: fbUser.email || fbUser.uid,
        email: fbUser.email || '',
        photoURL: fbUser.photoURL || '',
        password_hash: '',
        authProvider: 'firebase',
        role: 'admin',
        is_active: true,
        created_at: new Date().toISOString(),
        avatar_color: '#0B3D2E',
      };
      saveActiveSessionUser(cloudUser);
      onLoginSuccess(cloudUser);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'تعذر إتمام تسجيل الدخول بحساب جوجل.';
      if (!message.includes('popup-closed-by-user')) {
        setErrorMessage('تعذر تسجيل الدخول عبر حساب جوجل. تحقق من اتصال الإنترنت وحاول مرة أخرى.');
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  // Biometric unlock for returning local users
  const handleBiometricSignIn = async () => {
    if (bioState !== 'idle') return;
    setErrorMessage(null);
    setBioState('scanning');
    const result = await verifyBiometric(biometricCredentialId);
    if (result.verified) {
      setBioState('verified');
      const target =
        users.find((u) => u.username.toLowerCase() === (selectedUser || usernameInput).toLowerCase()) ||
        users[0];
      if (target) {
        saveActiveSessionUser(target);
        window.setTimeout(() => onLoginSuccess(target), 260);
      } else {
        setBioState('idle');
      }
    } else {
      setBioState('idle');
      setErrorMessage(result.error || 'تعذر التحقق من البصمة، يمكنك الدخول بكلمة المرور أو رمز PIN.');
    }
  };

  // First-Run Local Admin Setup
  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!setupFullName.trim()) {
      setErrorMessage('يرجى كتابة الاسم الكامل للمدير.');
      return;
    }
    if (!setupUsername.trim()) {
      setErrorMessage('يرجى تحديد اسم المستخدم.');
      return;
    }
    if (!setupPassword || setupPassword.length < 4) {
      setErrorMessage('كلمة المرور يجب أن تكون 4 خانات أو أكثر.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setErrorMessage('كلمة المرور وتأكيدها غير متطابقين.');
      return;
    }

    setIsSubmitting(true);
    try {
      const pwdHash = await hashSecret(setupPassword);
      const pinHash = setupPin ? await hashSecret(setupPin) : undefined;

      const newAdmin: AppUser = {
        id: `user_${Date.now()}`,
        name: setupFullName.trim(),
        username: setupUsername.trim().toLowerCase(),
        password_hash: pwdHash,
        pin_code: pinHash,
        phone: setupPhone.trim() || undefined,
        authProvider: 'local',
        role: 'admin',
        is_active: true,
        created_at: new Date().toISOString(),
        avatar_color: '#0B3D2E',
      };

      const updatedList = [newAdmin];
      saveStoredUsers(updatedList);
      saveActiveSessionUser(newAdmin);
      setUsers(updatedList);
      setIsSetupMode(false);
      onLoginSuccess(newAdmin);
    } catch {
      setErrorMessage('حدث خطأ أثناء حفظ حساب المدير.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Password Login
  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const userToLogin = usernameInput.trim().toLowerCase() || selectedUser.toLowerCase();
    if (!userToLogin) {
      setErrorMessage('يرجى إدخال اسم المستخدم.');
      return;
    }
    if (!passwordInput) {
      setErrorMessage('يرجى إدخال كلمة المرور.');
      return;
    }

    setIsSubmitting(true);
    try {
      const targetUser = users.find((u) => u.username.toLowerCase() === userToLogin);
      if (!targetUser) {
        setErrorMessage('اسم المستخدم غير مسجل بالنظام.');
        return;
      }
      if (!targetUser.is_active) {
        setErrorMessage('هذا الحساب موقوف حالياً من قبل الإدارة.');
        return;
      }

      const hash = await hashSecret(passwordInput);
      if (hash !== targetUser.password_hash) {
        setErrorMessage('كلمة المرور غير صحيحة.');
        return;
      }

      saveActiveSessionUser(targetUser);
      onLoginSuccess(targetUser);
    } catch {
      setErrorMessage('حدث خطأ أثناء تسجيل الدخول.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Touch PIN Numpad Login
  const handlePinNumpadClick = async (digit: string) => {
    if (pinDigits.length >= 4) return;
    const nextPin = pinDigits + digit;
    setPinDigits(nextPin);
    setErrorMessage(null);

    if (nextPin.length === 4) {
      setIsSubmitting(true);
      try {
        const targetUser = users.find(
          (u) => u.username.toLowerCase() === (selectedUser || usernameInput).toLowerCase()
        );
        if (!targetUser) {
          setErrorMessage('يرجى تحديد المستخدم أولاً.');
          setPinDigits('');
          return;
        }
        if (!targetUser.pin_code) {
          setErrorMessage('هذا الحساب لا يملك رمز PIN، استخدم كلمة المرور.');
          setPinDigits('');
          return;
        }
        const hash = await hashSecret(nextPin);
        if (hash === targetUser.pin_code) {
          saveActiveSessionUser(targetUser);
          onLoginSuccess(targetUser);
        } else {
          setErrorMessage('رمز الـ PIN غير صحيح.');
          setPinDigits('');
        }
      } catch {
        setErrorMessage('خطأ أثناء التحقق من رمز PIN.');
        setPinDigits('');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handlePinClear = () => setPinDigits('');
  const handlePinBackspace = () => setPinDigits((prev) => prev.slice(0, -1));

  return (
    <div
      dir="rtl"
      className="h-[100dvh] w-full overflow-y-auto bg-[#F4F7FB] dark:bg-[#061812] text-slate-900 dark:text-slate-100 px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col"
    >
      <div className="w-full max-w-4xl m-auto grid grid-cols-1 lg:grid-cols-12 rounded-2xl sm:rounded-3xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl shrink-0">
        {/* Right Brand Column (Waffi Emerald Identity) */}
        <div className="lg:col-span-5 bg-[#0B3D2E] text-white px-5 py-4 sm:p-7 flex flex-col justify-between gap-4 sm:gap-6 border-b lg:border-b-0 lg:border-e border-[#C9A227]/30">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <WaffiLogoMark size={46} />
              <div>
                <div className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-tight">
                  وَفّي - Waffi
                </div>
                <div className="text-xs font-bold text-[#C9A227] mt-0.5">
                  وفّي .. دينك واضح
                </div>
              </div>
            </div>

            {businessName && (
              <h2 className="text-base sm:text-xl font-extrabold leading-snug text-balance">
                {businessName}
              </h2>
            )}
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <span className="text-emerald-200/80">تطوير: م. بلال البحري</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleShareApp()}
                className="text-emerald-100 hover:text-[#C9A227] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>مشاركة التطبيق</span>
              </button>
              <span className="text-white/25" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => setShowDeveloperScreen(true)}
                className="text-[#C9A227] hover:underline font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>التواصل والدعم</span>
              </button>
            </div>
          </div>
        </div>

        {/* Left Interactive Auth Panel */}
        <div className="lg:col-span-7 p-4 sm:p-7 flex flex-col justify-center">
          <div className="w-full max-w-md mx-auto space-y-3.5 sm:space-y-4">
            <div>
              <h1 className="text-lg sm:text-2xl font-extrabold text-[#0B3D2E] dark:text-white tracking-tight">
                {isSetupMode ? 'تهيئة حساب المدير لأول مرة' : 'تسجيل الدخول إلى وَفّي'}
              </h1>
            </div>

            {/* Primary Google Sign-In CTA */}
            <button
              type="button"
              onClick={handleFirebaseGoogleSignIn}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full min-h-[44px] sm:min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <div className="w-4 h-4 border-2 border-[#C9A227] border-t-transparent rounded-full animate-spin" />
              ) : (
                <Cloud className="w-4 h-4 text-[#C9A227]" />
              )}
              <span>
                {isGoogleLoading ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول بحساب جوجل'}
              </span>
            </button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
              <span className="px-3 text-xs font-semibold text-slate-400">
                {isSetupMode ? 'أو إنشاء حساب محلي بدون إنترنت' : 'أو الدخول بالحساب المحلي'}
              </span>
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 1. First-Run Local Admin Setup Wizard */}
            {isSetupMode ? (
              <form onSubmit={handleSetupSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    الاسم الكامل للمدير <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={setupFullName}
                      onChange={(e) => setSetupFullName(e.target.value)}
                      placeholder="مثال: سليمان العتيبي"
                      className="w-full min-h-[44px] px-3.5 pr-10 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                    />
                    <User className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      اسم المستخدم <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold font-num focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      رقم الهاتف (اختياري)
                    </label>
                    <input
                      type="tel"
                      value={setupPhone}
                      onChange={(e) => setSetupPhone(e.target.value)}
                      placeholder="775526937"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold font-num focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      كلمة المرور <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={setupShowPassword ? 'text' : 'password'}
                        required
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="••••"
                        className="w-full min-h-[44px] px-3 pl-9 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                      />
                      <button
                        type="button"
                        onClick={() => setSetupShowPassword(!setupShowPassword)}
                        className="absolute top-3 left-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        aria-label="إظهار أو إخفاء كلمة المرور"
                      >
                        {setupShowPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      تأكيد كلمة المرور <span className="text-red-500">*</span>
                    </label>
                    <input
                      type={setupShowPassword ? 'text' : 'password'}
                      required
                      value={setupConfirmPassword}
                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                      placeholder="••••"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    رمز PIN السريع (4 أرقام)
                  </label>
                  <div className="relative">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={setupPin}
                      onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="1234"
                      className="w-full min-h-[44px] px-3.5 pr-10 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-center tracking-[0.5em] text-base font-extrabold font-num focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                    />
                    <KeyRound className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5" />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[46px] mt-1 rounded-xl bg-[#C9A227] hover:bg-[#b8921f] text-[#0B3D2E] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-[#0B3D2E] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>إنشاء الحساب والدخول</span>
                    </>
                  )}
                </button>
              </form>
            ) : (
              /* 2. Returning Local User Login (Password / Touch PIN / Biometric) */
              <div className="space-y-4">
                <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('password');
                      setErrorMessage(null);
                    }}
                    className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginMethod === 'password'
                        ? 'bg-white dark:bg-slate-900 text-[#0B3D2E] dark:text-[#C9A227] shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>كلمة المرور</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('pin');
                      setErrorMessage(null);
                    }}
                    className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginMethod === 'pin'
                        ? 'bg-white dark:bg-slate-900 text-[#0B3D2E] dark:text-[#C9A227] shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>رمز PIN لمسي</span>
                  </button>
                </div>

                {users.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {users.map((u) => {
                      const isSelected = selectedUser.toLowerCase() === u.username.toLowerCase();
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUser(u.username);
                            setUsernameInput(u.username);
                            setPinDigits('');
                            setErrorMessage(null);
                          }}
                          className={`min-h-[44px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl border transition-colors shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/40 border-[#0B3D2E] dark:border-[#C9A227] text-slate-900 dark:text-white'
                              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <div className="w-7 h-7 rounded-lg bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center text-xs font-extrabold">
                            {u.name.charAt(0)}
                          </div>
                          <div className="text-right">
                            <span className="block text-xs font-bold leading-tight">{u.name}</span>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                              {u.role === 'admin'
                                ? 'مدير النظام'
                                : u.role === 'accountant'
                                ? 'محاسب'
                                : 'مستخدم'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {loginMethod === 'password' && (
                  <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        اسم المستخدم
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value)}
                          placeholder="admin"
                          className="w-full min-h-[44px] px-3.5 pr-10 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                        />
                        <User className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        كلمة المرور
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] px-3.5 pr-10 pl-10 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
                        />
                        <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 right-3.5" />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute top-3 left-3 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                          aria-label="إظهار أو إخفاء كلمة المرور"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[46px] rounded-xl bg-[#C9A227] hover:bg-[#b8921f] text-[#0B3D2E] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? (
                        <div className="w-4 h-4 border-2 border-[#0B3D2E] border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <>
                          <UserCheck className="w-4 h-4" />
                          <span>دخول بالحساب المحلي</span>
                        </>
                      )}
                    </button>
                  </form>
                )}

                {loginMethod === 'pin' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-center gap-3.5 py-2">
                      {[0, 1, 2, 3].map((idx) => {
                        const isFilled = pinDigits.length > idx;
                        return (
                          <div
                            key={idx}
                            className={`w-4 h-4 rounded-full border-2 transition-all ${
                              isFilled
                                ? 'bg-[#0B3D2E] dark:bg-[#C9A227] border-[#0B3D2E] dark:border-[#C9A227] scale-110'
                                : 'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 max-w-[270px] mx-auto">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                        <button
                          key={digit}
                          type="button"
                          onClick={() => handlePinNumpadClick(digit)}
                          className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-lg font-extrabold font-num tabular-nums border border-slate-200 dark:border-slate-700 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
                        >
                          {digit}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={handlePinClear}
                        className="h-12 rounded-xl bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/60 text-red-700 dark:text-red-300 font-bold text-xs border border-red-200 dark:border-red-900/50 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
                      >
                        مسح
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePinNumpadClick('0')}
                        className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-lg font-extrabold font-num tabular-nums border border-slate-200 dark:border-slate-700 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={handlePinBackspace}
                        aria-label="حذف رقم"
                        className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 active:scale-95 transition-transform flex items-center justify-center cursor-pointer"
                      >
                        <Delete className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                )}

                {biometricEnabled && (
                  <button
                    type="button"
                    onClick={handleBiometricSignIn}
                    disabled={bioState !== 'idle'}
                    className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0B3D2E] dark:text-[#C9A227] font-bold text-xs flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                  >
                    <Fingerprint className="w-4 h-4" />
                    <span>
                      {bioState === 'scanning'
                        ? 'جارٍ التحقق من البصمة...'
                        : bioState === 'verified'
                        ? 'تم التحقق بنجاح'
                        : 'الدخول ببصمة الإصبع'}
                    </span>
                  </button>
                )}

                <div className="pt-3 flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsForgotModalOpen(true)}
                    className="hover:text-[#0B3D2E] dark:hover:text-[#C9A227] transition-colors cursor-pointer"
                  >
                    نسيت كلمة المرور؟
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowDeveloperScreen(true)}
                    className="text-[#0B3D2E] dark:text-[#C9A227] hover:underline flex items-center gap-1.5 cursor-pointer"
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>الدعم الفني | المطور</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Forgot Password Support Modal */}
      {isForgotModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsForgotModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-[#0B3D2E] dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C9A227]" />
                <span>استعادة كلمة المرور</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              لحماية بياناتك المالية، يتم حفظ كلمات المرور مشفرة محلياً. يمكنك الدخول مباشرة عبر
              حساب جوجل أو التواصل مع الدعم الفني الرسمي للمطور:
            </p>

            <div className="space-y-2.5">
              <a
                href={DEFAULT_DEVELOPER_PROFILE.phones[0].whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-[#C9A227]" />
                <span>مراسلة المطور عبر واتساب (775526937)</span>
              </a>

              <a
                href={DEFAULT_DEVELOPER_PROFILE.phones[0].callUrl}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 transition-colors"
              >
                <PhoneCall className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                <span>اتصال هاتفي مباشر</span>
              </a>
            </div>
          </div>
        </div>
      )}
      {shareToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 inset-x-4 sm:inset-x-auto sm:end-6 z-50 mx-auto sm:mx-0 max-w-xs px-4 py-2.5 rounded-xl bg-[#0B3D2E] text-white border border-[#C9A227] shadow-xl text-xs font-bold flex items-center justify-center gap-2"
        >
          <Share2 className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
          <span>{shareToast}</span>
        </div>
      )}
    </div>
  );
};
