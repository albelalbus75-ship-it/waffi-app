import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
