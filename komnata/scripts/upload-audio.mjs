// Uploads all the club's audio into the app in one go (first fill).
//
//   UPLOAD_KEY=<WEBHOOK_SECRET> node scripts/upload-audio.mjs https://komnata-app.<name>.workers.dev "/path/Практики Samadhi Club"
//
// The folder is the club export: "1 Авторские практики", "2 Послания на день", ...
// Which file goes to which practice is in scripts/practices.json. Only practices without audio are uploaded,
// so it is safe to run again after an error. Telegram gives bots files up to 20 MB: a bigger file,
// or one that is not really mp3, is re-encoded with ffmpeg if it is installed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [app, folder] = process.argv.slice(2);
const key = process.env.UPLOAD_KEY;
if (!app || !folder || !key) {
  console.log('Как запустить:\n  UPLOAD_KEY=<WEBHOOK_SECRET> node scripts/upload-audio.mjs <адрес приложения> "<папка Практики Samadhi Club>"');
  process.exit(1);
}
const base = app.replace(/\/$/, '');
const LIMIT = 19.5 * 1024 * 1024;
const list = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'practices.json'), 'utf8'));

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const isMp3 = (buf) => (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
const tmp = mkdtempSync(join(tmpdir(), 'komnata-'));

const res = await fetch(`${base}/api/import`, { headers: { 'x-upload-key': key } });
if (!res.ok) { console.log('Приложение не пускает:', res.status, await res.text()); process.exit(1); }
const missing = new Set((await res.json()).map((m) => m.id));
console.log(`Без аудио в приложении: ${missing.size}`);

let ok = 0, bad = 0;
for (const { id, source } of list) {
  if (!missing.has(id)) continue;
  let file = join(folder, source.split('/').slice(1).join('/'));
  if (!existsSync(file)) file = join(folder, source);
  if (!existsSync(file)) { console.log(`✗ ${id}: не нашла файл ${source}`); bad++; continue; }
  let buf = readFileSync(file);
  if (statSync(file).size > LIMIT || !isMp3(buf)) {
    if (!hasFfmpeg) { console.log(`✗ ${id}: файл больше 20 МБ или не mp3, а ffmpeg не установлен. ${source}`); bad++; continue; }
    const out = join(tmp, `${id}.mp3`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-map_metadata', '-1', '-map', '0:a', '-c:a', 'libmp3lame', '-b:a', '96k', out]);
    buf = readFileSync(out);
  }
  const name = source.split('/').pop();
  const r = await fetch(`${base}/api/import?id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'x-upload-key': key, 'content-type': 'audio/mpeg' }, body: buf,
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok) { console.log(`✓ ${name}`); ok++; } else { console.log(`✗ ${name}: ${d.error || r.status}`); bad++; }
}
console.log(`\nГотово: загружено ${ok}${bad ? `, не получилось ${bad}` : ''}.`);
