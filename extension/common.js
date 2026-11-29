// SSJ Serp Checker: small helpers shared by the side panel and the full report page.
(function () {
  const STATUS_TEXT = {
    queued: 'Waiting',
    running: 'Running',
    waiting_human: 'Needs you',
    done: 'Done',
    stopped: 'Stopped',
    failed: 'Failed',
    cancelled: 'Cancelled',
  };

  function checkTitle(c) {
    const k = c.keywords || [];
    return k.length > 1 ? `${k[0]} +${k.length - 1} more` : k[0] || 'Check';
  }

  function checkStatus(c) {
    const done = (c.results || []).filter(Boolean).length;
    const total = (c.searches || []).length;
    if (c.status === 'running' || c.status === 'queued') return `${STATUS_TEXT[c.status]} ${done}/${total}`;
    return STATUS_TEXT[c.status] || c.status;
  }

  function when(ts) {
    const d = new Date(ts);
    const today = new Date();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
    return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
  }

  async function bridgeStatus() {
    try {
      const got = await chrome.storage.session.get('ssj_bridge');
      return got.ssj_bridge || { connected: false };
    } catch (e) {
      return { connected: false };
    }
  }

  function paintStatus(el, textEl, b) {
    el.classList.toggle('on', !!b.connected);
    textEl.textContent = b.connected ? 'Linked to Claude' : 'Standalone';
    el.title = b.connected
      ? 'The SSJ Serp Checker connector in Claude is linked. Claude can run checks here.'
      : 'Works on its own. Add the SSJ Serp Checker connector to Claude Desktop to let Claude run checks here too.';
  }

  window.SSJCommon = { checkTitle, checkStatus, when, bridgeStatus, paintStatus, STATUS_TEXT };
})();
