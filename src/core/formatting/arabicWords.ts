import { Currency, Language } from '../../domain/model/types';
import { CURRENCY_CONFIGS } from './formatters';

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function underThousandToArabic(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function integerToArabicWords(num: number): string {
  if (num === 0) return 'صفر';
  if (num < 0) return `سالب ${integerToArabicWords(Math.abs(num))}`;

  const parts: string[] = [];

  const billions = Math.floor(num / 1_000_000_000);
  const millions = Math.floor((num % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((num % 1_000_000) / 1_000);
  const rest = num % 1_000;

  if (billions > 0) {
    if (billions === 1) parts.push('مليار');
    else if (billions === 2) parts.push('ملياران');
    else if (billions <= 10) parts.push(`${underThousandToArabic(billions)} مليارات`);
    else parts.push(`${underThousandToArabic(billions)} ملياراً`);
  }

  if (millions > 0) {
    if (millions === 1) parts.push('مليون');
    else if (millions === 2) parts.push('مليونان');
    else if (millions <= 10) parts.push(`${underThousandToArabic(millions)} ملايين`);
    else parts.push(`${underThousandToArabic(millions)} مليوناً`);
  }

  if (thousands > 0) {
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands <= 10) parts.push(`${underThousandToArabic(thousands)} آلاف`);
    else parts.push(`${underThousandToArabic(thousands)} ألفاً`);
  }

  if (rest > 0) {
    parts.push(underThousandToArabic(rest));
  }

  return parts.join(' و');
}

const SUBUNIT_NAMES_AR: Record<Currency, string> = {
  [Currency.YER]: 'فلس',
  [Currency.SAR]: 'هللة',
  [Currency.USD]: 'سنت',
};

/**
 * Converts an amount in minor units (100 = 1.00) into official Arabic Tafqeet words
 * always including the full currency name (ريال يمني / ريال سعودي / دولار أمريكي).
 */
export function amountMinorToArabicWords(amountMinor: number, currency: Currency): string {
  const absMinor = Math.abs(Math.round(amountMinor));
  if (absMinor === 0) {
    return `صفر ${CURRENCY_CONFIGS[currency].nameAr} فقط لا غير`;
  }

  const whole = Math.floor(absMinor / 100);
  const frac = absMinor % 100;
  const currencyName = CURRENCY_CONFIGS[currency].nameAr;

  const segments: string[] = [];
  if (whole > 0) {
    segments.push(`${integerToArabicWords(whole)} ${currencyName}`);
  }
  if (frac > 0) {
    segments.push(`${integerToArabicWords(frac)} ${SUBUNIT_NAMES_AR[currency]}`);
  }

  return `${segments.join(' و')} فقط لا غير`;
}

/**
 * Formats an amount with the FULL Arabic/English currency name right next to the number
 * (e.g., "2,500 ريال سعودي" or "150,000 ريال يمني" or "400 دولار أمريكي").
 */
export function formatMinorAmountWithFullCurrency(
  amountMinor: number,
  currency: Currency,
  language: Language = Language.AR,
  options?: { showSign?: boolean }
): string {
  const config = CURRENCY_CONFIGS[currency];
  const absMinor = Math.abs(Math.round(amountMinor));
  const majorValue = absMinor / 100;
  const hasFraction = absMinor % 100 !== 0;

  const formattedNum = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: config.decimals === 0 && !hasFraction ? 0 : 2,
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

  const currencyLabel = language === Language.AR ? config.nameAr : config.nameEn;
  return `${sign}${formattedNum} ${currencyLabel}`;
}
