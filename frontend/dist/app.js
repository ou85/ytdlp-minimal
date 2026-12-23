import { GetStatus } from "/bindings/ytdlp-minimal/appservice.js";
const result=document.querySelector('#result');
async function refresh(){
 try {
  const s=await GetStatus();
  const items=[["yt-dlp.exe",s.ytdlp],["ffmpeg.exe",s.ffmpeg],["ffprobe.exe",s.ffprobe]];
  document.querySelector('#tools').replaceChildren(...items.map(([name,ok])=>{
   const row=document.createElement('div');row.className='tool';
   const label=document.createElement('span');label.textContent=name;
   const state=document.createElement('strong');state.className=ok?'ok':'bad';state.textContent=ok?'Найден':'Не найден';
   row.append(label,state);return row;
  }));
  result.textContent=`Go отвечает! Версия: ${s.version}`;
 } catch(e) { result.textContent='Ошибка связи с Go: '+String(e); document.querySelector('#tools').textContent='Не удалось получить статус'; }
}
document.querySelector('#check').addEventListener('click',refresh);
refresh();
