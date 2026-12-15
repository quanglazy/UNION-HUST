/**
 * B1-T5 – Kiểm thử qua các điểm khởi chạy THẬT (không chỉ createApp):
 *
 * 1. server.ts chế độ phát triển (Vite middleware, giống "bun run dev").
 * 2. server.ts chế độ production (phục vụ dist/ + SPA fallback), chạy trong thư mục tạm có dist/ giả.
 * 3. api/index.ts (handler của Vercel) gọi trực tiếp trong tiến trình.
 *
 * Kiểm tra: route /api không tồn tại luôn trả 404 JSON (không rơi vào trang SPA), JSON hỏng → 400,
 * body quá lớn → 413, health check, các route giao diện vẫn mở trực tiếp / F5 được, luồng tài khoản
 * qua server thật, log của tiến trình không lộ dữ liệu nhạy cảm.
 *
 * B1-T6 bổ sung: security headers (helmet) cho API và trang giao diện ở cả dev/production, cookie
 * SameSite=Lax qua server thật, chế độ IP 'vercel' của api/index.ts (K4), và production server.ts với
 * BẢN BUILD THẬT (dist/ của dự án – chạy "bun run build" trước; bỏ qua nếu chưa có dist/).
 *
 * B1-T7 bổ sung: hộp thư giả lập (EMAIL_TRANSPORT=dev-outbox) qua server.ts dev thật – xác minh email và
 * đặt lại mật khẩu không cần Resend; production không bao giờ bật hộp thư giả lập; production thiếu
 * APP_URL (hoặc APP_URL http:// không phải localhost) bị từ chối khởi động.
 *
 * Mọi máy chủ con chỉ kết nối database kiểm thử dùng riêng (union_hust_test, đã kiểm tra an toàn,
 * xóa sạch và migrate trước khi chạy). Không gửi email (RESEND_API_KEY để trống). Cần "bun run db:up".
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { runMigrations, silentLogger } from './database/migrator.ts';
import {
  openDisposableTestDatabase,
  type DisposableTestDatabase,
} from './database/testing/testDatabase.ts';
import {
  API_NOT_FOUND_MESSAGE,
  DATABASE_UNAVAILABLE_MESSAGE,
  MALFORMED_JSON_MESSAGE,
  PAYLOAD_TOO_LARGE_MESSAGE,
} from './middleware/errorHandler.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PASSWORD = 'MayChuThat2026A';
const NEW_PASSWORD = 'MayChuThatMoi2026B';

/** Các route giao diện hiện có (src/App.tsx) – mở trực tiếp hoặc F5 phải nhận trang SPA. */
const SPA_ROUTES = [
  '/', '/login', '/register', '/forgot-password', '/reset-password?token=abc', '/verify-email?token=abc',
  '/onboarding', '/home', '/feed', '/profile', '/settings', '/friend-requests', '/messages',
  '/challenge', '/challenge/phong-1', '/spaces', '/spaces/nhom-1',
];

let testDb: DisposableTestDatabase;
let databaseUrl = '';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

interface RunningServer {
  baseUrl: string;
  output: () => string;
  stop: () => Promise<void>;
}

function childEnv(mode: 'development' | 'production', port: number, extraEnv: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Đặt rỗng để giá trị trong .env cục bộ không được nạp (dotenv không ghi đè biến đã có).
  for (const key of ['APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'TEST_DATABASE_URL', 'RESEND_API_KEY', 'APP_URL', 'EMAIL_TRANSPORT']) {
    env[key] = '';
  }
  env.DATABASE_URL = databaseUrl;
  env.PORT = String(port);
  if (mode === 'production') {
    env.NODE_ENV = 'production';
    // B1-T7: production bắt buộc APP_URL hợp lệ (http loopback được phép khi chạy trên máy).
    env.APP_URL = `http://127.0.0.1:${port}`;
  }
  return { ...env, ...extraEnv };
}

/** B1-T7: chạy server.ts mà dự kiến KHÔNG khởi động được; trả về mã thoát và output. */
async function runServerUntilExit(mode: 'development' | 'production', cwd: string, extraEnv: Record<string, string> = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server.ts')], { cwd, env: childEnv(mode, port, extraEnv), stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout!.on('data', (d) => { output += d; });
  child.stderr!.on('data', (d) => { output += d; });
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error(`server.ts không thoát trong 30 giây:\n${output}`)); }, 30_000);
    child.once('exit', (c) => { clearTimeout(timer); resolve(c); });
  });
  return { code, output };
}

/** Chạy server.ts thật trong tiến trình con, chờ tới khi lắng nghe. */
async function startServerProcess(mode: 'development' | 'production', cwd: string, extraEnv: Record<string, string> = {}): Promise<RunningServer> {
  const port = await freePort();
  const env = childEnv(mode, port, extraEnv);

  const child: ChildProcess = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server.ts')], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout!.on('data', (d) => { out += d; });
  child.stderr!.on('data', (d) => { out += d; });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server.ts (${mode}) không khởi động trong 60 giây:\n${out}`)), 60_000);
    const check = () => {
      if (out.includes('listening on')) { clearTimeout(timer); resolve(); }
    };
    child.stdout!.on('data', check);
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server.ts (${mode}) thoát với mã ${code}:\n${out}`)); });
  });
  child.removeAllListeners('exit');

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    output: () => out,
    stop: () => new Promise<void>((resolve) => {
      if (child.exitCode !== null) { resolve(); return; }
      child.once('exit', () => resolve());
      child.kill();
    }),
  };
}

async function call(baseUrl: string, method: string, urlPath: string, opts: { body?: unknown; rawBody?: string; cookie?: string; accept?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (method !== 'GET' && method !== 'HEAD') headers['X-Requested-With'] = 'XMLHttpRequest';
  if (opts.body !== undefined || opts.rawBody !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.accept) headers.Accept = opts.accept;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = null; }
  const setCookies = res.headers.getSetCookie();
  // B1-T6: Set-Cookie đầu tiên xóa cookie kiểu cũ (Partitioned); cookie phiên hiện hành là mục cuối.
  const sessionCookie = setCookies.filter((c) => c.startsWith('union_session=') && !c.includes('Partitioned')).at(-1);
  const m = sessionCookie?.match(/union_session=([^;]+)/);
  return { status: res.status, text, data, headers: res.headers, setCookies, sessionCookie, cookie: m ? `union_session=${m[1]}` : undefined };
}

const API_CSP = "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'";
const HSTS_VALUE = 'max-age=31536000; includeSubDomains';

/** B1-T6: security header của phản hồi /api (helmet, chính sách chặt, bắt buộc). */
function assertApiSecurityHeaders(h: Headers, where: string, hsts: boolean) {
  assert.equal(h.get('content-security-policy'), API_CSP, where);
  assert.equal(h.get('x-frame-options'), 'DENY', where);
  assert.equal(h.get('x-content-type-options'), 'nosniff', where);
  assert.equal(h.get('referrer-policy'), 'no-referrer', where);
  assert.equal(h.get('x-powered-by'), null, where);
  assert.equal(h.get('strict-transport-security'), hsts ? HSTS_VALUE : null, where);
}

/** B1-T6: security header của trang giao diện/tài nguyên tĩnh (CSP report-only). */
function assertSpaSecurityHeaders(h: Headers, where: string, mode: 'development' | 'production') {
  const csp = h.get('content-security-policy-report-only') ?? '';
  assert.equal(h.get('content-security-policy'), null, `${where}: CSP của trang giao diện chỉ ở chế độ report-only`);
  for (const directive of [
    "default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'",
    "font-src 'self' https://fonts.gstatic.com data:", "img-src 'self' data: blob:",
  ]) {
    assert.ok(csp.includes(directive), `${where}: thiếu "${directive}" trong ${csp}`);
  }
  if (mode === 'production') {
    assert.ok(csp.includes("script-src 'self';"), `${where}: ${csp}`);
    assert.ok(csp.includes("style-src 'self' https://fonts.googleapis.com;"), `${where}: ${csp}`);
    assert.ok(csp.includes("connect-src 'self';"), `${where}: ${csp}`);
    assert.ok(!csp.includes('unsafe-inline'), `${where}: production không cho phép 'unsafe-inline'`);
  } else {
    assert.ok(csp.includes("script-src 'self' 'unsafe-inline'"), `${where}: ${csp}`);
    assert.ok(csp.includes("connect-src 'self' ws: wss:"), `${where}: ${csp}`);
  }
  assert.ok(!csp.includes('upgrade-insecure-requests'), where);
  assert.equal(h.get('x-frame-options'), 'SAMEORIGIN', where);
  assert.equal(h.get('x-content-type-options'), 'nosniff', where);
  assert.equal(h.get('referrer-policy'), 'strict-origin-when-cross-origin', where);
  assert.equal(h.get('cross-origin-opener-policy'), 'same-origin', where);
  assert.equal(h.get('x-powered-by'), null, where);
  assert.equal(h.get('strict-transport-security'), mode === 'production' ? HSTS_VALUE : null, where);
}

/** Kiểm tra chung cho mọi điểm khởi chạy: K1, K2, K3 và health. */
async function assertApiErrorHandling(baseUrl: string) {
  for (const urlPath of ['/api', '/api/khong-ton-tai', '/api/auth/khong-co', '/api/auth/login']) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (urlPath === '/api/auth/login' && method === 'POST') continue; // route có thật
      const r = await call(baseUrl, method, urlPath, { accept: 'text/html', body: method === 'GET' ? undefined : {} });
      assert.equal(r.status, 404, `${method} ${urlPath}: ${r.status} ${r.text.slice(0, 80)}`);
      assert.match(r.headers.get('content-type') ?? '', /application\/json/, `${method} ${urlPath} không được trả trang HTML`);
      assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
    }
  }
  const malformed = await call(baseUrl, 'POST', '/api/auth/login', { rawBody: '{"email":' });
  assert.equal(malformed.status, 400);
  assert.deepEqual(malformed.data, { error: MALFORMED_JSON_MESSAGE });
  const tooLarge = await call(baseUrl, 'POST', '/api/auth/register', { body: { pad: 'x'.repeat(720 * 1024) } });
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(tooLarge.data, { error: PAYLOAD_TOO_LARGE_MESSAGE });
  const health = await call(baseUrl, 'GET', '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.data, { status: 'ok', checks: { database: 'ok' } });
  assert.match(health.headers.get('x-request-id') ?? '', UUID_RE);
}

before(async () => {
  testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  databaseUrl = testDb.target.connectionString;
});

after(async () => {
  if (testDb) await testDb.release();
});

// ---------------------------------------------------------------------------
describe('server.ts – chế độ phát triển (Vite middleware, như "bun run dev")', () => {
  let server: RunningServer;
  before(async () => { server = await startServerProcess('development', PROJECT_ROOT); });
  after(async () => { await server?.stop(); });

  it('API: /api không tồn tại → 404 JSON với mọi method (không rơi vào SPA); JSON hỏng → 400; body quá lớn → 413; health → 200', async () => {
    await assertApiErrorHandling(server.baseUrl);
  });

  it('route giao diện mở trực tiếp / F5 → 200 trang SPA', async () => {
    for (const route of SPA_ROUTES) {
      const r = await call(server.baseUrl, 'GET', route, { accept: 'text/html,application/xhtml+xml' });
      assert.equal(r.status, 200, route);
      assert.match(r.headers.get('content-type') ?? '', /text\/html/, route);
      assert.ok(r.text.includes('<div id="root"></div>'), `${route} không phải trang SPA`);
    }
  });

  it('B1-T6: security headers – trang giao diện + module Vite (CSP report-only, chính sách dev); API (chặt, không HSTS)', async () => {
    for (const route of ['/', '/login', '/settings']) {
      const r = await call(server.baseUrl, 'GET', route, { accept: 'text/html' });
      assertSpaSecurityHeaders(r.headers, route, 'development');
    }
    for (const asset of ['/src/main.tsx', '/@vite/client', '/src/assets/images/avatar_minh_anh_1794933122152.jpg']) {
      const r = await call(server.baseUrl, 'GET', asset);
      assert.equal(r.status, 200, asset);
      assertSpaSecurityHeaders(r.headers, asset, 'development');
    }
    for (const urlPath of ['/api/auth/me', '/api/khong-ton-tai', '/api/health']) {
      assertApiSecurityHeaders((await call(server.baseUrl, 'GET', urlPath)).headers, urlPath, false);
    }
  });

  it('luồng tài khoản qua server thật sau khi tách router: đăng ký, phiên, onboarding, sửa hồ sơ, quyền riêng tư, đổi mật khẩu, đăng xuất, đăng nhập', async () => {
    const base = server.baseUrl;
    const email = 'may.chu.that@sis.hust.edu.vn';
    const reg = await call(base, 'POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, reg.text);
    assert.ok(reg.cookie);
    // B1-T6: cookie phiên SameSite=Lax qua server thật.
    assert.match(reg.sessionCookie ?? '', /^union_session=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
    const cookie = reg.cookie!;
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie })).data.authenticated, true);

    const onboarding = {
      fullName: 'Kiểm Thử Máy Chủ', avatar: '/src/assets/images/avatar_duc_minh_1794933123806.jpg',
      cohort: 'K69', faculty: 'Khoa Toán - Tin (FAMI)', courses: ['Giải tích 2'],
      interests: ['Đọc sách', 'Du lịch', 'Game'], purposes: ['Tìm bạn trò chuyện'], bio: 'Kiểm thử qua server.ts thật.',
    };
    const done = await call(base, 'POST', '/api/profile/complete', { cookie, body: onboarding });
    assert.equal(done.status, 200, done.text);
    assert.equal(done.data.user.profileCompleted, true);

    const edited = await call(base, 'PATCH', '/api/profile', { cookie, body: { ...onboarding, fullName: 'Tên Đã Sửa Qua Server' } });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.user.profile.fullName, 'Tên Đã Sửa Qua Server');

    const privacy = await call(base, 'PATCH', '/api/account/privacy', { cookie, body: { showInDiscover: false } });
    assert.equal(privacy.status, 200);
    assert.equal(privacy.data.user.privacy.showInDiscover, false);

    const changed = await call(base, 'POST', '/api/auth/change-password', {
      cookie, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmNewPassword: NEW_PASSWORD },
    });
    assert.equal(changed.status, 200, changed.text);

    const out = await call(base, 'POST', '/api/auth/logout', { cookie });
    assert.equal(out.status, 200);
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie })).data.authenticated, false);

    assert.equal((await call(base, 'POST', '/api/auth/login', { body: { email, password: PASSWORD } })).status, 401);
    const login = await call(base, 'POST', '/api/auth/login', { body: { email, password: NEW_PASSWORD } });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.profile.fullName, 'Tên Đã Sửa Qua Server');

    // Log của tiến trình máy chủ: có dòng truy cập, không có mật khẩu/cookie/email.
    const output = server.output();
    assert.match(output, /\[http\] POST \/api\/auth\/register 201 \d+ms rid=[0-9a-f-]{36}/);
    for (const secret of [PASSWORD, NEW_PASSWORD, cookie.split('=')[1], login.cookie!.split('=')[1], email]) {
      assert.ok(!output.includes(secret), 'log máy chủ chứa dữ liệu nhạy cảm');
    }
  });
});

// ---------------------------------------------------------------------------
describe('server.ts – chế độ production (dist/ + SPA fallback)', () => {
  let server: RunningServer;
  let workDir = '';
  before(async () => {
    // Thư mục làm việc tạm có dist/ giả: server.ts phục vụ <cwd>/dist. Không cần build thật.
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'union-hust-prod-'));
    fs.mkdirSync(path.join(workDir, 'dist', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(workDir, 'dist', 'index.html'), '<!doctype html><html><body><div id="root"></div><!--spa-production--></body></html>');
    fs.writeFileSync(path.join(workDir, 'dist', 'assets', 'app-test.js'), 'console.log("asset");');
    server = await startServerProcess('production', workDir);
  });
  after(async () => {
    await server?.stop();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('API: /api không tồn tại → 404 JSON (trước T5: GET trả trang SPA 200); JSON hỏng → 400; body quá lớn → 413; health → 200', async () => {
    await assertApiErrorHandling(server.baseUrl);
  });

  it('route giao diện mở trực tiếp / F5 → 200 index.html; file tĩnh vẫn được phục vụ', async () => {
    for (const route of SPA_ROUTES) {
      const r = await call(server.baseUrl, 'GET', route, { accept: 'text/html' });
      assert.equal(r.status, 200, route);
      assert.ok(r.text.includes('<!--spa-production-->'), `${route} không phải index.html`);
    }
    const asset = await call(server.baseUrl, 'GET', '/assets/app-test.js');
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type') ?? '', /javascript/);
  });

  it('API thật vẫn hoạt động ở production entry point', async () => {
    const me = await call(server.baseUrl, 'GET', '/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.authenticated, false);
  });

  it('B1-T6: security headers – trang giao diện/tài nguyên tĩnh (CSP report-only, chính sách production, HSTS); API (chặt, HSTS)', async () => {
    for (const route of ['/', '/home', '/assets/app-test.js']) {
      assertSpaSecurityHeaders((await call(server.baseUrl, 'GET', route, { accept: 'text/html' })).headers, route, 'production');
    }
    for (const urlPath of ['/api/auth/me', '/api/khong-ton-tai']) {
      assertApiSecurityHeaders((await call(server.baseUrl, 'GET', urlPath)).headers, urlPath, true);
    }
  });

  it('B1-T6 (K4): server.ts không tin header IP do client gửi – X-Forwarded-For giả không vượt được giới hạn đăng ký', async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (await call(server.baseUrl, 'POST', '/api/auth/register', { body: { email: 'x@gmail.com' }, headers: { 'X-Forwarded-For': `203.0.113.${i}`, 'X-Vercel-Forwarded-For': `198.51.100.${i}` } })).status;
    }
    assert.equal(last, 429);
  });
});

// ---------------------------------------------------------------------------
const REAL_DIST = path.join(PROJECT_ROOT, 'dist', 'index.html');
describe('server.ts – production với BẢN BUILD THẬT (dist/ của dự án)', { skip: fs.existsSync(REAL_DIST) ? false : 'chưa có dist/ – chạy "bun run build" trước' }, () => {
  let server: RunningServer;
  before(async () => { server = await startServerProcess('production', PROJECT_ROOT); });
  after(async () => { await server?.stop(); });

  it('index.html thật + mọi file JS/CSS nó tham chiếu + ảnh trong dist/ → 200 đúng kiểu, có security header production', async () => {
    const index = await call(server.baseUrl, 'GET', '/', { accept: 'text/html' });
    assert.equal(index.status, 200);
    assert.equal(index.text, fs.readFileSync(REAL_DIST, 'utf8'));
    assertSpaSecurityHeaders(index.headers, '/', 'production');
    const refs = [...index.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.some((r) => r.endsWith('.js')) && refs.some((r) => r.endsWith('.css')), JSON.stringify(refs));
    const images = fs.readdirSync(path.join(PROJECT_ROOT, 'dist', 'src', 'assets', 'images')).map((f) => `/src/assets/images/${f}`);
    for (const ref of [...refs, ...images]) {
      const r = await fetch(`${server.baseUrl}${ref}`);
      const body = Buffer.from(await r.arrayBuffer());
      assert.equal(r.status, 200, ref);
      assert.ok(body.length > 0, ref);
      const type = r.headers.get('content-type') ?? '';
      if (ref.endsWith('.js')) assert.match(type, /javascript/, ref);
      else if (ref.endsWith('.css')) assert.match(type, /text\/css/, ref);
      else assert.match(type, /^image\//, ref);
      assertSpaSecurityHeaders(r.headers, ref, 'production');
    }
  });

  it('route giao diện mở trực tiếp / F5 → index.html thật; /api không tồn tại → 404 JSON', async () => {
    const indexHtml = fs.readFileSync(REAL_DIST, 'utf8');
    for (const route of SPA_ROUTES) {
      const r = await call(server.baseUrl, 'GET', route, { accept: 'text/html' });
      assert.equal(r.status, 200, route);
      assert.equal(r.text, indexHtml, route);
    }
    await assertApiErrorHandling(server.baseUrl);
  });

  it('luồng tài khoản cơ bản qua production server (cookie SameSite=Lax, đăng xuất xóa cookie)', async () => {
    const base = server.baseUrl;
    const email = 'ban.build.that@sis.hust.edu.vn';
    // Từ B1-T6 mọi request local cùng một IP (socket): dọn bộ đếm do các test trước để lại (database kiểm thử).
    await testDb.client.query('DELETE FROM auth_rate_limits');
    const reg = await call(base, 'POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, reg.text);
    assert.match(reg.sessionCookie ?? '', /SameSite=Lax; Max-Age=604800$/);
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie: reg.cookie })).data.authenticated, true);
    const out = await call(base, 'POST', '/api/auth/logout', { cookie: reg.cookie });
    assert.equal(out.sessionCookie, 'union_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie: reg.cookie })).data.authenticated, false);
  });
});

// ---------------------------------------------------------------------------
describe('B1-T7 – server.ts chế độ phát triển với hộp thư giả lập (EMAIL_TRANSPORT=dev-outbox)', () => {
  let server: RunningServer;
  before(async () => { server = await startServerProcess('development', PROJECT_ROOT, { EMAIL_TRANSPORT: 'dev-outbox' }); });
  after(async () => { await server?.stop(); });

  it('xác minh email + quên/đặt lại mật khẩu trên localhost không cần Resend: liên kết lấy từ /api/dev/mail; log không chứa token', async () => {
    const base = server.baseUrl;
    for (let i = 0; i < 40 && !server.output().includes('[email] EMAIL_TRANSPORT=dev-outbox'); i++) await new Promise((r) => setTimeout(r, 50));
    assert.match(server.output(), /\[email\] EMAIL_TRANSPORT=dev-outbox: email KHÔNG được gửi ra ngoài/);
    assert.equal((await call(base, 'GET', '/api/auth/capabilities')).data.emailServiceConfigured, true);

    await testDb.client.query('DELETE FROM auth_rate_limits');
    const email = 'hop.thu.gia.lap@sis.hust.edu.vn';
    const reg = await call(base, 'POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, reg.text);
    assert.equal(reg.data.verificationEmailSent, true);
    assert.equal(reg.data.user.emailVerified, false);

    const box = await call(base, 'GET', `/api/dev/mail?to=${encodeURIComponent(email)}`, { accept: 'application/json' });
    assert.equal(box.status, 200, box.text);
    const verifyLink = new URL(box.data.messages[0].links[0]);
    assert.equal(verifyLink.origin, base, 'không có APP_URL: liên kết dùng đúng host loopback của request');
    assert.equal(verifyLink.pathname, '/verify-email');
    const verifyToken = verifyLink.searchParams.get('token')!;
    // Trang /verify-email?token=… mở trực tiếp được (SPA).
    assert.equal((await call(base, 'GET', `${verifyLink.pathname}${verifyLink.search}`, { accept: 'text/html' })).status, 200);
    const verified = await call(base, 'POST', '/api/auth/verify-email', { body: { token: verifyToken } });
    assert.equal(verified.status, 200, verified.text);
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie: reg.cookie })).data.user.emailVerified, true);

    const forgot = await call(base, 'POST', '/api/auth/forgot-password', { body: { email } });
    assert.equal(forgot.status, 200);
    const box2 = await call(base, 'GET', `/api/dev/mail?to=${encodeURIComponent(email)}`, { accept: 'application/json' });
    const resetLink = new URL(box2.data.messages[0].links[0]);
    assert.equal(resetLink.pathname, '/reset-password');
    const reset = await call(base, 'POST', '/api/auth/reset-password', {
      body: { token: resetLink.searchParams.get('token'), newPassword: NEW_PASSWORD, confirmNewPassword: NEW_PASSWORD },
    });
    assert.equal(reset.status, 200, reset.text);
    assert.equal((await call(base, 'GET', '/api/auth/me', { cookie: reg.cookie })).data.authenticated, false, 'đặt lại mật khẩu hủy mọi phiên');
    assert.equal((await call(base, 'POST', '/api/auth/login', { body: { email, password: NEW_PASSWORD } })).status, 200);

    const output = server.output();
    assert.match(output, /\[http\] GET \/api\/dev\/mail 200/);
    assert.match(output, /\[email\] dev-outbox: đã lưu một email/);
    for (const secret of [verifyToken, resetLink.searchParams.get('token')!, email, PASSWORD, NEW_PASSWORD]) {
      assert.ok(!output.includes(secret), 'log máy chủ chứa token/email/mật khẩu');
    }
  });
});

describe('B1-T7 – server.ts production: hộp thư giả lập không bao giờ bật; APP_URL bắt buộc', () => {
  let workDir = '';
  before(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'union-hust-prod-t7-'));
    fs.mkdirSync(path.join(workDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(workDir, 'dist', 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  });
  after(() => {
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('EMAIL_TRANSPORT=dev-outbox trên production: /api/dev/mail → 404, email vẫn "chưa cấu hình" (không giả lập), có cảnh báo', async () => {
    const server = await startServerProcess('production', workDir, { EMAIL_TRANSPORT: 'dev-outbox' });
    try {
      const r = await call(server.baseUrl, 'GET', '/api/dev/mail', { accept: 'application/json' });
      assert.equal(r.status, 404);
      assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
      assert.equal((await call(server.baseUrl, 'GET', '/api/auth/capabilities')).data.emailServiceConfigured, false);
      await testDb.client.query('DELETE FROM auth_rate_limits');
      const forgot = await call(server.baseUrl, 'POST', '/api/auth/forgot-password', { body: { email: 'khong.gia.lap@sis.hust.edu.vn' } });
      assert.equal(forgot.status, 503);
      assert.match(server.output(), /EMAIL_TRANSPORT="dev-outbox" bị bỏ qua trên môi trường production/);
      assert.ok(!server.output().includes('/api/dev/mail (chỉ từ chính máy này)'));
    } finally {
      await server.stop();
    }
  });

  it('production thiếu APP_URL → server.ts từ chối khởi động với thông báo rõ ràng (mã thoát 1)', async () => {
    const result = await runServerUntilExit('production', workDir, { APP_URL: '' });
    assert.equal(result.code, 1);
    assert.match(result.output, /Production bắt buộc cấu hình APP_URL/);
    assert.ok(!result.output.includes('listening on'));
  });

  it('production với APP_URL http:// không phải localhost → từ chối khởi động', async () => {
    const result = await runServerUntilExit('production', workDir, { APP_URL: 'http://union-hust.example.com' });
    assert.equal(result.code, 1);
    assert.match(result.output, /APP_URL trên production phải dùng https:\/\//);
  });
});

// ---------------------------------------------------------------------------
describe('api/index.ts – handler của Vercel', () => {
  let srv: http.Server;
  let base = '';
  const saved: Record<string, string | undefined> = {};
  const setEnv = (vars: Record<string, string>) => {
    for (const [k, v] of Object.entries(vars)) {
      if (!(k in saved)) saved[k] = process.env[k];
      process.env[k] = v;
    }
  };

  before(async () => {
    setEnv({ TEST_DATABASE_URL: '', RESEND_API_KEY: '', APP_ENV: '', NODE_ENV: '', VERCEL: '', VERCEL_ENV: '' });
    const { default: handler } = await import('../api/index.ts');
    srv = http.createServer((req, res) => { void handler(req, res); });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  after(async () => {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  it('database không khả dụng khi khởi tạo: /api/health → 503 đúng hợp đồng health; API khác → 503 { error }; không lộ chi tiết', async () => {
    setEnv({ DATABASE_URL: 'postgresql://union:BiMatKhongDuocLo@127.0.0.1:1/union_hust_test' });
    const original = console.error;
    console.error = () => {};
    try {
      const health = await call(base, 'GET', '/api/health');
      assert.equal(health.status, 503);
      assert.deepEqual(health.data, { status: 'unavailable', checks: { database: 'unavailable' }, error: DATABASE_UNAVAILABLE_MESSAGE });
      assert.equal(health.headers.get('cache-control'), 'no-store');
      const other = await call(base, 'GET', '/api/auth/me');
      assert.equal(other.status, 503);
      assert.deepEqual(other.data, { error: DATABASE_UNAVAILABLE_MESSAGE });
      for (const r of [health, other]) assert.doesNotMatch(r.text, /BiMatKhongDuocLo|127\.0\.0\.1|ECONNREFUSED|postgres/i);
    } finally {
      console.error = original;
    }
  });

  it('sau khi database sẵn sàng: health 200; /api không tồn tại → 404 JSON; JSON hỏng → 400; body quá lớn → 413', async () => {
    setEnv({ DATABASE_URL: databaseUrl });
    const original = console.log;
    console.log = () => {};
    try {
      await assertApiErrorHandling(base);
    } finally {
      console.log = original;
    }
  });

  it('B1-T6 (K4): handler Vercel lấy IP từ x-vercel-forwarded-for (header do Vercel ghi đè); X-Forwarded-For bị bỏ qua; security header có HSTS', async () => {
    const original = console.log;
    console.log = () => {};
    try {
      await testDb.client.query('DELETE FROM auth_rate_limits');
      const reg = (headers: Record<string, string>) => call(base, 'POST', '/api/auth/register', { body: { email: 'x@gmail.com' }, headers });
      for (let i = 0; i < 10; i++) {
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': '198.51.100.10', 'X-Forwarded-For': `203.0.113.${i}` })).status, 400);
      }
      const blocked = await reg({ 'X-Vercel-Forwarded-For': '198.51.100.10', 'X-Forwarded-For': '203.0.113.250' });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.headers.get('retry-after'), '900');
      assert.equal((await reg({ 'X-Vercel-Forwarded-For': '198.51.100.11' })).status, 400, 'IP khác: giới hạn riêng');
      assertApiSecurityHeaders(blocked.headers, 'vercel 429', true);
    } finally {
      console.log = original;
    }
  });
});

// ---------------------------------------------------------------------------
describe('B1-T7 – api/index.ts (Vercel) không bao giờ mở hộp thư giả lập', () => {
  it('EMAIL_TRANSPORT=dev-outbox trong môi trường development vẫn không có /api/dev/mail (404) trên handler Vercel', async () => {
    const saved = { EMAIL_TRANSPORT: process.env.EMAIL_TRANSPORT, DATABASE_URL: process.env.DATABASE_URL, APP_ENV: process.env.APP_ENV };
    process.env.EMAIL_TRANSPORT = 'dev-outbox';
    process.env.APP_ENV = 'development';
    process.env.DATABASE_URL = databaseUrl;
    const { default: handler } = await import('../api/index.ts');
    const srv = http.createServer((req, res) => { void handler(req, res); });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const original = console.log;
    console.log = () => {};
    try {
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      const r = await call(base, 'GET', '/api/dev/mail', { accept: 'application/json' });
      assert.equal(r.status, 404);
      assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
    } finally {
      console.log = original;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  });
});
