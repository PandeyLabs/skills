// Verify the interactive Jupyter kernel works on a Lambda MicroVM.
//
// MicroVM auth differs by protocol:
//   HTTP      -> X-aws-proxy-auth header
//   WebSocket -> subprotocols:
//                  lambda-microvms
//                  lambda-microvms.authentication.<token>
//                  lambda-microvms.port.8080
//
// Usage: ENDPOINT=<host> TOKEN=<jwe> node ws-test.mjs
// Expect: "kernel replied: {...42...}"
import https from 'node:https';
import crypto from 'node:crypto';

const ENDPOINT = (process.env.ENDPOINT || '').trim();
const TOKEN = (process.env.TOKEN || '').trim();
if (!ENDPOINT || !TOKEN) { console.error('set ENDPOINT and TOKEN'); process.exit(1); }

const post = (path, body) => new Promise((res, rej) => {
  const data = Buffer.from(JSON.stringify(body));
  const r = https.request(`https://${ENDPOINT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': data.length,
               'x-aws-proxy-auth': TOKEN, 'x-aws-proxy-port': '8080' },
  }, (p) => { let b = ''; p.on('data', c => b += c); p.on('end', () => res(JSON.parse(b || '{}'))); });
  r.on('error', rej); r.write(data); r.end();
});

function send(sock, obj) {
  const payload = Buffer.from(JSON.stringify(obj));
  const len = payload.length;
  const header = len < 126 ? Buffer.from([0x81, 0x80 | len])
    : (() => { const h = Buffer.alloc(4); h[0] = 0x81; h[1] = 0x80 | 126; h.writeUInt16BE(len, 2); return h; })();
  const mask = crypto.randomBytes(4);
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
  sock.write(Buffer.concat([header, mask, masked]));
}
function parseFrames(buf, onMsg) {
  let off = 0;
  while (off + 2 <= buf.length) {
    let len = buf[off + 1] & 0x7f, p = off + 2;
    if (len === 126) { len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { len = Number(buf.readBigUInt64BE(p)); p += 8; }
    if (p + len > buf.length) break;
    if ((buf[off] & 0x0f) === 0x1) onMsg(buf.slice(p, p + len).toString());
    off = p + len;
  }
  return buf.slice(off);
}

const kernel = await post('/api/kernels', {});
console.log('kernel:', kernel.id);

const myId = crypto.randomUUID();
const req = https.request(`https://${ENDPOINT}/api/kernels/${kernel.id}/channels`, {
  headers: {
    Connection: 'Upgrade', Upgrade: 'websocket',
    'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
    'Sec-WebSocket-Protocol': [
      'lambda-microvms',
      `lambda-microvms.authentication.${TOKEN}`,
      'lambda-microvms.port.8080',
    ].join(', '),
  },
});
req.on('upgrade', (res, sock) => {
  console.log('WS upgrade -> HTTP', res.statusCode);
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = parseFrames(Buffer.concat([buf, chunk]), (txt) => {
      const m = JSON.parse(txt);
      if (m.parent_header?.msg_id !== myId) return;
      if (m.msg_type === 'stream' || m.msg_type === 'execute_result') {
        console.log('kernel replied:', JSON.stringify(m.content));
        sock.end(); process.exit(0);
      }
    });
  });
  send(sock, {
    header: { msg_id: myId, username: 'u', session: 's', msg_type: 'execute_request', version: '5.3' },
    parent_header: {}, metadata: {},
    content: { code: 'print(6*7)', silent: false, store_history: true, user_expressions: {}, allow_stdin: false },
    channel: 'shell',
  });
});
req.on('error', e => { console.error('err', e.message); process.exit(1); });
req.end();
setTimeout(() => { console.error('timeout'); process.exit(2); }, 20000);
