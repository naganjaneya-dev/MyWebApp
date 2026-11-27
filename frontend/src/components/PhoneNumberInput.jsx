import { useEffect, useRef, useState } from 'react';

const countryCodes = [
  { iso: 'IN', name: 'India', code: '+91' },
  { iso: 'US', name: 'United States', code: '+1' },
  { iso: 'CA', name: 'Canada', code: '+1' },
  { iso: 'GB', name: 'United Kingdom', code: '+44' },
  { iso: 'AU', name: 'Australia', code: '+61' },
  { iso: 'NZ', name: 'New Zealand', code: '+64' },
  { iso: 'AE', name: 'United Arab Emirates', code: '+971' },
  { iso: 'SG', name: 'Singapore', code: '+65' },
  { iso: 'SA', name: 'Saudi Arabia', code: '+966' },
  { iso: 'PK', name: 'Pakistan', code: '+92' },
  { iso: 'BD', name: 'Bangladesh', code: '+880' },
  { iso: 'NP', name: 'Nepal', code: '+977' },
  { iso: 'LK', name: 'Sri Lanka', code: '+94' },
  { iso: 'DE', name: 'Germany', code: '+49' },
  { iso: 'FR', name: 'France', code: '+33' },
  { iso: 'IT', name: 'Italy', code: '+39' },
  { iso: 'ES', name: 'Spain', code: '+34' },
  { iso: 'NL', name: 'Netherlands', code: '+31' },
  { iso: 'BE', name: 'Belgium', code: '+32' },
  { iso: 'CH', name: 'Switzerland', code: '+41' },
  { iso: 'AT', name: 'Austria', code: '+43' },
  { iso: 'SE', name: 'Sweden', code: '+46' },
  { iso: 'NO', name: 'Norway', code: '+47' },
  { iso: 'DK', name: 'Denmark', code: '+45' },
  { iso: 'FI', name: 'Finland', code: '+358' },
  { iso: 'IE', name: 'Ireland', code: '+353' },
  { iso: 'PT', name: 'Portugal', code: '+351' },
  { iso: 'PL', name: 'Poland', code: '+48' },
  { iso: 'CZ', name: 'Czechia', code: '+420' },
  { iso: 'GR', name: 'Greece', code: '+30' },
  { iso: 'RO', name: 'Romania', code: '+40' },
  { iso: 'TR', name: 'Turkey', code: '+90' },
  { iso: 'UA', name: 'Ukraine', code: '+380' },
  { iso: 'RU', name: 'Russia', code: '+7' },
  { iso: 'CN', name: 'China', code: '+86' },
  { iso: 'HK', name: 'Hong Kong', code: '+852' },
  { iso: 'TW', name: 'Taiwan', code: '+886' },
  { iso: 'JP', name: 'Japan', code: '+81' },
  { iso: 'KR', name: 'South Korea', code: '+82' },
  { iso: 'MY', name: 'Malaysia', code: '+60' },
  { iso: 'TH', name: 'Thailand', code: '+66' },
  { iso: 'VN', name: 'Vietnam', code: '+84' },
  { iso: 'ID', name: 'Indonesia', code: '+62' },
  { iso: 'PH', name: 'Philippines', code: '+63' },
  { iso: 'BR', name: 'Brazil', code: '+55' },
  { iso: 'MX', name: 'Mexico', code: '+52' },
  { iso: 'AR', name: 'Argentina', code: '+54' },
  { iso: 'CL', name: 'Chile', code: '+56' },
  { iso: 'CO', name: 'Colombia', code: '+57' },
  { iso: 'PE', name: 'Peru', code: '+51' },
  { iso: 'ZA', name: 'South Africa', code: '+27' },
  { iso: 'EG', name: 'Egypt', code: '+20' },
  { iso: 'NG', name: 'Nigeria', code: '+234' },
  { iso: 'KE', name: 'Kenya', code: '+254' },
  { iso: 'GH', name: 'Ghana', code: '+233' },
  { iso: 'TZ', name: 'Tanzania', code: '+255' },
  { iso: 'UG', name: 'Uganda', code: '+256' },
  { iso: 'MA', name: 'Morocco', code: '+212' },
  { iso: 'IL', name: 'Israel', code: '+972' },
  { iso: 'JO', name: 'Jordan', code: '+962' },
  { iso: 'LB', name: 'Lebanon', code: '+961' },
  { iso: 'IQ', name: 'Iraq', code: '+964' },
  { iso: 'IR', name: 'Iran', code: '+98' },
  { iso: 'QA', name: 'Qatar', code: '+974' },
  { iso: 'KW', name: 'Kuwait', code: '+965' },
  { iso: 'OM', name: 'Oman', code: '+968' },
  { iso: 'BH', name: 'Bahrain', code: '+973' },
];

const timeZoneCountries = {
  'Africa/Cairo': 'EG',
  'Africa/Johannesburg': 'ZA',
  'Africa/Lagos': 'NG',
  'Africa/Nairobi': 'KE',
  'America/Anchorage': 'US',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Edmonton': 'CA',
  'America/Halifax': 'CA',
  'America/Honolulu': 'US',
  'America/Los_Angeles': 'US',
  'America/Mexico_City': 'MX',
  'America/New_York': 'US',
  'America/Phoenix': 'US',
  'America/Santiago': 'CL',
  'America/Sao_Paulo': 'BR',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Winnipeg': 'CA',
  'Asia/Bangkok': 'TH',
  'Asia/Calcutta': 'IN',
  'Asia/Colombo': 'LK',
  'Asia/Dhaka': 'BD',
  'Asia/Dubai': 'AE',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Jakarta': 'ID',
  'Asia/Jerusalem': 'IL',
  'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP',
  'Asia/Kolkata': 'IN',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Kuwait': 'KW',
  'Asia/Manila': 'PH',
  'Asia/Muscat': 'OM',
  'Asia/Riyadh': 'SA',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Singapore': 'SG',
  'Asia/Taipei': 'TW',
  'Asia/Tehran': 'IR',
  'Asia/Tokyo': 'JP',
  'Australia/Adelaide': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Perth': 'AU',
  'Australia/Sydney': 'AU',
  'Europe/Amsterdam': 'NL',
  'Europe/Athens': 'GR',
  'Europe/Berlin': 'DE',
  'Europe/Brussels': 'BE',
  'Europe/Bucharest': 'RO',
  'Europe/Copenhagen': 'DK',
  'Europe/Dublin': 'IE',
  'Europe/Helsinki': 'FI',
  'Europe/Istanbul': 'TR',
  'Europe/Lisbon': 'PT',
  'Europe/London': 'GB',
  'Europe/Madrid': 'ES',
  'Europe/Moscow': 'RU',
  'Europe/Oslo': 'NO',
  'Europe/Paris': 'FR',
  'Europe/Prague': 'CZ',
  'Europe/Rome': 'IT',
  'Europe/Stockholm': 'SE',
  'Europe/Zurich': 'CH',
  'Pacific/Auckland': 'NZ',
};

const fallbackCode = '+1';

function localeCountry() {
  try {
    if (typeof Intl.Locale === 'function') return new Intl.Locale(navigator.language).region;
    return navigator.language?.split('-')[1]?.toUpperCase();
  } catch {
    return undefined;
  }
}

function preferredCountryCode() {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const country = timeZoneCountries[timeZone] ?? localeCountry();
    return countryCodes.find((item) => item.iso === country)?.code ?? fallbackCode;
  } catch {
    return fallbackCode;
  }
}

function splitPhoneNumber(value, defaultCode) {
  const phone = String(value ?? '').trim();
  const matchedCode = [...countryCodes]
    .sort((first, second) => second.code.length - first.code.length)
    .find((item) => phone.startsWith(item.code))?.code;

  return {
    countryCode: matchedCode ?? defaultCode,
    number: (matchedCode ? phone.slice(matchedCode.length) : phone).replace(/\D/g, '').slice(0, 10),
  };
}

const phoneInputClasses = 'min-w-0 flex-1 rounded-r-xl border border-l-0 border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10';
const countryButtonClasses = 'inline-flex min-h-12 shrink-0 items-center gap-2 rounded-l-xl border border-slate-200 bg-slate-100 px-3 py-3 text-sm font-semibold text-slate-700 outline-none transition hover:bg-slate-50 focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10 disabled:cursor-not-allowed disabled:opacity-60';

export default function PhoneNumberInput({
  value,
  onChange,
  required = false,
  disabled = false,
  id,
  name,
  placeholder = 'Phone number',
  'aria-label': ariaLabel = 'Phone number',
}) {
  const defaultCode = preferredCountryCode();
  const [emptyCountryCode, setEmptyCountryCode] = useState(defaultCode);
  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const countryPickerRef = useRef(null);
  const parsedValue = splitPhoneNumber(value, defaultCode);
  const countryCode = value ? parsedValue.countryCode : emptyCountryCode;

  useEffect(() => {
    if (!countryMenuOpen) return undefined;
    const closeCountryMenu = (event) => {
      if (!countryPickerRef.current?.contains(event.target)) setCountryMenuOpen(false);
    };
    document.addEventListener('mousedown', closeCountryMenu);
    return () => document.removeEventListener('mousedown', closeCountryMenu);
  }, [countryMenuOpen]);

  const publishNumber = (number) => {
    const cleanedNumber = number.replace(/\D/g, '').slice(0, 10);
    onChange(cleanedNumber ? `${countryCode} ${cleanedNumber}` : '');
  };

  const changeCountryCode = (nextCountryCode) => {
    setEmptyCountryCode(nextCountryCode);
    onChange(parsedValue.number.trim() ? `${nextCountryCode} ${parsedValue.number.trim()}` : '');
    setCountryMenuOpen(false);
  };

  return (
    <div className="flex w-full">
      <div ref={countryPickerRef} className="relative shrink-0">
        <button
          type="button"
          aria-label="Select country calling code"
          aria-haspopup="listbox"
          aria-expanded={countryMenuOpen}
          disabled={disabled}
          onClick={() => setCountryMenuOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setCountryMenuOpen(false);
          }}
          className={countryButtonClasses}
        >
          <span>{countryCode}</span>
          <span aria-hidden="true" className="text-xs text-slate-500">⌄</span>
        </button>
        {countryMenuOpen && (
          <div role="listbox" aria-label="Country calling code options" className="absolute left-0 top-full z-50 mt-1 max-h-64 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
            {countryCodes.map((country) => (
              <button
                key={country.iso}
                type="button"
                role="option"
                aria-selected={country.code === countryCode}
                onClick={() => changeCountryCode(country.code)}
                className={`flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-left text-sm transition ${country.code === countryCode ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                <span>{country.name}</span>
                <span className="shrink-0 font-medium text-slate-500">{country.code}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <input
        id={id}
        name={name}
        required={required}
        disabled={disabled}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={10}
        pattern="[0-9]{10}"
        title="Enter a 10-digit phone number"
        value={parsedValue.number}
        onChange={(event) => publishNumber(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={phoneInputClasses}
      />
    </div>
  );
}
