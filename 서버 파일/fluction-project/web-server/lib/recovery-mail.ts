import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

type Message = { to: string; subject: string; text: string; html: string };
type Socket = net.Socket | tls.TLSSocket;

export const recoveryMailTestSink: Message[] = [];

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Recovery mail is not configured: ${name}`);
  return value;
}

export function assertRecoveryMailConfigured() {
  if (process.env.NODE_ENV === 'test' && process.env.RECOVERY_MAIL_TRANSPORT === 'test') return;
  for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM_EMAIL']) required(name);
}

function encodeWord(value: string) {
  return `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
}
function wrapBase64(value: string) {
  return Buffer.from(value).toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';
}
function safeAddress(value: string) {
  if (!/^[^\r\n<>]+@[^\r\n<>]+$/.test(value)) throw new Error('Invalid mail address');
  return value;
}
function buildMime(message: Message) {
  const fromEmail = safeAddress(required('SMTP_FROM_EMAIL'));
  const fromName = process.env.SMTP_FROM_NAME?.trim() || 'FLUCTION';
  const boundary = `fluction-${randomBytes(12).toString('hex')}`;
  return [
    `From: ${encodeWord(fromName)} <${fromEmail}>`,
    `To: <${safeAddress(message.to)}>`,
    `Subject: ${encodeWord(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@fluction.local>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '', wrapBase64(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '', wrapBase64(message.html),
    `--${boundary}--`, '',
  ].join('\r\n');
}

class ReplyReader {
  private buffer = '';
  private lines: string[] = [];
  private waiters: Array<() => void> = [];
  constructor(private socket: Socket) {
    socket.setEncoding('utf8');
    socket.on('data', chunk => {
      this.buffer += chunk;
      let end;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        this.lines.push(this.buffer.slice(0, end + 1).trimEnd());
        this.buffer = this.buffer.slice(end + 1);
      }
      this.waiters.splice(0).forEach(resolve => resolve());
    });
  }
  async reply(expected: number) {
    const collected: string[] = [];
    while (true) {
      if (!this.lines.length) await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SMTP response timeout')), 10_000);
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
      const line = this.lines.shift();
      if (!line) continue;
      collected.push(line);
      if (/^\d{3} /.test(line)) {
        const code = Number(line.slice(0, 3));
        if (code !== expected) throw new Error(`SMTP rejected command: ${code}`);
        return collected.join('\n');
      }
    }
  }
  detach() { this.socket.removeAllListeners('data'); }
}

function connectPlain(host: string, port: number) {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(15_000, () => socket.destroy(new Error('SMTP socket timeout')));
    socket.once('connect', () => resolve(socket));
    socket.once('error', reject);
  });
}
function connectTls(host: string, port: number, socket?: net.Socket) {
  return new Promise<tls.TLSSocket>((resolve, reject) => {
    const value = tls.connect({ host, port, servername: host, socket, minVersion: 'TLSv1.2' });
    value.setTimeout(15_000, () => value.destroy(new Error('SMTP TLS timeout')));
    value.once('secureConnect', () => resolve(value));
    value.once('error', reject);
  });
}
async function command(socket: Socket, reader: ReplyReader, value: string, code: number) {
  socket.write(value + '\r\n');
  return reader.reply(code);
}

async function sendSmtp(message: Message) {
  const host = required('SMTP_HOST');
  const port = Number(process.env.SMTP_PORT || '587');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP port');
  const directTls = process.env.SMTP_SECURE === 'true';
  let socket: Socket = directTls ? await connectTls(host, port) : await connectPlain(host, port);
  let reader = new ReplyReader(socket);
  try {
    await reader.reply(220);
    await command(socket, reader, 'EHLO fluction.local', 250);
    if (!directTls) {
      await command(socket, reader, 'STARTTLS', 220);
      reader.detach();
      socket = await connectTls(host, port, socket as net.Socket);
      reader = new ReplyReader(socket);
      await command(socket, reader, 'EHLO fluction.local', 250);
    }
    const auth = Buffer.from(`\0${required('SMTP_USER')}\0${required('SMTP_PASSWORD')}`).toString('base64');
    await command(socket, reader, `AUTH PLAIN ${auth}`, 235);
    const from = safeAddress(required('SMTP_FROM_EMAIL'));
    await command(socket, reader, `MAIL FROM:<${from}>`, 250);
    await command(socket, reader, `RCPT TO:<${safeAddress(message.to)}>`, 250);
    await command(socket, reader, 'DATA', 354);
    const mime = buildMime(message).replace(/(^|\r\n)\./g, '$1..');
    socket.write(mime + '\r\n.\r\n');
    await reader.reply(250);
    await command(socket, reader, 'QUIT', 221).catch(() => undefined);
  } finally {
    socket.destroy();
  }
}

export async function sendRecoveryMail(message: Message) {
  assertRecoveryMailConfigured();
  if (process.env.NODE_ENV === 'test' && process.env.RECOVERY_MAIL_TRANSPORT === 'test') {
    recoveryMailTestSink.push(message);
    return;
  }
  await sendSmtp(message);
}

function shell(title: string, body: string) {
  return `<!doctype html><html lang="ko"><body style="margin:0;background:#05050d;color:#eeeeff;font-family:Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:36px"><div style="font-size:12px;letter-spacing:3px;color:#40ffad">FLUCTION // SECURITY</div><h1 style="font-size:26px;margin:18px 0;border-left:3px solid #8f4cff;padding-left:14px">${title}</h1>${body}<p style="margin-top:32px;color:#9892ae;font-size:12px;line-height:1.6">본인이 요청하지 않았다면 이 메일을 무시하세요. 회신으로 계정 정보를 보내지 마세요.</p></div></body></html>`;
}

export async function sendUsernameMail(to: string, username: string) {
  await sendRecoveryMail({
    to, subject: '[FLUCTION] 아이디 안내',
    text: `FLUCTION 아이디는 ${username} 입니다. 본인이 요청하지 않았다면 이 메일을 무시하세요.`,
    html: shell('아이디 안내', `<p style="color:#c8c3d8">등록된 아이디입니다.</p><div style="font-size:24px;letter-spacing:2px;padding:18px;border:1px solid #3f3760;background:#0b0919">${username}</div>`),
  });
}

export async function sendPasswordCodeMail(to: string, code: string) {
  await sendRecoveryMail({
    to, subject: '[FLUCTION] 비밀번호 재설정 코드',
    text: `비밀번호 재설정 코드는 ${code} 입니다. 10분 동안 유효합니다.`,
    html: shell('비밀번호 재설정', `<p style="color:#c8c3d8">아래 보안 코드는 10분 동안 유효합니다.</p><div style="font-size:34px;font-weight:700;letter-spacing:8px;padding:18px;border:1px solid #00ff78;background:#07130f;color:#60ffb0">${code}</div>`),
  });
}
