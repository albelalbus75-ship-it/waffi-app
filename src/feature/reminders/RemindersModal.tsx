import React, { useMemo, useState } from 'react';
import { Bell, CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import { Language } from '../../domain/model/types';
import { formatDateTimeDisplay, toLocalDateTimeInput } from '../../core/formatting/formatters';
import { generateId } from '../../data/local/database';
import { AppButton, AppModal } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

export const RemindersModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { snapshot, collectionRepo, showToast, openAccountDetails } = useLedger();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [title, setTitle] = useState('');
  const [accountId, setAccountId] = useState('');
  const [dueAt, setDueAt] = useState(() => toLocalDateTimeInput());
  const [error, setError] = useState('');

  const accountMap = useMemo(
    () => new Map(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const sortedReminders = useMemo(() => {
    return [...snapshot.reminders].sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      return a.dueAt.localeCompare(b.dueAt);
    });
  }, [snapshot.reminders]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = title.trim();
    if (!trimmed) {
      setError(isAr ? 'يرجى إدخال عنوان التذكير.' : 'Please enter a reminder title.');
      return;
    }
    const dt = new Date(dueAt);
    if (!dueAt || Number.isNaN(dt.getTime())) {
      setError(isAr ? 'يرجى اختيار وقت صالح.' : 'Please select a valid date and time.');
      return;
    }

    collectionRepo.upsertReminder({
      id: generateId('rem'),
      title: trimmed,
      accountId: accountId || undefined,
      dueAt: dt.toISOString(),
      completed: false,
      createdAt: new Date().toISOString(),
    });
    setTitle('');
    setAccountId('');
    setDueAt(toLocalDateTimeInput());
    showToast(isAr ? 'تمت إضافة التذكير بنجاح' : 'Reminder added', 'success');
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? 'التذكيرات والتنبيهات' : 'Reminders & Alerts'}
      subtitle={
        isAr
          ? 'نظّم مواعيد متابعة العملاء والموردين والمراجعة الدورية'
          : 'Track follow-up calls and periodic account reviews'
      }
      size="lg"
    >
      <div className="space-y-5">
        <form
          onSubmit={handleAdd}
          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'عنوان التذكير' : 'Reminder Title'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError('');
              }}
              placeholder={isAr ? 'مثال: الاتصال لتأكيد دفعة نهاية الشهر' : 'e.g. Call to confirm monthly payment'}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? 'الحساب المرتبط (اختياري)' : 'Linked Account (Optional)'}
              </label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">{isAr ? 'بدون حساب محدد' : 'No specific account'}</option>
                {snapshot.accounts
                  .filter((a) => !a.archived)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? 'موعد التذكير' : 'Due Date & Time'}
              </label>
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-num bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end">
            <AppButton type="submit" size="sm" icon={<Plus className="w-4 h-4" />}>
              {isAr ? 'إضافة تذكير' : 'Add Reminder'}
            </AppButton>
          </div>
        </form>

        {/* Reminders List */}
        {sortedReminders.length === 0 ? (
          <div className="text-center py-8 text-sm text-slate-500 dark:text-slate-400">
            <Bell className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
            {isAr ? 'لا توجد تذكيرات مسجلة حالياً.' : 'No reminders yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
            {sortedReminders.map((rem) => {
              const linkedAcc = rem.accountId ? accountMap.get(rem.accountId) : undefined;
              return (
                <div
                  key={rem.id}
                  className="flex items-start justify-between gap-3 px-3.5 py-3 bg-white dark:bg-slate-900"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => collectionRepo.toggleReminderCompleted(rem.id)}
                      className="mt-0.5 text-blue-700 dark:text-blue-400 cursor-pointer shrink-0"
                      aria-label={rem.completed ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {rem.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="w-5 h-5" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          rem.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {rem.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-num">{formatDateTimeDisplay(rem.dueAt, lang)}</span>
                        {linkedAcc && (
                          <>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() => {
                                openAccountDetails(linkedAcc.id);
                                onClose();
                              }}
                              className="text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              {linkedAcc.name}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => collectionRepo.deleteReminder(rem.id)}
                    aria-label="Delete reminder"
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppModal>
  );
};
