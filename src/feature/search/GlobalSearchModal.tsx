import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, User } from 'lucide-react';
import { Language, TransactionDirection, TransactionType } from '../../domain/model/types';
import { formatDateDisplay, normalizeArabicDigits } from '../../core/formatting/formatters';
import { calculateAccountBalanceMinor, getActiveTransactions } from '../../domain/calculator/ledgerCalculator';
import { getStrings } from '../../core/i18n/strings';
import { AmountText, AppModal, SearchBar } from '../../core/designsystem/components';
import { useLedger } from '../../state/LedgerContext';

export const GlobalSearchModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { snapshot, openAccountDetails, setActiveTab } = useLedger();
  const [query, setQuery] = useState('');
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;
  const s = getStrings(lang);

  const normalizedQuery = normalizeArabicDigits(query).trim().toLowerCase();

  const matchedAccounts = useMemo(() => {
    if (!normalizedQuery) return snapshot.accounts.slice(0, 5);
    return snapshot.accounts.filter((a) => {
      const nameMatch = a.name.toLowerCase().includes(normalizedQuery);
      const phoneMatch = a.phone ? normalizeArabicDigits(a.phone).includes(normalizedQuery) : false;
      const noteMatch = a.notes ? a.notes.toLowerCase().includes(normalizedQuery) : false;
      return nameMatch || phoneMatch || noteMatch;
    });
  }, [snapshot.accounts, normalizedQuery]);

  const accountMap = useMemo(
    () => new Map(snapshot.accounts.map((a) => [a.id, a])),
    [snapshot.accounts]
  );

  const matchedTransactions = useMemo(() => {
    const active = getActiveTransactions(snapshot.ledger_transactions).sort((a, b) =>
      b.occurredAt.localeCompare(a.occurredAt)
    );
    if (!normalizedQuery) return active.slice(0, 5);
    return active
      .filter((tx) => {
        const accName = tx.accountId ? accountMap.get(tx.accountId)?.name ?? '' : '';
        const note = tx.note ?? '';
        const seq = String(tx.sequenceNumber);
        return (
          accName.toLowerCase().includes(normalizedQuery) ||
          note.toLowerCase().includes(normalizedQuery) ||
          seq.includes(normalizedQuery)
        );
      })
      .slice(0, 10);
  }, [snapshot.ledger_transactions, accountMap, normalizedQuery]);

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? 'البحث السريع' : 'Quick Search'}
      subtitle={
        isAr ? 'ابحث في الحسابات أو أرقام الهواتف أو ملاحظات الحركات' : 'Search accounts, phones, or transaction notes'
      }
      size="lg"
    >
      <div className="space-y-5">
        <SearchBar
          autoFocus
          value={query}
          onChange={setQuery}
          placeholder={isAr ? 'اكتب الاسم، رقم الهاتف، رقم الحركة، أو الملاحظة...' : 'Type name, phone, #number, or note...'}
        />

        {/* Matched Accounts */}
        <div>
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            {isAr ? `الحسابات (${matchedAccounts.length})` : `Accounts (${matchedAccounts.length})`}
          </h3>
          {matchedAccounts.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">
              {isAr ? 'لا توجد حسابات مطابقة.' : 'No matching accounts.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
              {matchedAccounts.map((acc) => {
                const bal = calculateAccountBalanceMinor(
                  acc.id,
                  acc.currency,
                  snapshot.ledger_transactions
                );
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      openAccountDetails(acc.id);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-start cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <User className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span>{s.accountTypes[acc.type]}</span>
                          {acc.phone && (
                            <>
                              <span>·</span>
                              <span dir="ltr" className="font-num">
                                {acc.phone}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <AmountText
                      amountMinor={bal}
                      currency={acc.currency}
                      language={lang}
                      size="sm"
                      showDirectionLabel
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Matched Transactions */}
        <div>
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            {isAr ? `الحركات (${matchedTransactions.length})` : `Transactions (${matchedTransactions.length})`}
          </h3>
          {matchedTransactions.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">
              {isAr ? 'لا توجد حركات مطابقة.' : 'No matching transactions.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
              {matchedTransactions.map((tx) => {
                const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
                const isInflow =
                  tx.type === TransactionType.INCOME ||
                  (tx.type === TransactionType.PAYMENT && tx.direction === TransactionDirection.IN);
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => {
                      if (acc) {
                        openAccountDetails(acc.id);
                      } else {
                        setActiveTab('transactions');
                      }
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-start cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isInflow
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {isInflow ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc ? acc.name : s.transactionTypes[tx.type]}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          #{tx.sequenceNumber} · {s.transactionTypes[tx.type]} ·{' '}
                          {formatDateDisplay(tx.occurredAt, lang)}
                          {tx.note ? ` · ${tx.note}` : ''}
                        </div>
                      </div>
                    </div>
                    <AmountText
                      amountMinor={tx.amountMinor}
                      currency={tx.currency}
                      language={lang}
                      tone={isInflow ? 'forMe' : 'neutral'}
                      size="sm"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
