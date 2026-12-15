/**
 * B1-T7 – EmailService (không cần database, không ra Internet: fetch được thay bằng mock).
 * Chạy trong "test:unit".
 */
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Request } from 'express';
import { createEmailService, DEV_OUTBOX_LIMIT, isDevOutboxEnvironment } from './email.ts';
import { canReadDevOutbox } from './routes/devMail.ts';

const ENV_KEYS = ['EMAIL_TRANSPORT', 'RESEND_API_KEY', 'EMAIL_FROM', 'APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV'];
const FAKE_KEY = 're_unit_test_secret_key';
const realFetch = globalThis.fetch;
let saved: Record<string, string | undefined> = {};
let lines: string[] = [];
const log = { info: (l: string) => { lines.push(l); }, error: (l: string) => { lines.push(l); } };

function devEnv() {
  process.env.EMAIL_TRANSPORT = 'dev-outbox';
  process.env.APP_ENV = 'development';
  for (const k of ['NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'RESEND_API_KEY']) delete process.env[k];
}

function assertLogsClean() {
  for (const l of lines) {
    assert.ok(!l.includes(FAKE_KEY), `log chứa API key: ${l}`);
    assert.ok(!/token=|[0-9a-f]{32,}/.test(l), `log chứa token: ${l}`);
    assert.ok(!/@sis\.hust\.edu\.vn/.test(l), `log chứa email: ${l}`);
  }
}

describe('EmailService (B1-T7)', () => {
  beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    for (const k of ENV_KEYS) delete process.env[k];
    lines = [];
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  it('chọn transport: none khi chưa cấu hình; resend khi có RESEND_API_KEY; dev-outbox chỉ khi bật tường minh VÀ được phép', () => {
    const allowed = createEmailService({ allowDevOutbox: true, log });
    const plain = createEmailService({ log });
    assert.equal(plain.transport(), 'none');
    assert.equal(plain.isConfigured(), false);
    process.env.RESEND_API_KEY = FAKE_KEY;
    assert.equal(plain.transport(), 'resend');
    assert.equal(allowed.transport(), 'resend', 'không đặt EMAIL_TRANSPORT ⇒ không bao giờ dùng hộp thư giả lập');
    devEnv();
    assert.equal(allowed.transport(), 'dev-outbox');
    assert.equal(allowed.isConfigured(), true);
    assert.equal(plain.transport(), 'none', 'điểm khởi chạy không cho phép (như api/index.ts) ⇒ bỏ qua EMAIL_TRANSPORT');
    assert.equal(plain.devOutbox, null);
  });

  it('isDevOutboxEnvironment: chỉ development/test, không NODE_ENV=production, không VERCEL/VERCEL_ENV', () => {
    assert.equal(isDevOutboxEnvironment({}), true);
    assert.equal(isDevOutboxEnvironment({ NODE_ENV: 'test' }), true);
    assert.equal(isDevOutboxEnvironment({ APP_ENV: 'development' }), true);
    for (const raw of [
      { NODE_ENV: 'production' },
      { APP_ENV: 'production' },
      { APP_ENV: 'staging' },
      { APP_ENV: 'development', NODE_ENV: 'production' },
      { VERCEL: '1' },
      { VERCEL_ENV: 'preview' },
      { VERCEL_ENV: 'development' },
      { APP_ENV: 'development', VERCEL_ENV: 'production' },
    ]) {
      assert.equal(isDevOutboxEnvironment(raw), false, JSON.stringify(raw));
    }
  });

  it('dev-outbox: lưu thư trong bộ nhớ, không gọi mạng; trích liên kết; lọc theo người nhận; mới nhất trước; tối đa 50 thư', async () => {
    devEnv();
    globalThis.fetch = (async () => { throw new Error('không được gọi mạng'); }) as typeof fetch;
    const svc = createEmailService({ allowDevOutbox: true, log });
    const a = await svc.sendVerificationEmail('a.2026@sis.hust.edu.vn', `http://localhost:3000/verify-email?token=${'a'.repeat(64)}`);
    const b = await svc.sendPasswordResetEmail('b.2026@sis.hust.edu.vn', `http://localhost:3000/reset-password?token=${'b'.repeat(64)}`);
    assert.deepEqual(a, { sent: true, configured: true });
    assert.deepEqual(b, { sent: true, configured: true });
    const all = svc.devOutbox!.list();
    assert.equal(all.length, 2);
    assert.equal(all[0].to, 'b.2026@sis.hust.edu.vn');
    assert.deepEqual(all[0].links, [`http://localhost:3000/reset-password?token=${'b'.repeat(64)}`]);
    assert.deepEqual(svc.devOutbox!.list({ to: ' A.2026@sis.hust.edu.vn ' }).map((m) => m.subject), ['Xác minh email tài khoản UNION HUST']);
    for (let i = 0; i < DEV_OUTBOX_LIMIT + 5; i++) {
      await svc.sendVerificationEmail(`n${i}.2026@sis.hust.edu.vn`, `http://localhost:3000/verify-email?token=${String(i).padStart(64, '0')}`);
    }
    assert.equal(svc.devOutbox!.list().length, DEV_OUTBOX_LIMIT);
    svc.devOutbox!.clear();
    assert.equal(svc.devOutbox!.list().length, 0);
    assert.ok(lines.some((l) => l.includes('dev-outbox') && l.includes('KHÔNG gửi ra ngoài')));
    assertLogsClean();
  });

  it('resend: gửi đúng định dạng (Bearer key, from, to, subject); phản hồi lỗi → sent=false + log chỉ có mã', async () => {
    process.env.RESEND_API_KEY = FAKE_KEY;
    process.env.EMAIL_FROM = 'UNION HUST <no-reply@example.com>';
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status });
    }) as typeof fetch;
    const svc = createEmailService({ log });
    const ok = await svc.sendVerificationEmail('c.2026@sis.hust.edu.vn', `https://x.example.com/verify-email?token=${'c'.repeat(64)}`);
    assert.deepEqual(ok, { sent: true, configured: true });
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, `Bearer ${FAKE_KEY}`);
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.from, 'UNION HUST <no-reply@example.com>');
    assert.deepEqual(body.to, ['c.2026@sis.hust.edu.vn']);
    assert.ok(calls[0].init.signal instanceof AbortSignal, 'có giới hạn thời gian chờ');
    status = 422;
    const bad = await svc.sendPasswordResetEmail('c.2026@sis.hust.edu.vn', `https://x.example.com/reset-password?token=${'d'.repeat(64)}`);
    assert.deepEqual(bad, { sent: false, configured: true, error: 'Không thể gửi email từ nhà cung cấp (mã 422).' });
    assert.ok(lines.some((l) => l.includes('mã 422')));
    assertLogsClean();
  });

  it('resend: nhà cung cấp treo → hủy sau resendTimeoutMs, sent=false, log "quá thời gian chờ"; lỗi mạng → "lỗi kết nối"', async () => {
    process.env.RESEND_API_KEY = FAKE_KEY;
    globalThis.fetch = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    const svc = createEmailService({ log, resendTimeoutMs: 50 });
    const started = Date.now();
    const r = await svc.sendVerificationEmail('e.2026@sis.hust.edu.vn', `https://x.example.com/verify-email?token=${'e'.repeat(64)}`);
    assert.ok(Date.now() - started < 2000);
    assert.deepEqual(r, { sent: false, configured: true, error: 'Không thể kết nối tới dịch vụ gửi email lúc này.' });
    assert.ok(lines.some((l) => l.includes('quá thời gian chờ')));
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
    const r2 = await svc.sendVerificationEmail('e.2026@sis.hust.edu.vn', `https://x.example.com/verify-email?token=${'f'.repeat(64)}`);
    assert.equal(r2.sent, false);
    assert.ok(lines.some((l) => l.includes('lỗi kết nối')));
    assertLogsClean();
  });

  it('chưa cấu hình: không gọi mạng, sent=false, configured=false (không giả lập gửi thành công)', async () => {
    globalThis.fetch = (async () => { throw new Error('không được gọi mạng'); }) as typeof fetch;
    const svc = createEmailService({ allowDevOutbox: true, log });
    const r = await svc.sendVerificationEmail('g.2026@sis.hust.edu.vn', 'http://localhost:3000/verify-email?token=x');
    assert.equal(r.sent, false);
    assert.equal(r.configured, false);
  });
});

describe('canReadDevOutbox – /api/dev/mail chỉ cho chính máy phát triển (B1-T7)', () => {
  beforeEach(() => {
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    devEnv();
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  const fakeReq = (remoteAddress: string, host: string | undefined, source: 'socket' | 'vercel' = 'socket') =>
    ({
      socket: { remoteAddress },
      headers: { host, 'x-forwarded-for': '127.0.0.1' },
      app: { get: (k: string) => (k === 'union.clientIpSource' ? source : undefined) },
    }) as unknown as Request;

  it('chấp nhận: socket loopback + Host loopback', () => {
    const svc = createEmailService({ allowDevOutbox: true });
    for (const [ip, host] of [
      ['127.0.0.1', 'localhost:3000'],
      ['::ffff:127.0.0.1', '127.0.0.1:3000'],
      ['::1', '[::1]:3000'],
      ['127.0.0.1', 'LOCALHOST:3000'],
    ]) {
      assert.equal(canReadDevOutbox(fakeReq(ip, host), svc), true, `${ip} ${host}`);
    }
  });

  it('từ chối: máy khác trong LAN (kể cả khi gửi X-Forwarded-For 127.0.0.1), Host lạ, chế độ Vercel, không cho phép, transport khác', () => {
    const svc = createEmailService({ allowDevOutbox: true });
    assert.equal(canReadDevOutbox(fakeReq('192.168.1.20', 'localhost:3000'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('10.0.0.5', '127.0.0.1:3000'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'evil.example.com'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'localhost.evil.example.com'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'localhost@evil.example.com'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', undefined), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'localhost:3000', 'vercel'), svc), false);
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'localhost:3000'), createEmailService()), false);
    process.env.NODE_ENV = 'production';
    assert.equal(canReadDevOutbox(fakeReq('127.0.0.1', 'localhost:3000'), svc), false);
  });
});
