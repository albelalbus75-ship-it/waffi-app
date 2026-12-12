import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AppButton, AppModal, WaffiLogoMark } from '../../core/designsystem/components';
import {
  AppReleaseInfo,
  InstallUpdateResult,
  downloadAndInstallAppUpdate,
  openExternalDownloadInNewTab,
} from '../../core/update/appUpdateService';

interface AppUpdateModalProps {
  release: AppReleaseInfo | null;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({ release, onClose }) => {
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [installResult, setInstallResult] = useState<InstallUpdateResult | null>(null);

  useEffect(() => {
    setIsDownloading(false);
    setProgress(0);
    setInstallResult(null);
  }, [release?.latestVersion, release?.downloadUrl]);

  const handleUpdateNow = async () => {
    if (!release || isDownloading) return;
    setIsDownloading(true);
    setProgress(5);
    setInstallResult(null);
    try {
      const result = await downloadAndInstallAppUpdate(release.downloadUrl, (pct) => {
        setProgress(pct);
      });
      setInstallResult(result);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <AppModal
      open={Boolean(release)}
      onClose={() => {
        if (!isDownloading) onClose();
      }}
      title={release ? `يتوفر تحديث جديد v${release.latestVersion}` : 'تحديث التطبيق'}
      subtitle={
        release
          ? `الإصدار الحالي v${release.currentVersion} ← الإصدار الجديد v${release.latestVersion}`
          : undefined
      }
      size="md"
    >
      {release && (
        <div className="space-y-4">
          {/* Header Banner */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/70">
            <WaffiLogoMark size={46} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-[#C9A227] text-xs font-extrabold">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>يتوفر تحديث جديد v{release.latestVersion}</span>
              </div>
              <div className="text-[11px] text-emerald-100/90 font-num">
                الإصدار الحالي: v{release.currentVersion}
              </div>
            </div>
          </div>

          {/* Release Notes */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="text-xs font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
              ما الجديد:
            </div>
            <div className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto">
              {release.releaseNotes}
            </div>
          </div>

          {/* Data Safety Notice */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>جميع حساباتك وبياناتك محفوظة ولن تُحذف عند التحديث.</span>
          </div>

          {/* Download Progress Bar */}
          {isDownloading && (
            <div className="p-3.5 rounded-xl bg-[#0B3D2E]/5 dark:bg-[#0B3D2E]/30 border border-[#C9A227]/60 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#0B3D2E] dark:text-white">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C9A227]" />
                  <span>جارٍ تحميل التحديث {progress}%...</span>
                </span>
                <span className="font-num text-[#C9A227]">{progress}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-[#C9A227] to-[#0B3D2E] transition-all duration-200"
                  style={{ width: `${Math.max(5, Math.min(100, progress))}%` }}
                />
              </div>
            </div>
          )}

          {/* Install / Download Result Message */}
          {installResult && !isDownloading && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold space-y-2 ${
                installResult.success
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {installResult.success ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                )}
                <span className="leading-relaxed">{installResult.message}</span>
              </div>

              {installResult.needsUnknownSourcesPermission && (
                <button
                  type="button"
                  onClick={() => openExternalDownloadInNewTab(release.downloadUrl)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227] underline cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح رابط التحميل مباشرة في المتصفح</span>
                </button>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
            <AppButton
              fullWidth
              variant="outline"
              disabled={isDownloading}
              onClick={onClose}
            >
              لاحقاً
            </AppButton>
            <AppButton
              fullWidth
              variant="primary"
              disabled={isDownloading}
              icon={
                isDownloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )
              }
              onClick={handleUpdateNow}
            >
              {isDownloading ? `جارٍ تحميل التحديث ${progress}%...` : 'تحديث الآن'}
            </AppButton>
          </div>
        </div>
      )}
    </AppModal>
  );
};
