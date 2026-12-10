import { Currency, Language } from '../../domain/model/types';

export interface CurrencyConfig {
  code: Currency;
  symbolAr: string;
  symbolEn: string;
  nameAr: string;
  nameEn: string;
  decimals: number;
}

export const CURRENCY_CONFIGS: Record<Currency, CurrencyConfig> = {
  [Currency.SAR]: {
    code: Currency.SAR,
    symbolAr: 'ر.س',
    symbolEn: 'SAR',
    nameAr: 'ريال سعودي',
    nameEn: 'Saudi Riyal',
    decimals: 2,
  },
  [Currency.USD]: {
    code: Currency.USD,
    symbolAr: '$',
    symbolEn: 'USD',
    nameAr: 'دولار أمريكي',
    nameEn: 'US Dollar',
    decimals: 2,
  },
  [Currency.YER]: {
    code: Currency.YER,
    symbolAr: 'ر.ي',
    symbolEn: 'YER',
    nameAr: 'ريال يمني',
    nameEn: 'Yemeni Rial',
    decimals: 0,
  },
};

export const ALL_CURRENCIES: Currency[] = [Currency.SAR, Currency.USD, Currency.YER];

/**
 * Normalizes Arabic-Indic (٠١٢٣٤٥٦٧٨٩) and Extended Arabic-Indic (۰۱۲۳۴۵۶۷۸۹) digits
 * plus Arabic decimal/thousands separators to ASCII digits.
 */
export function normalizeArabicDigits(input: string): string {
  if (!input) return '';
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const extendedArabic = '۰۱۲۳۴۵۶۷۸۹';
  let result = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const idx1 = arabicIndic.indexOf(ch);
    if (idx1 !== -1) {
      result += String(idx1);
      continue;
    }
    const idx2 = extendedArabic.indexOf(ch);
    if (idx2 !== -1) {
      result += String(idx2);
      continue;
    }
    if (ch === '٫') {
      result += '.';
    } else if (ch === '٬') {
      result += ',';
    } else {
      result += ch;
    }
  }
  return result;
}

/**
 * Exact string-to-minor-units integer parser (100 minor units = 1.00 major unit).
 * Avoids floating-point rounding drift completely.
 * Returns null if input is invalid or <= 0 when requirePositive is true.
 */
export function parseAmountToMinorUnits(raw: string, requirePositive = true): number | null {
  const normalized = normalizeArabicDigits(raw).trim().replace(/,/g, '').replace(/\s+/g, '');
  if (!normalized) return null;
  if (!/^-?\d+(\.\d{0,4})?$/.test(normalized)) return null;

  const isNegative = normalized.startsWith('-');
  const unsigned = isNegative ? normalized.slice(1) : normalized;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const minor = parseInt(wholePart || '0', 10) * 100 + parseInt(paddedFrac, 10);

  if (!Number.isSafeInteger(minor)) return null;
  const signed = isNegative ? -minor : minor;
  if (requirePositive && signed <= 0) return null;
  return signed;
}

/**
 * Formats minor units (integer where 100 = 1.00) into human-readable display string.
 */
export function formatMinorAmount(
  amountMinor: number,
  currency: Currency,
  language: Language = Language.AR,
  options?: { showSign?: boolean; hideSymbol?: boolean }
): string {
  const config = CURRENCY_CONFIGS[currency];
  const absMinor = Math.abs(Math.round(amountMinor));
  const majorValue = absMinor / 100;

  const hasFraction = absMinor % 100 !== 0;
  const minFractionDigits = config.decimals === 0 ? (hasFraction ? 2 : 0) : hasFraction ? 2 : 0;
  const maxFractionDigits = config.decimals === 0 ? (hasFraction ? 2 : 0) : 2;

  const formattedNum = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  }).format(majorValue);

  const sign = options?.showSign
    ? amountMinor > 0
      ? '+'
      : amountMinor < 0
      ? '-'
      : ''
    : amountMinor < 0
    ? '-'
    : '';

  if (options?.hideSymbol) {
    return `${sign}${formattedNum}`;
  }

  const symbol = language === Language.AR ? config.symbolAr : config.symbolEn;
  return `${sign}${formattedNum} ${symbol}`;
}

export function minorToInputString(amountMinor: number): string {
  const abs = Math.abs(Math.round(amountMinor));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export function sanitizePhoneForLink(phone: string): string {
  const normalized = normalizeArabicDigits(phone);
  return normalized.replace(/[^\d+]/g, '');
}

export function buildWhatsAppUrl(phone: string, message?: string): string {
  const cleaned = sanitizePhoneForLink(phone).replace(/^\+/, '');
  const base = `https://wa.me/${cleaned}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toLocalDateTimeInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTimeDisplay(iso: string, language: Language = Language.AR): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const rawHours = d.getHours();
  const hours12 = rawHours % 12 || 12;
  const minutes = pad(d.getMinutes());
  const period =
    language === Language.AR
      ? rawHours >= 12
        ? 'م'
        : 'ص'
      : rawHours >= 12
      ? 'PM'
      : 'AM';
  return language === Language.AR
    ? `${year}/${month}/${day} م · ${pad(hours12)}:${minutes} ${period}`
    : `${year}/${month}/${day} · ${pad(hours12)}:${minutes} ${period}`;
}

export function formatDateDisplay(isoOrYmd: string, language: Language = Language.AR): string {
  if (!isoOrYmd) return '';
  const isYmd = /^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd);
  const d = isYmd ? new Date(`${isoOrYmd}T12:00:00`) : new Date(isoOrYmd);
  if (Number.isNaN(d.getTime())) return isoOrYmd;
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  return language === Language.AR ? `${year}/${month}/${day} م` : `${year}/${month}/${day}`;
}

export function diffDaysFromToday(ymdDate: string, referenceYmd: string = getTodayIsoDate()): number {
  const target = new Date(`${ymdDate}T00:00:00Z`).getTime();
  const ref = new Date(`${referenceYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(target) || Number.isNaN(ref)) return 0;
  return Math.round((ref - target) / (1000 * 60 * 60 * 24));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
