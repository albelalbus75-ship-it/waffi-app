import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  KeyRound,
  Lock,
  Upload,
} from 'lucide-react';
import {
  BackupPreview,
  EncryptedBackupEnvelope,
  Language,
  RestoreResult,
} from '../../domain/model/types';
import { formatDateTimeDisplay } from '../../core/formatting/formatters';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

export const BackupRestoreModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { snapshot, useCases, showToast } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  // Export state
  const [encryptBackup, setEncryptBackup] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [exportError, setExportError] = useState('');

  // Restore state
  const [encryptedEnvelope, setEncryptedEnvelope] = useState<EncryptedBackupEnvelope | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [restoreError, setRestoreError] = useState('');
  const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null);

  const resetRestoreState = () => {
    setEncryptedEnvelope(null);
    setDecryptPassword('');
    setPreview(null);
    setRestoreError('');
    setRestoreResult(null);
  };

  const handleExport = async () => {
    setExportError('');
    try {
      const payload = useCases.createBackupPayload(includeAttachments);
      let fileObj: unknown = payload;
      let suffix = 'json';

      if (encryptBackup) {
        if (exportPassword.length < 4) {
          setExportError(
            isAr
              ? 'كلمة مرور التشفير يجب أن تكون 4 أحرف على الأقل (لا تُخزن في قاعدة البيانات).'
              : 'Encryption password must be at least 4 characters (never stored in DB).'
          );
          return;
        }
        fileObj = await useCases.encryptBackupPayload(payload, exportPassword);
        suffix = 'encrypted.json';
      }

      const jsonStr = JSON.stringify(fileObj, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `waffi-backup-${new Date().toISOString().slice(0, 10)}.${suffix}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportPassword('');
      showToast(
        isAr ? 'تم إنشاء وتنزيل النسخة الاحتياطية بنجاح' : 'Backup file exported successfully',
        'success'
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    resetRestoreState();

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const parsed = useCases.parseAndValidateBackup(text);
        if (parsed.isEncrypted && parsed.envelope) {
          setEncryptedEnvelope(parsed.envelope);
        } else if (parsed.preview) {
          setPreview(parsed.preview);
        }
      } catch (err) {
        setRestoreError(
          err instanceof Error
            ? err.message
            : isAr
            ? 'تعذر قراءة ملف النسخة الاحتياطية.'
            : 'Failed to read backup file.'
        );
      }
    };
    reader.onerror = () => {
      setRestoreError(isAr ? 'فشل قراءة الملف من الجهاز.' : 'Unable to read file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDecrypt = async () => {
    if (!encryptedEnvelope) return;
    setRestoreError('');
    try {
      const decryptedPayload = await useCases.decryptBackupEnvelope(
        encryptedEnvelope,
        decryptPassword
      );
      const validated = useCases.validateBackupPayload(decryptedPayload);
      setPreview(validated);
      setEncryptedEnvelope(null);
      setDecryptPassword('');
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Decryption failed');
    }
  };

  const handleConfirmRestore = () => {
    if (!preview) return;
    setRestoreError('');
    try {
      const result = useCases.restoreBackup(preview.payload, restoreMode);
      setRestoreResult(result);
      setPreview(null);
      showToast(
        isAr
          ? `تمت الاستعادة: ${result.accountsRestored} حساب و ${result.transactionsRestored} حركة`
          : `Restored ${result.accountsRestored} accounts & ${result.transactionsRestored} transactions`,
        'success'
      );
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Restore failed');
    }
  };

  return (
    <AppModal
      open={open}
      onClose={() => {
        resetRestoreState();
        onClose();
      }}
      title={isAr ? 'النسخ الاحتياطي والاستعادة' : 'Backup & Restore'}
      subtitle={
        isAr
          ? 'ملف محمول بإصدار واضح يُحفظ على جهازك مع معاينة قبل الاستعادة'
          : 'Portable versioned backup saved locally with preview before writing'
      }
      size="lg"
    >
      <div className="space-y-6">
        {/* SECTION 1: EXPORT BACKUP */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-3.5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'إنشاء نسخة احتياطية جديدة' : 'Create Local Backup'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? `يتضمن ${snapshot.accounts.length} حساب، ${snapshot.ledger_transactions.length} حركة، ${snapshot.cash_accounts.length} خزينة، و${snapshot.payment_promises.length} وعد سداد.`
                  : `Includes ${snapshot.accounts.length} accounts, ${snapshot.ledger_transactions.length} transactions, ${snapshot.cash_accounts.length} cash accounts, and ${snapshot.payment_promises.length} promises.`}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAttachments}
                onChange={(e) => setIncludeAttachments(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-700"
              />
              <span>
                {isAr ? 'تضمين بيانات الصور والملفات المرفقة' : 'Include attachment file contents'}
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={encryptBackup}
                onChange={(e) => {
                  setEncryptBackup(e.target.checked);
                  setExportError('');
                }}
                className="w-4 h-4 rounded accent-blue-700"
              />
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                {isAr
                  ? 'تشفير النسخة بكلمة مرور منفصلة (AES-256 — لا تُحفظ في التطبيق)'
                  : 'Encrypt with a separate password (AES-256 — never stored)'}
              </span>
            </label>

            {encryptBackup && (
              <input
                type="password"
                value={exportPassword}
                onChange={(e) => {
                  setExportPassword(e.target.value);
                  setExportError('');
                }}
                placeholder={isAr ? 'أدخل كلمة مرور التشفير...' : 'Enter encryption password...'}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          {exportError && <p className="text-xs text-red-600 dark:text-red-400">{exportError}</p>}

          <AppButton icon={<FileJson className="w-4 h-4" />} onClick={handleExport}>
            {isAr ? 'تصدير وحفظ ملف النسخة الاحتياطية' : 'Export Backup File'}
          </AppButton>
        </div>

        {/* SECTION 2: RESTORE BACKUP */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'استعادة من ملف نسخة احتياطية' : 'Restore from Backup File'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'يتم التحقق من الإصدار وعرض معاينة لعدد السجلات قبل الكتابة على قاعدة البيانات.'
                  : 'Validates schema version and previews record counts before writing anything.'}
              </p>
            </div>
          </div>

          <label className="flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 cursor-pointer transition-colors">
            <Upload className="w-4 h-4" />
            <span>{isAr ? 'اختيار ملف نسخة احتياطية (.json)' : 'Choose backup file (.json)'}</span>
            <input type="file" accept=".json,application/json" onChange={handleFileSelect} className="hidden" />
          </label>

          {/* Encrypted Backup Password Prompt */}
          {encryptedEnvelope && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <KeyRound className="w-4 h-4" />
                <span>
                  {isAr
                    ? 'هذا الملف مشفر. أدخل كلمة المرور لفك التشفير وعرض المعاينة.'
                    : 'This backup is encrypted. Enter the password to decrypt and preview.'}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={decryptPassword}
                  onChange={(e) => setDecryptPassword(e.target.value)}
                  placeholder={isAr ? 'كلمة مرور النسخة...' : 'Backup password...'}
                  className="flex-1 min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl"
                />
                <AppButton size="sm" onClick={handleDecrypt}>
                  {isAr ? 'فك التشفير' : 'Decrypt'}
                </AppButton>
              </div>
            </div>
          )}

          {/* Restore Validation Error */}
          {restoreError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{restoreError}</span>
            </div>
          )}

          {/* Preview Before Confirming Write */}
          {preview && (
            <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-3.5">
              <div className="flex items-center justify-between text-xs">
                <strong className="text-blue-900 dark:text-blue-200">
                  {isAr ? 'معاينة النسخة الاحتياطية (لم يتم الكتابة بعد)' : 'Backup Preview (Not yet restored)'}
                </strong>
                <span className="font-num text-blue-700 dark:text-blue-300">
                  v{preview.backupVersion} · {formatDateTimeDisplay(preview.createdAt, lang)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                  <div className="text-lg font-bold font-num text-slate-900 dark:text-white">
                    {preview.accountsCount}
                  </div>
                  <div className="text-[11px] text-slate-500">{isAr ? 'الحسابات' : 'Accounts'}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                  <div className="text-lg font-bold font-num text-slate-900 dark:text-white">
                    {preview.transactionsCount}
                  </div>
                  <div className="text-[11px] text-slate-500">{isAr ? 'الحركات' : 'Transactions'}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800">
                  <div className="text-lg font-bold font-num text-slate-900 dark:text-white">
                    {preview.cashAccountsCount}
                  </div>
                  <div className="text-[11px] text-slate-500">{isAr ? 'الخزائن' : 'Cash Accounts'}</div>
                </div>
              </div>

              {/* Conflict Strategy */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`p-2.5 rounded-xl border text-xs font-semibold text-start cursor-pointer ${
                    restoreMode === 'replace'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div>{isAr ? 'استبدال كامل آمن' : 'Full Clean Replace'}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`p-2.5 rounded-xl border text-xs font-semibold text-start cursor-pointer ${
                    restoreMode === 'merge'
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div>{isAr ? 'دمج السجلات الجديدة فقط' : 'Safe Merge (No Overwrite)'}</div>
                </button>
              </div>

              <div className="flex items-center justify-end gap-2">
                <AppButton size="sm" variant="outline" onClick={resetRestoreState}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </AppButton>
                <AppButton size="sm" variant="primary" onClick={handleConfirmRestore}>
                  {isAr ? 'تأكيد الاستعادة الآن' : 'Confirm Restore'}
                </AppButton>
              </div>
            </div>
          )}

          {/* Restore Result Summary */}
          {restoreResult && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>{isAr ? 'تمت عملية الاستعادة بنجاح!' : 'Restore completed successfully!'}</span>
              </div>
              <p className="font-num">
                {isAr
                  ? `الحسابات: ${restoreResult.accountsRestored} · الحركات: ${restoreResult.transactionsRestored} · الخزائن: ${restoreResult.cashAccountsRestored} · الوعود: ${restoreResult.promisesRestored}`
                  : `Accounts: ${restoreResult.accountsRestored} · Transactions: ${restoreResult.transactionsRestored} · Cash: ${restoreResult.cashAccountsRestored} · Promises: ${restoreResult.promisesRestored}`}
              </p>
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
