// Takes the files the app is missing from a Telegram Desktop export of the channel.
//
//   node scripts/from-export.mjs <ChatExport.zip | export folder> [--ids 13,65] [--dry]
//
// 1. Asks the app which posts have sound or video it cannot play yet (or uses --ids).
// 2. Finds each post's file in the export (messages.html links post number → file).
// 3. Shrinks it below Telegram's 20 MB bot limit with ffmpeg, if needed.
// 4. Sends it to /api/upload: the bot keeps the file in Telegram and the app plays it.
//
// Needs: ffmpeg, unzip (for a .zip), and WEBHOOK_SECRET in the environment (or a file path in WEBHOOK_SECRET_FILE).
// Only media files are read; the text of messages is not copied anywhere.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const APP = process.env.APP_URL || 'https://fyc-club.anastasy-petrova.workers.dev';
const KEY = process.env.WEBHOOK_SECRET || (process.env.WEBHOOK_SECRET_FILE && readFileSync(process.env.WEBHOOK_SECRET_FILE, 'utf8').trim());
const LIMIT = 19 * 1024 * 1024; // a little under 20 MB
const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith('--'));
const dry = args.includes('--dry');
const idsArg = args.includes('--ids') ? args[args.indexOf('--ids') + 1].split(',').map(Number) : null;
if (!src || !KEY) {
  console.error('usage: WEBHOOK_SECRET=... node scripts/from-export.mjs <ChatExport.zip | folder> [--ids 13,65] [--dry]');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'fyc-export-'));
let root = src;
if (src.endsWith('.zip')) {
  // Only the page with links and the media folders. Python fixes the Cyrillic names that Mac zips store without the UTF-8 flag.
  const unzip = `
import sys, zipfile, os, re
z = zipfile.ZipFile(sys.argv[1])
for i in z.infolist():
    if i.filename.startswith('__MACOSX') or i.is_dir(): continue
    n = i.filename if i.flag_bits & 0x800 else i.filename.encode('cp437').decode('utf-8', 'replace')
    if not re.search(r'/(messages\\d*\\.html|(voice_messages|files|video_files|round_video_messages|audio_files)/[^/]+)$', n): continue
    dst = os.path.join(sys.argv[2], n); os.makedirs(os.path.dirname(dst), exist_ok=True)
    with z.open(i) as f, open(dst, 'wb') as o:
        while (b := f.read(1 << 20)): o.write(b)
`;
  execFileSync('python3', ['-I', '-c', unzip, src, work], { stdio: 'inherit' });
  root = join(work, readdirSync(work).find((d) => statSync(join(work, d)).isDirectory()));
}

// post number → file inside the export
const byPost = new Map();
for (const page of readdirSync(root).filter((f) => /^messages\d*\.html$/.test(f))) {
  const parts = readFileSync(join(root, page), 'utf8').split(/<div class="message [^"]*" id="message(-?\d+)">/);
  for (let i = 1; i < parts.length; i += 2) {
    const m = parts[i + 1].match(/href="((?:voice_messages|files|video_files|round_video_messages|audio_files)\/[^"]+)"/);
    if (m) byPost.set(Number(parts[i]), decodeURIComponent(m[1]));
  }
}
console.log(`В архиве ${byPost.size} постов с файлами`);

const missing = idsArg
  ? idsArg.map((id) => ({ id, title: '', kind: '' }))
  : await (await fetch(`${APP}/api/missing?key=${KEY}`)).json();
console.log(idsArg ? `Беру посты: ${idsArg.join(", ")}` : `Приложению не хватает: ${missing.length}`);

const report = { done: [], notInExport: [], tooBig: [] };
for (const m of missing) {
  const rel = byPost.get(m.id);
  const file = rel && join(root, rel);
  if (!file || !existsSync(file)) { report.notInExport.push(m); continue; }
  const isVideo = /\.(mp4|mov|webm)$/i.test(file);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString()) || 1;
  let out = file;
  if (statSync(file).size > LIMIT || /\.wav$/i.test(file)) {
    const kbps = Math.floor((LIMIT * 8) / seconds / 1000 * 0.93);
    if (isVideo) {
      if (kbps < 250) { report.tooBig.push({ ...m, minutes: Math.round(seconds / 60) }); continue; }
      out = join(work, `${m.id}.mp4`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', 'scale=-2:min(480\\,ih)', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${kbps - 48}k`, '-c:a', 'aac', '-b:a', '48k', '-ac', '1', '-movflags', '+faststart', out]);
    } else if (kbps < 32) {
      out = join(work, `${m.id}.ogg`); // long talks: Opus keeps speech clear at low bitrates
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-ac', '1', '-c:a', 'libopus', '-b:a', `${Math.max(kbps, 16)}k`, '-application', 'voip', out]);
    } else {
      out = join(work, `${m.id}.m4a`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-ac', '1', '-c:a', 'aac', '-b:a', `${Math.min(kbps, 96)}k`, '-movflags', '+faststart', out]);
    }
  }
  const name = out === file ? `${m.id}.${file.split('.').pop()}` : out.split('/').pop();
  if (dry) { report.done.push({ ...m, file: rel, size: statSync(out).size }); continue; }
  const res = await fetch(`${APP}/api/upload?key=${KEY}&id=${m.id}&name=${encodeURIComponent(name)}`, { method: 'POST', body: readFileSync(out) });
  report.done.push({ ...m, file: rel, result: await res.json() });
}

rmSync(work, { recursive: true, force: true });
console.log(JSON.stringify(report, null, 2));
if (report.tooBig.length) console.log('Слишком длинные видео: загрузи их на YouTube «по ссылке» и поставь ссылку в админке.');
