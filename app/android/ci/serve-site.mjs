// A tiny web server for the app's on-device test. It serves the built PCBB
// website (app/web/dist) the way the real one does: any address that is not a
// file gets index.html, so React can show the right screen.
//
// There is no API behind it on purpose. Every /api/ request gets an error,
// and the home page is built to cope with that. The test is about the app's
// shell (does it open, does it explain a dead server), not about PCBB's data.
//
// It prints one line per request with the browser name, so the test can check
// that the app announces itself as "PCBBAndroid".
//
//   node serve-site.mjs <folder> [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 8080);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  console.log(`${request.method} ${path} browser="${request.headers['user-agent'] ?? ''}"`);

  if (path.startsWith('/api/')) {
    response.writeHead(503, { 'Content-Type': 'application/json' });
    response.end('{"error":"There is no API in this test"}');
    return;
  }

  const file = resolve(join(root, path));
  const insideRoot = file === root || file.startsWith(root + sep);
  const isAsset = extname(file) !== '';
  try {
    if (!insideRoot) throw new Error('outside the folder');
    const body = await readFile(isAsset ? file : join(root, 'index.html'));
    response.writeHead(200, { 'Content-Type': types[extname(isAsset ? file : 'index.html')] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain' });
    response.end('Not found');
  }
}).listen(port, '0.0.0.0', () => console.log(`Serving ${root} on port ${port}`));
