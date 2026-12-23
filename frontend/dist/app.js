const result = document.querySelector('#result');
const output = document.querySelector('#output');
const download = document.querySelector('#download');
const url = document.querySelector('#url');
const quality = document.querySelector('#quality');
const format = document.querySelector('#format');
const formatHint = document.querySelector('#format-hint');
const tools = document.querySelector('#tools');
const check = document.querySelector('#check');
const update = document.querySelector('#update');
const version = document.querySelector('#version');
const updateResult = document.querySelector('#update-result');
const updateOutput = document.querySelector('#update-output');

let api;
let ready = false;
let hasYTDLP = false;
let starting = false;
let running = false;
let polling = false;
let connecting = false;
let versionChecking = false;
let lastJob = '';
let jobKind = '';

function updateControls() {
  download.disabled = !ready || starting || running || connecting || versionChecking;
  url.disabled = starting || running;
  quality.disabled = starting || running || format.value === 'mp3';
  format.disabled = starting || running;
  update.disabled = !hasYTDLP || starting || running || connecting || versionChecking;
  check.disabled = connecting || starting || running || versionChecking;
}

const formatHints = {
  auto: 'Uses the best available source streams within the selected quality.',
  mp4: 'Uses available MP4 video and M4A audio streams without video re-encoding.',
  mkv: 'Merges video and audio into MKV without video re-encoding.',
  webm: 'Uses available WebM video and audio streams without video re-encoding.',
  mp3: 'Extracts audio as MP3. Video resolution does not apply.',
};

function updateFormat() {
  download.textContent = format.value === 'mp3' ? 'Download audio' : 'Download video';
  formatHint.textContent = formatHints[format.value] || '';
  updateControls();
}

async function withTimeout(promise, label, ms = 10000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

function renderTools(s) {
  hasYTDLP = !!s.ytdlp;
  const items = [['yt-dlp.exe', s.ytdlp], ['ffmpeg.exe', s.ffmpeg], ['ffprobe.exe', s.ffprobe]];
  ready = items.every(([, ok]) => ok);
  document.querySelector('#tool-count').textContent = items.filter(([, ok]) => ok).length + '/3 ready';
  tools.replaceChildren(...items.map(([name, ok]) => {
    const row = document.createElement('div');
    row.className = 'tool';
    const label = document.createElement('span');
    label.textContent = name;
    const state = document.createElement('strong');
    state.className = ok ? 'ok' : 'bad';
    state.textContent = ok ? 'Found' : 'Not found';
    row.append(label, state);
    return row;
  }));
}

async function refreshVersion() {
  if (!hasYTDLP) {
    version.textContent = 'yt-dlp version: not available';
    return;
  }
  versionChecking = true;
  updateControls();
  version.textContent = 'yt-dlp version: checking...';
  try {
    const value = await withTimeout(api.GetYTDLPVersion(), 'Version check');
    version.textContent = 'yt-dlp version: ' + value;
  } catch (error) {
    version.textContent = 'yt-dlp version: ' + describeError(error);
  } finally {
    versionChecking = false;
    updateControls();
  }
}

async function refresh() {
  if (connecting) return;
  connecting = true;
  updateControls();
  try {
    if (!api) {
      api = await withTimeout(import('./bindings/ytdlp-minimal/appservice.js'), 'Wails bindings');
    }
    if (!window.settingsLoaded) {
      const settings = await api.GetSettings();
      const resolvedTheme = settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      applyTheme(resolvedTheme);
      document.querySelectorAll('[data-theme-choice]').forEach(button => { button.disabled = false; });
      quality.value = settings.quality || 'best'; format.value = settings.format || 'auto';
      window.settingsLoaded = true; updateFormat();
      if (settings.theme !== resolvedTheme) saveSettings();
    }
    const s = await withTimeout(api.GetStatus(), 'Tool check');
    renderTools(s);
    if (!starting && !running) result.textContent = ready ? 'Ready to download.' : 'Check the data/tools folder.';
    const versionRefreshed = await poll();
    if (!running && !versionRefreshed) await refreshVersion();
  } catch (error) {
    ready = false;
    hasYTDLP = false;
    result.textContent = 'Connection error: ' + describeError(error);
    tools.textContent = 'Unable to check local tools.';
  } finally {
    connecting = false;
    updateControls();
  }
}

async function poll() {
  if (!api || polling || starting) return;
  polling = true;
  try {
    const s = await withTimeout(api.GetDownloadStatus(), 'Download status');
    jobKind = s.operation || jobKind;
    running = s.state === 'running';
    const isUpdate = s.operation === 'update';
    const log = isUpdate ? updateOutput : output;
    const status = isUpdate ? updateResult : result;
    if (s.output && log.textContent !== s.output) {
      log.hidden = false;
      log.textContent = s.output;
      log.scrollTop = log.scrollHeight;
    }
    const match = (s.output || '').match(/\[download\]\s+([\d.]+)%[^\r\n]*/g);
    const progress = document.querySelector('#progress');
    progress.hidden = !running || isUpdate || !match;
    document.querySelector('#progress-detail').textContent = !progress.hidden ? match[match.length - 1].replace('[download]', '').trim() : '';
    if (!progress.hidden) progress.value = parseFloat(match[match.length - 1].match(/([\d.]+)%/)[1]);
    if (s.state === 'failed') document.querySelector(isUpdate ? '#local-tools' : '#activity').open = true;
    if (s.state === 'running') status.textContent = isUpdate ? 'Checking for updates...' : 'Downloading and processing video...';
    if (s.state === 'done') status.textContent = isUpdate ? 'Update check complete.' : 'Download complete. Check the Downloads folder.';
    if (s.state === 'failed') status.textContent = (isUpdate ? 'Update failed: ' : 'Download failed: ') + s.error;
    const jobKey = `${s.logFile}:${s.state}`;
    if (isUpdate && (s.state === 'done' || s.state === 'failed') && lastJob !== jobKey) {
      lastJob = jobKey;
      const current = await withTimeout(api.GetStatus(), 'Tool check');
      renderTools(current);
      await refreshVersion();
      return true;
    }
  } catch (error) {
    (jobKind === 'update' ? updateResult : result).textContent = 'Status error: ' + describeError(error);
  } finally {
    polling = false;
    updateControls();
  }
}

document.querySelector('#download-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!api || !ready || starting || running || connecting || versionChecking) return;
  jobKind = 'download';
  starting = true;
  updateControls();
  output.hidden = true;
  output.textContent = '';
  result.textContent = 'Starting yt-dlp...';
  try {
    await withTimeout(api.StartDownload(url.value.trim(), format.value === 'mp3' ? 'best' : quality.value, format.value), 'Start download');
    running = true;
  } catch (error) {
    result.textContent = 'Unable to start download: ' + describeError(error);
  } finally {
    starting = false;
    updateControls();
  }
  if (running) await poll();
});

format.addEventListener('change', updateFormat);

check.addEventListener('click', refresh);
update.addEventListener('click', async () => {
  if (!api || !hasYTDLP || starting || running || connecting || versionChecking) return;
  jobKind = 'update';
  starting = true;
  updateControls();
  updateOutput.hidden = true;
  updateOutput.textContent = '';
  updateResult.textContent = 'Starting yt-dlp updater...';
  try {
    await withTimeout(api.StartUpdate(), 'Start update');
    running = true;
  } catch (error) {
    updateResult.textContent = 'Unable to start update: ' + describeError(error);
  } finally {
    starting = false;
    updateControls();
  }
  if (running) await poll();
});
updateFormat();
refresh();
setInterval(() => { if (running) poll(); }, 750);

let settingsSaveQueue = Promise.resolve();
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme)));
}
function saveSettings() {
  if (!api || !window.settingsLoaded) return;
  const settings = {theme: document.documentElement.dataset.theme, quality: quality.value, format: format.value};
  settingsSaveQueue = settingsSaveQueue.then(() => api.SaveSettings(settings)).catch(error => { result.textContent = 'Unable to save settings: ' + describeError(error); });
}
document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => { applyTheme(button.dataset.themeChoice); saveSettings(); }));
quality.addEventListener('change', saveSettings);
format.addEventListener('change', saveSettings);
document.querySelector('#paste').addEventListener('click', async () => { try { url.value = await navigator.clipboard.readText(); } catch (error) { result.textContent = 'Clipboard unavailable: ' + describeError(error); } });
document.querySelector('#open-downloads').addEventListener('click', async () => { try { await api.OpenDownloads(); } catch (error) { result.textContent = 'Unable to open Downloads: ' + describeError(error); } });

