import { useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'display_currency_override';
const MANUAL_OVERRIDE_KEY = 'display_currency_manual_override';
const DEFAULT_CURRENCY = 'USD';

const currencyByRegion = {
  US: 'USD', CA: 'CAD', GB: 'GBP', IE: 'EUR', IN: 'INR', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR',
  AU: 'AUD', NZ: 'NZD', JP: 'JPY', CN: 'CNY', HK: 'HKD', SG: 'SGD', MY: 'MYR', ID: 'IDR', TH: 'THB',
  PH: 'PHP', KR: 'KRW', VN: 'VND', TW: 'TWD', AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD',
  OM: 'OMR', IL: 'ILS', TR: 'TRY', ZA: 'ZAR', NG: 'NGN', KE: 'KES', GH: 'GHS', EG: 'EGP', MA: 'MAD',
  CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON',
  BG: 'BGN', RS: 'RSD', UA: 'UAH', RU: 'RUB', MX: 'MXN', BR: 'BRL', AR: 'ARS', CL: 'CLP', CO: 'COP',
  PE: 'PEN', UY: 'UYU', PY: 'PYG', BO: 'BOB', CR: 'CRC', PA: 'PAB', DO: 'DOP', JM: 'JMD', TT: 'TTD',
  KZ: 'KZT', UZ: 'UZS', AZ: 'AZN', GE: 'GEL', AM: 'AMD', BY: 'BYN', MD: 'MDL', AL: 'ALL', MK: 'MKD',
  BA: 'BAM', ME: 'EUR', XK: 'EUR',
};

const euroRegions = new Set([
  'AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
]);

const timezoneCurrencies = {
  'Asia/Calcutta': 'INR',
  'Asia/Kolkata': 'INR',
  'Asia/Kathmandu': 'NPR',
  'Asia/Dhaka': 'BDT',
  'Asia/Karachi': 'PKR',
  'Asia/Colombo': 'LKR',
  'Asia/Dubai': 'AED',
  'Asia/Riyadh': 'SAR',
  'Asia/Singapore': 'SGD',
  'Asia/Hong_Kong': 'HKD',
  'Asia/Tokyo': 'JPY',
  'Asia/Seoul': 'KRW',
  'Asia/Shanghai': 'CNY',
  'Asia/Bangkok': 'THB',
  'Asia/Jakarta': 'IDR',
  'Asia/Kuala_Lumpur': 'MYR',
  'Asia/Manila': 'PHP',
  'Europe/London': 'GBP',
  'Europe/Zurich': 'CHF',
  'Europe/Stockholm': 'SEK',
  'Europe/Oslo': 'NOK',
  'Europe/Copenhagen': 'DKK',
  'Europe/Prague': 'CZK',
  'Europe/Warsaw': 'PLN',
  'Europe/Budapest': 'HUF',
  'Europe/Bucharest': 'RON',
  'Europe/Sofia': 'BGN',
  'Europe/Belgrade': 'RSD',
  'Europe/Istanbul': 'TRY',
  'Europe/Moscow': 'RUB',
  'Europe/Kyiv': 'UAH',
  'Europe/Kiev': 'UAH',
  'America/Toronto': 'CAD',
  'America/Vancouver': 'CAD',
  'America/Edmonton': 'CAD',
  'America/Winnipeg': 'CAD',
  'America/Halifax': 'CAD',
  'America/St_Johns': 'CAD',
  'America/Mexico_City': 'MXN',
  'America/Sao_Paulo': 'BRL',
  'America/Argentina/Buenos_Aires': 'ARS',
  'America/Santiago': 'CLP',
  'America/Bogota': 'COP',
  'America/Lima': 'PEN',
  'Pacific/Auckland': 'NZD',
  'Australia/Sydney': 'AUD',
  'Australia/Melbourne': 'AUD',
  'Australia/Brisbane': 'AUD',
  'Africa/Johannesburg': 'ZAR',
  'Africa/Lagos': 'NGN',
  'Africa/Nairobi': 'KES',
  'Africa/Accra': 'GHS',
  'Africa/Cairo': 'EGP',
};

export const currencyOptions = [...new Set([...Object.values(currencyByRegion), 'EUR', 'USD'])].sort();

const preferenceKey = () => {
  if (typeof window === 'undefined') return `${STORAGE_KEY}:guest`;
  const email = (window.localStorage.getItem('user_email') || 'guest').trim().toLowerCase();
  return `${STORAGE_KEY}:${email}`;
};

const manualPreferenceKey = () => `${MANUAL_OVERRIDE_KEY}:${preferenceKey().slice(STORAGE_KEY.length + 1)}`;

export const detectCurrency = () => {
  if (typeof window === 'undefined') return DEFAULT_CURRENCY;

  let timeZone;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = '';
  }
  if (timezoneCurrencies[timeZone]) return timezoneCurrencies[timeZone];

  // Several countries share a time zone prefix; use country-specific browser locale when available.
  const locale = navigator.language || 'en-US';
  let region;
  try {
    region = new Intl.Locale(locale).region;
  } catch {
    region = locale.split('-')[1]?.toUpperCase();
  }
  if (region && currencyByRegion[region]) return currencyByRegion[region];
  if (region && euroRegions.has(region)) return 'EUR';

  // Euro-zone cities are a reasonable default for the remaining Europe time zones.
  if (timeZone?.startsWith('Europe/')) return 'EUR';
  return DEFAULT_CURRENCY;
};

const getCurrencyPreference = () => {
  if (typeof window === 'undefined') return { currency: DEFAULT_CURRENCY, isAuto: true };

  const stored = window.localStorage.getItem(preferenceKey());
  const detected = detectCurrency();
  const manuallySelected = window.localStorage.getItem(manualPreferenceKey()) === 'true';

  // Older builds persisted USD as the default display currency. Treat that
  // legacy value as auto-detect outside the US, while preserving explicit
  // currency choices made with this version of the settings UI.
  if (stored === 'USD' && detected !== 'USD' && !manuallySelected) {
    return { currency: detected, isAuto: true };
  }
  if (currencyOptions.includes(stored)) return { currency: stored, isAuto: false };
  return { currency: detected, isAuto: true };
};

export const getCurrencyCode = () => getCurrencyPreference().currency;

export const setCurrencyCode = (currency) => {
  const key = preferenceKey();
  if (currency === 'AUTO') {
    window.localStorage.removeItem(key);
    window.localStorage.removeItem(manualPreferenceKey());
    window.dispatchEvent(new CustomEvent('display-currency-change', {
      detail: { currency: detectCurrency(), isAuto: true },
    }));
    return;
  }
  if (!currencyOptions.includes(currency)) return;
  window.localStorage.setItem(key, currency);
  window.localStorage.setItem(manualPreferenceKey(), 'true');
  window.dispatchEvent(new CustomEvent('display-currency-change', {
    detail: { currency, isAuto: false },
  }));
};

export const initializeCurrencyPreference = () => getCurrencyCode();

export const formatCurrency = (value, currency = getCurrencyCode()) => {
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  }).format(Number(value ?? 0));
};

export const useCurrency = () => {
  const [preference, setPreference] = useState(getCurrencyPreference);

  useEffect(() => {
    const handleChange = (event) => setPreference(event.detail || {
      ...getCurrencyPreference(),
    });
    window.addEventListener('display-currency-change', handleChange);
    return () => window.removeEventListener('display-currency-change', handleChange);
  }, []);

  const formatter = useMemo(() => new Intl.NumberFormat(
    typeof navigator !== 'undefined' ? navigator.language : 'en-US',
    { style: 'currency', currency: preference.currency },
  ), [preference.currency]);

  return {
    currency: preference.currency,
    isAuto: preference.isAuto,
    formatCurrency: (value) => formatter.format(Number(value ?? 0)),
  };
};

export const getCurrencyLabel = (currency, locale = (typeof navigator !== 'undefined' ? navigator.language : 'en-US')) => {
  const symbol = new Intl.NumberFormat(locale, { style: 'currency', currency }).formatToParts(1)
    .find((part) => part.type === 'currency')?.value ?? currency;
  let name = currency;
  try {
    name = new Intl.DisplayNames([locale], { type: 'currency' }).of(currency) || currency;
  } catch {
    // Fall back to the ISO code if the runtime has no currency display names.
  }
  return `${currency} — ${symbol} (${name})`;
};
