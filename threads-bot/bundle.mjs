/**
 * Bundles the Worker into one file that can be pasted straight into the
 * Cloudflare dashboard editor — no terminal and no wrangler on the other end.
 *
 *   npm run bundle   ->   threads-bot/worker.js
 *
 * The result is committed, so that it can be opened by a plain link and copied
 * into the editor from any browser. `npm test` fails if it is out of date.
 */
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

export async function bundle() {
  const out = await build({
    entryPoints: [here + 'src/index.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    minify: false, // readable in the dashboard editor, and size is not a concern
    charset: 'utf8', // keep the Russian texts readable there too
    logLevel: 'error',
  });
  return out.outputFiles[0].text;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(here + 'worker.js', await bundle());
  console.log('threads-bot/worker.js готов — вставляется в редактор Cloudflare целиком');
}
