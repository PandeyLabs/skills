// Browser front-proxy for a Lambda MicroVM endpoint.
//
// A browser can't attach X-aws-proxy-auth (HTTP) or the lambda-microvms
// WebSocket subprotocols. This local proxy terminates the browser connection
// and re-issues it to the HTTPS MicroVM endpoint with auth injected:
//   - HTTP:      add X-aws-proxy-auth + X-aws-proxy-port headers
//   - WebSocket: prepend lambda-microvms subprotocols to Sec-WebSocket-Protocol,
//                preserving Jupyter's own subprotocol so negotiation works.
//
// Usage: ENDPOINT=<host> TOKEN=<jwe> [PORT=3000] node browser-proxy.mjs
//        then open http://127.0.0.1:3000/lab
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

const ENDPOINT = (process.env.ENDPOINT || '').trim();
const TOKEN = (process.env.TOKEN || '').trim();
const PORT = Number(process.env.PORT || 3000);
if (!ENDPOINT || !TOKEN) { console.error('set ENDPOINT and TOKEN'); process.exit(1); }

// plain HTTP -> HTTPS upstream with auth header
const server = http.createServer((creq, cres) => {
  const headers = { ...creq.headers, host: ENDPOINT,
    'x-aws-proxy-auth': TOKEN, 'x-aws-proxy-port': '8080' };
  const preq = https.request({ host: ENDPOINT, port: 443, method: creq.method,
    path: creq.url, headers }, (pres) => {
    cres.writeHead(pres.statusCode, pres.headers);
    pres.pipe(cres);
  });
  preq.on('error', (e) => { cres.writeHead(502); cres.end('proxy error: ' + e.message); });
  creq.pipe(preq);
});

// WebSocket upgrade -> TLS socket to upstream, inject subprotocols
server.on('upgrade', (creq, csock, head) => {
  const usock = tls.connect({ host: ENDPOINT, port: 443, servername: ENDPOINT }, () => {
    const existing = creq.headers['sec-websocket-protocol'];
    const protos = [
      'lambda-microvms',
      `lambda-microvms.authentication.${TOKEN}`,
      'lambda-microvms.port.8080',
    ];
    if (existing) protos.push(existing);
    const headers = { ...creq.headers, host: ENDPOINT,
      'sec-websocket-protocol': protos.join(', ') };
    let raw = `${creq.method} ${creq.url} HTTP/1.1\r\n`;
    for (const [k, v] of Object.entries(headers)) raw += `${k}: ${v}\r\n`;
    raw += '\r\n';
    usock.write(raw);
    if (head && head.length) usock.write(head);
    usock.pipe(csock);
    csock.pipe(usock);
  });
  usock.on('error', () => csock.destroy());
  csock.on('error', () => usock.destroy());
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`browser proxy: http://127.0.0.1:${PORT}/lab  ->  https://${ENDPOINT} (auth injected)`);
});
