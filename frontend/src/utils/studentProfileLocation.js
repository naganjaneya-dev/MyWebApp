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
  'Asia/Bangkok': 'TH',
  'Asia/Calcutta': 'IN',
  'Asia/Colombo': 'LK',
  'Asia/Dhaka': 'BD',
  'Asia/Dubai': 'AE',
  'Asia/Hong_Kong': 'HK',
  'Asia/Jakarta': 'ID',
  'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP',
  'Asia/Kolkata': 'IN',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Manila': 'PH',
  'Asia/Riyadh': 'SA',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Singapore': 'SG',
  'Asia/Taipei': 'TW',
  'Asia/Tokyo': 'JP',
  'Australia/Adelaide': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Perth': 'AU',
  'Australia/Sydney': 'AU',
  'Europe/Amsterdam': 'NL',
  'Europe/Berlin': 'DE',
  'Europe/Dublin': 'IE',
  'Europe/London': 'GB',
  'Europe/Paris': 'FR',
  'Pacific/Auckland': 'NZ',
};

const countryCodes = 'AF,AX,AL,DZ,AS,AD,AO,AI,AQ,AG,AR,AM,AW,AU,AT,AZ,BS,BH,BD,BB,BY,BE,BZ,BJ,BM,BT,BO,BQ,BA,BW,BV,BR,IO,BN,BG,BF,BI,CV,KH,CM,CA,KY,CF,TD,CL,CN,CX,CC,CO,KM,CG,CD,CK,CR,CI,HR,CU,CW,CY,CZ,DK,DJ,DM,DO,EC,EG,SV,GQ,ER,EE,SZ,ET,FK,FO,FJ,FI,FR,GF,PF,TF,GA,GM,GE,DE,GH,GI,GR,GL,GD,GP,GU,GT,GG,GN,GW,GY,HT,HM,VA,HN,HK,HU,IS,IN,ID,IR,IQ,IE,IM,IL,IT,JM,JP,JE,JO,KZ,KE,KI,KP,KR,KW,KG,LA,LV,LB,LS,LR,LY,LI,LT,LU,MO,MG,MW,MY,MV,ML,MT,MH,MQ,MR,MU,YT,MX,FM,MD,MC,MN,ME,MS,MA,MZ,MM,NA,NR,NP,NL,NC,NZ,NI,NE,NG,NU,NF,MK,MP,NO,OM,PK,PW,PS,PA,PG,PY,PE,PH,PN,PL,PT,PR,QA,RE,RO,RU,RW,BL,SH,KN,LC,MF,PM,VC,WS,SM,ST,SA,SN,RS,SC,SL,SG,SX,SK,SI,SB,SO,ZA,GS,SS,ES,LK,SD,SR,SJ,SE,CH,SY,TW,TJ,TZ,TH,TL,TG,TK,TO,TT,TN,TR,TM,TC,TV,UG,UA,AE,GB,US,UM,UY,UZ,VU,VE,VN,VG,VI,WF,EH,YE,ZM,ZW'.split(',');

const profiles = {
  IN: {
    nationality: 'Indian',
    boards: ['CBSE', 'CISCE (ICSE/ISC)', 'State Board', 'IB Diploma Programme', 'Cambridge International'],
    states: ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'],
    stateBoards: ['Andhra Pradesh Board of Secondary Education', 'Assam State School Education Board', 'Bihar School Examination Board', 'Chhattisgarh Board of Secondary Education', 'Goa Board of Secondary and Higher Secondary Education', 'Gujarat Secondary and Higher Secondary Education Board', 'Board of School Education Haryana', 'Himachal Pradesh Board of School Education', 'Jammu and Kashmir Board of School Education', 'Jharkhand Academic Council', 'Karnataka School Examination and Assessment Board', 'Kerala Board of Public Examinations', 'Madhya Pradesh Board of Secondary Education', 'Maharashtra State Board of Secondary and Higher Secondary Education', 'Board of Secondary Education, Manipur', 'Meghalaya Board of School Education', 'Mizoram Board of School Education', 'Nagaland Board of School Education', 'Board of Secondary Education, Odisha', 'Punjab School Education Board', 'Board of Secondary Education Rajasthan', 'Tamil Nadu State Board', 'Board of Secondary Education, Telangana', 'Tripura Board of Secondary Education', 'Uttar Pradesh Madhyamik Shiksha Parishad', 'Uttarakhand Board of School Education', 'West Bengal Board of Secondary Education'],
  },
  US: {
    nationality: 'American',
    boards: ['Common Core State Standards', 'State Curriculum', 'International Baccalaureate', 'Cambridge International'],
    states: ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming'],
  },
  CA: {
    nationality: 'Canadian',
    boards: ['Provincial Curriculum', 'International Baccalaureate', 'Cambridge International'],
    states: ['Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland and Labrador', 'Northwest Territories', 'Nova Scotia', 'Nunavut', 'Ontario', 'Prince Edward Island', 'Quebec', 'Saskatchewan', 'Yukon'],
  },
  GB: {
    nationality: 'British',
    boards: ['National Curriculum', 'Curriculum for Wales', 'Curriculum for Excellence', 'International Baccalaureate', 'Cambridge International'],
    states: ['England', 'Northern Ireland', 'Scotland', 'Wales'],
  },
  AU: {
    nationality: 'Australian',
    boards: ['Australian Curriculum', 'State Curriculum', 'International Baccalaureate', 'Cambridge International'],
    states: ['Australian Capital Territory', 'New South Wales', 'Northern Territory', 'Queensland', 'South Australia', 'Tasmania', 'Victoria', 'Western Australia'],
  },
  AE: {
    nationality: 'Emirati',
    boards: ['UAE Ministry of Education Curriculum', 'CBSE', 'CISCE (ICSE/ISC)', 'British Curriculum', 'International Baccalaureate', 'American Curriculum', 'Cambridge International'],
    states: ['Abu Dhabi', 'Ajman', 'Dubai', 'Fujairah', 'Ras Al Khaimah', 'Sharjah', 'Umm Al Quwain'],
  },
  SG: {
    nationality: 'Singaporean',
    boards: ['Singapore-Cambridge Curriculum', 'International Baccalaureate', 'Cambridge International'],
    states: ['Central Singapore', 'North East', 'North West', 'South East', 'South West'],
  },
};

const defaultProfile = {
  boards: ['National Curriculum', 'International Baccalaureate', 'Cambridge International'],
  states: [],
  stateBoards: [],
};

function browserCountry() {
  if (typeof window === 'undefined') return undefined;
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZoneCountries[timeZone]) return timeZoneCountries[timeZone];
    if (typeof Intl.Locale === 'function') return new Intl.Locale(navigator.language).region;
    return navigator.language?.split('-')[1]?.toUpperCase();
  } catch {
    return undefined;
  }
}

function countryName(countryCode) {
  if (!countryCode) return 'your browser region';
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }).of(countryCode) || countryCode;
  } catch {
    return countryCode;
  }
}

function allCountries() {
  let displayNames;
  try {
    displayNames = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' });
  } catch {
    displayNames = null;
  }
  return countryCodes
    .map((code) => ({ code, name: displayNames?.of(code) || code }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

export function getStatesForCountry(countryCode) {
  return profiles[countryCode]?.states ?? [];
}

export function getStudentProfileLocation() {
  const countryCode = browserCountry();
  const profile = profiles[countryCode] ?? defaultProfile;
  const displayName = countryName(countryCode);

  return {
    countryCode,
    countryName: displayName,
    countries: allCountries(),
    boards: profile.boards,
    nationalities: profile.nationality ? [profile.nationality] : [displayName],
    states: profile.states,
    stateBoards: profile.stateBoards ?? [],
  };
}
