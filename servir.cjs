const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary'
};

http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    if (parts[0] === 'release' || parts.some(part => part.startsWith('.') || /[\\:]/.test(part))) {
      response.writeHead(404).end();
      return;
    }
    const file = path.join(__dirname, ...(parts.length ? parts : ['index.html']));
    const bytes = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' }).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
}).listen(8000, 'localhost', () => console.log('RIFF · http://localhost:8000/'));
