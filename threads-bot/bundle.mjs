/**
 * Bundles the Worker into one file that can be pasted straight into the
 * Cloudflare dashboard editor — no terminal and no wrangler on the other end.
 *
 *   npm run bundle   ->   threads-bot/dist/worker.js
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
await build({
  entryPoints: [here + 'src/index.ts'],
  outfile: here + 'dist/worker.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: false, // readable in the dashboard editor, and size is not a concern
  charset: 'utf8', // keep the Russian texts readable there too
  logLevel: 'error',
});
console.log('threads-bot/dist/worker.js готов — вставляется в редактор Cloudflare целиком');
