// SSJ Serp Checker: the "new check" form, shared by the popup and the full view.
/* global SSJLocations */
(function () {
  const POPULAR = ['us', 'gb', 'in', 'ca', 'au', 'de', 'sg', 'ae'];
  const FORM_KEY = 'ssj_form';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function countryOptions() {
    const all = SSJLocations.COUNTRIES.slice();
    const pop = POPULAR.map((c) => all.find((x) => x.code === c)).filter(Boolean);
    const rest = all.filter((x) => !POPULAR.includes(x.code)).sort((a, b) => a.name.localeCompare(b.name));
    const opt = (c) => `<option value="${c.code}">${esc(c.name)}</option>`;
    return `<optgroup label="Popular">${pop.map(opt).join('')}</optgroup><optgroup label="All countries">${rest.map(opt).join('')}</optgroup>`;
  }

  function mount(root, opts) {
    const o = opts || {};
    const uid = Math.random().toString(36).slice(2, 7);
    root.innerHTML = `
      <form class="form" novalidate>
        <div>
          <label class="label" for="kw-${uid}">Keywords</label>
          <textarea class="field" id="kw-${uid}" name="keywords" rows="${o.compact ? 3 : 4}" placeholder="best rank checker&#10;best platform to track your AI visibility" spellcheck="false"></textarea>
          <div class="hint">One per line, up to 20</div>
        </div>
        <div class="row2">
          <div>
            <label class="label" for="country-${uid}">Country</label>
            <select class="field" id="country-${uid}" name="country">${countryOptions()}</select>
          </div>
          <div>
            <label class="label" for="city-${uid}">City <span class="faint">(optional)</span></label>
            <input class="field" id="city-${uid}" name="city" list="cities-${uid}" placeholder="Whole country" autocomplete="off">
            <datalist id="cities-${uid}"></datalist>
          </div>
        </div>
        <div>
          <span class="label">What to read</span>
          <div class="toggles">
            <label class="toggle"><input type="checkbox" name="sec" value="all" checked><span data-icon="ranking">Main results</span></label>
            <label class="toggle"><input type="checkbox" name="sec" value="videos"><span data-icon="play">Videos</span></label>
            <label class="toggle"><input type="checkbox" name="sec" value="news"><span data-icon="news">News</span></label>
            <label class="toggle"><input type="checkbox" name="sec" value="forums"><span data-icon="forums">Forums</span></label>
          </div>
          <div class="hint">${o.compact ? 'Videos, News and Forums also read that Google tab.' : 'Main results: AI Overview, organic results, People also ask and any blocks on the page. Videos, News and Forums also read that Google tab for its full ranking.'}</div>
        </div>
        <div class="row2">
          <div>
            <span class="label">Depth</span>
            <div class="seg">
              <label><input type="radio" name="pages" value="1" checked><span>Top 10</span></label>
              <label><input type="radio" name="pages" value="2"><span>20</span></label>
              <label><input type="radio" name="pages" value="3"><span>30</span></label>
            </div>
          </div>
          <div>
            <span class="label">View</span>
            <div class="seg">
              <label title="Signed out of Google, no search history: the unbiased view"><input type="radio" name="view" value="clean" checked><span>Clean</span></label>
              <label title="Uses your Google sign-in, like your own searches"><input type="radio" name="view" value="signed_in"><span>My Google</span></label>
            </div>
          </div>
        </div>
        <div class="hint view-hint"></div>
        <div class="error" hidden></div>
        <button class="btn btn-primary btn-block" type="submit">Run check</button>
      </form>`;

    const form = root.querySelector('form');
    const country = form.querySelector('[name=country]');
    const city = form.querySelector('[name=city]');
    const list = form.querySelector('datalist');
    const errorBox = form.querySelector('.error');
    const viewHint = form.querySelector('.view-hint');

    const fillCities = () => {
      const cities = SSJLocations.CITIES.filter((c) => c.country === country.value);
      list.innerHTML = cities.map((c) => `<option value="${esc(c.city)}"></option>`).join('');
      city.placeholder = 'Whole country';
    };
    const fillViewHint = () => {
      const v = form.querySelector('[name=view]:checked').value;
      viewHint.textContent = v === 'clean'
        ? 'Clean: your search tab is signed out of Google with no history, the view most people get.'
        : 'My Google: uses your Google sign-in, so results can follow your own history.';
    };
    country.addEventListener('change', () => {
      city.value = '';
      fillCities();
    });
    form.querySelectorAll('[name=view]').forEach((r) => r.addEventListener('change', fillViewHint));

    const values = () => ({
      keywords: form.keywords.value.split('\n').map((k) => k.trim()).filter(Boolean),
      country: country.value,
      city: city.value.trim(),
      sections: [...form.querySelectorAll('[name=sec]:checked')].map((x) => x.value),
      pages: Number(form.querySelector('[name=pages]:checked').value),
      view: form.querySelector('[name=view]:checked').value,
    });
    const setValues = (v) => {
      if (!v) return;
      if (v.country && [...country.options].some((op) => op.value === v.country)) country.value = v.country;
      fillCities();
      if (v.city) city.value = v.city;
      if (Array.isArray(v.sections)) form.querySelectorAll('[name=sec]').forEach((x) => (x.checked = v.sections.includes(x.value)));
      if (v.pages) form.querySelectorAll('[name=pages]').forEach((x) => (x.checked = Number(x.value) === Number(v.pages)));
      if (v.view) form.querySelectorAll('[name=view]').forEach((x) => (x.checked = x.value === v.view));
      if (Array.isArray(v.keywords) && v.keywords.length) form.keywords.value = v.keywords.join('\n');
      fillViewHint();
    };
    const showError = (msg) => {
      errorBox.textContent = msg || '';
      errorBox.hidden = !msg;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = values();
      if (!v.keywords.length) return showError('Add at least one keyword.');
      if (v.keywords.length > 20) return showError('Up to 20 keywords per check. Split bigger lists into several checks.');
      if (!v.sections.length) return showError('Pick at least one thing to read.');
      showError('');
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Starting...';
      chrome.storage.local.set({ [FORM_KEY]: Object.assign({}, v, { keywords: [] }) });
      const res = await chrome.runtime.sendMessage({ type: 'start-check', input: v });
      btn.disabled = false;
      btn.textContent = 'Run check';
      if (!res || res.error) return showError((res && res.error) || 'Could not start the check.');
      form.keywords.value = '';
      if (o.onStarted) o.onStarted(res.id);
    });

    // Icons inside the section chips.
    if (window.SSJIcons) form.querySelectorAll('.toggle [data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', window.SSJIcons[el.dataset.icon] || ''));
    country.value = 'us';
    fillCities();
    fillViewHint();
    chrome.storage.local.get(FORM_KEY).then((got) => setValues(got[FORM_KEY]));
    return { values, setValues, focus: () => form.keywords.focus() };
  }

  window.SSJForm = { mount, esc };
})();
