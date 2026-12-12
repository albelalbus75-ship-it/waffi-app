import React, { useState } from 'react';
import { normalizeArabicDigits } from '../../core/formatting/formatters';

export const ARAB_COUNTRY_CODES = [
  { code: '+967', country: 'اليمن', flag: '🇾🇪' },
  { code: '+966', country: 'السعودية', flag: '🇸🇦' },
  { code: '+971', country: 'الإمارات', flag: '🇦🇪' },
  { code: '+20', country: 'مصر', flag: '🇪🇬' },
  { code: '+962', country: 'الأردن', flag: '🇯🇴' },
  { code: '+965', country: 'الكويت', flag: '🇰🇼' },
  { code: '+974', country: 'قطر', flag: '🇶🇦' },
  { code: '+968', country: 'عُمان', flag: '🇴🇲' },
  { code: '+973', country: 'البحرين', flag: '🇧🇭' },
  { code: '+964', country: 'العراق', flag: '🇮🇶' },
  { code: '+963', country: 'سوريا', flag: '🇸🇾' },
  { code: '+961', country: 'لبنان', flag: '🇱🇧' },
  { code: '+249', country: 'السودان', flag: '🇸🇩' },
  { code: '+218', country: 'ليبيا', flag: '🇱🇾' },
  { code: '+216', country: 'تونس', flag: '🇹🇳' },
  { code: '+213', country: 'الجزائر', flag: '🇩🇿' },
  { code: '+212', country: 'المغرب', flag: '🇲🇦' },
  { code: '+970', country: 'فلسطين', flag: '🇵🇸' },
];

interface ArabPhoneInputProps {
  value: string; // phone number (with or without country code)
  onChange: (fullNumber: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export const ArabPhoneInput: React.FC<ArabPhoneInputProps> = ({
  value = '',
  onChange,
  placeholder = '771234567',
  className = '',
  disabled = false,
}) => {
  // Extract initial country code and local number
  const initialCode = ARAB_COUNTRY_CODES.find((c) => value.startsWith(c.code))?.code || '+967';
  const initialLocal = value.startsWith(initialCode) ? value.slice(initialCode.length).trim() : value.trim();

  const [selectedCode, setSelectedCode] = useState(initialCode);
  const [localNumber, setLocalNumber] = useState(initialLocal);

  const handleCodeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newCode = e.target.value;
    setSelectedCode(newCode);
    onChange(`${newCode}${normalizeArabicDigits(localNumber).trim()}`);
  };

  const handleLocalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = normalizeArabicDigits(e.target.value).trim();
    setLocalNumber(val);
    onChange(`${selectedCode}${val}`);
  };

  return (
    <div className={`flex gap-1.5 ${className}`}>
      <select
        aria-label="مفتاح الدولة"
        value={selectedCode}
        onChange={handleCodeChange}
        disabled={disabled}
        className="w-28 sm:w-32 shrink-0 min-h-[42px] px-2 py-2 text-xs sm:text-sm font-semibold font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0B3D2E]"
      >
        {ARAB_COUNTRY_CODES.map((item) => (
          <option key={item.code} value={item.code}>
            {item.flag} {item.code} ({item.country})
          </option>
        ))}
      </select>

      <input
        type="tel"
        dir="ltr"
        value={localNumber}
        onChange={handleLocalChange}
        placeholder={placeholder}
        disabled={disabled}
        className="flex-1 min-h-[42px] px-3.5 py-2 text-sm font-num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0B3D2E]"
      />
    </div>
  );
};
