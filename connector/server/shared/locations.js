// SSJ Serp Checker: countries, cities and Google's location code (uule).
// Written from scratch, no libraries. Shared by the connector (Node) and the extension (browser).
//
// uule ("you-you-ell-ee") is the URL parameter Google reads to treat a search as coming
// from a place. For names up to 63 bytes it looks like 'w+CAIQICI' + one length character
// + base64(canonical name): the length character is just the name's length showing through
// the base64. Worked example: 'New York,New York,United States' is 31 bytes -> 'f', giving
// w+CAIQICIfTmV3IFlvcmssTmV3IFlvcmssVW5pdGVkIFN0YXRlcw
//
// Canonical names follow Google Ads geotarget style: 'City,Region,Country'.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SSJLocations = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';


// The 'w+' code is a tiny protobuf record, base64-encoded: field 1 = 2, field 2 = 32,
// field 4 = the canonical name (length-prefixed). For names up to 63 bytes this produces
// exactly 'CAIQICI' + one length character + base64(name), the form most guides show.
function varint(n) {
  const out = [];
  let v = n;
  while (v > 127) {
    out.push((v & 127) | 128);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function utf8(s) {
  if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(s));
  return Array.from(Buffer.from(s, 'utf8'));
}

function base64(bytes) {
  if (typeof btoa === 'function') return btoa(String.fromCharCode.apply(null, bytes));
  return Buffer.from(bytes).toString('base64');
}

function encodeUule(canonicalName) {
  const name = String(canonicalName || '').trim();
  const bytes = utf8(name);
  if (!bytes.length) throw new Error('Location name is empty.');
  if (bytes.length > 300) throw new Error(`Location name "${name}" is too long.`);
  const record = [0x08, 0x02, 0x10, 0x20, 0x22].concat(varint(bytes.length), bytes);
  return `w+${base64(record).replace(/=+$/, '')}`;
}

/** The uule value ready to drop into a URL: 'w+' stays literal (as Google expects), the rest is escaped. */
function uuleForUrl(uule) {
  return `w+${encodeURIComponent(uule.slice(2))}`;
}

// code: Google's gl value. hl: default interface language. name: canonical country name.
const COUNTRIES = [
  { code: 'us', name: 'United States', hl: 'en', aliases: ['usa', 'america', 'united states of america', 'u.s.', 'us'] },
  { code: 'gb', name: 'United Kingdom', hl: 'en', aliases: ['uk', 'britain', 'great britain', 'england', 'united kingdom'] },
  { code: 'in', name: 'India', hl: 'en', aliases: ['bharat'] },
  { code: 'ca', name: 'Canada', hl: 'en' },
  { code: 'au', name: 'Australia', hl: 'en' },
  { code: 'nz', name: 'New Zealand', hl: 'en' },
  { code: 'ie', name: 'Ireland', hl: 'en' },
  { code: 'sg', name: 'Singapore', hl: 'en' },
  { code: 'ae', name: 'United Arab Emirates', hl: 'en', aliases: ['uae', 'dubai', 'emirates'] },
  { code: 'sa', name: 'Saudi Arabia', hl: 'ar', aliases: ['ksa'] },
  { code: 'il', name: 'Israel', hl: 'en' },
  { code: 'za', name: 'South Africa', hl: 'en' },
  { code: 'ng', name: 'Nigeria', hl: 'en' },
  { code: 'ke', name: 'Kenya', hl: 'en' },
  { code: 'ph', name: 'Philippines', hl: 'en' },
  { code: 'my', name: 'Malaysia', hl: 'en' },
  { code: 'id', name: 'Indonesia', hl: 'id' },
  { code: 'th', name: 'Thailand', hl: 'th' },
  { code: 'vn', name: 'Vietnam', hl: 'vi' },
  { code: 'jp', name: 'Japan', hl: 'ja' },
  { code: 'kr', name: 'South Korea', hl: 'ko', aliases: ['korea'] },
  { code: 'cn', name: 'China', hl: 'zh-CN' },
  { code: 'hk', name: 'Hong Kong', hl: 'en' },
  { code: 'tw', name: 'Taiwan', hl: 'zh-TW' },
  { code: 'pk', name: 'Pakistan', hl: 'en' },
  { code: 'bd', name: 'Bangladesh', hl: 'en' },
  { code: 'de', name: 'Germany', hl: 'de' },
  { code: 'fr', name: 'France', hl: 'fr' },
  { code: 'es', name: 'Spain', hl: 'es' },
  { code: 'it', name: 'Italy', hl: 'it' },
  { code: 'nl', name: 'Netherlands', hl: 'nl', aliases: ['holland'] },
  { code: 'be', name: 'Belgium', hl: 'nl' },
  { code: 'ch', name: 'Switzerland', hl: 'de' },
  { code: 'at', name: 'Austria', hl: 'de' },
  { code: 'se', name: 'Sweden', hl: 'sv' },
  { code: 'no', name: 'Norway', hl: 'no' },
  { code: 'dk', name: 'Denmark', hl: 'da' },
  { code: 'fi', name: 'Finland', hl: 'fi' },
  { code: 'pl', name: 'Poland', hl: 'pl' },
  { code: 'pt', name: 'Portugal', hl: 'pt-PT' },
  { code: 'tr', name: 'Turkey', hl: 'tr', aliases: ['turkiye'] },
  { code: 'ua', name: 'Ukraine', hl: 'uk' },
  { code: 'br', name: 'Brazil', hl: 'pt-BR' },
  { code: 'mx', name: 'Mexico', hl: 'es' },
  { code: 'ar', name: 'Argentina', hl: 'es' },
  { code: 'co', name: 'Colombia', hl: 'es' },
  { code: 'cl', name: 'Chile', hl: 'es' },
  { code: 'eg', name: 'Egypt', hl: 'ar' },
];

// Common cities in Google's canonical 'City,Region,Country' form.
const CITIES = [
  { city: 'New York', canonical: 'New York,New York,United States', country: 'us' },
  { city: 'Los Angeles', canonical: 'Los Angeles,California,United States', country: 'us' },
  { city: 'San Francisco', canonical: 'San Francisco,California,United States', country: 'us' },
  { city: 'San Jose', canonical: 'San Jose,California,United States', country: 'us' },
  { city: 'Seattle', canonical: 'Seattle,Washington,United States', country: 'us' },
  { city: 'Austin', canonical: 'Austin,Texas,United States', country: 'us' },
  { city: 'Dallas', canonical: 'Dallas,Texas,United States', country: 'us' },
  { city: 'Houston', canonical: 'Houston,Texas,United States', country: 'us' },
  { city: 'Chicago', canonical: 'Chicago,Illinois,United States', country: 'us' },
  { city: 'Boston', canonical: 'Boston,Massachusetts,United States', country: 'us' },
  { city: 'Miami', canonical: 'Miami,Florida,United States', country: 'us' },
  { city: 'Atlanta', canonical: 'Atlanta,Georgia,United States', country: 'us' },
  { city: 'Denver', canonical: 'Denver,Colorado,United States', country: 'us' },
  { city: 'Washington DC', canonical: 'Washington,District of Columbia,United States', country: 'us', aliases: ['washington', 'dc', 'washington d.c.'] },
  { city: 'London', canonical: 'London,England,United Kingdom', country: 'gb' },
  { city: 'Manchester', canonical: 'Manchester,England,United Kingdom', country: 'gb' },
  { city: 'Birmingham', canonical: 'Birmingham,England,United Kingdom', country: 'gb' },
  { city: 'Edinburgh', canonical: 'Edinburgh,Scotland,United Kingdom', country: 'gb' },
  { city: 'Toronto', canonical: 'Toronto,Ontario,Canada', country: 'ca' },
  { city: 'Vancouver', canonical: 'Vancouver,British Columbia,Canada', country: 'ca' },
  { city: 'Montreal', canonical: 'Montreal,Quebec,Canada', country: 'ca' },
  { city: 'Sydney', canonical: 'Sydney,New South Wales,Australia', country: 'au' },
  { city: 'Melbourne', canonical: 'Melbourne,Victoria,Australia', country: 'au' },
  { city: 'Brisbane', canonical: 'Brisbane,Queensland,Australia', country: 'au' },
  { city: 'Auckland', canonical: 'Auckland,Auckland,New Zealand', country: 'nz' },
  { city: 'Dublin', canonical: 'Dublin,County Dublin,Ireland', country: 'ie' },
  { city: 'Bengaluru', canonical: 'Bengaluru,Karnataka,India', country: 'in', aliases: ['bangalore'] },
  { city: 'Mumbai', canonical: 'Mumbai,Maharashtra,India', country: 'in', aliases: ['bombay'] },
  { city: 'New Delhi', canonical: 'New Delhi,Delhi,India', country: 'in', aliases: ['delhi'] },
  { city: 'Hyderabad', canonical: 'Hyderabad,Telangana,India', country: 'in' },
  { city: 'Chennai', canonical: 'Chennai,Tamil Nadu,India', country: 'in' },
  { city: 'Pune', canonical: 'Pune,Maharashtra,India', country: 'in' },
  { city: 'Berlin', canonical: 'Berlin,Berlin,Germany', country: 'de' },
  { city: 'Munich', canonical: 'Munich,Bavaria,Germany', country: 'de' },
  { city: 'Paris', canonical: 'Paris,Ile-de-France,France', country: 'fr' },
  { city: 'Amsterdam', canonical: 'Amsterdam,North Holland,Netherlands', country: 'nl' },
  { city: 'Madrid', canonical: 'Madrid,Community of Madrid,Spain', country: 'es' },
  { city: 'Barcelona', canonical: 'Barcelona,Catalonia,Spain', country: 'es' },
  { city: 'Stockholm', canonical: 'Stockholm,Stockholm County,Sweden', country: 'se' },
  { city: 'Tel Aviv', canonical: 'Tel Aviv-Yafo,Tel Aviv District,Israel', country: 'il' },
  { city: 'Dubai', canonical: 'Dubai,Dubai,United Arab Emirates', country: 'ae' },
  { city: 'Tokyo', canonical: 'Tokyo,Tokyo,Japan', country: 'jp' },
  { city: 'Seoul', canonical: 'Seoul,Seoul,South Korea', country: 'kr' },
  { city: 'Sao Paulo', canonical: 'Sao Paulo,State of Sao Paulo,Brazil', country: 'br' },
  { city: 'Mexico City', canonical: 'Mexico City,Mexico City,Mexico', country: 'mx' },
];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function findCountry(input) {
  const q = norm(input);
  if (!q) return null;
  return (
    COUNTRIES.find((c) => c.code === q || norm(c.name) === q || (c.aliases || []).some((a) => norm(a) === q)) ||
    COUNTRIES.find((c) => norm(c.name).startsWith(q) && q.length >= 3) ||
    null
  );
}

/** Returns { canonical, country, known } or null. Accepts a known city name or a custom 'City,Region,Country' string. */
function findCity(input, countryCode) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const q = norm(raw);
  const pool = countryCode ? CITIES.filter((c) => c.country === countryCode) : CITIES;
  const hit =
    pool.find((c) => norm(c.city) === q || norm(c.canonical) === q || (c.aliases || []).some((a) => norm(a) === q)) ||
    CITIES.find((c) => norm(c.city) === q || (c.aliases || []).some((a) => norm(a) === q));
  if (hit) return { canonical: hit.canonical, country: hit.country, known: true };
  if (raw.split(',').length >= 2) return { canonical: raw.replace(/\s*,\s*/g, ','), country: countryCode || null, known: false };
  return null;
}

return { encodeUule, uuleForUrl, findCountry, findCity, COUNTRIES, CITIES };
});
