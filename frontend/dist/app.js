import { GetStatus, StartDownload, GetDownloadStatus } from "/bindings/ytdlp-minimal/appservice.js";

const result = document.querySelector('#result');
const output = document.querySelector('#output');
const download = document.querySelector('#download');
const url = document.querySelector('#url');
const tools = document.querySelector('#tools');
let ready = false;
let starting = false;
let running = false;
let polling = false;

function updateControls() {
  download.disabled = !ready || starting || running;
  url.disabled = starting || running;
}

async function refresh() {
  try {
    const s = await GetStatus();
    const items = [["yt-dlp.exe", s.ytdlp], ["ffmpeg.exe", s.ffmpeg], ["ffprobe.exe", s.ffprobe]];
    ready = items.every(([, ok]) => ok);
    tools.replaceChildren(...items.map(([name, ok]) => {
      const row = document.createElement('div');
      row.className = 'tool';
      const label = document.createElement('span');
      label.textContent = name;
      const state = document.createElement('strong');
      state.className = ok ? 'ok' : 'bad';
      state.textContent = ok ? 'Найден' : 'Не найден';
      row.append(label, state);
      return row;
    }));
    if (!starting && !running) result.textContent = ready ? 'Готово к загрузке.' : 'Проверь папку data/tools.';
  } catch (e) {
    ready = false;
    result.textContent = 'Ошибка связи с Go: ' + String(e);
  } finally {
    updateControls();
  }
}

async function poll() {
  if (polling || starting) return;
  polling = true;
  try {
    const s = await GetDownloadStatus();
    running = s.state === 'running';
    if (s.output) {
      output.hidden = false;
      if (output.textContent !== s.output) {
        output.textContent = s.output;
        output.scrollTop = output.scrollHeight;
      }
    }
    if (s.state === 'running') result.textContent = 'Загрузка и обработка видео...';
    if (s.state === 'done') result.textContent = 'Готово. Проверь папку Downloads.';
    if (s.state === 'failed') result.textContent = 'Ошибка: ' + s.error;
  } catch (e) {
    result.textContent = 'Не удалось получить статус: ' + String(e);
  } finally {
    polling = false;
    updateControls();
  }
}

document.querySelector('#download-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!ready || starting || running) return;
  starting = true;
  updateControls();
  output.hidden = true;
  output.textContent = '';
  result.textContent = 'Запуск yt-dlp...';
  try {
    await StartDownload(url.value.trim());
    running = true;
  } catch (e) {
    result.textContent = 'Не удалось начать загрузку: ' + String(e);
  } finally {
    starting = false;
    updateControls();
  }
  if (running) await poll();
});

document.querySelector('#check').addEventListener('click', refresh);
refresh().then(poll);
setInterval(poll, 750);
