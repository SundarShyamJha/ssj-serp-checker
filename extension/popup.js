// SSJ Serp Checker: popup.
/* global SSJForm, SSJCommon */
const appUrl = (hash) => chrome.runtime.getURL(`app.html${hash ? `#${hash}` : ''}`);
const openApp = async (hash) => {
  await chrome.tabs.create({ url: appUrl(hash) });
  window.close();
};

SSJForm.mount(document.getElementById('form'), { compact: true, onStarted: (id) => openApp(`check=${id}`) });
document.getElementById('open-app').addEventListener('click', (e) => {
  e.preventDefault();
  openApp('');
});

async function paint() {
  SSJCommon.paintStatus(document.getElementById('status'), document.getElementById('status-text'), await SSJCommon.bridgeStatus());
  const got = await chrome.storage.local.get('ssj_checks');
  const list = (got.ssj_checks || []).slice(0, 3);
  const box = document.getElementById('recent-list');
  document.getElementById('recent').hidden = !list.length;
  box.innerHTML = '';
  for (const c of list) {
    const b = document.createElement('button');
    b.className = 'item';
    b.innerHTML = `<span><b></b><small></small></span><span class="st"></span>`;
    b.querySelector('b').textContent = SSJCommon.checkTitle(c);
    b.querySelector('small').textContent = `${c.label || ''} · ${SSJCommon.when(c.created)}${c.source === 'claude' ? ' · from Claude' : ''}`;
    b.querySelector('.st').textContent = SSJCommon.checkStatus(c);
    if (['queued', 'running', 'waiting_human'].includes(c.status)) b.querySelector('.st').classList.add('live');
    b.addEventListener('click', () => openApp(`check=${c.id}`));
    box.appendChild(b);
  }
}
paint();
chrome.storage.onChanged.addListener(paint);
