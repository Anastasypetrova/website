// Uploads old podcasts from a Telegram Desktop export into the private AUDIO bucket,
// so members can listen to them inside the app.
//
//   node scripts/upload-audio.mjs "<path to the export folder with result.json>"
//
// Only posts that are in the library as audio without sound are uploaded.
// Safe to run again: what is already uploaded is skipped.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'result.json'))) {
  console.error('Укажи папку выгрузки, в которой лежит result.json');
  process.exit(1);
}

const wrangler = (args) => execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

const out = JSON.parse(wrangler(['d1', 'execute', 'fyc', '--remote', '--json', '--command', "SELECT id FROM materials WHERE kind = 'audio' AND r2_key = ''"]));
const wanted = new Set(out[0].results.map((r) => r.id));
console.log(`В библиотеке подкастов без звука: ${wanted.size}`);

const exp = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
const dur = (s) => (!s ? '' : s >= 3600 ? `${Math.floor(s / 3600)} ч ${Math.round((s % 3600) / 60)} мин` : s >= 1200 ? `${Math.round(s / 60)} мин` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const sql = [];
let missing = 0;

for (const m of exp.messages || []) {
  if (!wanted.has(m.id) || !m.file) continue;
  const path = join(dir, m.file);
  if (!existsSync(path)) {
    missing++;
    continue;
  }
  const key = `audio/${m.id}${extname(m.file) || '.ogg'}`;
  const mime = m.mime_type || 'audio/ogg';
  console.log(`↑ ${m.id}  ${m.file}`);
  wrangler(['r2', 'object', 'put', `fyc-audio/${key}`, '--file', path, '--content-type', mime, '--remote']);
  sql.push(`UPDATE materials SET r2_key = '${key}', mime = '${mime.replace(/'/g, '')}', dur = CASE WHEN dur = '' THEN '${dur(m.duration_seconds)}' ELSE dur END WHERE id = ${m.id};`);
  wanted.delete(m.id);
}

if (sql.length) {
  const f = join(mkdtempSync(join(tmpdir(), 'fyc-')), 'audio.sql');
  writeFileSync(f, sql.join('\n'));
  wrangler(['d1', 'execute', 'fyc', '--remote', '--file', f]);
}
console.log(`Готово: загружено ${sql.length}.`);
if (missing) console.log(`${missing} файлов нет в папке: в выгрузке не стояла галочка «Голосовые сообщения» или «Аудиофайлы».`);
if (wanted.size) console.log(`Не нашлось в выгрузке: ${[...wanted].join(', ')}`);
