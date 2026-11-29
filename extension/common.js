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

  // ---------- SSJ YouTube Transcript (a separate, optional extension) ----------
  // Its fixed ID, so the ranking videos can be sent to it in one click.
  const TRANSCRIPT_ID = 'mlkjhkilfckmgiebhdbjfbocglbnodli';
  const TRANSCRIPT_HOME = 'https://github.com/SundarShyamJha/ssj-youtube-transcript#install';
  const YT = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?|shorts\/|live\/)|youtu\.be\/)/;

  function youtubeLinks(rows) {
    return [...new Set((rows || []).map((r) => r && r.url).filter((u) => u && YT.test(u)))];
  }

  /** Sends the YouTube videos in a list to SSJ YouTube Transcript. Opens its page if it is not installed. */
  async function sendToTranscripts(rows, title) {
    const links = youtubeLinks(rows);
    if (!links.length) return { error: 'No YouTube videos in this section.' };
    try {
      const r = await chrome.runtime.sendMessage(TRANSCRIPT_ID, { type: 'ssj-transcripts', title, links });
      if (r && r.id) return { ok: true, count: links.length };
      return { error: (r && r.error) || 'SSJ YouTube Transcript did not answer.' };
    } catch (e) {
      chrome.tabs.create({ url: TRANSCRIPT_HOME });
      return { missing: true };
    }
  }

  function transcriptsNote(r) {
    if (r.ok) return `${r.count} video${r.count > 1 ? 's' : ''} sent to SSJ YouTube Transcript`;
    if (r.missing) return 'Install SSJ YouTube Transcript to read these videos';
    return r.error;
  }

  window.SSJCommon = { checkTitle, checkStatus, when, bridgeStatus, paintStatus, STATUS_TEXT, youtubeLinks, sendToTranscripts, transcriptsNote };
})();
