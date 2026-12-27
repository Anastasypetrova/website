import { STATIC } from './static.gen';

const cache = new Map<string, Uint8Array>();
const bytes = (path: string) => {
  let b = cache.get(path);
  if (!b) {
    b = Uint8Array.from(atob(STATIC[path][1]), (c) => c.charCodeAt(0));
    cache.set(path, b);
  }
  return b;
};

/** Serves the built app. Unknown paths get index.html, so the app opens on any link. */
export function serveStatic(req: Request): Response {
  let path = new URL(req.url).pathname;
  if (!STATIC[path]) path = '/index.html';
  if (!STATIC[path]) return new Response('Not found', { status: 404 });
  const hashed = path.startsWith('/assets/');
  return new Response(bytes(path), {
    headers: {
      'content-type': STATIC[path][0],
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
    }
  });
}
