import http from 'node:http';
const store = new Map();
http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    const k = req.url.split('?')[0];
    if (req.method === 'PUT') { store.set(k, Buffer.concat(chunks)); res.writeHead(200, { ETag: '"x"' }); return res.end(); }
    if (req.method === 'GET' && store.has(k)) { res.writeHead(200); return res.end(store.get(k)); }
    if (req.method === 'DELETE') { store.delete(k); res.writeHead(204); return res.end(); }
    res.writeHead(404); res.end();
  });
}).listen(9000);
