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

/** Chạy server.ts thật trong tiến trình con, chờ tới khi lắng nghe. */
async function startServerProcess(mode: 'development' | 'production', cwd: string): Promise<RunningServer> {
  const port = await freePort();
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Đặt rỗng để giá trị trong .env cục bộ không được nạp (dotenv không ghi đè biến đã có).
  for (const key of ['APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'TEST_DATABASE_URL', 'RESEND_API_KEY', 'APP_URL']) {
    env[key] = '';
  }
  env.DATABASE_URL = databaseUrl;
  env.PORT = String(port);
  if (mode === 'production') env.NODE_ENV = 'production';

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

async function call(baseUrl: string, method: string, urlPath: string, opts: { body?: unknown; rawBody?: string; cookie?: string; accept?: string } = {}) {
  const headers: Record<string, string> = {};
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
  const setCookie = res.headers.get('set-cookie');
  const m = setCookie?.match(/union_session=([^;]+)/);
  return { status: res.status, text, data, headers: res.headers, cookie: m ? `union_session=${m[1]}` : undefined };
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

  it('luồng tài khoản qua server thật sau khi tách router: đăng ký, phiên, onboarding, sửa hồ sơ, quyền riêng tư, đổi mật khẩu, đăng xuất, đăng nhập', async () => {
    const base = server.baseUrl;
    const email = 'may.chu.that@sis.hust.edu.vn';
    const reg = await call(base, 'POST', '/api/auth/register', { body: { email, password: PASSWORD, confirmPassword: PASSWORD } });
    assert.equal(reg.status, 201, reg.text);
    assert.ok(reg.cookie);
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
});
