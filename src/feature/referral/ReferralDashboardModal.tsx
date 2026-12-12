import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { AppButton, AppCard, AppModal } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

interface ReferralStats {
  totalInvites: number;
  successfulInvites: number;
  earnedMonths: number;
  earnedDays: number;
  maxMonthsPerYear: number;
}

interface ReferralItem {
  referralId: string;
  inviteeId: string;
  codeUsed: string;
  status: 'pending' | 'subscribed' | 'qualified' | 'rewarded' | 'cancelled';
  inviteePaidAt?: string;
  qualifyAt?: number;
  createdAt: string;
}

interface RewardItem {
  rewardId: string;
  type: string;
  valueDays: number;
  status: string;
  earnedAt: string;
}

interface ReferralDashboardModalProps {
  open: boolean;
  onClose: () => void;
}

export const ReferralDashboardModal: React.FC<ReferralDashboardModalProps> = ({ open, onClose }) => {
  const { activeUser, showToast } = useLedger();
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [stats, setStats] = useState<ReferralStats>({
    totalInvites: 0,
    successfulInvites: 0,
    earnedMonths: 0,
    earnedDays: 0,
    maxMonthsPerYear: 12,
  });
  const [referrals, setReferrals] = useState<ReferralItem[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'admin'>('dashboard');
  const [adminData, setAdminData] = useState<any>(null);
  const [simulating, setSimulating] = useState(false);

  const userId = activeUser?.id || 'default_merchant';
  const phone = activeUser?.phone || '770000000';
  const name = activeUser?.name || 'تاجر نبض';

  const fetchReferralData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/me/referral?userId=${userId}&phone=${encodeURIComponent(phone)}&name=${encodeURIComponent(name)}`);
      if (res.ok) {
        const data = await res.json();
        setCode(data.code);
        setInviteLink(data.inviteLink);
        setStats(data.stats);
        setReferrals(data.referrals);
        setRewards(data.rewards);
      }
    } catch {
      showToast('تعذر جلب بيانات برنامج الإحالة', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void fetchReferralData();
    }
  }, [open, userId]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(code);
    showToast('تم نسخ رمز الإحالة بنجاح', 'success');
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(inviteLink);
    showToast('تم نسخ رابط الدعوة بنجاح', 'success');
  };

  const handleShareWhatsApp = () => {
    const text = `انضم إليّ في منصة "نبض" لإدارة الحسابات وتحصيل الديون! استخدم رمز الإحالة الخاص بي (${code}) واحصل على خصم 10% على أول اشتراك سنوي:\n${inviteLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleSimulatePayment = async () => {
    setSimulating(true);
    try {
      const inviteeId = 'invitee_' + Math.random().toString(36).substring(2, 6);
      const res = await fetch('/api/webhook/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteeId, codeUsed: code, planType: 'annual' }),
      });
      if (res.ok) {
        showToast('تمت محاكاة دفع اشتراك التتاجر الجديد بنجاح (بدأت فترة التأهيل 7 أيام)', 'success');
        void fetchReferralData();
      }
    } catch {
      showToast('فشلت محاكاة الدفع', 'error');
    } finally {
      setSimulating(false);
    }
  };

  const handleRunPayouts = async () => {
    setSimulating(true);
    try {
      const res = await fetch('/api/admin/run-payouts', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        showToast(data.message || 'تم صرف المكافآت المستحقة بنجاح', 'success');
        void fetchReferralData();
      }
    } catch {
      showToast('فشل تشغيل صرف المكافآت', 'error');
    } finally {
      setSimulating(false);
    }
  };

  const handleLoadAdmin = async () => {
    try {
      const res = await fetch('/api/admin/referrals');
      if (res.ok) {
        const data = await res.json();
        setAdminData(data);
      }
    } catch {
      showToast('فشل تحميل لوحة المشرف', 'error');
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'subscribed':
        return <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold">قيد التأهيل (7 أيام)</span>;
      case 'qualified':
        return <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-bold">مؤهل</span>;
      case 'rewarded':
        return <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">تم منح المكافأة (شهر مجاني)</span>;
      case 'cancelled':
        return <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 text-[10px] font-bold">ملغي (استرداد)</span>;
      default:
        return <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">معلق</span>;
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title="نبض — برنامج الإحالة والأرباح (Refer & Earn)"
      subtitle="ادفع أقل واربح أكثر: ادعُ تجاراً آخرين واربح شهور اشتراك مجانية واحصل على خصم 10%"
      size="xl"
    >
      <div className="space-y-6">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`px-4 py-2 text-xs font-extrabold rounded-xl transition-colors cursor-pointer ${
              activeTab === 'dashboard'
                ? 'bg-[#0B3D2E] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            لوحة إحالاتي والأرباح
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('admin');
              void handleLoadAdmin();
            }}
            className={`px-4 py-2 text-xs font-extrabold rounded-xl transition-colors cursor-pointer ${
              activeTab === 'admin'
                ? 'bg-[#0B3D2E] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            لوحة المشرف المحاكاة (Admin View)
          </button>
        </div>

        {activeTab === 'dashboard' ? (
          <div className="space-y-5">
            {/* Stats Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#0B3D2E]/10 to-[#0B3D2E]/20 border border-[#0B3D2E]/30 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">إجمالي الدعوات</span>
                  <Users className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
                </div>
                <div className="text-2xl font-extrabold text-[#0B3D2E] dark:text-white font-num">
                  {stats.totalInvites}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-500/10 to-blue-500/20 border border-blue-500/30 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">الاشتراكات الناجحة</span>
                  <CheckCircle2 className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-2xl font-extrabold text-blue-700 dark:text-blue-300 font-num">
                  {stats.successfulInvites}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#C9A227]/15 to-[#C9A227]/30 border border-[#C9A227]/50 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">الأرباح المكتسبة (شهور مجانية)</span>
                  <Gift className="w-4 h-4 text-[#C9A227]" />
                </div>
                <div className="text-2xl font-extrabold text-[#0B3D2E] dark:text-[#C9A227] font-num">
                  {stats.earnedMonths} <span className="text-xs">شهر ({stats.earnedDays} يوم)</span>
                  <span className="text-[10px] font-normal text-slate-500 block">حد أقصى 12 شهراً سنوياً</span>
                </div>
              </div>
            </div>

            {/* Referral Code & Link Box */}
            <div className="p-5 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60 space-y-4 shadow-md">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="text-xs font-bold text-[#C9A227]">رمز الإحالة الخاص بك</div>
                  <div className="text-2xl font-black font-num tracking-wider mt-0.5">{code || 'NABD-XXXX'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <AppButton size="sm" variant="outline" icon={<Copy className="w-3.5 h-3.5" />} onClick={handleCopyCode}>
                    نسخ الرمز
                  </AppButton>
                  <AppButton size="sm" variant="primary" icon={<Share2 className="w-3.5 h-3.5" />} onClick={handleShareWhatsApp}>
                    مشاركة عبر واتساب
                  </AppButton>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs text-emerald-100 truncate flex-1 font-num" dir="ltr">
                  {inviteLink || 'https://nadb.app/r/XXXX'}
                </div>
                <AppButton size="sm" variant="ghost" className="text-white hover:bg-white/10" onClick={handleCopyLink}>
                  نسخ الرابط
                </AppButton>
              </div>
            </div>

            {/* Simulation Test Controls */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                أدوات الاختبار والمحاكاة التجريبية:
              </div>
              <div className="flex flex-wrap gap-2">
                <AppButton size="sm" variant="outline" disabled={simulating} onClick={handleSimulatePayment}>
                  محاكاة دفع تاجر جديد (Webhook)
                </AppButton>
                <AppButton size="sm" variant="outline" disabled={simulating} onClick={handleRunPayouts}>
                  تشغيل صرف المكافآت (Run Payouts)
                </AppButton>
              </div>
            </div>

            {/* Recent Referrals List */}
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                سجل الدعوات والإحالات الحديثة:
              </h3>
              {referrals.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                  لم تقم بدعوة أي تجار بعد. شارك رمزك وابدأ بربح شهور مجانية!
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {referrals.map((r) => (
                    <div key={r.referralId} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">التاجر: {r.inviteeId}</div>
                        <div className="text-[11px] text-slate-500 font-num">تاريخ الانضمام: {r.createdAt.slice(0, 10)}</div>
                      </div>
                      <div className="text-end">
                        {getStatusBadge(r.status)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                قاعدة بيانات المشرف (جميع المستخدمين والإحالات):
              </h3>
              <AppButton size="sm" variant="outline" onClick={handleLoadAdmin}>
                تحديث البيانات
              </AppButton>
            </div>
            {adminData ? (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="font-bold mb-1">المستخدمين المسجلين ({adminData.users?.length || 0}):</div>
                  <pre className="text-[10px] font-num overflow-x-auto p-2 bg-white dark:bg-slate-900 rounded border">
                    {JSON.stringify(adminData.users, null, 2)}
                  </pre>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="font-bold mb-1">الإحالات ({adminData.referrals?.length || 0}):</div>
                  <pre className="text-[10px] font-num overflow-x-auto p-2 bg-white dark:bg-slate-900 rounded border">
                    {JSON.stringify(adminData.referrals, null, 2)}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="text-center py-6 text-xs text-slate-500">جارٍ التحميل...</div>
            )}
          </div>
        )}
      </div>
    </AppModal>
  );
};
