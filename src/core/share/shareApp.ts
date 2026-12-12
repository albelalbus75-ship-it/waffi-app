import { Share } from '@capacitor/share';

export const WAFFI_APK_DOWNLOAD_URL =
  'https://github.com/albelalbus75-ship-it/waffi-app/releases/latest/download/waffi-release.apk';

export const WAFFI_APP_SHARE_TEXT =
  'حمّل تطبيق وفّي - دينك واضح\n' +
  'إدارة الديون والحسابات بسهولة\n' +
  `رابط التحميل المباشر: ${WAFFI_APK_DOWNLOAD_URL}`;

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy fallback
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Shares the Waffi app using Capacitor Share on supported devices.
 * Falls back to copying the direct download link to the clipboard if sharing is unsupported.
 */
export async function shareWaffiApp(): Promise<'shared' | 'copied' | 'cancelled'> {
  try {
    const support = await Share.canShare();
    if (support.value) {
      await Share.share({
        title: 'تطبيق وفّي - دينك واضح',
        text: WAFFI_APP_SHARE_TEXT,
        dialogTitle: 'مشاركة تطبيق وفّي',
      });
      return 'shared';
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (
      (err instanceof Error && err.name === 'AbortError') ||
      msg.includes('cancel') ||
      msg.includes('dismiss')
    ) {
      return 'cancelled';
    }
    // Otherwise fall through to clipboard copy fallback
  }

  await copyTextToClipboard(WAFFI_APK_DOWNLOAD_URL);
  return 'copied';
}
