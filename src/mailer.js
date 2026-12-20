'use strict';
// A small, dependency-free SMTP client (implicit TLS on 465, STARTTLS on 587/25).
// Optional: Scealta works fine without email — notifications also appear in the app.
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');

function createConnection({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const sock = secure
      ? tls.connect({ host, port, servername: host }, () => resolve(sock))
      : net.connect({ host, port }, () => resolve(sock));
    sock.once('error', reject);
    sock.setTimeout(20000, () => sock.destroy(new Error('SMTP timeout')));
  });
}

function reader(sock) {
  let buf = '';
  const waiters = [];
  const onData = (d) => {
    buf += d.toString('utf8');
    for (;;) {
      // A full reply ends with a line "NNN text" (space, not dash, after the code).
      const m = /(^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(buf);
      if (!m) break;
      const end = m.index + m[0].length;
      const reply = buf.slice(0, end);
      buf = buf.slice(end);
      const w = waiters.shift();
      if (w) w(reply); else break;
    }
  };
  sock.on('data', onData);
  return {
    next: () => new Promise((res) => waiters.push(res)),
    detach: () => sock.off('data', onData),
  };
}

async function sendMail(cfg, { to, subject, text }) {
  const port = Number(cfg.port) || 587;
  const secure = port === 465;
  let sock = await createConnection({ host: cfg.host, port, secure });
  let r = reader(sock);
  const cmd = async (line, expect) => {
    if (line != null) sock.write(line + '\r\n');
    const reply = await r.next();
    const lines = reply.trim().split('\r\n');
    const code = Number(lines[lines.length - 1].slice(0, 3));
    if (expect && !expect.includes(code)) throw new Error(`SMTP error: ${reply.trim()}`);
    return reply;
  };
  await cmd(null, [220]);
  let ehlo = await cmd('EHLO scealta.local', [250]);
  if (!secure && /STARTTLS/i.test(ehlo)) {
    await cmd('STARTTLS', [220]);
    r.detach();
    sock = await new Promise((resolve, reject) => {
      const t = tls.connect({ socket: sock, servername: cfg.host }, () => resolve(t));
      t.once('error', reject);
    });
    r = reader(sock);
    ehlo = await cmd('EHLO scealta.local', [250]);
  }
  if (cfg.user) {
    await cmd('AUTH LOGIN', [334]);
    await cmd(Buffer.from(cfg.user).toString('base64'), [334]);
    await cmd(Buffer.from(cfg.pass || '').toString('base64'), [235]);
  }
  const from = cfg.from || cfg.user;
  await cmd(`MAIL FROM:<${from.replace(/^.*<|>.*$/g, '')}>`, [250]);
  await cmd(`RCPT TO:<${to}>`, [250, 251]);
  await cmd('DATA', [354]);
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@scealta>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  const body = Buffer.from(text).toString('base64').replace(/(.{76})/g, '$1\r\n');
  await cmd(headers.join('\r\n') + '\r\n\r\n' + body + '\r\n.', [250]);
  sock.write('QUIT\r\n');
  sock.end();
}

module.exports = { sendMail };
