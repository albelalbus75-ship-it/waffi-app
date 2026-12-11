import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  BookOpen,
  Check,
  Copy,
  Fuel,
  Globe,
  Headphones,
  Layers,
  MessageCircle,
  Phone,
  PhoneCall,
  Receipt,
  X,
} from 'lucide-react';
import {
  DEFAULT_DEVELOPER_PROFILE,
  DeveloperProfile,
  SystemShowcaseItem,
} from '../../core/auth/localAuthStore';

export interface DeveloperContactScreenProps {
  profile?: DeveloperProfile;
  onBack?: () => void;
}

export const DeveloperContactScreen: React.FC<DeveloperContactScreenProps> = ({
  profile = DEFAULT_DEVELOPER_PROFILE,
  onBack,
}) => {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 2800);
  };

  const handleCopy = (text: string, id: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    showToast(`تم نسخ الرقم بنجاح: ${text}`);
    window.setTimeout(() => setCopiedId(null), 2400);
  };

  const renderIcon = (type: SystemShowcaseItem['iconType']) => {
    switch (type) {
      case 'pos':
        return <Receipt className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />;
      case 'accounting':
        return <Award className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />;
      case 'fuel':
        return <Fuel className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />;
      case 'hr':
        return <BookOpen className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />;
      default:
        return <Layers className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />;
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#F4F7FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-4 sm:px-6 py-5 pb-24"
    >
      <div className="max-w-5xl mx-auto space-y-6">
        {toastMessage && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#0B3D2E] text-white px-5 py-3 rounded-2xl shadow-xl border border-[#C9A227] text-xs sm:text-sm font-bold flex items-center gap-2">
            <Check className="w-4 h-4 text-[#C9A227]" />
            <span>{toastMessage}</span>
          </div>
        )}

        {onBack && (
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-4 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4 text-[#C9A227]" />
              <span>رجوع</span>
            </button>

            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              الملف التعريفي والتواصل مع المطور
            </span>
          </div>
        )}

        {/* Developer Identity Hero Card — Waffi Emerald & Gold */}
        <section className="relative overflow-hidden rounded-3xl bg-[#0B3D2E] text-white p-6 sm:p-8 border border-[#C9A227]/40 shadow-lg">
          <div className="relative z-10 flex flex-col md:flex-row items-center gap-6 text-center md:text-right">
            <div className="relative shrink-0">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-[#07291F] border-2 border-[#C9A227] flex flex-col items-center justify-center shadow-lg">
                <span className="text-3xl sm:text-4xl font-black text-[#C9A227] tracking-tight font-num">
                  {profile.initials}
                </span>
                <span className="text-[10px] font-bold text-emerald-100/90 mt-0.5">
                  WAFFI
                </span>
              </div>
              <div
                className="absolute -bottom-1.5 -left-1.5 w-8 h-8 rounded-full bg-[#C9A227] text-[#0B3D2E] flex items-center justify-center shadow-md border-2 border-[#0B3D2E]"
                title="مطور ومحاسب معتمد"
              >
                <BadgeCheck className="w-4 h-4" />
              </div>
            </div>

            <div className="flex-1 space-y-2 min-w-0">
              <div className="text-xs font-bold text-[#C9A227]">
                الملف التعريفي للمصمم والمطور · {profile.englishName}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight text-balance">
                {profile.name}
              </h1>

              <p className="text-sm font-semibold text-emerald-100">
                {profile.title}
              </p>

              <p className="text-xs sm:text-sm text-emerald-50/85 leading-relaxed max-w-2xl pt-1">
                {profile.aboutText}
              </p>
            </div>
          </div>
        </section>

        {/* Direct Contact Channels */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              قنوات الاتصال والمراسلة الفورية المعتمدة
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.phones.map((phone) => (
              <div
                key={phone.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/40 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center shrink-0">
                      <PhoneCall className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-base font-extrabold font-num tabular-nums tracking-wide text-slate-900 dark:text-white">
                        {phone.display}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {phone.carrier}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(phone.number, phone.id)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {copiedId === phone.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === phone.id ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={phone.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 text-[#C9A227]" />
                    <span>مراسلة واتساب</span>
                  </a>

                  <a
                    href={phone.callUrl}
                    className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap"
                  >
                    <PhoneCall className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>اتصال هاتفي</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Systems Portfolio */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              الأنظمة المحاسبية والإدارية المتاحة
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.systems.map((sys) => (
              <div
                key={sys.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/40 flex items-center justify-center shrink-0">
                        {renderIcon(sys.iconType)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {sys.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {sys.badge}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {sys.description}
                  </p>

                  <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {sys.features.join(' · ')}
                  </div>
                </div>

                <a
                  href={`https://wa.me/967775526937?text=${encodeURIComponent(
                    `السلام عليكم مهندس بلال، أود الاستفسار وطلب نظام: ${sys.title}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-[#0B3D2E] hover:text-white text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>طلب هذا النظام أو تجربة نسخة</span>
                </a>
              </div>
            ))}
          </div>
        </section>

        {/* Official Website & Social Links */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs font-bold">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227] shrink-0" />
            <span className="text-slate-600 dark:text-slate-300">الموقع الرسمي:</span>
            <a
              href={profile.website}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0B3D2E] dark:text-[#C9A227] hover:underline font-num truncate"
            >
              {profile.website.replace('https://', '')}
            </a>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={profile.socialLinks.facebook}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-[#0B3D2E] hover:text-white text-slate-800 dark:text-slate-200 inline-flex items-center transition-colors whitespace-nowrap"
            >
              فيسبوك
            </a>
            <a
              href={profile.socialLinks.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-[#0B3D2E] hover:text-white text-slate-800 dark:text-slate-200 inline-flex items-center transition-colors whitespace-nowrap"
            >
              إنستغرام
            </a>
          </div>
        </section>
      </div>
    </div>
  );
};

export interface ContactSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile?: DeveloperProfile;
}

export const ContactSupportModal: React.FC<ContactSupportModalProps> = ({
  isOpen,
  onClose,
  profile = DEFAULT_DEVELOPER_PROFILE,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopy = (text: string, id: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2400);
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto"
      >
        <div className="bg-[#0B3D2E] px-5 py-4 flex items-center justify-between border-b border-[#C9A227]/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#C9A227] text-[#0B3D2E] flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">{profile.name}</h3>
              <span className="text-[11px] text-[#C9A227] font-semibold block truncate">
                {profile.title}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-xl hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            للدعم الفني الفوري، الاستفسارات المحاسبية، وتفعيل التراخيص، يسعدنا تواصلكم المباشر عبر
            القنوات المعتمدة:
          </p>

          <div className="space-y-3">
            {profile.phones.map((phone) => (
              <div
                key={phone.id}
                className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div>
                  <span className="block text-sm font-extrabold font-num tabular-nums text-slate-900 dark:text-white">
                    {phone.display}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {phone.carrier}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopy(phone.number, phone.id)}
                    className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                    title="نسخ الرقم"
                  >
                    {copiedId === phone.id ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>

                  <a
                    href={phone.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-[#C9A227]" />
                    <span>واتساب</span>
                  </a>

                  <a
                    href={phone.callUrl}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <PhoneCall className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>اتصال</span>
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 text-center border-t border-slate-100 dark:border-slate-800">
            <a
              href={profile.website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-[#0B3D2E] dark:text-[#C9A227] hover:underline font-bold"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>زيارة الموقع: {profile.website.replace('https://', '')}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
