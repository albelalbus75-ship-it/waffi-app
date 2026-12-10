import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppDestination,
  AppSettingsEntity,
  DatabaseSnapshot,
  Language,
  ThemeMode,
} from '../domain/model/types';
import { LocalLedgerDatabase } from '../data/local/database';
import {
  AccountRepository,
  CollectionRepository,
  DebtReceiptRepository,
  FinanceRepository,
  LedgerRepository,
  SettingsRepository,
} from '../data/repository/repositories';
import { LedgerUseCases } from '../domain/usecase/useCases';
import {
  getAccessToken,
  getAccountEncryptionSecret,
  getCurrentGoogleProfile,
  loadAccountBackupMeta,
  saveAccountBackupMeta,
  uploadEncryptedBackupToDrive,
} from '../core/backup/googleDriveBackupService';

export interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'error' | 'info';
}

export interface LedgerContextValue {
  snapshot: DatabaseSnapshot;
  db: LocalLedgerDatabase;
  accountRepo: AccountRepository;
  ledgerRepo: LedgerRepository;
  collectionRepo: CollectionRepository;
  financeRepo: FinanceRepository;
  debtReceiptRepo: DebtReceiptRepository;
  settingsRepo: SettingsRepository;
  useCases: LedgerUseCases;
  // Navigation state (UDF)
  activeTab: AppDestination;
  setActiveTab: (tab: AppDestination) => void;
  selectedAccountId: string | null;
  openAccountDetails: (accountId: string) => void;
  closeAccountDetails: () => void;
  // Overlay views
  activeOverlay: null | 'settings' | 'backup' | 'reminders' | 'search' | 'about';
  setActiveOverlay: (overlay: null | 'settings' | 'backup' | 'reminders' | 'search' | 'about') => void;
  // Quick modals
  openAccountModal: (accountId?: string) => void;
  accountModalState: { open: boolean; editAccountId?: string };
  closeAccountModal: () => void;
  openTransactionModal: (preset?: TransactionModalPreset) => void;
  transactionModalState: { open: boolean; preset?: TransactionModalPreset };
  closeTransactionModal: () => void;
  // One-shot Toast event stream
  toasts: ToastMessage[];
  showToast: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
  // App lock session state
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
}

export interface TransactionModalPreset {
  editTransactionId?: string;
  accountId?: string;
  type?: import('../domain/model/types').TransactionType;
  direction?: import('../domain/model/types').TransactionDirection;
  amountMinor?: number;
  settlePromiseId?: string;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

const singletonDb = new LocalLedgerDatabase();

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [snapshot, setSnapshot] = useState<DatabaseSnapshot>(() => singletonDb.getSnapshot());
  const [activeTab, setActiveTabState] = useState<AppDestination>('home');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<
    null | 'settings' | 'backup' | 'reminders' | 'search' | 'about'
  >(null);
  const [accountModalState, setAccountModalState] = useState<{
    open: boolean;
    editAccountId?: string;
  }>({ open: false });
  const [transactionModalState, setTransactionModalState] = useState<{
    open: boolean;
    preset?: TransactionModalPreset;
  }>({ open: false });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const s = singletonDb.getSnapshot().app_settings;
    return (
      s.onboardingCompleted &&
      s.appLockEnabled &&
      (Boolean(s.appLockPinHash) || Boolean(s.biometricEnabled))
    );
  });

  // Subscribe to local database changes (Room Flow equivalent)
  useEffect(() => {
    return singletonDb.subscribe((nextSnap) => {
      setSnapshot(nextSnap);
    });
  }, []);

  // Synchronize HTML direction (RTL/LTR), language, and Dark/Light theme
  useEffect(() => {
    const settings: AppSettingsEntity = snapshot.app_settings;
    const html = document.documentElement;
    html.lang = settings.language;
    html.dir = settings.language === Language.AR ? 'rtl' : 'ltr';
    if (settings.theme === ThemeMode.DARK) {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
  }, [snapshot.app_settings.language, snapshot.app_settings.theme]);

  const services = useMemo(() => {
    return {
      accountRepo: new AccountRepository(singletonDb),
      ledgerRepo: new LedgerRepository(singletonDb),
      collectionRepo: new CollectionRepository(singletonDb),
      financeRepo: new FinanceRepository(singletonDb),
      debtReceiptRepo: new DebtReceiptRepository(singletonDb),
      settingsRepo: new SettingsRepository(singletonDb),
      useCases: new LedgerUseCases(singletonDb),
    };
  }, []);

  const isAutoBackingUpRef = useRef(false);
  const initialMountRef = useRef(true);

  // Silent background automatic backup to Google Drive when online and user consented
  useEffect(() => {
    if (initialMountRef.current) {
      initialMountRef.current = false;
      return;
    }

    const runSilentAutoBackupIfNeeded = async (triggerType: 'CHANGE' | 'SCHEDULE') => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (isAutoBackingUpRef.current) return;

      const profile = getCurrentGoogleProfile();
      const token = getAccessToken();
      if (!profile || !token) return;

      const meta = loadAccountBackupMeta(profile.uid);
      if (!meta.userConsentedAutoBackup || meta.autoBackupFrequency === 'OFF') return;

      const nowMs = Date.now();
      const lastMs = meta.lastBackupAt ? new Date(meta.lastBackupAt).getTime() : 0;
      const elapsedMs = lastMs > 0 ? nowMs - lastMs : Number.POSITIVE_INFINITY;

      let shouldBackup = false;
      if (meta.autoBackupFrequency === 'ON_CHANGE' && triggerType === 'CHANGE') {
        // Avoid spamming more than once every 15 seconds on rapid edits
        shouldBackup = elapsedMs > 15_000;
      } else if (meta.autoBackupFrequency === 'DAILY') {
        shouldBackup = elapsedMs >= 24 * 60 * 60 * 1000;
      } else if (meta.autoBackupFrequency === 'WEEKLY') {
        shouldBackup = elapsedMs >= 7 * 24 * 60 * 60 * 1000;
      }

      if (!shouldBackup) return;

      try {
        isAutoBackingUpRef.current = true;
        const payload = services.useCases.createBackupPayload(true);
        const secret = getAccountEncryptionSecret(profile.uid);
        const encryptedEnvelope = await services.useCases.encryptBackupPayload(payload, secret);
        const encryptedJsonString = JSON.stringify(encryptedEnvelope);
        const dateStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const fileName = `waffi-auto-backup-${dateStamp}.db.json`;

        const uploaded = await uploadEncryptedBackupToDrive({
          encryptedJsonString,
          fileName,
        });

        saveAccountBackupMeta(profile.uid, {
          lastBackupAt: uploaded.createdTime,
          lastBackupSizeBytes: uploaded.sizeBytes,
          lastBackupStatus: 'SUCCESS',
          lastBackupError: undefined,
          lastBackupFileName: fileName,
        });
      } catch {
        // Silent in background so as not to disturb the user
      } finally {
        isAutoBackingUpRef.current = false;
      }
    };

    const timer = window.setTimeout(() => {
      void runSilentAutoBackupIfNeeded('CHANGE');
    }, 3500);

    return () => window.clearTimeout(timer);
  }, [
    snapshot.accounts,
    snapshot.ledger_transactions,
    snapshot.debt_receipts,
    snapshot.cash_accounts,
    snapshot.payment_promises,
    snapshot.app_settings,
    services.useCases,
  ]);

  const showToast = useCallback((text: string, type: ToastMessage['type'] = 'success') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setActiveTab = useCallback((tab: AppDestination) => {
    setActiveTabState(tab);
    setSelectedAccountId(null);
    setActiveOverlay(null);
  }, []);

  const openAccountDetails = useCallback((accountId: string) => {
    setActiveTabState('accounts');
    setSelectedAccountId(accountId);
    setActiveOverlay(null);
  }, []);

  const closeAccountDetails = useCallback(() => {
    setSelectedAccountId(null);
  }, []);

  const openAccountModal = useCallback((editAccountId?: string) => {
    setAccountModalState({ open: true, editAccountId });
  }, []);

  const closeAccountModal = useCallback(() => {
    setAccountModalState({ open: false });
  }, []);

  const openTransactionModal = useCallback((preset?: TransactionModalPreset) => {
    setTransactionModalState({ open: true, preset });
  }, []);

  const closeTransactionModal = useCallback(() => {
    setTransactionModalState({ open: false });
  }, []);

  const unlockApp = useCallback(() => {
    setIsLocked(false);
  }, []);

  const lockApp = useCallback(() => {
    setActiveOverlay(null);
    setIsLocked(true);
  }, []);

  const value = useMemo<LedgerContextValue>(
    () => ({
      snapshot,
      db: singletonDb,
      ...services,
      activeTab,
      setActiveTab,
      selectedAccountId,
      openAccountDetails,
      closeAccountDetails,
      activeOverlay,
      setActiveOverlay,
      openAccountModal,
      accountModalState,
      closeAccountModal,
      openTransactionModal,
      transactionModalState,
      closeTransactionModal,
      toasts,
      showToast,
      dismissToast,
      isLocked,
      unlockApp,
      lockApp,
    }),
    [
      snapshot,
      services,
      activeTab,
      setActiveTab,
      selectedAccountId,
      openAccountDetails,
      closeAccountDetails,
      activeOverlay,
      openAccountModal,
      accountModalState,
      closeAccountModal,
      openTransactionModal,
      transactionModalState,
      closeTransactionModal,
      toasts,
      showToast,
      dismissToast,
      isLocked,
      unlockApp,
      lockApp,
    ]
  );

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
};

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider');
  return ctx;
}
