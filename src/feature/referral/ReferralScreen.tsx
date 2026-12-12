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
  ArrowRight,
  TrendingUp,
  Percent,
} from 'lucide-react';
import { AppButton, AppCard } from '../../core/designsystem/components';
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

export const ReferralScreen: React.FC = () => {
  const { activeUser, showToast, setActiveTab } = useLedger();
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
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'admin'>('dashboard');
  const [adminData, setAdminData] = useState<any>(null);
  const [simulating, setSimulating] = useState(false);

  const userId = activeUser?.id || 'default_merchant';
  const phone = activeUser?.phone || '770000000';
  const name = activeUser?.name || 'تاجر نبض';

  const fetchReferralData = async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/me/referral?userId=${userId}&phone=${encodeURIComponent(phone)}&name=${encodeURIComponent(name)}`
      );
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
    void fetchReferralData();
  }, [userId]);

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
        showToast('تمت محاكاة دفع اشتراك التاجر الجديد بنجاح (بدأت فترة التأهيل 7 أيام)', 'success');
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
        return <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold">قيد التأهيل (7 أيام)</span>;
      case 'qualified':
        return <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-bold">مؤهل للمكافأة</span>;
      case 'rewarded':
        return <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">تم منح المكافأة (شهر مجاني)</span>;
      case 'cancelled':
        return <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold">ملغي (استرداد)</span>;
      default:
        return <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">معلق</span>;
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Top Banner Header */}
      <div className="relative overflow-hidden p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-[#0B3D2E] via-[#0E4D3A] to-[#14533D] text-white shadow-xl border border-[#C9A227]/40">
        <div className="absolute -start-10 -bottom-10 w-48 h-48 rounded-full bg-[#C9A227]/10 blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-3 text-center md:text-start">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#C9A227]/20 text-[#C9A227] text-xs font-extrabold border border-[#C9A227]/40">
              <Gift className="w-4 h-4" />
              <span>نبض — برنامج الإحالة والأرباح (Refer & Earn)</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
              ادفع أقل واربح أكثر مع زملائك التجار
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/90 max-w-xl leading-relaxed">
              اربح شهراً مجانياً عن كل تاجر يدفع اشتراكه السنوي عبر رمزك (حتى 12 شهراً سنوياً)، ويحصل زميلك التاجر على خصم 10% فوراً.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <AppButton
              variant="outline"
              className="text-white border-white/30 hover:bg-white/10"
              icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void fetchReferralData()}
            >
              تحديث البيانات
            </AppButton>
          </div>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('dashboard')}
          className={`px-4 py-2.5 text-xs font-extrabold rounded-xl transition-all cursor-pointer ${
            activeSubTab === 'dashboard'
              ? 'bg-[#0B3D2E] text-white shadow-md border border-[#C9A227]/60'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
          }`}
        >
          لوحة الإحالات والأرباح الخاصة بي
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('admin');
            void handleLoadAdmin();
          }}
          className={`px-4 py-2.5 text-xs font-extrabold rounded-xl transition-all cursor-pointer ${
            activeSubTab === 'admin'
              ? 'bg-[#0B3D2E] text-white shadow-md border border-[#C9A227]/60'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
          }`}
        >
          لوحة التحكم الإدارية (Admin View)
        </button>
      </div>

      {activeSubTab === 'dashboard' ? (
        <div className="space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">إجمالي التجار المدعوين</span>
                <div className="w-8 h-8 rounded-xl bg-[#0B3D2E]/10 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-num">
                {stats.totalInvites}
              </div>
              <p className="text-[11px] text-slate-400">إجمالي التجار المسجلين برمزك</p>
            </AppCard>

            <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">الاشتراكات الناجحة</span>
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-blue-700 dark:text-blue-300 font-num">
                {stats.successfulInvites}
              </div>
              <p className="text-[11px] text-slate-400">الاشتراكات السنوية المؤكدة</p>
            </AppCard>

            <AppCard padding="md" className="space-y-2 border-[#C9A227]/60 bg-gradient-to-br from-[#C9A227]/10 to-[#C9A227]/20 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227]">الأرباح المكتسبة</span>
                <div className="w-8 h-8 rounded-xl bg-[#C9A227]/20 text-[#0B3D2E] dark:text-[#C9A227] flex items-center justify-center">
                  <Gift className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-[#0B3D2E] dark:text-white font-num">
                {stats.earnedMonths} <span className="text-xs">شهر مجاني</span>
                <span className="text-xs font-normal text-slate-500 block">({stats.earnedDays} يوم رصيد)</span>
              </div>
              <p className="text-[11px] text-slate-500">الحد الأقصى 12 شهراً سنوياً</p>
            </AppCard>
          </div>

          {/* Referral Code & Share Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <AppCard padding="md" className="space-y-4 border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="space-y-1">
                <div className="text-xs font-extrabold text-slate-500">رمز الإحالة الخاص بك</div>
                <div className="text-3xl font-black font-num text-[#0B3D2E] dark:text-[#C9A227] tracking-wider">
                  {code || 'NABD-XXXX'}
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                شارك هذا الرمز مع زملائك التجار. سيحصل كل تاجر على خصم 10% عند الاشتراك السنوي باستخدام رمزك.
              </p>
              <div className="flex items-center gap-2 pt-2">
                <AppButton fullWidth variant="primary" icon={<Copy className="w-4 h-4" />} onClick={handleCopyCode}>
                  نسخ رمز الإحالة
                </AppButton>
              </div>
            </AppCard>

            <AppCard padding="md" className="space-y-4 border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="space-y-1">
                <div className="text-xs font-extrabold text-slate-500">رابط الدعوة المباشر</div>
                <div className="text-xs font-num text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 p-2.5 rounded-xl truncate" dir="ltr">
                  {inviteLink || 'https://nadb.app/r/XXXX'}
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                انقر أدناه لمشاركة دعوة مباشرة عبر تطبيق واتساب بنقرة واحدة.
              </p>
              <div className="flex items-center gap-2 pt-2">
                <AppButton fullWidth variant="outline" icon={<Share2 className="w-4 h-4" />} onClick={handleShareWhatsApp}>
                  مشاركة عبر واتساب
                </AppButton>
                <AppButton fullWidth variant="ghost" icon={<Copy className="w-4 h-4" />} onClick={handleCopyLink}>
                  نسخ الرابط
                </AppButton>
              </div>
            </AppCard>
          </div>

          {/* Test & Simulation Controls for Reviewers */}
          <AppCard padding="md" className="space-y-3 bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              <Sparkles className="w-4 h-4" />
              <span>أدوات اختبار المحاكاة التجريبية (Simulation Webhooks):</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              يمكنك محاكاة اشتراك تاجر جديد عبر رمزك أو تشغيل نظام فحص الاسترداد وفترة التأهيل (7 أيام) فوراً لتجربة منح الأرباح.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <AppButton size="sm" variant="primary" disabled={simulating} onClick={handleSimulatePayment}>
                محاكاة دفع اشتراك تاجر جديد (Payment Webhook)
              </AppButton>
              <AppButton size="sm" variant="outline" disabled={simulating} onClick={handleRunPayouts}>
                تشغيل فحص وصرف المكافآت (Run Payouts)
              </AppButton>
            </div>
          </AppCard>

          {/* Recent Referrals Table */}
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />
              <span>سجل التجار المدعوين والإحالات</span>
            </h3>

            {referrals.length === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <Users className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  لا توجد إحالات مسجلة حتى الآن
                </div>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  قم بمشاركة رمز الإحالة أو رابط الدعوة مع زملائك التجار وابدأ بجمع شهور الاشتراك المجانية.
                </p>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-4 py-3 text-start">التاجر المدعو</th>
                        <th className="px-4 py-3 text-start">رمز الإحالة المستخدم</th>
                        <th className="px-4 py-3 text-start">تاريخ الانضمام</th>
                        <th className="px-4 py-3 text-start">حالة الإحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {referrals.map((r) => (
                        <tr key={r.referralId} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                            {r.inviteeId}
                          </td>
                          <td className="px-4 py-3 font-num font-semibold text-[#0B3D2E] dark:text-[#C9A227]">
                            {r.codeUsed}
                          </td>
                          <td className="px-4 py-3 font-num text-slate-500">
                            {r.createdAt.slice(0, 10)}
                          </td>
                          <td className="px-4 py-3">
                            {getStatusBadge(r.status)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              لوحة تحكم المشرف (Admin Control Panel) — جميع البيانات:
            </h3>
            <AppButton size="sm" variant="outline" onClick={handleLoadAdmin}>
              تحديث بيانات المشرف
            </AppButton>
          </div>

          {adminData ? (
            <div className="space-y-4 text-xs">
              <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800">
                <div className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                  المستخدمون المسجلون ({adminData.users?.length || 0}):
                </div>
                <pre className="text-[11px] font-num bg-slate-50 dark:bg-slate-950 p-3 rounded-xl overflow-x-auto border border-slate-200 dark:border-slate-800 max-h-48">
                  {JSON.stringify(adminData.users, null, 2)}
                </pre>
              </AppCard>

              <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800">
                <div className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                  رموز الإحالة ({adminData.referralCodes?.length || 0}):
                </div>
                <pre className="text-[11px] font-num bg-slate-50 dark:bg-slate-950 p-3 rounded-xl overflow-x-auto border border-slate-200 dark:border-slate-800 max-h-48">
                  {JSON.stringify(adminData.referralCodes, null, 2)}
                </pre>
              </AppCard>

              <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800">
                <div className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                  الإحالات النشطة والمكتملة ({adminData.referrals?.length || 0}):
                </div>
                <pre className="text-[11px] font-num bg-slate-50 dark:bg-slate-950 p-3 rounded-xl overflow-x-auto border border-slate-200 dark:border-slate-800 max-h-48">
                  {JSON.stringify(adminData.referrals, null, 2)}
                </pre>
              </AppCard>

              <AppCard padding="md" className="space-y-2 border-slate-200 dark:border-slate-800">
                <div className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                  المكافآت الممنوحة ({adminData.rewards?.length || 0}):
                </div>
                <pre className="text-[11px] font-num bg-slate-50 dark:bg-slate-950 p-3 rounded-xl overflow-x-auto border border-slate-200 dark:border-slate-800 max-h-48">
                  {JSON.stringify(adminData.rewards, null, 2)}
                </pre>
              </AppCard>
            </div>
          ) : (
            <div className="text-center py-12 text-xs text-slate-500">
              جارٍ تحميل بيانات المشرف...
            </div>
          )}
        </div>
      )}
    </div>
  );
};
