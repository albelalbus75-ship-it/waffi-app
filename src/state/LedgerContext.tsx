import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { User } from 'firebase/auth';
import {
  AppDestination,
  AppSettingsEntity,
  DatabaseSnapshot,
  Language,
  PromiseStatus,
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
import {
  AppUser,
  saveActiveSessionUser,
} from '../core/auth/localAuthStore';
import {
  signOutFromFirebase,
  subscribeFirebaseAuthState,
} from '../core/firebase/firebaseClient';
import {
  createEmptySyncRegistry,
  ensureUserWorkspaceProfile,
  hashEntity,
  pullWorkspaceFromFirestore,
  syncDirtyEntitiesToFirestore,
  SyncHashRegistry,
} from '../core/firebase/firestoreSyncService';

export interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'error' | 'info';
}

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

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
  // Auth & Firebase Sync state
  authReady: boolean;
  firebaseUser: User | null;
  activeUser: AppUser | null;
  cloudSyncStatus: CloudSyncStatus;
  lastCloudSyncAt: string | null;
  completeLogin: (user: AppUser) => void;
  logoutUser: () => Promise<void>;
  triggerCloudSyncNow: () => Promise<void>;
  // Navigation state (UDF)
  activeTab: AppDestination;
  setActiveTab: (tab: AppDestination) => void;
  selectedAccountId: string | null;
  openAccountDetails: (accountId: string) => void;
  closeAccountDetails: () => void;
  statementAccountId: string | null;
  openAccountStatement: (accountId: string) => void;
  // Overlay views
  activeOverlay: null | 'settings' | 'backup' | 'reminders' | 'search' | 'about' | 'referral';
  setActiveOverlay: (
    overlay: null | 'settings' | 'backup' | 'reminders' | 'search' | 'about' | 'referral'
  ) => void;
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
  const [statementAccountId, setStatementAccountId] = useState<string | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<
    null | 'settings' | 'backup' | 'reminders' | 'search' | 'about' | 'referral'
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

  // Unified Auth & Firebase Sync State (always starts on Login Screen)
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [activeUser, setActiveUser] = useState<AppUser | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);

  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const s = singletonDb.getSnapshot().app_settings;
    return (
      s.onboardingCompleted &&
      s.appLockEnabled &&
      (Boolean(s.appLockPinHash) || Boolean(s.biometricEnabled))
    );
  });

  const syncRegistryRef = useRef<SyncHashRegistry>(createEmptySyncRegistry());
  const hydratedUidRef = useRef<string | null>(null);
  const isSyncingFirestoreRef = useRef<boolean>(false);
  const isAutoBackingUpRef = useRef<boolean>(false);
  const initialMountRef = useRef<boolean>(true);

  // Subscribe to local database changes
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

  // Subscribe to Firebase Authentication State (keeps Login Screen as entry point)
  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuthState((user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        hydratedUidRef.current = null;
        syncRegistryRef.current = createEmptySyncRegistry();
        setCloudSyncStatus('idle');
      }
    });
    return unsubscribe;
  }, []);

  // Initial Firestore workspace hydration & merge after user logs in
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeUser) return;
    if (hydratedUidRef.current === firebaseUser.uid) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCloudSyncStatus('offline');
      return;
    }

    let cancelled = false;
    const hydrateFromFirestore = async () => {
      try {
        setCloudSyncStatus('syncing');
        isSyncingFirestoreRef.current = true;
        const currentSnap = singletonDb.getSnapshot();
        await ensureUserWorkspaceProfile(firebaseUser, currentSnap.app_settings);

        const remote = await pullWorkspaceFromFirestore(firebaseUser.uid);
        if (cancelled) return;

        const nextRegistry = createEmptySyncRegistry();

        // Merge remote cloud records with local database cleanly (preserving local additions)
        singletonDb.runInTransaction((draft) => {
          const mergeById = <T extends { id: string }>(localArr: T[], remoteArr: T[]) => {
            const map = new Map<string, T>();
            for (const r of remoteArr) map.set(r.id, r);
            for (const l of localArr) {
              if (!map.has(l.id)) {
                map.set(l.id, l);
              }
            }
            return Array.from(map.values());
          };

          draft.accounts = mergeById(draft.accounts, remote.accounts);
          draft.ledger_transactions = mergeById(draft.ledger_transactions, remote.transactions);
          draft.cash_accounts = mergeById(draft.cash_accounts, remote.cashAccounts);
          draft.payment_promises = mergeById(draft.payment_promises, remote.promises);
          draft.reminders = mergeById(draft.reminders, remote.reminders);

          if (remote.profile) {
            if (!draft.app_settings.businessName && remote.profile.businessName) {
              draft.app_settings.businessName = remote.profile.businessName;
            }
            draft.app_settings.onboardingCompleted = true;
          }
        });

        // Register all remote items in the sync hash registry so we don't re-write unchanged docs
        for (const a of remote.accounts) nextRegistry.accounts.set(a.id, hashEntity(a));
        for (const tx of remote.transactions) nextRegistry.transactions.set(tx.id, hashEntity(tx));
        for (const c of remote.cashAccounts) nextRegistry.cashAccounts.set(c.id, hashEntity(c));
        for (const p of remote.promises) {
          nextRegistry.promises.set(p.id, hashEntity(p));
          if (p.status === PromiseStatus.PAID || p.status === PromiseStatus.CANCELLED) {
            nextRegistry.remotePromiseTerminalIds.add(p.id);
          }
        }
        for (const r of remote.reminders) nextRegistry.reminders.set(r.id, hashEntity(r));

        const mergedSnap = singletonDb.getSnapshot();
        nextRegistry.profileHash = JSON.stringify({
          businessName: mergedSnap.app_settings.businessName,
          defaultCurrency: mergedSnap.app_settings.defaultCurrency,
          language: mergedSnap.app_settings.language,
          theme: mergedSnap.app_settings.theme,
        });

        syncRegistryRef.current = nextRegistry;
        hydratedUidRef.current = firebaseUser.uid;

        // Push any local-only records that were created offline up to Firestore
        await syncDirtyEntitiesToFirestore(firebaseUser, mergedSnap, syncRegistryRef.current);

        if (!cancelled) {
          setCloudSyncStatus('synced');
          setLastCloudSyncAt(new Date().toISOString());
        }
      } catch (err) {
        console.error('Firestore hydration error:', err);
        if (!cancelled) {
          setCloudSyncStatus(
            typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'
          );
        }
      } finally {
        isSyncingFirestoreRef.current = false;
      }
    };

    void hydrateFromFirestore();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, activeUser]);

  // Debounced delta sync to Firestore whenever local snapshot changes while authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeUser) return;
    if (hydratedUidRef.current !== firebaseUser.uid) return;

    const timer = window.setTimeout(async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCloudSyncStatus('offline');
        return;
      }
      if (isSyncingFirestoreRef.current) return;

      try {
        isSyncingFirestoreRef.current = true;
        setCloudSyncStatus('syncing');
        const writes = await syncDirtyEntitiesToFirestore(
          firebaseUser,
          singletonDb.getSnapshot(),
          syncRegistryRef.current
        );
        setCloudSyncStatus('synced');
        if (writes > 0) {
          setLastCloudSyncAt(new Date().toISOString());
        }
      } catch (err) {
        console.error('Firestore delta sync error:', err);
        setCloudSyncStatus('error');
      } finally {
        isSyncingFirestoreRef.current = false;
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    firebaseUser,
    snapshot.accounts,
    snapshot.ledger_transactions,
    snapshot.cash_accounts,
    snapshot.payment_promises,
    snapshot.reminders,
    snapshot.app_settings.businessName,
    snapshot.app_settings.defaultCurrency,
    snapshot.app_settings.language,
    snapshot.app_settings.theme,
  ]);

  const triggerCloudSyncNow = useCallback(async () => {
    if (!firebaseUser) {
      showToast('قم بتسجيل الدخول بحساب جوجل لتفعيل المزامنة السحابية مع Firebase.', 'info');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCloudSyncStatus('offline');
      showToast('لا يوجد اتصال بالإنترنت حالياً.', 'error');
      return;
    }
    if (isSyncingFirestoreRef.current) return;

    try {
      isSyncingFirestoreRef.current = true;
      setCloudSyncStatus('syncing');
      await syncDirtyEntitiesToFirestore(
        firebaseUser,
        singletonDb.getSnapshot(),
        syncRegistryRef.current
      );
      setCloudSyncStatus('synced');
      setLastCloudSyncAt(new Date().toISOString());
      showToast('تمت مزامنة البيانات مع Firebase بنجاح', 'success');
    } catch {
      setCloudSyncStatus('error');
      showToast('تعذر إتمام المزامنة مع Firebase حالياً.', 'error');
    } finally {
      isSyncingFirestoreRef.current = false;
    }
  }, [firebaseUser, showToast]);

  const completeLogin = useCallback(
    (user: AppUser) => {
      saveActiveSessionUser(user);
      setActiveUser(user);
      setIsLocked(false);
      const currentSettings = singletonDb.getSnapshot().app_settings;
      if (!currentSettings.onboardingCompleted) {
        services.settingsRepo.updateSettings({
          onboardingCompleted: true,
          businessName: currentSettings.businessName || user.name,
        });
      }
      showToast(`مرحباً بك في وَفّي، ${user.name}`, 'success');
    },
    [services.settingsRepo, showToast]
  );

  const logoutUser = useCallback(async () => {
    try {
      if (firebaseUser) {
        await signOutFromFirebase();
      }
    } catch {
      // ignore sign-out errors
    }
    saveActiveSessionUser(null);
    setActiveUser(null);
    setActiveOverlay(null);
    setSelectedAccountId(null);
    setActiveTabState('home');
    setIsLocked(false);
    hydratedUidRef.current = null;
    syncRegistryRef.current = createEmptySyncRegistry();
    setCloudSyncStatus('idle');
    showToast('تم تسجيل الخروج بنجاح', 'info');
  }, [firebaseUser, showToast]);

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

  const openAccountStatement = useCallback((accountId: string) => {
    setStatementAccountId(accountId);
    setSelectedAccountId(null);
    setActiveOverlay(null);
    setActiveTabState('account_statement');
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
      authReady,
      firebaseUser,
      activeUser,
      cloudSyncStatus,
      lastCloudSyncAt,
      completeLogin,
      logoutUser,
      triggerCloudSyncNow,
      activeTab,
      setActiveTab,
      selectedAccountId,
      openAccountDetails,
      closeAccountDetails,
      statementAccountId,
      openAccountStatement,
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
      authReady,
      firebaseUser,
      activeUser,
      cloudSyncStatus,
      lastCloudSyncAt,
      completeLogin,
      logoutUser,
      triggerCloudSyncNow,
      activeTab,
      setActiveTab,
      selectedAccountId,
      openAccountDetails,
      closeAccountDetails,
      statementAccountId,
      openAccountStatement,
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
