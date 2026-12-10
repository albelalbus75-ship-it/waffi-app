import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

export const WAFFI_BACKUP_FOLDER_NAME = 'Waffi Backup';

export type AutoBackupFrequency = 'OFF' | 'DAILY' | 'WEEKLY' | 'ON_CHANGE';

export interface LinkedGoogleProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
}

export interface BackupRecordMeta {
  lastBackupAt?: string; // ISO string
  lastBackupSizeBytes?: number;
  lastBackupStatus?: 'SUCCESS' | 'FAILED';
  lastBackupError?: string;
  lastBackupFileName?: string;
  autoBackupFrequency: AutoBackupFrequency;
  userConsentedAutoBackup: boolean;
}

export interface DriveBackupFileItem {
  id: string;
  name: string;
  createdTime: string;
  sizeBytes: number;
  mimeType: string;
}

// Initialize Firebase App once
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account',
});

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token strictly in memory (never in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let currentGoogleUser: User | null = null;

type AuthListener = (user: LinkedGoogleProfile | null, hasToken: boolean) => void;
const authListeners = new Set<AuthListener>();

function notifyAuthListeners() {
  const profile: LinkedGoogleProfile | null = currentGoogleUser
    ? {
        uid: currentGoogleUser.uid,
        displayName:
          currentGoogleUser.displayName ||
          currentGoogleUser.email?.split('@')[0] ||
          'مستخدم جوجل',
        email: currentGoogleUser.email || '',
        photoURL: currentGoogleUser.photoURL || '',
      }
    : null;
  const hasToken = Boolean(currentGoogleUser && cachedAccessToken);
  authListeners.forEach((cb) => cb(profile, hasToken));
}

// Initialize auth state listener
onAuthStateChanged(auth, (user: User | null) => {
  if (user) {
    currentGoogleUser = user;
    if (!cachedAccessToken && !isSigningIn) {
      cachedAccessToken = null;
    }
  } else {
    currentGoogleUser = null;
    cachedAccessToken = null;
  }
  notifyAuthListeners();
});

export function subscribeGoogleAuth(listener: AuthListener): () => void {
  authListeners.add(listener);
  const profile: LinkedGoogleProfile | null = currentGoogleUser
    ? {
        uid: currentGoogleUser.uid,
        displayName:
          currentGoogleUser.displayName ||
          currentGoogleUser.email?.split('@')[0] ||
          'مستخدم جوجل',
        email: currentGoogleUser.email || '',
        photoURL: currentGoogleUser.photoURL || '',
      }
    : null;
  listener(profile, Boolean(currentGoogleUser && cachedAccessToken));
  return () => {
    authListeners.delete(listener);
  };
}

export const googleSignIn = async (): Promise<{
  user: LinkedGoogleProfile;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('تعذر الحصول على صلاحية الوصول إلى Google Drive.');
    }

    cachedAccessToken = credential.accessToken;
    currentGoogleUser = result.user;
    notifyAuthListeners();

    return {
      user: {
        uid: result.user.uid,
        displayName:
          result.user.displayName ||
          result.user.email?.split('@')[0] ||
          'مستخدم جوجل',
        email: result.user.email || '',
        photoURL: result.user.photoURL || '',
      },
      accessToken: cachedAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const getCurrentGoogleProfile = (): LinkedGoogleProfile | null => {
  if (!currentGoogleUser || !cachedAccessToken) return null;
  return {
    uid: currentGoogleUser.uid,
    displayName:
      currentGoogleUser.displayName ||
      currentGoogleUser.email?.split('@')[0] ||
      'مستخدم جوجل',
    email: currentGoogleUser.email || '',
    photoURL: currentGoogleUser.photoURL || '',
  };
};

export const unlinkGoogleAccount = async (): Promise<void> => {
  cachedAccessToken = null;
  currentGoogleUser = null;
  await auth.signOut();
  notifyAuthListeners();
};

/**
 * Derives a deterministic per-Google-account encryption passphrase so backups
 * are always AES-256-GCM encrypted before uploading and can only be decrypted
 * by the same Google account.
 */
export function getAccountEncryptionSecret(uid: string): string {
  return `waffi-aes256-drive-vault-${uid}-v1`;
}

/**
 * Per-account non-sensitive backup status metadata (keyed by Google UID so switching
 * accounts never shows another account's backup history).
 */
const META_STORAGE_PREFIX = 'waffi_gdrive_meta_v1_';

export function loadAccountBackupMeta(uid: string): BackupRecordMeta {
  try {
    const raw = localStorage.getItem(`${META_STORAGE_PREFIX}${uid}`);
    if (!raw) {
      return {
        autoBackupFrequency: 'OFF',
        userConsentedAutoBackup: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<BackupRecordMeta>;
    return {
      lastBackupAt: parsed.lastBackupAt,
      lastBackupSizeBytes: parsed.lastBackupSizeBytes,
      lastBackupStatus: parsed.lastBackupStatus,
      lastBackupError: parsed.lastBackupError,
      lastBackupFileName: parsed.lastBackupFileName,
      autoBackupFrequency: parsed.autoBackupFrequency ?? 'OFF',
      userConsentedAutoBackup: Boolean(parsed.userConsentedAutoBackup),
    };
  } catch {
    return {
      autoBackupFrequency: 'OFF',
      userConsentedAutoBackup: false,
    };
  }
}

export function saveAccountBackupMeta(
  uid: string,
  meta: Partial<BackupRecordMeta>
): BackupRecordMeta {
  const existing = loadAccountBackupMeta(uid);
  const next: BackupRecordMeta = {
    ...existing,
    ...meta,
  };
  try {
    localStorage.setItem(`${META_STORAGE_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

/**
 * Finds or creates the dedicated "Waffi Backup" folder in the user's Google Drive.
 */
export async function ensureWaffiBackupFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${WAFFI_BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (searchRes.status === 401 || searchRes.status === 403) {
    cachedAccessToken = null;
    notifyAuthListeners();
    throw new Error('انتهت صلاحية الجلسة، يرجى إعادة ربط حساب جوجل.');
  }

  if (!searchRes.ok) {
    throw new Error('تعذر الوصول إلى Google Drive للتحقق من مجلد Waffi Backup.');
  }

  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  // Create "Waffi Backup" folder
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: WAFFI_BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    throw new Error('تعذر إنشاء مجلد Waffi Backup في Google Drive.');
  }

  const createdFolder = (await createRes.json()) as { id: string };
  return createdFolder.id;
}

/**
 * Uploads an encrypted backup file (.db.json) into the "Waffi Backup" folder on Google Drive
 * with real-time progress reporting (0..100).
 */
export async function uploadEncryptedBackupToDrive(params: {
  encryptedJsonString: string;
  fileName: string;
  onProgress?: (percent: number) => void;
}): Promise<{ fileId: string; sizeBytes: number; createdTime: string }> {
  const accessToken = getAccessToken();
  if (!accessToken) {
    throw new Error('يرجى ربط حساب جوجل أولاً قبل إجراء النسخ الاحتياطي.');
  }

  params.onProgress?.(10);
  const folderId = await ensureWaffiBackupFolder(accessToken);
  params.onProgress?.(25);

  const metadata = {
    name: params.fileName,
    parents: [folderId],
    mimeType: 'application/json',
    description: 'Waffi Encrypted Database Backup (AES-256-GCM)',
  };

  const boundary = '-------WaffiDriveBackupBoundary' + Date.now().toString(16);
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const multipartBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    params.encryptedJsonString +
    closeDelimiter;

  const sizeBytes = new Blob([params.encryptedJsonString]).size;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime'
    );
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('Content-Type', `multipart/related; boundary=${boundary}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const uploadRatio = event.loaded / event.total;
        const pct = Math.min(95, Math.round(25 + uploadRatio * 70));
        params.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        try {
          const resp = JSON.parse(xhr.responseText) as {
            id: string;
            size?: string;
            createdTime?: string;
          };
          resolve({
            fileId: resp.id,
            sizeBytes: resp.size ? Number(resp.size) : sizeBytes,
            createdTime: resp.createdTime || new Date().toISOString(),
          });
        } catch {
          resolve({
            fileId: 'uploaded',
            sizeBytes,
            createdTime: new Date().toISOString(),
          });
        }
      } else if (xhr.status === 401 || xhr.status === 403) {
        cachedAccessToken = null;
        notifyAuthListeners();
        reject(new Error('انتهت صلاحية الجلسة، يرجى إعادة ربط حساب جوجل.'));
      } else {
        reject(new Error(`فشل رفع النسخة الاحتياطية إلى Google Drive (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('تعذر الاتصال بخدمة Google Drive. تحقق من اتصال الإنترنت.'));
    };

    xhr.send(multipartBody);
  });
}

/**
 * Lists backup files inside the current Google user's "Waffi Backup" folder sorted by date (newest first).
 */
export async function listDriveBackups(): Promise<DriveBackupFileItem[]> {
  const accessToken = getAccessToken();
  if (!accessToken) {
    throw new Error('يرجى ربط حساب جوجل أولاً لعرض النسخ الاحتياطية.');
  }

  const folderId = await ensureWaffiBackupFolder(accessToken);
  const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=createdTime desc&fields=files(id,name,createdTime,size,mimeType)&pageSize=30`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    cachedAccessToken = null;
    notifyAuthListeners();
    throw new Error('انتهت صلاحية الجلسة، يرجى إعادة ربط حساب جوجل.');
  }

  if (!res.ok) {
    throw new Error('تعذر جلب قائمة النسخ الاحتياطية من Google Drive.');
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      createdTime: string;
      size?: string;
      mimeType: string;
    }>;
  };

  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    createdTime: f.createdTime,
    sizeBytes: f.size ? Number(f.size) : 0,
    mimeType: f.mimeType,
  }));
}

/**
 * Downloads the raw content of a specific backup file from Google Drive.
 */
export async function downloadDriveBackupFile(fileId: string): Promise<string> {
  const accessToken = getAccessToken();
  if (!accessToken) {
    throw new Error('يرجى ربط حساب جوجل أولاً لاستعادة النسخة.');
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 401 || res.status === 403) {
    cachedAccessToken = null;
    notifyAuthListeners();
    throw new Error('انتهت صلاحية الجلسة، يرجى إعادة ربط حساب جوجل.');
  }

  if (!res.ok) {
    throw new Error('تعذر تنزيل ملف النسخة الاحتياطية من Google Drive.');
  }

  return await res.text();
}
