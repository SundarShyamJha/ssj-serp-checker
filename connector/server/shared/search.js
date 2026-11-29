// SSJ Serp Checker: regions, search URLs and search plans.
// Shared by the connector (Node) and the extension (browser). No libraries.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./locations'));
  else root.SSJSearch = factory(root.SSJLocations);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  const { encodeUule, uuleForUrl, findCountry, findCity, COUNTRIES } = L;

class SerpError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || 'ERROR';
  }
}

const SECTION_NAMES = ['all', 'ai_overview', 'organic', 'people_also_ask', 'videos', 'news', 'forums'];
const MAIN_PAGE_SECTIONS = ['all', 'ai_overview', 'organic', 'people_also_ask'];
const TAB_PARAMS = { videos: 'udm=7', news: 'tbm=nws', forums: 'udm=18' };
const TAB_LABEL = { all: 'main results', web: 'main results', videos: 'Videos tab', news: 'News tab', forums: 'Forums tab' };

// ---------- Region ----------

function resolveRegion({ country, city, language }) {
  if (!country || !String(country).trim()) {
    throw new SerpError('REGION_NEEDED', 'REGION_NEEDED');
  }
  const c = findCountry(country);
  if (!c) {
    throw new SerpError(
      `"${country}" is not a country this connector knows. Use list_locations to see supported countries, or give a two-letter country code such as us, gb, in.`,
      'BAD_REGION'
    );
  }
  let cityInfo = null;
  if (city && String(city).trim()) {
    cityInfo = findCity(city, c.code);
    if (!cityInfo) {
      throw new SerpError(
        `"${city}" is not a city this connector knows. Use list_locations to see known cities, or give the full Google form "City,Region,Country", for example "Austin,Texas,United States".`,
        'BAD_CITY'
      );
    }
    if (!cityInfo.known && !cityInfo.canonical.toLowerCase().endsWith(`,${c.name.toLowerCase()}`)) {
      throw new SerpError(`"${city}" should end with the country name, like "City,Region,${c.name}".`, 'CITY_COUNTRY_MISMATCH');
    }
    if (cityInfo.country && cityInfo.country !== c.code) {
      throw new SerpError(`${city} is not in ${c.name}. Pick a city in ${c.name}, or change the country.`, 'CITY_COUNTRY_MISMATCH');
    }
  }
  const canonical = cityInfo ? cityInfo.canonical : c.name;
  // English by default: the page reader recognises Google's section headings in English.
  const hl = (language && String(language).trim()) || 'en';
  return {
    countryCode: c.code,
    countryName: c.name,
    city: cityInfo ? cityInfo.canonical : null,
    cityKnown: cityInfo ? cityInfo.known : null,
    language: hl,
    uule: encodeUule(canonical),
    localLanguage: c.hl,
    label: cityInfo ? `${c.name} (${cityInfo.canonical.split(',')[0]})` : c.name,
  };
}

// ---------- URLs ----------

function buildSearchUrl(keyword, region, vertical, page) {
  const parts = [
    `q=${encodeURIComponent(keyword).replace(/%20/g, '+')}`,
    `gl=${region.countryCode}`,
    `hl=${encodeURIComponent(region.language)}`,
    'pws=0', // switch off personalised results
    'nfpr=1', // search the exact keyword, no "showing results for" auto-correction
    `uule=${uuleForUrl(region.uule)}`, // location; the leading 'w+' is literal, as Google expects
  ];
  if (TAB_PARAMS[vertical]) parts.push(TAB_PARAMS[vertical]);
  if (page > 1) parts.push(`start=${(page - 1) * 10}`);
  return `https://www.google.com/search?${parts.join('&')}`;
}

function normaliseSections(sections) {
  const given = typeof sections === 'string' ? sections.split(/[,\s]+/).filter(Boolean) : sections;
  const list = Array.isArray(given) && given.length ? given : ['all'];
  const bad = list.filter((s) => !SECTION_NAMES.includes(s));
  if (bad.length) throw new SerpError(`Unknown section(s): ${bad.join(', ')}. Use any of: ${SECTION_NAMES.join(', ')}.`, 'BAD_SECTION');
  return [...new Set(list)];
}

function planSearches({ keywords, country, city, language, sections, pages }) {
  const list = (Array.isArray(keywords) ? keywords : [keywords]).map((k) => String(k || '').trim()).filter(Boolean);
  if (!list.length) throw new SerpError('Give at least one keyword.', 'BAD_INPUT');
  if (list.length > 20) throw new SerpError('Please check at most 20 keywords per run. For bigger lists, split them or use the DataForSEO connector.', 'BAD_INPUT');
  const region = resolveRegion({ country, city, language });
  const secs = normaliseSections(sections);
  const pg = parseInt(pages, 10);
  const pageCount = Math.min(3, Math.max(1, Number.isFinite(pg) ? pg : 1));

  const verticals = [];
  if (secs.some((s) => MAIN_PAGE_SECTIONS.includes(s))) verticals.push('all');
  for (const v of ['videos', 'news', 'forums']) if (secs.includes(v)) verticals.push(v);

  const searches = [];
  for (const kw of list) {
    for (const v of verticals) {
      for (let p = 1; p <= pageCount; p++) {
        searches.push({ step: searches.length + 1, keyword: kw, vertical: v, page: p, url: buildSearchUrl(kw, region, v, p) });
      }
    }
  }
  return { region, sections: secs, pages: pageCount, searches };
}

  function countryListText() {
    return COUNTRIES.map((c) => `${c.name} (${c.code})`).join(', ');
  }

  return { SerpError, SECTION_NAMES, MAIN_PAGE_SECTIONS, TAB_LABEL, resolveRegion, buildSearchUrl, normaliseSections, planSearches, countryListText };
});
