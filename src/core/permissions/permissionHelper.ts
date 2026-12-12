import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';

export async function requestStoragePermissions(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return true; // Web browser handles downloads/filesystem natively
  }

  try {
    const check = await Filesystem.checkPermissions();
    if (check.publicStorage === 'granted') {
      return true;
    }

    const req = await Filesystem.requestPermissions();
    if (req.publicStorage === 'granted') {
      return true;
    }

    return false;
  } catch (err) {
    console.warn('Storage permission request error:', err);
    return false;
  }
}
