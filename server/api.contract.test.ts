/**
 * B1-T4 – API contract tests.
 *
 * Kiểm thử HỢP ĐỒNG giữa Frontend (src/utils/authApi.ts) và Backend (server/createApp.ts):
 * method, đường dẫn, request body, response body, status code, cookie, điều kiện xác thực,
 * quyền truy cập. Tài liệu đi kèm: docs/API_CONTRACT.md và docs/API_CONVENTIONS.md.
 *
 * Nguyên tắc:
 * - Chỉ chạy trên database kiểm thử dùng riêng (union_hust_test), được kiểm tra an toàn rồi
 *   xóa sạch + migrate trước khi chạy (server/database/testing/testDatabase.ts). Cần "bun run db:up".
 * - Không gửi email thật, không ra Internet: fetch tới api.resend.com bị chặn lại và ghi vào
 *   "hộp thư giả"; mọi địa chỉ ngoài 127.0.0.1 khác đều bị từ chối.
 * - Lỗi ĐÃ BIẾT chưa sửa KHÔNG được ghi thành hợp đồng: chúng được viết dưới dạng test "todo"
 *   mô tả hành vi ĐÚNG mong muốn (không làm hỏng bộ test khi chưa sửa). K1–K3 đã sửa ở B1-T5,
 *   K4 ở B1-T6; tất cả đã trở thành test thường.
 * - B1-T6: kiểm thử K4 (IP tin cậy), K5 (timing), K6 (transaction/đồng thời), Retry-After, cookie
 *   SameSite=Lax, CSRF/CORS, security headers (helmet), D7, che dữ liệu trong log, dọn dữ liệu hết hạn.
 * - B1-FINAL: nhiều tab – thao tác ghi với X-Union-Account-Id khác phiên ⇒ 409 ACCOUNT_MISMATCH.
 * - B1-T7.1: xác minh email không tạo/đổi phiên (F2).
 * - B1-T7: token xác minh/đặt lại (hash, hạn, một lần, đồng thời, rollback), gửi lại, giới hạn gửi email,
 *   quên mật khẩu (không gửi thư tới email chưa đăng ký, thời gian phản hồi), APP_URL / chống giả mạo host,
 *   hộp thư giả lập cho developer (chỉ localhost, không bao giờ trên production), requireVerifiedEmail.
 * - Mọi phản hồi VÀ mọi dòng log trong suốt bộ test được thu thập và quét ở cuối: không được chứa
 *   hash/salt mật khẩu, hash token, token phiên, token email, mật khẩu, cookie hay email.
 */
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net, { type AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import http, { type Server } from 'node:http';
import express from 'express';
import { createApp, type CreateAppOptions, SESSION_COOKIE_NAME } from './createApp.ts';
import { normalizeIp } from './lib/request.ts';
import { hashToken } from './lib/credentials.ts';
import { createSessionManager } from './lib/session.ts';
import {
  createRequireVerifiedEmail,
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  LOGIN_REQUIRED_MESSAGE,
  verifiedAuthOf,
} from './middleware/requireVerifiedEmail.ts';
import { type AccountStore, createAccountStore } from './db.ts';
import {
  API_NOT_FOUND_MESSAGE,
  DATABASE_UNAVAILABLE_MESSAGE,
  INVALID_REQUEST_MESSAGE,
  MALFORMED_JSON_MESSAGE,
  PAYLOAD_TOO_LARGE_MESSAGE,
  UNREADABLE_BODY_MESSAGE,
  UNSUPPORTED_CHARSET_MESSAGE,
  UNSUPPORTED_ENCODING_MESSAGE,
} from './middleware/errorHandler.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import {
  openDisposableTestDatabase,
  type DisposableTestDatabase,
} from './database/testing/testDatabase.ts';

// ---------------------------------------------------------------------------
// Hằng số hợp đồng (phải khớp với Frontend / tài liệu)
// ---------------------------------------------------------------------------
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_AVATAR = '/src/assets/images/avatar_minh_anh_1794933122152.jpg';
const PRESET_AVATAR_2 = '/src/assets/images/avatar_quang_huy_1794933122544.jpg';
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const GENERIC_500 = 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.';
const STRONG_PW = 'HopDong2026A';
const STRONG_PW_2 = 'HopDongMoi2026B';

const PUBLIC_USER_KEYS = [
  'createdAt', 'email', 'emailVerified', 'id', 'privacy', 'profile',
  'profileCompleted', 'provider', 'updatedAt', 'verifiedFields',
];
const PROFILE_KEYS = ['avatar', 'bio', 'cohort', 'courses', 'faculty', 'fullName', 'interests', 'purposes'];
const PRIVACY_KEYS = ['allowChallengeInvites', 'showEmailOnProfile', 'showInDiscover'];
const VERIFIED_FIELDS_KEYS = ['cohort', 'email', 'faculty', 'fullName'];
// Khóa không bao giờ được xuất hiện ở bất kỳ đâu trong JSON phản hồi.
const FORBIDDEN_KEYS = new Set([
  'password', 'passwordHash', 'passwordSalt', 'password_hash', 'password_salt',
  'salt', 'hash', 'token', 'tokenHash', 'token_hash', 'rawToken', 'sessionToken',
]);

const VALID_ONBOARDING = {
  fullName: 'Nguyễn Hợp Đồng',
  avatar: PRESET_AVATAR_2,
  cohort: 'K68',
  faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
  courses: ['Cơ sở dữ liệu', 'Giải tích 1'],
  interests: ['Lập trình', 'Cầu lông', 'Âm nhạc'],
  purposes: ['Học nhóm cùng tiến bộ'],
  bio: 'Sinh viên HUST thích học nhóm và cầu lông.',
};

// ---------------------------------------------------------------------------
// Hạ tầng kiểm thử
// ---------------------------------------------------------------------------
const realFetch = globalThis.fetch;
interface SentEmail { to: string[]; subject: string; text: string; html: string }
const outbox: SentEmail[] = [];
let resendStatus = 200;
// B1-T7: mô phỏng nhà cung cấp email chậm / lỗi kết nối.
let resendDelayMs = 0;
let resendNetworkError = false;
const collected: { where: string; text: string }[] = [];
const logLines: string[] = [];
const captureLogger = { info: (l: string) => { logLines.push(l); }, error: (l: string) => { logLines.push(l); } };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// Mọi mật khẩu dùng trong bộ test đều khớp mẫu này (dùng để quét log).
const TEST_PASSWORD_PATTERN = /HopDong|Pass2026|MatKhau|KhacHan|Abcdefg1|BiMat/;

/** Chạy một app riêng (store giả hoặc store thật riêng) cho các kiểm thử health check. */
async function startSeparateApp(appStore: AccountStore, healthTimeoutMs?: number) {
  const lines: string[] = [];
  const { app } = await createApp({
    store: appStore,
    healthTimeoutMs,
    logger: { info: (l) => { lines.push(l); }, error: (l) => { lines.push(l); } },
  });
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return {
    url,
    lines,
    async health() {
      const res = await realFetch(`${url}/api/health`);
      const text = await res.text();
      collected.push({ where: `GET /api/health (app riêng) → ${res.status}`, text });
      return { status: res.status, text, data: JSON.parse(text), headers: res.headers };
    },
    close: () => new Promise<void>((resolve) => srv.close(() => resolve())),
  };
}

/**
 * B1-T6: chạy một app riêng trên CÙNG database kiểm thử với tùy chọn khác (chế độ IP 'vercel' như api/index.ts,
 * hoặc bật HSTS). Phản hồi và log được đưa vào bộ quét dữ liệu nhạy cảm chung.
 */
async function startModeApp(opts: Pick<CreateAppOptions, 'clientIpSource' | 'hsts'>) {
  const { app } = await createApp({ store, logger: captureLogger, ...opts });
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return {
    url,
    async call(method: string, urlPath: string, o: { body?: unknown; headers?: Record<string, string> } = {}) {
      const headers: Record<string, string> = { ...(o.headers ?? {}) };
      if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest';
      if (o.body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await realFetch(`${url}${urlPath}`, { method, headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
      const text = await res.text();
      collected.push({ where: `${method} ${urlPath} (app ${JSON.stringify(opts)}) → ${res.status}`, text });
      return { status: res.status, text, headers: res.headers };
    },
    close: () => new Promise<void>((resolve) => srv.close(() => resolve())),
  };
}

/** Store giả tối thiểu cho health check: chỉ init() và ping() được gọi. */
function fakeStore(ping: () => Promise<void>, init: () => Promise<void> = async () => {}): AccountStore {
  return { provider: 'postgresql', init, ping, close: async () => {} } as unknown as AccountStore;
}

let testDb: DisposableTestDatabase;
let store: ReturnType<typeof createAccountStore>;
let server: Server;
let baseUrl = '';
let host = '';
let seq = 0;
const prevResend = process.env.RESEND_API_KEY;
const prevAppUrl = process.env.APP_URL;

function emailServiceOn() { process.env.RESEND_API_KEY = 're_contract_test_fake_key'; }
function emailServiceOff() { delete process.env.RESEND_API_KEY; }
function nextEmail(tag = 'ct') { seq += 1; return `${tag}.${seq}.2026@sis.hust.edu.vn`; }

interface ApiResult {
  status: number;
  data: any;
  text: string;
  headers: Headers;
  /** Set-Cookie của cookie phiên hiện hành (không tính Set-Cookie xóa cookie kiểu cũ – B1-T6). */
  setCookie: string | null;
  /** Mọi Set-Cookie của phản hồi, đúng thứ tự. */
  setCookies: string[];
  cookie: string | null;
}

async function api(
  method: string,
  path: string,
  opts: {
    body?: unknown;
    rawBody?: string;
    cookie?: string | null;
    csrf?: boolean;
    origin?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if ((opts.body !== undefined || opts.rawBody !== undefined) && !('Content-Type' in headers)) headers['Content-Type'] = 'application/json';
  if ((opts.csrf ?? method !== 'GET')) headers['X-Requested-With'] = 'XMLHttpRequest';
  if (opts.cookie) headers['Cookie'] = opts.cookie;
  if (opts.origin) headers['Origin'] = opts.origin;
  const res = await realFetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = null; }
  collected.push({ where: `${method} ${path} → ${res.status}`, text });
  const setCookies = res.headers.getSetCookie();
  // B1-T6: phản hồi đặt/xóa phiên kèm TRƯỚC một Set-Cookie xóa cookie kiểu cũ (SameSite=None; Partitioned).
  const setCookie =
    setCookies.filter((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.includes('Partitioned')).at(-1) ?? null;
  const m = setCookie?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]*)`));
  return {
    status: res.status,
    data,
    text,
    headers: res.headers,
    setCookie,
    setCookies,
    cookie: m && m[1] ? `${SESSION_COOKIE_NAME}=${m[1]}` : null,
  };
}

async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  await testDb.assertDisposable();
  return (await testDb.client.query(text, params)).rows as T[];
}

async function clearRateLimits() { await sql('DELETE FROM auth_rate_limits'); }

/** Đăng ký tài khoản mới (bỏ qua giới hạn đăng ký theo IP bằng cách dọn bảng rate limit trước). */
async function registerUser(email = nextEmail(), password = STRONG_PW) {
  await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
  const r = await api('POST', '/api/auth/register', { body: { email, password, confirmPassword: password } });
  assert.equal(r.status, 201, `đăng ký ${email} thất bại: ${r.text}`);
  assert.ok(r.cookie);
  return { email, password, cookie: r.cookie as string, id: r.data.user.id as string, user: r.data.user };
}

async function onboardedUser() {
  const u = await registerUser();
  const r = await api('POST', '/api/profile/complete', { cookie: u.cookie, body: VALID_ONBOARDING });
  assert.equal(r.status, 200, r.text);
  return u;
}

function lastEmailTo(email: string): SentEmail | undefined {
  return [...outbox].reverse().find((m) => m.to.includes(email));
}
function tokenFrom(mail: SentEmail | undefined, path: '/verify-email' | '/reset-password'): string {
  assert.ok(mail, 'không có email nào được gửi');
  const m = mail.text.match(new RegExp(`${path}\\?token=([0-9a-f]{64})`));
  assert.ok(m, `email không chứa liên kết ${path}`);
  return m[1];
}

function assertErrorBody(r: ApiResult, status: number, field?: string) {
  assert.equal(r.status, status, r.text);
  assert.match(r.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(typeof r.data?.error, 'string', `thiếu "error": ${r.text}`);
  assert.ok(r.data.error.length > 0);
  if (field === undefined) {
    assert.equal(r.data.field, undefined, `không mong có "field": ${r.text}`);
  } else {
    assert.equal(r.data.field, field, r.text);
  }
}

function assertPublicUser(user: any) {
  assert.deepEqual(Object.keys(user).sort(), PUBLIC_USER_KEYS);
  assert.equal(typeof user.id, 'string');
  assert.match(user.id, /^u-[0-9a-f]{20}$/);
  assert.equal(typeof user.email, 'string');
  assert.equal(user.provider, 'union_credentials');
  assert.equal(typeof user.emailVerified, 'boolean');
  assert.equal(typeof user.profileCompleted, 'boolean');
  assert.deepEqual(Object.keys(user.verifiedFields).sort(), VERIFIED_FIELDS_KEYS);
  assert.equal(user.verifiedFields.email, user.emailVerified);
  assert.equal(user.verifiedFields.fullName, false);
  assert.equal(user.verifiedFields.cohort, false);
  assert.equal(user.verifiedFields.faculty, false);
  assert.deepEqual(Object.keys(user.profile).sort(), PROFILE_KEYS);
  for (const k of ['fullName', 'cohort', 'faculty', 'bio', 'avatar']) assert.equal(typeof user.profile[k], 'string');
  for (const k of ['courses', 'interests', 'purposes']) assert.ok(Array.isArray(user.profile[k]));
  assert.ok(user.profile.avatar.length > 0, 'avatar luôn có giá trị (mặc định nếu trống)');
  assert.deepEqual(Object.keys(user.privacy).sort(), PRIVACY_KEYS);
  for (const k of PRIVACY_KEYS) assert.equal(typeof user.privacy[k], 'boolean');
  assert.equal(typeof user.createdAt, 'number');
  assert.equal(typeof user.updatedAt, 'number');
}

// B1-T6: SameSite=Lax (website độc lập), bỏ Partitioned; HttpOnly + Secure giữ nguyên (trước T6: SameSite=None; Partitioned).
const LEGACY_COOKIE_CLEAR = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;

function assertLegacyCookieClearedFirst(r: ApiResult) {
  assert.equal(r.setCookies.length, 2, `mong đúng 2 Set-Cookie: ${JSON.stringify(r.setCookies)}`);
  assert.equal(r.setCookies[0], LEGACY_COOKIE_CLEAR, 'Set-Cookie đầu tiên xóa cookie phiên kiểu cũ (Partitioned)');
  assert.equal(r.setCookies[1], r.setCookie);
}

function assertSessionCookieSet(r: ApiResult) {
  assert.ok(r.setCookie, 'thiếu Set-Cookie');
  const value = r.cookie?.split('=')[1] ?? '';
  assert.match(value, /^[0-9a-f]{64}$/, 'token phiên 32 byte ngẫu nhiên dạng hex');
  assert.equal(
    r.setCookie,
    `${SESSION_COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`
  );
  assertLegacyCookieClearedFirst(r);
}

function assertSessionCookieCleared(r: ApiResult) {
  assert.ok(r.setCookie, 'thiếu Set-Cookie xóa phiên');
  assert.equal(r.setCookie, `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  assertLegacyCookieClearedFirst(r);
}

async function me(cookie?: string | null) {
  return api('GET', '/api/auth/me', { cookie });
}

// Tất cả các route có thay đổi dữ liệu (đều phải có lớp chống CSRF).
const MUTATION_ROUTES: [string, string][] = [
  ['POST', '/api/auth/register'],
  ['POST', '/api/auth/login'],
  ['POST', '/api/auth/logout'],
  ['POST', '/api/auth/change-password'],
  ['POST', '/api/auth/forgot-password'],
  ['POST', '/api/auth/reset-password'],
  ['POST', '/api/auth/verify-email'],
  ['POST', '/api/auth/verify-email/resend'],
  ['PATCH', '/api/account/privacy'],
  ['PATCH', '/api/account/me/privacy'],
  ['POST', '/api/profile/complete'],
  ['PATCH', '/api/profile'],
  ['PATCH', '/api/profile/me'],
  ['POST', '/api/challenge/invite'],
];

// ---------------------------------------------------------------------------
describe('API contract (B1-T4) – database kiểm thử dùng riêng', () => {
  before(async () => {
    testDb = await openDisposableTestDatabase();
    await testDb.reset();
    await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
    emailServiceOff();
    // Liên kết trong email dựng từ Host của request (không phụ thuộc .env của máy).
    delete process.env.APP_URL;

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith('https://api.resend.com/')) {
        if (resendNetworkError) throw new TypeError('fetch failed');
        if (resendDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, resendDelayMs));
        const body = JSON.parse(String(init?.body ?? '{}'));
        outbox.push({ to: body.to, subject: body.subject, text: body.text, html: body.html });
        return new Response(JSON.stringify({ id: 'fake' }), { status: resendStatus });
      }
      if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) {
        throw new Error(`Bộ test chặn truy cập mạng ngoài: ${url}`);
      }
      return realFetch(input, init);
    }) as typeof fetch;

    store = createAccountStore({ databaseUrl: testDb.target.connectionString });
    const { app } = await createApp({ store, logger: captureLogger });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    baseUrl = `http://${host}`;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (store) await store.close();
    if (testDb) await testDb.release();
    if (prevResend === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = prevResend;
    if (prevAppUrl === undefined) delete process.env.APP_URL; else process.env.APP_URL = prevAppUrl;
  });

  beforeEach(async () => {
    emailServiceOff();
    resendStatus = 200;
    resendDelayMs = 0;
    resendNetworkError = false;
    await clearRateLimits();
  });

  // =========================================================================
  describe('Quy ước chung: CSRF, định dạng lỗi', () => {
    it('mọi route thay đổi dữ liệu từ chối request thiếu X-Requested-With (403 JSON, không đụng dữ liệu)', async () => {
      const before = await sql('SELECT count(*)::int AS n FROM users');
      for (const [method, path] of MUTATION_ROUTES) {
        const r = await api(method, path, {
          csrf: false,
          body: { email: nextEmail(), password: STRONG_PW, confirmPassword: STRONG_PW },
        });
        assertErrorBody(r, 403);
        assert.equal(r.setCookie, null, `${method} ${path} không được đặt cookie khi bị chặn`);
      }
      const afterRows = await sql('SELECT count(*)::int AS n FROM users');
      assert.equal(afterRows[0].n, before[0].n);
    });

    it('X-Requested-With phải đúng giá trị "XMLHttpRequest"', async () => {
      const r = await api('POST', '/api/auth/logout', { csrf: false, headers: { 'X-Requested-With': 'fetch' } });
      assertErrorBody(r, 403);
    });

    it('Origin khác host bị từ chối (403); Origin sai định dạng bị từ chối (403); Origin cùng host được chấp nhận', async () => {
      const foreign = await api('POST', '/api/auth/logout', { origin: 'https://evil.example.com' });
      assertErrorBody(foreign, 403);
      const malformed = await api('POST', '/api/auth/logout', { origin: 'not a url' });
      assertErrorBody(malformed, 403);
      const same = await api('POST', '/api/auth/logout', { origin: `http://${host}` });
      assert.equal(same.status, 200);
      const noOrigin = await api('POST', '/api/auth/logout');
      assert.equal(noOrigin.status, 200, 'không có Origin (cùng nguồn/công cụ) vẫn được chấp nhận');
    });

    it('route GET không yêu cầu header chống CSRF', async () => {
      assert.equal((await api('GET', '/api/auth/capabilities', { csrf: false })).status, 200);
      assert.equal((await api('GET', '/api/auth/me', { csrf: false })).status, 200);
    });

    it('phản hồi API là JSON UTF-8', async () => {
      const r = await api('GET', '/api/auth/me');
      assert.match(r.headers.get('content-type') ?? '', /^application\/json; charset=utf-8/);
    });
  });

  // =========================================================================
  describe('GET /api/auth/capabilities', () => {
    it('200 { emailServiceConfigured, databaseProvider } – phản ánh trung thực cấu hình email', async () => {
      const off = await api('GET', '/api/auth/capabilities');
      assert.equal(off.status, 200);
      assert.deepEqual(off.data, { emailServiceConfigured: false, databaseProvider: 'postgresql' });
      emailServiceOn();
      const on = await api('GET', '/api/auth/capabilities');
      assert.deepEqual(on.data, { emailServiceConfigured: true, databaseProvider: 'postgresql' });
    });
  });

  // =========================================================================
  describe('GET /api/auth/me – duy trì phiên', () => {
    const anonymous = { authenticated: false, user: null, emailServiceConfigured: false, databaseProvider: 'postgresql' };

    it('không có cookie → 200 chưa đăng nhập (không phải 401)', async () => {
      const r = await me();
      assert.equal(r.status, 200);
      assert.deepEqual(r.data, anonymous);
    });

    it('cookie rác, quá ngắn hoặc token không tồn tại → 200 chưa đăng nhập', async () => {
      for (const c of [`${SESSION_COOKIE_NAME}=abc`, `${SESSION_COOKIE_NAME}=${'0'.repeat(64)}`, 'other=1', `${SESSION_COOKIE_NAME}=%E0%A4%A`]) {
        const r = await me(c);
        assert.equal(r.status, 200);
        assert.deepEqual(r.data, anonymous, c);
      }
    });

    it('phiên hợp lệ → 200 { authenticated: true, user: PublicAccount, emailServiceConfigured, databaseProvider }', async () => {
      const u = await registerUser();
      const r = await me(u.cookie);
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['authenticated', 'databaseProvider', 'emailServiceConfigured', 'user']);
      assert.equal(r.data.authenticated, true);
      assertPublicUser(r.data.user);
      assert.equal(r.data.user.id, u.id);
      assert.equal(r.setCookie, null, '/me không gia hạn hay đặt lại cookie');
    });

    it('phiên hết hạn → chưa đăng nhập và phiên bị xóa khỏi database', async () => {
      const u = await registerUser();
      await sql('UPDATE sessions SET expires_at = $1 WHERE user_id = $2', [Date.now() - 1000, u.id]);
      const r = await me(u.cookie);
      assert.deepEqual(r.data, anonymous);
      assert.equal((await sql('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [u.id]))[0].n, 0);
    });

    it('tài khoản bị xóa → phiên cũ không còn hiệu lực', async () => {
      const u = await registerUser();
      await sql('DELETE FROM users WHERE id = $1', [u.id]);
      const r = await me(u.cookie);
      assert.deepEqual(r.data, anonymous);
    });
  });

  // =========================================================================
  describe('POST /api/auth/register', () => {
    it('201 { user, verificationEmailSent, emailServiceConfigured } + cookie phiên; giá trị mặc định của tài khoản mới', async () => {
      const email = nextEmail();
      const r = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(r.status, 201);
      assert.deepEqual(Object.keys(r.data).sort(), ['emailServiceConfigured', 'user', 'verificationEmailSent']);
      assert.equal(r.data.verificationEmailSent, false);
      assert.equal(r.data.emailServiceConfigured, false);
      assertPublicUser(r.data.user);
      assertSessionCookieSet(r);
      const user = r.data.user;
      assert.equal(user.email, email);
      assert.equal(user.emailVerified, false);
      assert.equal(user.profileCompleted, false);
      assert.deepEqual(user.profile, {
        fullName: '', cohort: '', faculty: '', courses: [], interests: [], bio: '', purposes: [], avatar: DEFAULT_AVATAR,
      });
      assert.deepEqual(user.privacy, { showInDiscover: true, showEmailOnProfile: false, allowChallengeInvites: true });
      // Cookie vừa cấp dùng được ngay
      assert.equal((await me(r.cookie)).data.authenticated, true);
    });

    it('email được chuẩn hóa: bỏ khoảng trắng, chuyển chữ thường', async () => {
      seq += 1;
      const r = await api('POST', '/api/auth/register', {
        body: { email: `  Mixed.Case.${seq}@SIS.HUST.EDU.VN  `, password: STRONG_PW, confirmPassword: STRONG_PW },
      });
      assert.equal(r.status, 201);
      assert.equal(r.data.user.email, `mixed.case.${seq}@sis.hust.edu.vn`);
    });

    it('chấp nhận @sis.hust.edu.vn và @hust.edu.vn; từ chối email ngoài HUST/thiếu/sai kiểu (400, field "email")', async () => {
      seq += 1;
      for (const ok of [`a.${seq}@sis.hust.edu.vn`, `b.${seq}@hust.edu.vn`]) {
        await clearRateLimits();
        const r = await api('POST', '/api/auth/register', { body: { email: ok, password: STRONG_PW, confirmPassword: STRONG_PW } });
        assert.equal(r.status, 201, ok);
      }
      await clearRateLimits();
      for (const bad of ['x@gmail.com', 'x@hust.edu.vn.evil.com', 'x@fakehust.edu.vn', '', '   ', 'không-phải-email', 123, null]) {
        const r = await api('POST', '/api/auth/register', { body: { email: bad, password: STRONG_PW, confirmPassword: STRONG_PW } });
        assertErrorBody(r, 400, 'email');
        assert.equal(r.setCookie, null);
      }
      const noBody = await api('POST', '/api/auth/register');
      assertErrorBody(noBody, 400, 'email');
    });

    it('mật khẩu yếu → 400 field "password" (8–128 ký tự, có hoa, thường, số)', async () => {
      for (const pw of ['Ab1', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere', `Aa1${'x'.repeat(126)}`, '']) {
        const r = await api('POST', '/api/auth/register', { body: { email: nextEmail(), password: pw, confirmPassword: pw } });
        assertErrorBody(r, 400, 'password');
      }
      const edge = await api('POST', '/api/auth/register', { body: { email: nextEmail(), password: 'Abcdefg1', confirmPassword: 'Abcdefg1' } });
      assert.equal(edge.status, 201, 'đúng 8 ký tự hợp lệ được chấp nhận');
    });

    it('xác nhận mật khẩu không khớp → 400 field "confirmPassword"', async () => {
      const r = await api('POST', '/api/auth/register', { body: { email: nextEmail(), password: STRONG_PW, confirmPassword: STRONG_PW + 'x' } });
      assertErrorBody(r, 400, 'confirmPassword');
    });

    it('email đã đăng ký (không phân biệt hoa thường) → 409 field "email", không cấp cookie, không tạo bản ghi', async () => {
      const u = await registerUser();
      const r = await api('POST', '/api/auth/register', { body: { email: u.email.toUpperCase(), password: STRONG_PW, confirmPassword: STRONG_PW } });
      assertErrorBody(r, 409, 'email');
      assert.equal(r.setCookie, null);
      assert.equal((await sql('SELECT count(*)::int AS n FROM users WHERE email = $1', [u.email]))[0].n, 1);
    });

    it('giới hạn 10 yêu cầu / IP / 15 phút (tính cả yêu cầu lỗi) → yêu cầu thứ 11 nhận 429', async () => {
      for (let i = 0; i < 10; i++) {
        const r = await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com', password: STRONG_PW, confirmPassword: STRONG_PW } });
        assert.equal(r.status, 400);
      }
      const blocked = await api('POST', '/api/auth/register', { body: { email: nextEmail(), password: STRONG_PW, confirmPassword: STRONG_PW } });
      assertErrorBody(blocked, 429);
      assert.match(blocked.data.error, /15 phút/);
    });

    it('có dịch vụ email: gửi liên kết xác minh, verificationEmailSent = true, token chỉ lưu dạng hash', async () => {
      emailServiceOn();
      const email = nextEmail();
      const r = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(r.status, 201);
      assert.equal(r.data.verificationEmailSent, true);
      assert.equal(r.data.emailServiceConfigured, true);
      const raw = tokenFrom(lastEmailTo(email), '/verify-email');
      assert.ok(lastEmailTo(email)!.text.includes(`http://${host}/verify-email?token=`), 'liên kết dựng từ Host khi không có APP_URL');
      const rows = await sql("SELECT token_hash FROM auth_tokens WHERE user_id = $1 AND purpose = 'email_verification'", [r.data.user.id]);
      assert.equal(rows.length, 1);
      assert.notEqual(rows[0].token_hash, raw);
      assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
    });

    it('dịch vụ email lỗi → vẫn 201 (tài khoản được tạo), verificationEmailSent = false', async () => {
      emailServiceOn();
      resendStatus = 500;
      const r = await api('POST', '/api/auth/register', { body: { email: nextEmail(), password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(r.status, 201);
      assert.equal(r.data.verificationEmailSent, false);
      assert.equal(r.data.emailServiceConfigured, true);
    });
  });

  // =========================================================================
  describe('POST /api/auth/login', () => {
    it('200 { user } + cookie phiên mới; email không phân biệt hoa thường', async () => {
      const u = await registerUser();
      const r = await api('POST', '/api/auth/login', { body: { email: `  ${u.email.toUpperCase()} `, password: u.password } });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data), ['user']);
      assertPublicUser(r.data.user);
      assert.equal(r.data.user.id, u.id);
      assertSessionCookieSet(r);
      assert.notEqual(r.cookie, u.cookie, 'mỗi lần đăng nhập cấp phiên mới');
      assert.equal((await me(u.cookie)).data.authenticated, true, 'phiên cũ trên thiết bị khác vẫn còn');
    });

    it('email sai định dạng → 400 field "email"; thiếu mật khẩu → 400 field "password"', async () => {
      assertErrorBody(await api('POST', '/api/auth/login', { body: { email: 'x@gmail.com', password: STRONG_PW } }), 400, 'email');
      assertErrorBody(await api('POST', '/api/auth/login', { body: { password: STRONG_PW } }), 400, 'email');
      assertErrorBody(await api('POST', '/api/auth/login', { body: { email: nextEmail(), password: '' } }), 400, 'password');
      assertErrorBody(await api('POST', '/api/auth/login', { body: { email: nextEmail() } }), 400, 'password');
    });

    it('sai mật khẩu và email chưa đăng ký → cùng 401 với cùng thông báo (không lộ email nào đã đăng ký)', async () => {
      const u = await registerUser();
      const wrong = await api('POST', '/api/auth/login', { body: { email: u.email, password: 'SaiMatKhau2026' } });
      const unknown = await api('POST', '/api/auth/login', { body: { email: nextEmail('nobody'), password: 'SaiMatKhau2026' } });
      assertErrorBody(wrong, 401);
      assertErrorBody(unknown, 401);
      assert.equal(wrong.data.error, unknown.data.error);
      assert.equal(wrong.setCookie, null);
    });

    it('giới hạn 5 lần / (IP, email) / 15 phút → lần 6 nhận 429, kể cả khi đúng mật khẩu; email khác không bị ảnh hưởng', async () => {
      const u = await registerUser();
      const other = await registerUser();
      for (let i = 0; i < 5; i++) {
        assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: `Sai${i}Pass2026` } })).status, 401);
      }
      const blocked = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      assertErrorBody(blocked, 429);
      assert.match(blocked.data.error, /15 phút/);
      assert.equal(blocked.setCookie, null);
      const otherOk = await api('POST', '/api/auth/login', { body: { email: other.email, password: other.password } });
      assert.equal(otherOk.status, 200);
    });

    it('đăng nhập thành công xóa bộ đếm sai mật khẩu', async () => {
      const u = await registerUser();
      for (let i = 0; i < 4; i++) {
        assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: `Sai${i}Pass2026` } })).status, 401);
      }
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 200);
      for (let i = 0; i < 5; i++) {
        assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: `Lai${i}Pass2026` } })).status, 401);
      }
    });

    it('yêu cầu sai định dạng (400) không bị tính vào giới hạn đăng nhập', async () => {
      const u = await registerUser();
      for (let i = 0; i < 8; i++) {
        assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: '' } })).status, 400);
      }
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 200);
    });
  });

  // =========================================================================
  describe('POST /api/auth/logout', () => {
    it('200 { ok: true }, xóa cookie và hủy phiên trong database; phiên khác của cùng tài khoản vẫn còn', async () => {
      const u = await registerUser();
      const second = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      const r = await api('POST', '/api/auth/logout', { cookie: u.cookie });
      assert.equal(r.status, 200);
      assert.deepEqual(r.data, { ok: true });
      assertSessionCookieCleared(r);
      assert.equal((await me(u.cookie)).data.authenticated, false);
      assert.equal((await me(second.cookie)).data.authenticated, true);
    });

    it('không có phiên → vẫn 200 { ok: true } và xóa cookie (idempotent)', async () => {
      const r = await api('POST', '/api/auth/logout');
      assert.equal(r.status, 200);
      assert.deepEqual(r.data, { ok: true });
      assertSessionCookieCleared(r);
    });
  });

  // =========================================================================
  describe('GET /api/account/:userId', () => {
    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('GET', '/api/account/me'), 401);
    });

    it('"me" hoặc id của chính mình → 200 { user }', async () => {
      const u = await registerUser();
      for (const id of ['me', u.id]) {
        const r = await api('GET', `/api/account/${id}`, { cookie: u.cookie });
        assert.equal(r.status, 200);
        assert.deepEqual(Object.keys(r.data), ['user']);
        assertPublicUser(r.data.user);
        assert.equal(r.data.user.id, u.id);
      }
    });

    it('tài khoản khác (có thật hoặc không tồn tại) → cùng 403 (không lộ id nào tồn tại)', async () => {
      const a = await registerUser();
      const b = await registerUser();
      const real = await api('GET', `/api/account/${b.id}`, { cookie: a.cookie });
      const fake = await api('GET', '/api/account/u-00000000000000000000', { cookie: a.cookie });
      assertErrorBody(real, 403);
      assertErrorBody(fake, 403);
      assert.equal(real.data.error, fake.data.error);
      assert.ok(!real.text.includes(b.email));
    });
  });

  // =========================================================================
  describe('PATCH /api/account/privacy và /api/account/:userId/privacy', () => {
    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('PATCH', '/api/account/privacy', { body: { showInDiscover: false } }), 401);
      assertErrorBody(await api('PATCH', '/api/account/me/privacy', { body: { showInDiscover: false } }), 401);
    });

    it('200 { user, message }; lưu bền vững; chỉ cập nhật trường boolean được gửi', async () => {
      const u = await registerUser();
      const r = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showEmailOnProfile: true, allowChallengeInvites: false } });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['message', 'user']);
      assert.equal(typeof r.data.message, 'string');
      assertPublicUser(r.data.user);
      assert.deepEqual(r.data.user.privacy, { showInDiscover: true, showEmailOnProfile: true, allowChallengeInvites: false });
      const partial = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: false } });
      assert.deepEqual(partial.data.user.privacy, { showInDiscover: false, showEmailOnProfile: true, allowChallengeInvites: false });
      const persisted = await me(u.cookie);
      assert.deepEqual(persisted.data.user.privacy, partial.data.user.privacy);
    });

    it('giá trị không phải boolean bị bỏ qua (giữ giá trị cũ)', async () => {
      const u = await registerUser();
      const r = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: 'false', showEmailOnProfile: 1, allowChallengeInvites: null } });
      assert.equal(r.status, 200);
      assert.deepEqual(r.data.user.privacy, { showInDiscover: true, showEmailOnProfile: false, allowChallengeInvites: true });
    });

    it('"me"/id của mình → 200; id tài khoản khác → 403 và không thay đổi dữ liệu', async () => {
      const a = await registerUser();
      const b = await registerUser();
      assert.equal((await api('PATCH', `/api/account/${a.id}/privacy`, { cookie: a.cookie, body: { showInDiscover: false } })).status, 200);
      assert.equal((await api('PATCH', '/api/account/me/privacy', { cookie: a.cookie, body: { showInDiscover: true } })).status, 200);
      const denied = await api('PATCH', `/api/account/${b.id}/privacy`, { cookie: a.cookie, body: { showInDiscover: false } });
      assertErrorBody(denied, 403);
      assert.equal((await me(b.cookie)).data.user.privacy.showInDiscover, true);
      assert.equal((await me(a.cookie)).data.user.privacy.showInDiscover, true);
    });
  });

  // =========================================================================
  describe('POST /api/profile/complete – onboarding', () => {
    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('POST', '/api/profile/complete', { body: VALID_ONBOARDING }), 401);
    });

    it('200 { user } với profileCompleted = true; lưu bền vững; KHÔNG yêu cầu xác minh email', async () => {
      const u = await registerUser();
      const r = await api('POST', '/api/profile/complete', { cookie: u.cookie, body: { ...VALID_ONBOARDING, fullName: '  Nguyễn Hợp Đồng  ' } });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data), ['user']);
      assertPublicUser(r.data.user);
      assert.equal(r.data.user.profileCompleted, true);
      assert.equal(r.data.user.emailVerified, false);
      assert.deepEqual(r.data.user.profile, VALID_ONBOARDING);
      assert.deepEqual((await me(u.cookie)).data.user.profile, VALID_ONBOARDING);
    });

    const cases: [string, Record<string, unknown>, string][] = [
      ['họ tên 1 ký tự', { fullName: 'A' }, 'fullName'],
      ['họ tên 81 ký tự', { fullName: 'A'.repeat(81) }, 'fullName'],
      ['họ tên chỉ khoảng trắng', { fullName: '    ' }, 'fullName'],
      ['thiếu ảnh đại diện', { avatar: undefined }, 'avatar'],
      ['ảnh từ URL ngoài', { avatar: 'https://evil.example.com/a.png' }, 'avatar'],
      ['ảnh SVG (không cho phép)', { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'avatar'],
      ['ảnh data URL quá 480.000 ký tự', { avatar: `data:image/png;base64,${'A'.repeat(480_000)}` }, 'avatar'],
      ['khóa học ngoài danh sách', { cohort: 'K99' }, 'cohort'],
      ['khoa/viện ngoài danh sách', { faculty: 'Trường ABC' }, 'faculty'],
      ['không có môn học', { courses: [] }, 'courses'],
      ['môn học không phải chuỗi/rỗng', { courses: ['', 5, null] }, 'courses'],
      ['giới thiệu dưới 10 ký tự', { bio: 'ngắn' }, 'bio'],
      ['giới thiệu quá 280 ký tự', { bio: 'x'.repeat(281) }, 'bio'],
      ['không có mục đích hợp lệ', { purposes: ['Mục đích lạ'] }, 'purposes'],
      ['dưới 3 sở thích hợp lệ', { interests: ['Lập trình', 'Sở thích lạ', 'Lập trình'] }, 'interests'],
    ];
    it(`dữ liệu không hợp lệ → 400 với "field" chỉ đúng trường (${cases.length} trường hợp); hồ sơ không bị đánh dấu hoàn thiện`, async () => {
      const u = await registerUser();
      for (const [label, patch, field] of cases) {
        const body: Record<string, unknown> = { ...VALID_ONBOARDING, ...patch };
        if ('avatar' in patch && patch.avatar === undefined) delete body.avatar;
        const r = await api('POST', '/api/profile/complete', { cookie: u.cookie, body });
        assert.equal(r.data?.field, field, `${label}: ${r.text.slice(0, 200)}`);
        assertErrorBody(r, 400, field);
      }
      assert.equal((await me(u.cookie)).data.user.profileCompleted, false);
    });

    it('chuẩn hóa dữ liệu: môn học bỏ trùng (không phân biệt hoa thường), bỏ mục > 60 ký tự, tối đa 10; sở thích/mục đích lạ bị lọc', async () => {
      const u = await registerUser();
      const courses = ['Giải tích 1', 'giải tích 1', 'x'.repeat(61), ...Array.from({ length: 12 }, (_, i) => `Môn ${i + 1}`)];
      const r = await api('POST', '/api/profile/complete', {
        cookie: u.cookie,
        body: {
          ...VALID_ONBOARDING,
          avatar: TINY_PNG,
          courses,
          interests: ['Lập trình', 'Không có', 'Âm nhạc', 'Game', 'Game'],
          purposes: ['Tìm bạn trò chuyện', 'Lạ', 'Tìm bạn trò chuyện'],
          bio: '   Giới thiệu có khoảng trắng hai đầu   ',
        },
      });
      assert.equal(r.status, 200, r.text);
      const p = r.data.user.profile;
      assert.equal(p.courses.length, 10);
      assert.deepEqual(p.courses.slice(0, 2), ['Giải tích 1', 'Môn 1']);
      assert.deepEqual(p.interests, ['Lập trình', 'Âm nhạc', 'Game']);
      assert.deepEqual(p.purposes, ['Tìm bạn trò chuyện']);
      assert.equal(p.bio, 'Giới thiệu có khoảng trắng hai đầu');
      assert.equal(p.avatar, TINY_PNG);
    });
  });

  // =========================================================================
  describe('PATCH /api/profile và /api/profile/:userId – sửa hồ sơ', () => {
    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('PATCH', '/api/profile', { body: VALID_ONBOARDING }), 401);
    });

    it('200 { user }; payload đầy đủ như Frontend gửi được lưu bền vững', async () => {
      const u = await onboardedUser();
      const payload = {
        fullName: 'Tên Đã Sửa', avatar: TINY_PNG, cohort: 'K67', faculty: 'Trường Kinh tế (SEM)',
        courses: ['Xác suất thống kê'], interests: ['Game', 'Anime', 'Du lịch'], bio: 'Giới thiệu mới sau khi sửa.',
        purposes: ['Chơi thể thao cuối tuần'],
      };
      const r = await api('PATCH', '/api/profile', { cookie: u.cookie, body: payload });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data), ['user']);
      assertPublicUser(r.data.user);
      assert.deepEqual(r.data.user.profile, payload);
      assert.deepEqual((await me(u.cookie)).data.user.profile, payload);
    });

    it('cập nhật một phần: trường không gửi giữ nguyên; avatar không gửi giữ nguyên', async () => {
      const u = await onboardedUser();
      const r = await api('PATCH', '/api/profile', { cookie: u.cookie, body: { fullName: 'Chỉ Đổi Tên' } });
      assert.equal(r.status, 200);
      assert.deepEqual(r.data.user.profile, { ...VALID_ONBOARDING, fullName: 'Chỉ Đổi Tên' });
    });

    it('dữ liệu không hợp lệ → 400 { error } (họ tên, ảnh, dưới 3 sở thích, giới thiệu dưới 10 ký tự); dữ liệu không đổi', async () => {
      const u = await onboardedUser();
      for (const patch of [{ fullName: 'A' }, { avatar: 'https://evil.example.com/a.png' }, { interests: ['Game'] }, { bio: 'ngắn' }]) {
        const r = await api('PATCH', '/api/profile', { cookie: u.cookie, body: { ...VALID_ONBOARDING, ...patch } });
        assert.equal(r.status, 400, JSON.stringify(patch));
        assert.equal(typeof r.data.error, 'string');
      }
      assert.deepEqual((await me(u.cookie)).data.user.profile, VALID_ONBOARDING);
    });

    it('"me"/id của mình → 200; id tài khoản khác → 403 và không thay đổi dữ liệu', async () => {
      const a = await onboardedUser();
      const b = await onboardedUser();
      assert.equal((await api('PATCH', `/api/profile/${a.id}`, { cookie: a.cookie, body: { fullName: 'Tên A Mới' } })).status, 200);
      assert.equal((await api('PATCH', '/api/profile/me', { cookie: a.cookie, body: { fullName: 'Tên A Mới 2' } })).status, 200);
      const denied = await api('PATCH', `/api/profile/${b.id}`, { cookie: a.cookie, body: { fullName: 'Chiếm Quyền' } });
      assertErrorBody(denied, 403);
      assert.equal((await me(b.cookie)).data.user.profile.fullName, VALID_ONBOARDING.fullName);
    });
  });

  // =========================================================================
  describe('POST /api/auth/change-password', () => {
    const body = (cur: string, next: string, confirm = next) => ({ currentPassword: cur, newPassword: next, confirmNewPassword: confirm });

    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('POST', '/api/auth/change-password', { body: body(STRONG_PW, STRONG_PW_2) }), 401);
    });

    it('lỗi nhập liệu → 400 kèm field; sai mật khẩu hiện tại trả 400 (KHÔNG phải 401, để Frontend không tự đăng xuất)', async () => {
      const u = await registerUser();
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body('', STRONG_PW_2) }), 400, 'currentPassword');
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body('SaiMatKhau2026', STRONG_PW_2) }), 400, 'currentPassword');
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(u.password, 'yeu') }), 400, 'newPassword');
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(u.password, u.password) }), 400, 'newPassword');
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(u.password, STRONG_PW_2, STRONG_PW_2 + 'x') }), 400, 'confirmNewPassword');
      assert.equal((await me(u.cookie)).data.authenticated, true);
    });

    it('200 { ok, message }; giữ phiên hiện tại, đăng xuất mọi phiên khác; mật khẩu cũ hết hiệu lực', async () => {
      const u = await registerUser();
      const other = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      const r = await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(u.password, STRONG_PW_2) });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['message', 'ok']);
      assert.equal(r.data.ok, true);
      assert.equal(r.setCookie, null, 'không đổi cookie phiên hiện tại');
      assert.equal((await me(u.cookie)).data.authenticated, true);
      assert.equal((await me(other.cookie)).data.authenticated, false);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: STRONG_PW_2 } })).status, 200);
    });

    it('giới hạn 5 lần / tài khoản / 15 phút → lần 6 nhận 429 kể cả khi đúng mật khẩu', async () => {
      const u = await registerUser();
      for (let i = 0; i < 5; i++) {
        assert.equal((await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(`Sai${i}Pass2026`, STRONG_PW_2) })).status, 400);
      }
      assertErrorBody(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: body(u.password, STRONG_PW_2) }), 429);
    });
  });

  // =========================================================================
  describe('POST /api/auth/forgot-password và /api/auth/reset-password', () => {
    async function requestReset(email: string) {
      const r = await api('POST', '/api/auth/forgot-password', { body: { email } });
      assert.equal(r.status, 200, r.text);
      return tokenFrom(lastEmailTo(email), '/reset-password');
    }
    const resetBody = (token: string, pw = STRONG_PW_2, confirm = pw) => ({ token, newPassword: pw, confirmNewPassword: confirm });

    it('chưa cấu hình email: email hợp lệ → 503 { error, emailServiceConfigured: false } (không giả lập gửi thành công)', async () => {
      const u = await registerUser();
      const r = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      assertErrorBody(r, 503);
      assert.equal(r.data.emailServiceConfigured, false);
      assert.equal(outbox.filter((m) => m.to.includes(u.email)).length, 0);
    });

    it('email sai định dạng → 400 field "email" (kiểm tra trước trạng thái dịch vụ email)', async () => {
      assertErrorBody(await api('POST', '/api/auth/forgot-password', { body: { email: 'x@gmail.com' } }), 400, 'email');
    });

    it('có dịch vụ email: email đã đăng ký và chưa đăng ký nhận phản hồi GIỐNG HỆT nhau; chỉ email đã đăng ký nhận thư', async () => {
      emailServiceOn();
      const u = await registerUser();
      const ghost = nextEmail('ghost');
      const sentBefore = outbox.length;
      const known = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      const unknown = await api('POST', '/api/auth/forgot-password', { body: { email: ghost } });
      assert.equal(known.status, 200);
      assert.equal(unknown.status, 200);
      assert.deepEqual(known.data, unknown.data);
      assert.deepEqual(Object.keys(known.data).sort(), ['message', 'ok']);
      assert.equal(outbox.length - sentBefore, 1);
      assert.ok(lastEmailTo(u.email));
      assert.equal(lastEmailTo(ghost), undefined);
    });

    it('giới hạn 5 yêu cầu / IP / 15 phút (tính cả yêu cầu lỗi) → yêu cầu thứ 6 nhận 429', async () => {
      for (let i = 0; i < 5; i++) {
        assert.equal((await api('POST', '/api/auth/forgot-password', { body: { email: 'x@gmail.com' } })).status, 400);
      }
      assertErrorBody(await api('POST', '/api/auth/forgot-password', { body: { email: nextEmail() } }), 429);
    });

    it('đặt lại thành công → 200 { ok, message }; mọi phiên bị hủy; mật khẩu mới có hiệu lực; token chỉ dùng 1 lần', async () => {
      emailServiceOn();
      const u = await registerUser();
      const token = await requestReset(u.email);
      const r = await api('POST', '/api/auth/reset-password', { body: resetBody(token) });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['message', 'ok']);
      assert.equal(r.setCookie, null, 'đặt lại mật khẩu không tự đăng nhập');
      assert.equal((await me(u.cookie)).data.authenticated, false);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: STRONG_PW_2 } })).status, 200);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(token, 'MatKhauKhac2026') }), 400);
    });

    it('token thiếu/ngắn/không tồn tại → 400; lỗi mật khẩu → 400 kèm field và KHÔNG làm mất token', async () => {
      emailServiceOn();
      const u = await registerUser();
      const token = await requestReset(u.email);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody('') }), 400);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody('abc') }), 400);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody('f'.repeat(64)) }), 400);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(token, 'yeu') }), 400, 'newPassword');
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(token, STRONG_PW_2, 'KhacHan2026') }), 400, 'confirmNewPassword');
      assert.equal((await api('POST', '/api/auth/reset-password', { body: resetBody(token) })).status, 200);
    });

    it('token hết hạn → 400; yêu cầu mới vô hiệu hóa token cũ chưa dùng', async () => {
      emailServiceOn();
      const u = await registerUser();
      const first = await requestReset(u.email);
      await sql("UPDATE auth_tokens SET expires_at = $1 WHERE user_id = $2 AND purpose = 'password_reset'", [Date.now() - 1000, u.id]);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(first) }), 400);
      const second = await requestReset(u.email);
      const third = await requestReset(u.email);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(second) }), 400);
      assert.equal((await api('POST', '/api/auth/reset-password', { body: resetBody(third) })).status, 200);
    });

    it('token xác minh email không dùng được để đặt lại mật khẩu (tách biệt theo purpose)', async () => {
      emailServiceOn();
      const email = nextEmail();
      await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
      await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      const verifyToken = tokenFrom(lastEmailTo(email), '/verify-email');
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: resetBody(verifyToken) }), 400);
    });
  });

  // =========================================================================
  describe('POST /api/auth/verify-email và /api/auth/verify-email/resend', () => {
    async function registerWithEmail() {
      emailServiceOn();
      const email = nextEmail();
      await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
      const r = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(r.status, 201);
      return { email, cookie: r.cookie as string, id: r.data.user.id as string, token: tokenFrom(lastEmailTo(email), '/verify-email') };
    }

    it('token hợp lệ → 200 { ok: true, user } với emailVerified = true; không cần đăng nhập; token chỉ dùng 1 lần', async () => {
      const u = await registerWithEmail();
      const r = await api('POST', '/api/auth/verify-email', { body: { token: u.token } });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['ok', 'user']);
      assert.equal(r.data.ok, true);
      assertPublicUser(r.data.user);
      assert.equal(r.data.user.emailVerified, true);
      assert.equal(r.data.user.verifiedFields.email, true);
      assert.equal((await me(u.cookie)).data.user.emailVerified, true);
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: u.token } }), 400);
    });

    it('token thiếu/ngắn/không tồn tại/hết hạn/sai purpose → 400', async () => {
      const u = await registerWithEmail();
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: {} }), 400);
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: 'abc' } }), 400);
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: 'e'.repeat(64) } }), 400);
      await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      const resetToken = tokenFrom(lastEmailTo(u.email), '/reset-password');
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: resetToken } }), 400);
      await sql("UPDATE auth_tokens SET expires_at = $1 WHERE user_id = $2 AND purpose = 'email_verification'", [Date.now() - 1000, u.id]);
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: u.token } }), 400);
    });

    it('resend: chưa đăng nhập → 401; chưa cấu hình email → 503 { error, emailServiceConfigured: false }', async () => {
      assertErrorBody(await api('POST', '/api/auth/verify-email/resend'), 401);
      const u = await registerUser();
      const r = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      assertErrorBody(r, 503);
      assert.equal(r.data.emailServiceConfigured, false);
    });

    it('resend: 200 { ok, message } gửi liên kết mới, liên kết cũ hết hiệu lực; email đã xác minh → 200 không gửi thư', async () => {
      const u = await registerWithEmail();
      const r = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['message', 'ok']);
      const fresh = tokenFrom(lastEmailTo(u.email), '/verify-email');
      assert.notEqual(fresh, u.token);
      assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: u.token } }), 400);
      assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: fresh } })).status, 200);
      const sent = outbox.length;
      const again = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      assert.equal(again.status, 200);
      assert.equal(again.data.ok, true);
      assert.equal(outbox.length, sent);
    });

    it('resend: giới hạn 3 lần / tài khoản / 15 phút → lần 4 nhận 429; nhà cung cấp email lỗi → 502', async () => {
      const u = await registerWithEmail();
      for (let i = 0; i < 3; i++) {
        assert.equal((await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie })).status, 200);
      }
      assertErrorBody(await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie }), 429);
      await clearRateLimits();
      resendStatus = 500;
      assertErrorBody(await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie }), 502);
    });
  });

  // =========================================================================
  describe('POST /api/challenge/invite (route giữ nguyên từ bản gốc, dữ liệu mẫu)', () => {
    it('chưa đăng nhập → 401', async () => {
      assertErrorBody(await api('POST', '/api/challenge/invite', { body: { targetUserId: 'quang-huy' } }), 401);
    });

    it('thiếu đích / gửi cho chính mình → 400; hồ sơ không thuộc danh sách mẫu → 404', async () => {
      const u = await registerUser();
      for (const target of [undefined, '', '  ', 'me', u.id]) {
        assertErrorBody(await api('POST', '/api/challenge/invite', { cookie: u.cookie, body: { targetUserId: target } }), 400);
      }
      assertErrorBody(await api('POST', '/api/challenge/invite', { cookie: u.cookie, body: { targetUserId: 'nguoi-la' } }), 404);
    });

    it('201 { invite: { userId, status: "pending", sentAt, expiresAt = sentAt + 24h } }; không ghi gì vào database', async () => {
      const u = await registerUser();
      const tablesBefore = await sql("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
      const r = await api('POST', '/api/challenge/invite', { cookie: u.cookie, body: { targetUserId: 'quang-huy' } });
      assert.equal(r.status, 201);
      assert.deepEqual(Object.keys(r.data), ['invite']);
      assert.deepEqual(Object.keys(r.data.invite).sort(), ['expiresAt', 'sentAt', 'status', 'userId']);
      assert.equal(r.data.invite.userId, 'quang-huy');
      assert.equal(r.data.invite.status, 'pending');
      assert.equal(r.data.invite.expiresAt - r.data.invite.sentAt, 24 * 60 * 60 * 1000);
      const tablesAfter = await sql("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
      assert.equal(tablesAfter[0].n, tablesBefore[0].n);
    });
  });

  // =========================================================================
  // K1–K3 (đã sửa ở B1-T5; trước đây là test "todo")
  // =========================================================================
  describe('Xử lý lỗi request: K1 JSON sai định dạng, K2 body quá lớn, K3 API không tồn tại', () => {
    it('K1: JSON sai định dạng → 400 { error } (trước T5: 500)', async () => {
      const r = await api('POST', '/api/auth/login', { rawBody: '{"email": "x@sis.hust.edu.vn",' });
      assertErrorBody(r, 400);
      assert.deepEqual(r.data, { error: MALFORMED_JSON_MESSAGE });
    });

    it('K1: mọi route nhận body, mọi dạng JSON hỏng → 400, không đặt cookie, không thay đổi dữ liệu, phiên vẫn còn', async () => {
      const u = await registerUser();
      const usersBefore = (await sql('SELECT count(*)::int AS n FROM users'))[0].n;
      const malformed = ['{"email": "x@sis.hust.edu.vn",', '{email: 1}', "{'a': 1}", 'null', '123', '"chuoi"', '[1,', '{"a":1}}'];
      for (const [method, path] of MUTATION_ROUTES) {
        for (const raw of malformed) {
          const r = await api(method, path, { cookie: u.cookie, rawBody: raw });
          assert.equal(r.status, 400, `${method} ${path} với body ${raw}: ${r.text}`);
          assert.deepEqual(r.data, { error: MALFORMED_JSON_MESSAGE });
          assert.equal(r.setCookie, null);
        }
      }
      assert.equal((await sql('SELECT count(*)::int AS n FROM users'))[0].n, usersBefore);
      assert.equal((await me(u.cookie)).data.authenticated, true, 'logout với body hỏng không được hủy phiên');
    });

    it('K1: không lộ nội dung body hỏng (có mật khẩu) trong phản hồi hay log', async () => {
      const secret = 'BiMatTrongJson#2026';
      const r = await api('POST', '/api/auth/login', { rawBody: `{"email":"a@sis.hust.edu.vn","password":"${secret}"` });
      assert.equal(r.status, 400);
      assert.ok(!r.text.includes(secret));
      assert.ok(!logLines.some((l) => l.includes(secret)), 'log chứa nội dung body');
      assert.ok(logLines.some((l) => l.includes('entity.parse.failed')), 'log ghi loại lỗi để truy vết');
    });

    it('K1 không đổi hợp đồng cũ: JSON hợp lệ nhưng sai kiểu, hoặc Content-Type không phải JSON → vẫn 400 kèm field như trước', async () => {
      assertErrorBody(await api('POST', '/api/auth/register', { rawBody: '[]' }), 400, 'email');
      assertErrorBody(await api('POST', '/api/auth/register', { rawBody: '{"email": 5}' }), 400, 'email');
      const res = await realFetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'text/plain' },
        body: '{"email":"x@sis.hust.edu.vn"',
      });
      const text = await res.text();
      collected.push({ where: 'POST /api/auth/register text/plain', text });
      assert.equal(res.status, 400);
      assert.equal(JSON.parse(text).field, 'email');
    });

    it('K2: body vượt giới hạn 700kb → 413 { error } (trước T5: 500); dữ liệu không đổi', async () => {
      const u = await onboardedUser();
      const r = await api('PATCH', '/api/profile', { cookie: u.cookie, body: { bio: 'x'.repeat(800_000) } });
      assertErrorBody(r, 413);
      assert.deepEqual(r.data, { error: PAYLOAD_TOO_LARGE_MESSAGE });
      assert.deepEqual((await me(u.cookie)).data.user.profile, VALID_ONBOARDING);
    });

    it('K2: giới hạn GIỮ NGUYÊN 700kb (716.800 byte): ngay dưới giới hạn vẫn được xử lý, ngay trên giới hạn → 413', async () => {
      const LIMIT = 700 * 1024;
      const bodyOfSize = (size: number) => {
        const head = '{"email":"x@gmail.com","pad":"';
        const tail = '"}';
        return head + 'a'.repeat(size - head.length - tail.length) + tail;
      };
      const under = await api('POST', '/api/auth/register', { rawBody: bodyOfSize(LIMIT) });
      assertErrorBody(under, 400, 'email');
      const over = await api('POST', '/api/auth/register', { rawBody: bodyOfSize(LIMIT + 1) });
      assertErrorBody(over, 413);
      // Ảnh đại diện lớn nhất hợp lệ (480.000 ký tự) vẫn nằm trong giới hạn.
      const u = await onboardedUser();
      const avatar = `data:image/png;base64,${'A'.repeat(480_000 - 22)}`;
      const ok = await api('PATCH', '/api/profile', { cookie: u.cookie, body: { avatar } });
      assert.equal(ok.status, 200, ok.text.slice(0, 200));
    });

    it('K3: route /api không tồn tại → 404 JSON (trước T5: trang HTML)', async () => {
      const r = await api('GET', '/api/khong-ton-tai');
      assertErrorBody(r, 404);
      assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
    });

    it('K3: mọi method trên nhiều đường dẫn /api không tồn tại → 404 JSON, không cần header chống CSRF', async () => {
      const paths = ['/api', '/api/', '/api/khong-ton-tai', '/api/auth', '/api/auth/khong-co', '/api/profile/complete/them', '/API/AUTH/KHONG-CO', '/api/khong-ton-tai?token=abc'];
      for (const path of paths) {
        for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
          for (const csrf of [true, false]) {
            const r = await api(method, path, { csrf, body: method === 'GET' || method === 'OPTIONS' ? undefined : {} });
            assert.equal(r.status, 404, `${method} ${path}: ${r.status} ${r.text.slice(0, 80)}`);
            assert.match(r.headers.get('content-type') ?? '', /application\/json/);
            assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
          }
        }
      }
      const head = await realFetch(`${baseUrl}/api/khong-ton-tai`, { method: 'HEAD' });
      assert.equal(head.status, 404);
    });

    it('K3: sai method trên route có thật → 404 JSON; route có thật vẫn hoạt động bình thường', async () => {
      for (const [method, path] of [
        ['GET', '/api/auth/login'], ['GET', '/api/auth/logout'], ['POST', '/api/auth/me'],
        ['PUT', '/api/profile'], ['DELETE', '/api/account/privacy'], ['GET', '/api/challenge/invite'],
        ['POST', '/api/health'], ['DELETE', '/api/auth/capabilities'],
      ]) {
        const r = await api(method, path, { body: method === 'GET' ? undefined : {} });
        assert.equal(r.status, 404, `${method} ${path}`);
        assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
      }
      assert.equal((await api('GET', '/api/auth/capabilities')).status, 200);
      assert.equal((await api('GET', '/api/account/privacy')).status, 401, 'GET /api/account/:userId vẫn khớp như trước');
    });
  });

  // =========================================================================
  describe('GET /api/health (B1-T5)', () => {
    it('200 { status: "ok", checks: { database: "ok" } }; không cache; không cần đăng nhập hay header chống CSRF', async () => {
      const r = await api('GET', '/api/health', { csrf: false });
      assert.equal(r.status, 200);
      assert.deepEqual(r.data, { status: 'ok', checks: { database: 'ok' } });
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.match(r.headers.get('x-request-id') ?? '', UUID_RE);
      const head = await realFetch(`${baseUrl}/api/health`, { method: 'HEAD' });
      assert.equal(head.status, 200);
    });

    it('không tiết lộ thông tin kết nối, phiên bản, schema hay dữ liệu', async () => {
      const r = await api('GET', '/api/health');
      assert.doesNotMatch(r.text, /postgres|union_hust|127\.0\.0\.1|localhost|5432|password|version|pgmigrations|users/i);
      assert.deepEqual(Object.keys(r.data).sort(), ['checks', 'status']);
    });

    it('không kiểm tra lại migration/schema ở mỗi request (đã kiểm tra một lần khi khởi tạo)', async () => {
      await sql('DROP INDEX idx_sessions_expires_at');
      try {
        for (let i = 0; i < 3; i++) assert.equal((await api('GET', '/api/health')).status, 200);
      } finally {
        // Khôi phục đúng định nghĩa của migration 20261214180100000_sessions-expires-at-index.
        await sql('CREATE INDEX idx_sessions_expires_at ON sessions (expires_at)');
      }
    });

    it('PostgreSQL không khả dụng → 503 { status: "unavailable", checks, error }; không lộ chi tiết lỗi; phục hồi → 200', async () => {
      let down = true;
      const app = await startSeparateApp(fakeStore(async () => {
        if (down) throw Object.assign(new Error('connect ECONNREFUSED 10.9.8.7:5432 password=lo-ra-khong'), { code: 'ECONNREFUSED' });
      }));
      try {
        const r = await app.health();
        assert.equal(r.status, 503);
        assert.deepEqual(r.data, {
          status: 'unavailable',
          checks: { database: 'unavailable' },
          error: DATABASE_UNAVAILABLE_MESSAGE,
        });
        assert.equal(r.headers.get('cache-control'), 'no-store');
        assert.doesNotMatch(r.text, /ECONNREFUSED|10\.9\.8\.7|5432|lo-ra-khong/);
        const rid = r.headers.get('x-request-id') ?? '';
        assert.ok(app.lines.some((l) => l.startsWith('[health]') && l.includes(rid) && l.includes('ECONNREFUSED')), 'log ghi mã lỗi kèm request ID');
        down = false;
        assert.equal((await app.health()).status, 200);
      } finally {
        await app.close();
      }
    });

    it('store thật mất kết nối (pool đã đóng) → 503', async () => {
      const ownStore = createAccountStore({ databaseUrl: testDb.target.connectionString });
      const app = await startSeparateApp(ownStore);
      try {
        assert.equal((await app.health()).status, 200);
        await ownStore.close();
        const r = await app.health();
        assert.equal(r.status, 503);
        assert.equal(r.data.status, 'unavailable');
      } finally {
        await app.close();
      }
    });

    it('khởi tạo database thất bại (ví dụ schema lệch sau khi khởi động lại) → 503', async () => {
      let calls = 0;
      const app = await startSeparateApp(fakeStore(async () => {}, async () => {
        calls += 1;
        if (calls > 1) throw new Error('Schema database không khớp');
      }));
      try {
        assert.equal((await app.health()).status, 503);
      } finally {
        await app.close();
      }
    });

    it('database treo → 503 trong giới hạn thời gian (không chờ vô hạn)', async () => {
      const app = await startSeparateApp(fakeStore(() => new Promise<void>(() => {})), 150);
      try {
        const started = Date.now();
        const r = await app.health();
        const elapsed = Date.now() - started;
        assert.equal(r.status, 503);
        assert.ok(elapsed >= 140 && elapsed < 2000, `mất ${elapsed}ms`);
      } finally {
        await app.close();
      }
    });
  });

  // =========================================================================
  describe('Request ID và log (B1-T5)', () => {
    it('mỗi phản hồi /api có header X-Request-Id (UUID) khác nhau; kể cả lỗi 400/401/403/404', async () => {
      const ids = new Set<string>();
      for (const r of [
        await api('GET', '/api/auth/me'),
        await api('POST', '/api/auth/login', { body: {} }),
        await api('POST', '/api/auth/change-password', { body: {} }),
        await api('POST', '/api/auth/logout', { csrf: false }),
        await api('GET', '/api/khong-ton-tai'),
        await api('POST', '/api/auth/login', { rawBody: '{' }),
      ]) {
        const rid = r.headers.get('x-request-id') ?? '';
        assert.match(rid, UUID_RE);
        ids.add(rid);
      }
      assert.equal(ids.size, 6);
    });

    it('một dòng log mỗi request: method, đường dẫn, status, thời gian xử lý, request ID', async () => {
      const r = await api('GET', '/api/auth/me');
      const rid = r.headers.get('x-request-id')!;
      const line = logLines.find((l) => l.includes(rid));
      assert.ok(line, 'không tìm thấy dòng log của request');
      assert.match(line, new RegExp(`^\\[http\\] GET /api/auth/me 200 \\d+ms rid=${rid}$`));
      const nf = await api('DELETE', '/api/khong-ton-tai');
      assert.ok(logLines.some((l) => l === `[http] DELETE /api/khong-ton-tai 404 ${l.split(' ')[4]} rid=${nf.headers.get('x-request-id')}`));
    });

    it('log lỗi 500 có request ID trùng với header phản hồi', async () => {
      const u = await registerUser();
      const original = store.updateUserPrivacy.bind(store);
      (store as any).updateUserPrivacy = async () => { throw new Error('lỗi nội bộ giả lập'); };
      try {
        const r = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: true } });
        assert.equal(r.status, 500);
        const rid = r.headers.get('x-request-id')!;
        assert.ok(logLines.some((l) => l.startsWith('[api] PATCH /api/account/privacy') && l.includes(`rid=${rid}`) && l.includes('lỗi nội bộ giả lập')));
        assert.ok(logLines.some((l) => l.startsWith('[http] PATCH /api/account/privacy 500') && l.includes(rid)));
      } finally {
        (store as any).updateUserPrivacy = original;
      }
    });

    it('không ghi query string, header Authorization, cookie hay body vào log', async () => {
      const u = await registerUser();
      const before = logLines.length;
      const r = await api('GET', '/api/auth/me?token=QUERY-SECRET-123&password=QS-PW', {
        cookie: u.cookie,
        headers: { Authorization: 'Bearer AUTH-SECRET-XYZ' },
      });
      assert.equal(r.status, 200);
      await api('POST', '/api/auth/login', { body: { email: u.email, password: 'BiMatBodyLog2026' } });
      const newLines = logLines.slice(before).join('\n');
      for (const s of ['QUERY-SECRET-123', 'QS-PW', 'AUTH-SECRET-XYZ', 'Bearer', u.cookie.split('=')[1], 'BiMatBodyLog2026', u.email, '?']) {
        assert.ok(!newLines.includes(s), `log chứa "${s}"`);
      }
      assert.ok(newLines.includes('[http] GET /api/auth/me 200'));
    });

    it('request không thuộc /api không bị ghi log và không có X-Request-Id', async () => {
      const before = logLines.length;
      const res = await realFetch(`${baseUrl}/favicon.ico`);
      await res.text();
      assert.equal(res.headers.get('x-request-id'), null);
      assert.equal(logLines.length, before);
    });
  });

  // =========================================================================
  // =========================================================================
  // B1-T6 – Backend Security Hardening
  // =========================================================================
  describe('B1-T6 – K4: IP client đáng tin cậy và rate limit', () => {
    const SPOOF_HEADER_SETS = (i: number): Record<string, string> => ({
      'X-Forwarded-For': `203.0.113.${i}, 198.51.100.${i}`,
      'X-Real-IP': `192.0.2.${i}`,
      'X-Vercel-Forwarded-For': `198.18.0.${i}`,
      Forwarded: `for=192.0.2.${i}`,
    });

    it('K4: header X-Forwarded-For do client tự đặt không vượt được giới hạn đăng ký theo IP (trước T6: vượt được; trước đây là test "todo")', async () => {
      for (let i = 0; i < 10; i++) {
        assert.equal((await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } })).status, 400);
      }
      const spoofed = await api('POST', '/api/auth/register', {
        headers: { 'X-Forwarded-For': '203.0.113.77' },
        body: { email: 'x@gmail.com' },
      });
      assertErrorBody(spoofed, 429);
    });

    it('K4 (local): mọi header IP giả mạo đều bị bỏ qua – đăng ký, đăng nhập, quên mật khẩu đều bị giới hạn; chỉ có MỘT khóa rate limit theo địa chỉ socket', async () => {
      for (let i = 1; i <= 10; i++) {
        assert.equal((await api('POST', '/api/auth/register', { headers: SPOOF_HEADER_SETS(i), body: { email: 'x@gmail.com' } })).status, 400);
      }
      assertErrorBody(await api('POST', '/api/auth/register', { headers: SPOOF_HEADER_SETS(99), body: { email: 'x@gmail.com' } }), 429);

      const u = await registerUser();
      for (let i = 1; i <= 5; i++) {
        assert.equal((await api('POST', '/api/auth/login', { headers: SPOOF_HEADER_SETS(i), body: { email: u.email, password: `Sai${i}Pass2026` } })).status, 401);
      }
      assertErrorBody(await api('POST', '/api/auth/login', { headers: SPOOF_HEADER_SETS(42), body: { email: u.email, password: u.password } }), 429);

      for (let i = 1; i <= 5; i++) {
        assert.equal((await api('POST', '/api/auth/forgot-password', { headers: SPOOF_HEADER_SETS(i), body: { email: 'x@gmail.com' } })).status, 400);
      }
      assertErrorBody(await api('POST', '/api/auth/forgot-password', { headers: SPOOF_HEADER_SETS(7), body: { email: nextEmail() } }), 429);

      // Mọi request (dù gửi header IP nào) chỉ tạo khóa theo địa chỉ socket 127.0.0.1.
      const keys = (await sql<{ limit_key: string }>('SELECT limit_key FROM auth_rate_limits ORDER BY limit_key')).map((r) => r.limit_key);
      assert.deepEqual(keys, ['forgot:127.0.0.1', `login:127.0.0.1:${u.email}`, 'register:127.0.0.1']);
    });

    it('K4: rate limit chính xác dưới nhiều request ĐỒNG THỜI có header IP khác nhau: đăng ký đúng 10, đăng nhập đúng 5, quên mật khẩu đúng 5', async () => {
      const reg = await Promise.all(Array.from({ length: 15 }, (_, i) =>
        api('POST', '/api/auth/register', { headers: SPOOF_HEADER_SETS(i + 1), body: { email: 'x@gmail.com' } })));
      assert.equal(reg.filter((r) => r.status === 400).length, 10);
      assert.equal(reg.filter((r) => r.status === 429).length, 5);
      for (const r of reg.filter((x) => x.status === 429)) assert.match(r.headers.get('retry-after') ?? '', /^\d+$/);

      const u = await registerUser();
      const login = await Promise.all(Array.from({ length: 8 }, (_, i) =>
        api('POST', '/api/auth/login', { headers: SPOOF_HEADER_SETS(i + 1), body: { email: u.email, password: `Sai${i}Pass2026` } })));
      assert.equal(login.filter((r) => r.status === 401).length, 5);
      assert.equal(login.filter((r) => r.status === 429).length, 3);

      const forgot = await Promise.all(Array.from({ length: 7 }, (_, i) =>
        api('POST', '/api/auth/forgot-password', { headers: SPOOF_HEADER_SETS(i + 1), body: { email: 'x@gmail.com' } })));
      assert.equal(forgot.filter((r) => r.status === 400).length, 5);
      assert.equal(forgot.filter((r) => r.status === 429).length, 2);
    });

    it('K4: chuẩn hóa địa chỉ IP (IPv4-mapped IPv6, chữ hoa IPv6, ngoặc vuông); giá trị không phải IP → null', () => {
      assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
      assert.equal(normalizeIp(' 198.51.100.7 '), '198.51.100.7');
      assert.equal(normalizeIp('2001:DB8::1'), '2001:db8::1');
      assert.equal(normalizeIp('[2001:db8::2]'), '2001:db8::2');
      for (const bad of ['', 'unknown', '999.1.1.1', '1.2.3', 'evil.example.com', '1.2.3.4:80', '<script>', undefined, null]) {
        assert.equal(normalizeIp(bad as string), null, String(bad));
      }
    });

    it('K4 (chế độ Vercel – api/index.ts): IP từ x-vercel-forwarded-for (dự phòng x-real-ip); X-Forwarded-For bị bỏ qua; nhiều giá trị → lấy mục cuối; header thiếu/không hợp lệ → chung một nhóm', async () => {
      const v = await startModeApp({ clientIpSource: 'vercel' });
      try {
        const reg = (headers: Record<string, string>) => v.call('POST', '/api/auth/register', { body: { email: 'x@gmail.com' }, headers });
        for (let i = 0; i < 10; i++) {
          assert.equal((await reg({ 'X-Vercel-Forwarded-For': '198.51.100.1', 'X-Forwarded-For': `203.0.113.${i}` })).status, 400);
        }
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': '198.51.100.1', 'X-Forwarded-For': '203.0.113.200' })).status, 429, 'X-Forwarded-For không đổi được khóa');
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': '203.0.113.9, 198.51.100.1' })).status, 429, 'mục cuối là IP do proxy ghi');
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': '::ffff:198.51.100.1' })).status, 429);
        assert.equal((await reg({ 'X-Real-IP': '198.51.100.1' })).status, 429, 'x-real-ip dự phòng khi thiếu x-vercel-forwarded-for');
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': '198.51.100.2' })).status, 400, 'IP khác có giới hạn riêng');

        // Header thiếu hoặc không hợp lệ: không tạo được khóa mới – tất cả chung nhóm địa chỉ socket.
        const junk = ['not-an-ip', '999.1.1.1', '', 'evil.example.com', '1.2.3.4, rác'];
        for (let i = 0; i < 10; i++) {
          const value = junk[i % junk.length];
          const r = await reg(value ? { 'X-Vercel-Forwarded-For': value, 'X-Forwarded-For': `203.0.113.${i}` } : {});
          assert.equal(r.status, 400, `lần ${i + 1}`);
        }
        assert.equal((await reg({ 'X-Vercel-Forwarded-For': 'rác-khác' })).status, 429);
        const keys = (await sql<{ limit_key: string }>("SELECT limit_key FROM auth_rate_limits WHERE limit_key LIKE 'register:%' ORDER BY limit_key")).map((r) => r.limit_key);
        assert.deepEqual(keys, ['register:127.0.0.1', 'register:198.51.100.1', 'register:198.51.100.2']);
      } finally {
        await v.close();
      }
    });
  });

  describe('B1-T6 – Retry-After (D5)', () => {
    it('mọi phản hồi 429 có Retry-After (giây) = thời gian chờ thực tế; thông báo giữ nguyên', async () => {
      emailServiceOn();
      const checks: ApiResult[] = [];
      for (let i = 0; i < 10; i++) await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } });
      checks.push(await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } }));
      const u = await registerUser();
      for (let i = 0; i < 5; i++) await api('POST', '/api/auth/login', { body: { email: u.email, password: `Sai${i}Pass2026` } });
      checks.push(await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } }));
      for (let i = 0; i < 5; i++) await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: `Sai${i}Pass2026`, newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } });
      checks.push(await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } }));
      for (let i = 0; i < 5; i++) await api('POST', '/api/auth/forgot-password', { body: { email: 'x@gmail.com' } });
      checks.push(await api('POST', '/api/auth/forgot-password', { body: { email: u.email } }));
      for (let i = 0; i < 3; i++) await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      checks.push(await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie }));

      for (const r of checks) {
        assertErrorBody(r, 429);
        assert.match(r.data.error, /15 phút/);
        const seconds = Number(r.headers.get('retry-after'));
        assert.ok(seconds >= 899 && seconds <= 900, `Retry-After = ${r.headers.get('retry-after')}`);
      }
    });

    it('Retry-After giảm theo thời gian chờ còn lại (không phải hằng số)', async () => {
      for (let i = 0; i < 11; i++) await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } });
      await sql("UPDATE auth_rate_limits SET blocked_until = $1 WHERE limit_key = 'register:127.0.0.1'", [Date.now() + 125_000]);
      const r = await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } });
      assertErrorBody(r, 429);
      const seconds = Number(r.headers.get('retry-after'));
      assert.ok(seconds >= 124 && seconds <= 125, `Retry-After = ${seconds}`);
      assert.match(r.data.error, /sau 3 phút/);
      // Hết thời gian chặn và hết cửa sổ 15 phút → được xử lý lại (quy tắc rate limit giữ nguyên).
      await sql("UPDATE auth_rate_limits SET blocked_until = $1, window_start = $2 WHERE limit_key = 'register:127.0.0.1'", [Date.now() - 1, Date.now() - 16 * 60_000]);
      assert.equal((await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } })).status, 400, 'hết thời gian chờ → được xử lý lại');
    });
  });

  describe('B1-T6 – K5: thời gian phản hồi đăng nhập', () => {
    it('K5: email chưa đăng ký có thời gian xử lý tương đương sai mật khẩu (chạy scrypt với hash giả); cùng 401, cùng thông báo; không tạo dữ liệu', async () => {
      const u = await registerUser();
      const usersBefore = (await sql('SELECT count(*)::int AS n FROM users'))[0].n;
      const timed = async (email: string) => {
        const t0 = performance.now();
        const r = await api('POST', '/api/auth/login', { body: { email, password: 'SaiMatKhau2026' } });
        return { r, ms: performance.now() - t0 };
      };
      const known: number[] = [];
      const unknown: number[] = [];
      let message = '';
      for (let i = 0; i < 14; i++) {
        await clearRateLimits();
        const a = await timed(u.email);
        const b = await timed(nextEmail('ghost'));
        assertErrorBody(a.r, 401);
        assertErrorBody(b.r, 401);
        assert.equal(a.r.data.error, b.r.data.error);
        message = b.r.data.error;
        if (i >= 2) { known.push(a.ms); unknown.push(b.ms); } // 2 vòng đầu: khởi động
      }
      const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
      const ratio = median(unknown) / median(known);
      // Trước T6: ~0,1 (≈3ms so với ≈31ms). Ngưỡng rộng để không phụ thuộc tốc độ máy.
      assert.ok(ratio > 0.6 && ratio < 1.6, `tỉ lệ trung vị chưa đăng ký / sai mật khẩu = ${ratio.toFixed(3)} (${median(unknown).toFixed(1)}ms / ${median(known).toFixed(1)}ms)`);
      assert.ok(message.length > 0);
      assert.equal((await sql('SELECT count(*)::int AS n FROM users'))[0].n, usersBefore, 'không tạo tài khoản giả');
    });
  });

  describe('B1-T6 – K6: transaction cho nghiệp vụ mật khẩu và token', () => {
    async function injectFailure(table: 'sessions' | 'users', userId: string, when: 'DELETE' | 'UPDATE') {
      assert.match(userId, /^u-[0-9a-f]{20}$/);
      await sql(`CREATE OR REPLACE FUNCTION k6_injected_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'k6 injected failure'; END $$`);
      const condition = when === 'DELETE' ? `OLD.user_id = '${userId}'` : `NEW.id = '${userId}' AND NEW.email_verified AND NOT OLD.email_verified`;
      await sql(`CREATE TRIGGER k6_injected_failure BEFORE ${when} ON ${table} FOR EACH ROW WHEN (${condition}) EXECUTE FUNCTION k6_injected_failure()`);
      return async () => { await sql(`DROP TRIGGER IF EXISTS k6_injected_failure ON ${table}`); };
    }
    async function requestReset(email: string) {
      const r = await api('POST', '/api/auth/forgot-password', { body: { email } });
      assert.equal(r.status, 200, r.text);
      return tokenFrom(lastEmailTo(email), '/reset-password');
    }
    const passwordHashOf = async (id: string) => (await sql('SELECT password_hash FROM users WHERE id = $1', [id]))[0].password_hash as string;
    const sessionCount = async (id: string) => (await sql('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [id]))[0].n as number;
    const resetBody = (token: string, pw: string) => ({ token, newPassword: pw, confirmNewPassword: pw });

    it('đặt lại mật khẩu: lỗi ở bước hủy phiên → 500 và ROLLBACK (token chưa bị dùng, mật khẩu không đổi, phiên còn); hết lỗi → token vẫn dùng được', async () => {
      emailServiceOn();
      const u = await registerUser();
      const token = await requestReset(u.email);
      const hashBefore = await passwordHashOf(u.id);
      const drop = await injectFailure('sessions', u.id, 'DELETE');
      try {
        const r = await api('POST', '/api/auth/reset-password', { body: resetBody(token, STRONG_PW_2) });
        assertErrorBody(r, 500);
        assert.equal(r.data.error, GENERIC_500);
      } finally {
        await drop();
      }
      assert.equal(await passwordHashOf(u.id), hashBefore, 'mật khẩu không được đổi');
      assert.equal((await sql('SELECT used_at FROM auth_tokens WHERE user_id = $1 AND purpose = $2', [u.id, 'password_reset']))[0].used_at, null, 'token chưa bị đánh dấu đã dùng');
      assert.equal((await me(u.cookie)).data.authenticated, true, 'phiên vẫn còn');
      const ok = await api('POST', '/api/auth/reset-password', { body: resetBody(token, STRONG_PW_2) });
      assert.equal(ok.status, 200, ok.text);
      assert.equal((await me(u.cookie)).data.authenticated, false);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: STRONG_PW_2 } })).status, 200);
    });

    it('đổi mật khẩu: lỗi ở bước hủy phiên khác → 500 và ROLLBACK (mật khẩu không đổi, phiên khác còn, bộ đếm sai mật khẩu không bị xóa)', async () => {
      const u = await registerUser();
      const other = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      assert.equal((await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: 'SaiMatKhau2026', newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } })).status, 400);
      const hashBefore = await passwordHashOf(u.id);
      const drop = await injectFailure('sessions', u.id, 'DELETE');
      try {
        const r = await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } });
        assertErrorBody(r, 500);
      } finally {
        await drop();
      }
      assert.equal(await passwordHashOf(u.id), hashBefore);
      assert.equal((await me(other.cookie)).data.authenticated, true, 'phiên khác vẫn còn');
      const counter = await sql('SELECT attempts FROM auth_rate_limits WHERE limit_key = $1', [`change-pw:${u.id}`]);
      assert.equal(counter[0]?.attempts, 2, 'bộ đếm không bị xóa khi rollback');
      const ok = await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } });
      assert.equal(ok.status, 200);
      assert.equal((await me(other.cookie)).data.authenticated, false);
      assert.equal((await sql('SELECT count(*)::int AS n FROM auth_rate_limits WHERE limit_key = $1', [`change-pw:${u.id}`]))[0].n, 0);
    });

    it('xác minh email: lỗi khi đánh dấu đã xác minh → 500 và ROLLBACK (token chưa bị dùng); hết lỗi → xác minh được', async () => {
      emailServiceOn();
      const email = nextEmail();
      await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
      const reg = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      const token = tokenFrom(lastEmailTo(email), '/verify-email');
      const drop = await injectFailure('users', reg.data.user.id, 'UPDATE');
      try {
        assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token } }), 500);
      } finally {
        await drop();
      }
      assert.equal((await sql('SELECT used_at FROM auth_tokens WHERE user_id = $1', [reg.data.user.id]))[0].used_at, null);
      const ok = await api('POST', '/api/auth/verify-email', { body: { token } });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.user.emailVerified, true);
    });

    it('đồng thời: 5 yêu cầu đặt lại mật khẩu cùng một token → đúng 1 thành công; mật khẩu cuối cùng là của yêu cầu thành công; mọi phiên bị hủy', async () => {
      emailServiceOn();
      const u = await registerUser();
      const token = await requestReset(u.email);
      const passwords = Array.from({ length: 5 }, (_, i) => `SongSong${i}Pass2026`);
      const results = await Promise.all(passwords.map((pw) => api('POST', '/api/auth/reset-password', { body: resetBody(token, pw) })));
      assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => r.status).join(','));
      assert.equal(results.filter((r) => r.status === 400).length, 4);
      const winner = passwords[results.findIndex((r) => r.status === 200)];
      assert.equal(await sessionCount(u.id), 0);
      for (const pw of passwords) {
        await clearRateLimits();
        const login = await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } });
        assert.equal(login.status, pw === winner ? 200 : 401, pw);
      }
    });

    it('đồng thời: 4 yêu cầu đổi mật khẩu từ cùng phiên → đúng 1 thành công, còn lại 400 field "currentPassword" (như khi gửi tuần tự); mật khẩu cuối cùng khớp yêu cầu thành công', async () => {
      const u = await registerUser();
      const passwords = Array.from({ length: 4 }, (_, i) => `DongThoi${i}Pass2026`);
      const results = await Promise.all(passwords.map((pw) =>
        api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: pw, confirmNewPassword: pw } })));
      assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => r.status).join(','));
      for (const r of results.filter((x) => x.status !== 200)) assertErrorBody(r, 400, 'currentPassword');
      const winner = passwords[results.findIndex((r) => r.status === 200)];
      assert.equal((await me(u.cookie)).data.authenticated, true, 'phiên hiện tại được giữ');
      for (const pw of [...passwords, u.password]) {
        await clearRateLimits();
        assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } })).status, pw === winner ? 200 : 401, pw);
      }
    });

    it('đồng thời: 5 yêu cầu xác minh email cùng token → đúng 1 thành công', async () => {
      emailServiceOn();
      const email = nextEmail();
      await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
      await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      const token = tokenFrom(lastEmailTo(email), '/verify-email');
      const results = await Promise.all(Array.from({ length: 5 }, () => api('POST', '/api/auth/verify-email', { body: { token } })));
      assert.equal(results.filter((r) => r.status === 200).length, 1);
      assert.equal(results.filter((r) => r.status === 400).length, 4);
    });

    it('đồng thời: đặt lại mật khẩu song song với yêu cầu token mới và với đổi mật khẩu → không lỗi 500 (không deadlock); trạng thái cuối nhất quán', async () => {
      emailServiceOn();
      for (let round = 0; round < 6; round++) {
        await clearRateLimits();
        const u = await registerUser();
        const token = await requestReset(u.email);
        const pw = `VongLap${round}Pass2026`;
        const [reset, forgot, change] = await Promise.all([
          api('POST', '/api/auth/reset-password', { body: resetBody(token, pw) }),
          api('POST', '/api/auth/forgot-password', { body: { email: u.email } }),
          api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: STRONG_PW_2, confirmNewPassword: STRONG_PW_2 } }),
        ]);
        assert.ok([200, 400].includes(reset.status), `reset ${reset.status} ${reset.text}`);
        assert.equal(forgot.status, 200, forgot.text);
        assert.ok([200, 400, 401].includes(change.status), `change ${change.status} ${change.text}`);
        await clearRateLimits();
        if (reset.status === 200) {
          // Đặt lại thành công luôn hủy mọi phiên; mật khẩu cuối là mật khẩu đặt lại, trừ khi đổi mật khẩu commit SAU
          // (không thể: phiên của yêu cầu đổi mật khẩu đã bị hủy ⇒ 401).
          assert.equal(await sessionCount(u.id), 0);
          assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } })).status, 200);
          assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: STRONG_PW_2 } })).status, 401);
        } else {
          assert.equal(change.status, 200, 'token bị thay bởi yêu cầu mới; đổi mật khẩu thành công');
          assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: STRONG_PW_2 } })).status, 200);
        }
      }
    });
  });

  describe('B1-T6 – cookie phiên, CSRF, CORS', () => {
    it('cookie phiên: SameSite=Lax; HttpOnly; Secure; không Partitioned; xóa cookie kiểu cũ trước khi đặt cookie mới', async () => {
      const u = await registerUser();
      const login = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      assertSessionCookieSet(login);
      assert.ok(!login.setCookie!.includes('Partitioned'));
      assert.ok(!login.setCookie!.includes('SameSite=None'));
      const out = await api('POST', '/api/auth/logout', { cookie: login.cookie });
      assertSessionCookieCleared(out);
    });

    it('chuyển tiếp cookie kiểu cũ: request gửi 2 giá trị union_session (cũ không hợp lệ + mới) vẫn đăng nhập; đăng xuất hủy phiên của MỌI giá trị gửi lên', async () => {
      const u = await registerUser();
      const second = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      const bValue = second.cookie!.split('=')[1];
      const aValue = u.cookie.split('=')[1];
      const staleFirst = `${SESSION_COOKIE_NAME}=${'0'.repeat(64)}; ${SESSION_COOKIE_NAME}=${bValue}`;
      assert.equal((await me(staleFirst)).data.authenticated, true);
      const out = await api('POST', '/api/auth/logout', { cookie: `${SESSION_COOKIE_NAME}=${aValue}; ${SESSION_COOKIE_NAME}=${bValue}` });
      assert.equal(out.status, 200);
      assert.equal((await me(u.cookie)).data.authenticated, false);
      assert.equal((await me(second.cookie)).data.authenticated, false);
      assert.equal((await sql('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [u.id]))[0].n, 0);
    });

    it('CSRF: Sec-Fetch-Site: cross-site → 403; same-origin vẫn được chấp nhận', async () => {
      assertErrorBody(await api('POST', '/api/auth/logout', { headers: { 'Sec-Fetch-Site': 'cross-site' } }), 403);
      assertErrorBody(await api('POST', '/api/auth/login', { headers: { 'Sec-Fetch-Site': 'cross-site' }, body: { email: nextEmail(), password: STRONG_PW } }), 403);
      assert.equal((await api('POST', '/api/auth/logout', { headers: { 'Sec-Fetch-Site': 'same-origin' }, origin: `http://${host}` })).status, 200);
    });

    it('CSRF (local): X-Forwarded-Host do client gửi không giúp Origin lạ vượt kiểm tra (trước T6: được chấp nhận)', async () => {
      const r = await api('POST', '/api/auth/logout', { origin: 'https://evil.example.com', headers: { 'X-Forwarded-Host': 'evil.example.com' } });
      assertErrorBody(r, 403);
    });

    it('CSRF (chế độ Vercel): Origin so với x-forwarded-host do Vercel đặt; Origin lạ vẫn bị chặn', async () => {
      const v = await startModeApp({ clientIpSource: 'vercel' });
      try {
        const ok = await v.call('POST', '/api/auth/logout', { headers: { Origin: 'https://union.example.vn', 'X-Forwarded-Host': 'union.example.vn' } });
        assert.equal(ok.status, 200);
        const bad = await v.call('POST', '/api/auth/logout', { headers: { Origin: 'https://evil.example.com', 'X-Forwarded-Host': 'union.example.vn' } });
        assert.equal(bad.status, 403);
      } finally {
        await v.close();
      }
    });

    it('không mở CORS: không có Access-Control-Allow-Origin kể cả với Origin lạ hoặc preflight', async () => {
      const pre = await realFetch(`${baseUrl}/api/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-requested-with' },
      });
      await pre.text();
      assert.equal(pre.headers.get('access-control-allow-origin'), null);
      assert.equal(pre.headers.get('access-control-allow-credentials'), null);
      const r = await api('GET', '/api/auth/me', { origin: 'https://evil.example.com' });
      assert.equal(r.headers.get('access-control-allow-origin'), null);
    });

    it('liên kết trong email (local, không có APP_URL) không dùng X-Forwarded-Host/Proto do client gửi', async () => {
      emailServiceOn();
      const u = await registerUser();
      const r = await api('POST', '/api/auth/forgot-password', { body: { email: u.email }, headers: { 'X-Forwarded-Host': 'evil.example.com', 'X-Forwarded-Proto': 'https' } });
      assert.equal(r.status, 200);
      const mail = lastEmailTo(u.email)!;
      assert.ok(mail.text.includes(`http://${host}/reset-password?token=`), 'liên kết dựng từ Host thật');
      assert.ok(!mail.text.includes('evil.example.com'));
    });
  });

  describe('B1-T6 – security headers (helmet)', () => {
    const API_CSP = "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'";

    function assertApiSecurityHeaders(h: Headers, where: string, hsts = false) {
      assert.equal(h.get('content-security-policy'), API_CSP, where);
      assert.equal(h.get('content-security-policy-report-only'), null, where);
      assert.equal(h.get('x-frame-options'), 'DENY', where);
      assert.equal(h.get('x-content-type-options'), 'nosniff', where);
      assert.equal(h.get('referrer-policy'), 'no-referrer', where);
      assert.equal(h.get('cross-origin-resource-policy'), 'same-origin', where);
      assert.equal(h.get('cross-origin-opener-policy'), 'same-origin', where);
      assert.equal(h.get('x-powered-by'), null, where);
      assert.equal(h.get('strict-transport-security'), hsts ? 'max-age=31536000; includeSubDomains' : null, where);
      assert.match(h.get('x-request-id') ?? '', UUID_RE, where);
    }

    it('mọi phản hồi /api (200, 400, 401, 403, 404, 413, 429, 500) có bộ security header chặt; không có X-Powered-By; không HSTS khi chạy local', async () => {
      const u = await registerUser();
      const cases: [string, ApiResult][] = [
        ['GET me', await me(u.cookie)],
        ['GET health', await api('GET', '/api/health')],
        ['400', await api('POST', '/api/auth/login', { rawBody: '{"email":' })],
        ['401', await api('GET', '/api/account/me')],
        ['403', await api('POST', '/api/auth/logout', { csrf: false })],
        ['404', await api('DELETE', '/api/khong-ton-tai')],
        ['404 hoa', await api('GET', '/API/Khong-Ton-Tai')],
        ['413', await api('POST', '/api/auth/register', { body: { pad: 'x'.repeat(720 * 1024) } })],
      ];
      for (let i = 0; i < 11; i++) await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } });
      cases.push(['429', await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } })]);
      for (const [where, r] of cases) assertApiSecurityHeaders(r.headers, where);
      assert.equal(cases.find(([w]) => w === '429')![1].status, 429);
    });

    it('lỗi 500 cũng có security header', async () => {
      const broken = fakeStore(async () => {});
      (broken as any).findSession = async () => { throw new Error('lỗi nội bộ giả lập'); };
      const lines: string[] = [];
      const { app } = await createApp({ store: broken, logger: { info: (l) => { lines.push(l); }, error: (l) => { lines.push(l); } } });
      const srv = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
      try {
        const res = await realFetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/auth/me`, { headers: { Cookie: `${SESSION_COOKIE_NAME}=${'a'.repeat(64)}` } });
        collected.push({ where: 'GET /api/auth/me (store lỗi)', text: await res.text() });
        assert.equal(res.status, 500);
        assertApiSecurityHeaders(res.headers, '500');
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    });

    it('hsts: true (production / Vercel) → Strict-Transport-Security', async () => {
      const v = await startModeApp({ hsts: true });
      try {
        const r = await v.call('GET', '/api/auth/me');
        assertApiSecurityHeaders(r.headers, 'hsts', true);
      } finally {
        await v.close();
      }
    });
  });

  describe('B1-T6 – D7: lỗi đọc request đã phân loại', () => {
    it('bảng mã ký tự không hỗ trợ → 415 (trước T6: 500); không thay đổi dữ liệu', async () => {
      const before = (await sql('SELECT count(*)::int AS n FROM users'))[0].n;
      for (const path of ['/api/auth/register', '/api/auth/login', '/api/profile/complete']) {
        const r = await api('POST', path, { rawBody: '{"email":"a@sis.hust.edu.vn"}', headers: { 'Content-Type': 'application/json; charset=latin1' } });
        assertErrorBody(r, 415);
        assert.equal(r.data.error, UNSUPPORTED_CHARSET_MESSAGE);
        assert.equal(r.setCookie, null);
      }
      assert.equal((await sql('SELECT count(*)::int AS n FROM users'))[0].n, before);
    });

    it('kiểu nén không hỗ trợ → 415; dữ liệu nén hỏng → 400; nén gzip hợp lệ vẫn được xử lý như trước', async () => {
      const unsupported = await api('POST', '/api/auth/login', { rawBody: '{}', headers: { 'Content-Encoding': 'compress' } });
      assertErrorBody(unsupported, 415);
      assert.equal(unsupported.data.error, UNSUPPORTED_ENCODING_MESSAGE);

      const corrupt = await realFetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'X-Requested-With': 'XMLHttpRequest' },
        body: 'đây không phải gzip – BiMatTrongBody2026',
      });
      const corruptText = await corrupt.text();
      collected.push({ where: 'POST login gzip hỏng', text: corruptText });
      assert.equal(corrupt.status, 400);
      assert.deepEqual(JSON.parse(corruptText), { error: UNREADABLE_BODY_MESSAGE });

      const gz = await realFetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'X-Requested-With': 'XMLHttpRequest' },
        body: zlib.gzipSync(JSON.stringify({ email: 'x@gmail.com', password: STRONG_PW })),
      });
      const gzText = await gz.text();
      collected.push({ where: 'POST login gzip', text: gzText });
      assert.equal(gz.status, 400);
      assert.equal(JSON.parse(gzText).field, 'email');
    });

    it('tham số đường dẫn mã hóa % sai → 400 JSON (trước T6: 500)', async () => {
      const u = await registerUser();
      for (const path of ['/api/account/%E0%A4%A', '/api/account/%', '/api/profile/%ZZ']) {
        const r = await api(path.startsWith('/api/profile') ? 'PATCH' : 'GET', path, { cookie: u.cookie, body: path.startsWith('/api/profile') ? {} : undefined });
        assertErrorBody(r, 400);
        assert.equal(r.data.error, INVALID_REQUEST_MESSAGE);
      }
    });

    it('client ngắt kết nối giữa chừng khi gửi body → ghi log mức info (không phải lỗi 500), không lộ nội dung body', async () => {
      const port = (server.address() as AddressInfo).port;
      const marker = `NgatGiuaChung${Date.now()}`;
      await new Promise<void>((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
          socket.write(`POST /api/auth/login HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nX-Requested-With: XMLHttpRequest\r\nContent-Length: 500\r\n\r\n{"email":"${marker}`);
          setTimeout(() => { socket.destroy(); resolve(); }, 100);
        });
        socket.on('error', reject);
      });
      const deadline = Date.now() + 3000;
      while (!logLines.some((l) => l.includes('request.aborted')) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const line = logLines.find((l) => l.includes('request.aborted'));
      assert.ok(line, 'có dòng log request.aborted');
      assert.ok(!logLines.some((l) => l.includes(marker)), 'log không chứa nội dung body');
      assert.ok(!logLines.some((l) => l.includes('request.aborted') && l.includes('thất bại')), 'không ghi như lỗi hệ thống');
    });
  });

  describe('B1-T6 – log không lộ dữ liệu trong đường dẫn', () => {
    it('đoạn đường dẫn giống token (≥ 32 ký tự) hoặc email bị che bằng [redacted]', async () => {
      const token = 'ab'.repeat(32);
      const email = 'lo.email.2026@sis.hust.edu.vn';
      const r1 = await api('GET', `/api/auth/reset-password/${token}`);
      const r2 = await api('GET', `/api/account/${encodeURIComponent(email)}`);
      const r3 = await api('GET', `/api/account/${email}`);
      assert.equal(r1.status, 404);
      for (const r of [r1, r2, r3]) {
        const rid = r.headers.get('x-request-id')!;
        const line = logLines.find((l) => l.includes(rid));
        assert.ok(line, `thiếu log cho ${rid}`);
        assert.ok(line!.includes('[redacted]'), line);
        assert.ok(!line!.includes(token) && !line!.includes('lo.email') && !line!.includes('%40'), line);
      }
      const normal = await api('GET', '/api/account/u-0123456789abcdef0123');
      const normalLine = logLines.find((l) => l.includes(normal.headers.get('x-request-id')!));
      assert.ok(normalLine!.includes('/api/account/u-0123456789abcdef0123'), 'đường dẫn bình thường giữ nguyên');
    });
  });

  describe('B1-T6 – dọn dữ liệu xác thực hết hạn', () => {
    it('khi tạo phiên: xóa phiên hết hạn, token hết hạn, bộ đếm rate limit cũ không còn tác dụng; GIỮ dữ liệu còn hiệu lực', async () => {
      const u = await registerUser();
      const now = Date.now();
      const day = 24 * 60 * 60 * 1000;
      await sql('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4), ($5, $2, $6, $4)',
        ['e'.repeat(64), u.id, now - 1000, now - 8 * day, 'f'.repeat(64), now + day]);
      await sql(`INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at) VALUES
        ($1, $4, 'password_reset', $5, NULL, $7), ($2, $4, 'email_verification', $5, $5, $7), ($3, $4, 'email_verification', $6, NULL, $7)`,
        ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64), u.id, now - 1000, now + day, now - 2 * day]);
      await sql(`INSERT INTO auth_rate_limits (limit_key, attempts, window_start, blocked_until) VALUES
        ('cu-khong-con-tac-dung', 3, $1, 0), ('cu-dang-bi-chan', 6, $1, $2), ('moi', 2, $3, 0), ('cu-het-chan', 6, $1, $4)`,
        [now - 2 * day, now + 60_000, now - 10 * 60_000, now - day]);

      const login = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      assert.equal(login.status, 200);

      const sessions = (await sql('SELECT token_hash FROM sessions WHERE user_id = $1', [u.id])).map((r) => r.token_hash);
      assert.ok(!sessions.includes('e'.repeat(64)), 'phiên hết hạn bị xóa');
      assert.ok(sessions.includes('f'.repeat(64)), 'phiên còn hạn được giữ');
      assert.equal((await me(u.cookie)).data.authenticated, true);
      const tokens = (await sql('SELECT token_hash FROM auth_tokens WHERE user_id = $1', [u.id])).map((r) => r.token_hash);
      assert.deepEqual(tokens, ['3'.repeat(64)], 'chỉ token còn hạn được giữ');
      const keys = (await sql('SELECT limit_key FROM auth_rate_limits ORDER BY limit_key')).map((r) => r.limit_key);
      assert.deepEqual(keys, ['cu-dang-bi-chan', 'moi', 'register:127.0.0.1'], 'chỉ bộ đếm còn tác dụng được giữ');
      assert.equal((await sql('SELECT count(*)::int AS n FROM users WHERE id = $1', [u.id]))[0].n, 1);
    });
  });

  // =========================================================================
  // B1-T7 – Email Verification Foundation
  // =========================================================================
  describe('B1-T7 – xác minh email, quên mật khẩu, hộp thư giả lập, APP_URL', () => {
    const ENV_KEYS = ['EMAIL_TRANSPORT', 'APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'APP_URL'] as const;
    let savedEnv: Record<string, string | undefined> = {};
    beforeEach(() => {
      savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    });
    afterEach(() => {
      for (const k of ENV_KEYS) {
        if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
      }
    });

    /** App riêng trên CÙNG database kiểm thử (log vào bộ quét chung). */
    async function startT7App(opts: Partial<CreateAppOptions> = {}) {
      const { app, email } = await createApp({ store, logger: captureLogger, ...opts });
      const srv = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const port = (srv.address() as AddressInfo).port;
      const url = `http://127.0.0.1:${port}`;
      async function call(method: string, urlPath: string, o: { body?: unknown; cookie?: string | null; headers?: Record<string, string>; collect?: boolean } = {}) {
        const headers: Record<string, string> = { ...(o.headers ?? {}) };
        if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest';
        if (o.body !== undefined) headers['Content-Type'] = 'application/json';
        if (o.cookie) headers['Cookie'] = o.cookie;
        const res = await realFetch(`${url}${urlPath}`, { method, headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
        const text = await res.text();
        // Phản hồi của /api/dev/mail CHỨA token theo đúng mục đích (chỉ cho developer trên máy) ⇒ không đưa vào bộ quét.
        if (o.collect !== false) collected.push({ where: `${method} ${urlPath} (app T7) → ${res.status}`, text });
        let data: any = null;
        try { data = JSON.parse(text); } catch { data = null; }
        const setCookie = res.headers.getSetCookie().filter((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.includes('Partitioned')).at(-1);
        const m = setCookie?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]*)`));
        return { status: res.status, text, data, headers: res.headers, cookie: m && m[1] ? `${SESSION_COOKIE_NAME}=${m[1]}` : null };
      }
      /** Request với header Host tùy ý (fetch không cho đặt Host). */
      function rawCall(method: string, urlPath: string, o: { host: string; body?: unknown; headers?: Record<string, string> }) {
        return new Promise<{ status: number; text: string; data: any }>((resolve, reject) => {
          const body = o.body !== undefined ? JSON.stringify(o.body) : undefined;
          const req = http.request({
            host: '127.0.0.1', port, method, path: urlPath, setHost: false,
            headers: {
              ...(o.host ? { Host: o.host } : {}),
              ...(method !== 'GET' ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
              ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
              ...(o.headers ?? {}),
            },
          }, (res) => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', (d) => { text += d; });
            res.on('end', () => {
              let data: any = null;
              try { data = JSON.parse(text); } catch { data = null; }
              if (!urlPath.startsWith('/api/dev/mail')) collected.push({ where: `${method} ${urlPath} (app T7, Host ${o.host}) → ${res.statusCode}`, text });
              resolve({ status: res.statusCode ?? 0, text, data });
            });
          });
          req.on('error', reject);
          if (body) req.write(body);
          req.end();
        });
      }
      /** Đọc hộp thư giả lập; thư đọc được thêm vào outbox để token trong đó được bộ quét rò rỉ kiểm tra. */
      async function devMail(to?: string) {
        const r = await call('GET', `/api/dev/mail${to ? `?to=${encodeURIComponent(to)}` : ''}`, { collect: false, headers: { Accept: 'application/json' } });
        if (r.status === 200) {
          for (const m of r.data.messages) {
            if (!outbox.some((o) => o.text === m.text)) outbox.push({ to: [m.to], subject: m.subject, text: m.text, html: '' });
          }
        }
        return r;
      }
      return { url, port, email, call, rawCall, devMail, close: () => new Promise<void>((resolve) => srv.close(() => resolve())) };
    }

    function devOutboxEnv() {
      process.env.EMAIL_TRANSPORT = 'dev-outbox';
      process.env.APP_ENV = 'development';
      delete process.env.NODE_ENV;
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
    }

    const authTokensOf = async (userId: string, purpose: string) =>
      sql('SELECT token_hash, expires_at, used_at, created_at FROM auth_tokens WHERE user_id = $1 AND purpose = $2 ORDER BY created_at', [userId, purpose]);

    // ---------------------------------------------------------------- xác minh email
    it('token xác minh: chỉ lưu hash SHA-256 (không lưu token gốc), hạn đúng 24 giờ, mục đích email_verification', async () => {
      emailServiceOn();
      const email = nextEmail('t7tok');
      const r = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(r.status, 201);
      assert.equal(r.data.verificationEmailSent, true);
      const raw = tokenFrom(lastEmailTo(email), '/verify-email');
      const rows = await authTokensOf(r.data.user.id, 'email_verification');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].token_hash, hashToken(raw));
      assert.notEqual(rows[0].token_hash, raw);
      assert.equal(Number(rows[0].expires_at) - Number(rows[0].created_at), 24 * 60 * 60 * 1000);
      assert.equal(rows[0].used_at, null);
      const anywhere = await sql('SELECT count(*)::int AS n FROM auth_tokens WHERE token_hash = $1 OR user_id = $1', [raw]);
      assert.equal(anywhere[0].n, 0, 'token gốc không nằm trong database');
      assert.equal((await sql('SELECT email_verified FROM users WHERE id = $1', [r.data.user.id]))[0].email_verified, false);
    });

    it('token hợp lệ → email_verified = TRUE trong PostgreSQL, token được đánh dấu đã dùng; dùng lại / sai / hết hạn → 400 và trạng thái không đổi', async () => {
      emailServiceOn();
      const ok = await registerUser();
      const okToken = tokenFrom(lastEmailTo(ok.email), '/verify-email');
      const v = await api('POST', '/api/auth/verify-email', { body: { token: okToken } });
      assert.equal(v.status, 200);
      assert.equal((await sql('SELECT email_verified FROM users WHERE id = $1', [ok.id]))[0].email_verified, true);
      const used = await authTokensOf(ok.id, 'email_verification');
      assert.equal(used.length, 1);
      assert.ok(Number(used[0].used_at) > 0, 'token đã được đánh dấu used_at');
      const reuse = await api('POST', '/api/auth/verify-email', { body: { token: okToken } });
      assertErrorBody(reuse, 400);
      assert.equal(reuse.data.error, 'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.');

      const expired = await registerUser();
      const expiredToken = tokenFrom(lastEmailTo(expired.email), '/verify-email');
      await sql("UPDATE auth_tokens SET expires_at = $1 WHERE user_id = $2 AND purpose = 'email_verification'", [Date.now() - 1, expired.id]);
      const e = await api('POST', '/api/auth/verify-email', { body: { token: expiredToken } });
      assertErrorBody(e, 400);
      assert.equal(e.data.error, 'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.');
      assert.equal((await sql('SELECT email_verified FROM users WHERE id = $1', [expired.id]))[0].email_verified, false);
      assert.equal((await authTokensOf(expired.id, 'email_verification'))[0].used_at, null, 'token hết hạn không bị đánh dấu đã dùng');

      const wrong = await api('POST', '/api/auth/verify-email', { body: { token: okToken.replace(/.$/, (c) => (c === '0' ? '1' : '0')) } });
      assertErrorBody(wrong, 400);
      assert.equal(wrong.data.error, 'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.');
    });

    it('B1-T7.1 (F2): xác minh email KHÔNG tạo hay đổi phiên – không Set-Cookie; chưa đăng nhập vẫn chưa đăng nhập; đang đăng nhập A mà mở liên kết của B thì /me vẫn là A', async () => {
      emailServiceOn();
      // Chưa đăng nhập: xác minh thành công nhưng không có phiên nào được tạo.
      const anon = await registerUser();
      const anonToken = tokenFrom(lastEmailTo(anon.email), '/verify-email');
      const v1 = await api('POST', '/api/auth/verify-email', { body: { token: anonToken } });
      assert.equal(v1.status, 200);
      assert.equal(v1.setCookies.length, 0, 'xác minh email không đặt cookie');
      const me0 = await api('GET', '/api/auth/me');
      assert.equal(me0.data.authenticated, false);

      // Đang đăng nhập A, mở liên kết xác minh của B (cookie của A đi kèm request).
      const a = await registerUser();
      const b = await registerUser();
      const bToken = tokenFrom(lastEmailTo(b.email), '/verify-email');
      const v2 = await api('POST', '/api/auth/verify-email', { cookie: a.cookie, body: { token: bToken } });
      assert.equal(v2.status, 200);
      assert.equal(v2.setCookies.length, 0, 'phiên của A không bị thay');
      const meA = await api('GET', '/api/auth/me', { cookie: a.cookie });
      assert.equal(meA.data.authenticated, true);
      assert.equal(meA.data.user.id, a.id, '/me vẫn là A');
      assert.equal(meA.data.user.emailVerified, false, 'A chưa xác minh – không bị đổi theo B');
      assert.equal((await sql('SELECT email_verified FROM users WHERE id = $1', [b.id]))[0].email_verified, true);
      assert.equal((await sql('SELECT email_verified FROM users WHERE id = $1', [a.id]))[0].email_verified, false);

      // Đang đăng nhập đúng tài khoản: /me (nguồn xác thực của giao diện) phản ánh emailVerified = true, cùng phiên.
      const aToken = tokenFrom(lastEmailTo(a.email), '/verify-email');
      const v3 = await api('POST', '/api/auth/verify-email', { cookie: a.cookie, body: { token: aToken } });
      assert.equal(v3.status, 200);
      assert.equal(v3.setCookies.length, 0);
      const meA2 = await api('GET', '/api/auth/me', { cookie: a.cookie });
      assert.equal(meA2.data.user.id, a.id);
      assert.equal(meA2.data.user.emailVerified, true);
      // F5 sau khi xác minh: token đã dùng ⇒ 400 (Backend giữ nguyên cơ chế một lần), phiên A không đổi.
      const again = await api('POST', '/api/auth/verify-email', { cookie: a.cookie, body: { token: aToken } });
      assertErrorBody(again, 400);
      assert.equal((await api('GET', '/api/auth/me', { cookie: a.cookie })).data.user.id, a.id);
    });

    it('gửi lại email xác minh: mỗi lần thay token cũ (chỉ còn MỘT token chưa dùng); token cũ → 400, token mới → 200', async () => {
      emailServiceOn();
      const u = await registerUser();
      const tokens = [tokenFrom(lastEmailTo(u.email), '/verify-email')];
      for (let i = 0; i < 2; i++) {
        assert.equal((await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie })).status, 200);
        tokens.push(tokenFrom(lastEmailTo(u.email), '/verify-email'));
        const unused = (await authTokensOf(u.id, 'email_verification')).filter((t) => t.used_at === null);
        assert.equal(unused.length, 1);
        assert.equal(unused[0].token_hash, hashToken(tokens.at(-1)!));
      }
      assert.equal(new Set(tokens).size, 3);
      for (const old of tokens.slice(0, -1)) assertErrorBody(await api('POST', '/api/auth/verify-email', { body: { token: old } }), 400);
      assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: tokens.at(-1) } })).status, 200);
    });

    it('đồng thời: 3 yêu cầu gửi lại cùng lúc → đúng MỘT token dùng được, các token khác → 400; không lỗi 500', async () => {
      emailServiceOn();
      const u = await registerUser();
      const before = outbox.length;
      const results = await Promise.all(Array.from({ length: 3 }, () => api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie })));
      for (const r of results) assert.equal(r.status, 200, r.text);
      const sent = outbox.slice(before).filter((m) => m.to.includes(u.email)).map((m) => tokenFrom(m, '/verify-email'));
      assert.equal(sent.length, 3);
      assert.equal((await authTokensOf(u.id, 'email_verification')).filter((t) => t.used_at === null).length, 1);
      const outcomes = [];
      for (const token of sent) outcomes.push((await api('POST', '/api/auth/verify-email', { body: { token } })).status);
      assert.deepEqual(outcomes.sort(), [200, 400, 400]);
    });

    it('đồng thời: xác minh song song với gửi lại → không lỗi 500; trạng thái cuối nhất quán', async () => {
      emailServiceOn();
      for (let round = 0; round < 4; round++) {
        await clearRateLimits();
        const u = await registerUser();
        const token = tokenFrom(lastEmailTo(u.email), '/verify-email');
        const [verify, resend] = await Promise.all([
          api('POST', '/api/auth/verify-email', { body: { token } }),
          api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie }),
        ]);
        assert.ok([200, 400].includes(verify.status), verify.text);
        assert.equal(resend.status, 200, resend.text);
        const verified = (await sql('SELECT email_verified FROM users WHERE id = $1', [u.id]))[0].email_verified;
        assert.equal(verified, verify.status === 200);
      }
    });

    it('rollback: lỗi database khi tạo token mới (gửi lại) → 500; token cũ KHÔNG bị hủy và vẫn dùng được', async () => {
      emailServiceOn();
      const u = await registerUser();
      const oldToken = tokenFrom(lastEmailTo(u.email), '/verify-email');
      assert.match(u.id, /^u-[0-9a-f]{20}$/);
      await sql(`CREATE OR REPLACE FUNCTION t7_injected_failure() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN RAISE EXCEPTION 't7 injected failure'; END $fn$`);
      await sql(`CREATE TRIGGER t7_injected_failure BEFORE INSERT ON auth_tokens FOR EACH ROW WHEN (NEW.user_id = '${u.id}') EXECUTE FUNCTION t7_injected_failure()`);
      const sent = outbox.length;
      try {
        const r = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
        assert.equal(r.status, 500);
        assert.deepEqual(r.data, { error: GENERIC_500 });
      } finally {
        await sql('DROP TRIGGER IF EXISTS t7_injected_failure ON auth_tokens');
      }
      assert.equal(outbox.length, sent, 'không gửi email khi chưa lưu được token');
      const rows = await authTokensOf(u.id, 'email_verification');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].token_hash, hashToken(oldToken));
      assert.equal((await api('POST', '/api/auth/verify-email', { body: { token: oldToken } })).status, 200);
    });

    it('giới hạn gửi lại: 3 lần / tài khoản / 15 phút → 429 + Retry-After; không gửi email, không đổi token khi bị chặn', async () => {
      emailServiceOn();
      const u = await registerUser();
      for (let i = 0; i < 3; i++) assert.equal((await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie })).status, 200);
      const current = tokenFrom(lastEmailTo(u.email), '/verify-email');
      const sent = outbox.length;
      const blocked = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      assertErrorBody(blocked, 429);
      assert.equal(blocked.headers.get('retry-after'), '900');
      assert.equal(outbox.length, sent);
      assert.equal(((await authTokensOf(u.id, 'email_verification')).filter((t) => t.used_at === null))[0].token_hash, hashToken(current));
    });

    // ---------------------------------------------------------------- quên / đặt lại mật khẩu
    it('quên mật khẩu với email CHƯA đăng ký: phản hồi giống hệt email đã đăng ký; KHÔNG gửi email, không tạo token', async () => {
      emailServiceOn();
      const u = await registerUser();
      const ghost = nextEmail('t7ghost');
      const tokensBefore = (await sql('SELECT count(*)::int AS n FROM auth_tokens'))[0].n;
      const sentBefore = outbox.length;
      const unknown = await api('POST', '/api/auth/forgot-password', { body: { email: ghost } });
      assert.equal((await sql('SELECT count(*)::int AS n FROM auth_tokens'))[0].n, tokensBefore);
      assert.equal(outbox.length, sentBefore);
      assert.ok(!outbox.some((m) => m.to.includes(ghost)));
      const known = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      assert.equal(unknown.status, 200);
      assert.equal(known.status, 200);
      assert.equal(unknown.text, known.text);
      assert.equal(outbox.length, sentBefore + 1);
    });

    it('quên mật khẩu: tối đa 3 email / tài khoản / 15 phút; yêu cầu thứ 4 vẫn nhận phản hồi giống hệt nhưng không gửi thư, liên kết cũ vẫn dùng được', async () => {
      emailServiceOn();
      const u = await registerUser();
      const bodies: string[] = [];
      for (let i = 0; i < 3; i++) {
        const r = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
        assert.equal(r.status, 200);
        bodies.push(r.text);
      }
      const third = tokenFrom(lastEmailTo(u.email), '/reset-password');
      const sent = outbox.length;
      const fourth = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      assert.equal(fourth.status, 200);
      assert.equal(fourth.headers.get('retry-after'), null, 'không để lộ việc tài khoản bị giới hạn');
      bodies.push(fourth.text);
      assert.equal(new Set(bodies).size, 1);
      assert.equal(outbox.length, sent, 'không gửi email thứ 4');
      const pw = 'DatLaiT7Pass2026';
      const reset = await api('POST', '/api/auth/reset-password', { body: { token: third, newPassword: pw, confirmNewPassword: pw } });
      assert.equal(reset.status, 200, reset.text);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } })).status, 200);
    });

    it('đặt lại mật khẩu: token hợp lệ đổi mật khẩu + hủy MỌI phiên; token hết hạn / đã dùng → 400 và mật khẩu không đổi', async () => {
      emailServiceOn();
      const u = await registerUser();
      const second = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
      await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      const token = tokenFrom(lastEmailTo(u.email), '/reset-password');
      const row = (await authTokensOf(u.id, 'password_reset'))[0];
      assert.equal(row.token_hash, hashToken(token));
      assert.equal(Number(row.expires_at) - Number(row.created_at), 30 * 60 * 1000, 'hạn 30 phút giữ nguyên');
      const pw = 'DatLaiT7bPass2026';
      assert.equal((await api('POST', '/api/auth/reset-password', { body: { token, newPassword: pw, confirmNewPassword: pw } })).status, 200);
      assert.equal((await me(u.cookie)).data.authenticated, false);
      assert.equal((await me(second.cookie)).data.authenticated, false);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: { token, newPassword: 'KhacHanT7Pass2026', confirmNewPassword: 'KhacHanT7Pass2026' } }), 400);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } })).status, 200);

      await clearRateLimits();
      await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      const expiredToken = tokenFrom(lastEmailTo(u.email), '/reset-password');
      await sql("UPDATE auth_tokens SET expires_at = $1 WHERE user_id = $2 AND purpose = 'password_reset' AND used_at IS NULL", [Date.now() - 1, u.id]);
      assertErrorBody(await api('POST', '/api/auth/reset-password', { body: { token: expiredToken, newPassword: 'KhacHanT7cPass2026', confirmNewPassword: 'KhacHanT7cPass2026' } }), 400);
      assert.equal((await api('POST', '/api/auth/login', { body: { email: u.email, password: pw } })).status, 200, 'mật khẩu không đổi');
    });

    it('nhà cung cấp email lỗi kết nối (mock): đăng ký 201 verificationEmailSent=false; gửi lại 502; quên mật khẩu vẫn 200 chung; log không lộ key/email/token', async () => {
      emailServiceOn();
      resendNetworkError = true;
      const email = nextEmail('t7net');
      await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
      const reg = await api('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(reg.status, 201);
      assert.equal(reg.data.verificationEmailSent, false);
      assert.equal(reg.data.emailServiceConfigured, true);
      const resend = await api('POST', '/api/auth/verify-email/resend', { cookie: reg.cookie });
      assertErrorBody(resend, 502);
      assert.equal(resend.data.error, 'Không thể kết nối tới dịch vụ gửi email lúc này.');
      const forgot = await api('POST', '/api/auth/forgot-password', { body: { email } });
      assert.equal(forgot.status, 200);
      const emailLogs = logLines.filter((l) => l.startsWith('[email]'));
      assert.ok(emailLogs.some((l) => l.includes('lỗi kết nối')), 'lỗi gửi email được ghi log (chỉ loại lỗi)');
      for (const l of emailLogs) {
        assert.ok(!l.includes('re_contract_test_fake_key') && !l.includes(email) && !/[0-9a-f]{32,}/.test(l), l);
      }
    });

    it('chưa cấu hình Resend: capabilities false; đăng ký không tạo token, không gọi nhà cung cấp; gửi lại / quên mật khẩu → 503 trung thực', async () => {
      emailServiceOff();
      const sent = outbox.length;
      const cap = await api('GET', '/api/auth/capabilities');
      assert.equal(cap.data.emailServiceConfigured, false);
      const u = await registerUser();
      assert.equal(u.user.emailVerified, false);
      assert.equal((await sql('SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = $1', [u.id]))[0].n, 0);
      const resend = await api('POST', '/api/auth/verify-email/resend', { cookie: u.cookie });
      assertErrorBody(resend, 503);
      assert.equal(resend.data.emailServiceConfigured, false);
      const forgot = await api('POST', '/api/auth/forgot-password', { body: { email: u.email } });
      assertErrorBody(forgot, 503);
      assert.equal(forgot.data.emailServiceConfigured, false);
      assert.match(forgot.data.error, /không giả lập gửi email thành công/);
      assert.equal(outbox.length, sent);
    });

    // ---------------------------------------------------------------- R1: thời gian phản hồi quên mật khẩu
    it('R1: quên mật khẩu phản hồi tại cùng mốc tối thiểu (1000ms) dù email đã/chưa đăng ký (nhà cung cấp trễ 300ms); không có mốc thì chênh lệch rõ', async () => {
      emailServiceOn();
      resendDelayMs = 300;
      const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
      const u = await registerUser();
      const padded = await startT7App();
      const bare = await startT7App({ forgotPasswordMinResponseMs: 0 });
      const measure = async (t7: typeof padded, email: string) => {
        await clearRateLimits();
        const start = performance.now();
        const r = await t7.call('POST', '/api/auth/forgot-password', { body: { email } });
        const ms = performance.now() - start;
        assert.equal(r.status, 200, r.text);
        return { ms, text: r.text };
      };
      try {
        const known: number[] = [];
        const unknown: number[] = [];
        for (let i = 0; i < 5; i++) {
          const k = await measure(padded, u.email);
          const g = await measure(padded, nextEmail('t7r1'));
          assert.equal(k.text, g.text);
          known.push(k.ms);
          unknown.push(g.ms);
        }
        for (const ms of [...known, ...unknown]) assert.ok(ms >= 990, `phản hồi sớm hơn mốc tối thiểu: ${ms.toFixed(1)}ms`);
        const gap = Math.abs(median(known) - median(unknown));
        assert.ok(gap < 80, `chênh lệch trung vị ${gap.toFixed(1)}ms (đã đăng ký ${median(known).toFixed(1)}ms, chưa đăng ký ${median(unknown).toFixed(1)}ms)`);

        const bareKnown: number[] = [];
        const bareUnknown: number[] = [];
        for (let i = 0; i < 3; i++) {
          bareKnown.push((await measure(bare, u.email)).ms);
          bareUnknown.push((await measure(bare, nextEmail('t7r1b'))).ms);
        }
        assert.ok(median(bareKnown) - median(bareUnknown) > 250, 'không có mốc tối thiểu thì độ trễ gửi email lộ ra (đối chứng)');
      } finally {
        await padded.close();
        await bare.close();
      }
    });

    // ---------------------------------------------------------------- APP_URL và chống giả mạo host
    it('APP_URL hợp lệ: liên kết email luôn dùng APP_URL, bỏ qua Host / X-Forwarded-Host do client gửi', async () => {
      emailServiceOn();
      process.env.APP_URL = 'https://union-hust.example.com/';
      const t7 = await startT7App();
      try {
        const u = await registerUser();
        const r = await t7.rawCall('POST', '/api/auth/forgot-password', { host: 'evil.example.com', body: { email: u.email }, headers: { 'X-Forwarded-Host': 'evil2.example.com' } });
        assert.equal(r.status, 200, r.text);
        const mail = lastEmailTo(u.email)!;
        assert.match(mail.text, /https:\/\/union-hust\.example\.com\/reset-password\?token=[0-9a-f]{64}/);
        assert.ok(!mail.text.includes('evil') && !mail.html.includes('evil'));
      } finally {
        await t7.close();
      }
    });

    it('không có APP_URL (máy phát triển): Host lạ do client gửi KHÔNG được dùng trong liên kết (dùng http://localhost:<cổng>); Host loopback giữ nguyên', async () => {
      emailServiceOn();
      delete process.env.APP_URL;
      const t7 = await startT7App();
      try {
        const cases: [string, string][] = [
          ['evil.example.com', `http://localhost:${t7.port}/reset-password?token=`],
          ['localhost.evil.example.com', `http://localhost:${t7.port}/reset-password?token=`],
          [`localhost:${t7.port}`, `http://localhost:${t7.port}/reset-password?token=`],
          [`127.0.0.1:${t7.port}`, `http://127.0.0.1:${t7.port}/reset-password?token=`],
        ];
        for (const [hostHeader, expected] of cases) {
          await clearRateLimits();
          const u = await registerUser();
          const r = await t7.rawCall('POST', '/api/auth/forgot-password', { host: hostHeader, body: { email: u.email } });
          assert.equal(r.status, 200, `${hostHeader}: ${r.text}`);
          const text = lastEmailTo(u.email)!.text;
          assert.ok(text.includes(expected), `${hostHeader}: ${text}`);
          assert.ok(!text.includes('evil'), hostHeader);
        }
        // APP_URL sai định dạng lúc chạy bị bỏ qua (server.ts đã từ chối khởi động với giá trị này).
        process.env.APP_URL = 'https://evil.example.com/path?x=1';
        await clearRateLimits();
        const u = await registerUser();
        await t7.rawCall('POST', '/api/auth/forgot-password', { host: 'evil.example.com', body: { email: u.email } });
        assert.ok(lastEmailTo(u.email)!.text.includes(`http://localhost:${t7.port}/reset-password?token=`));
      } finally {
        await t7.close();
      }
    });

    it('chế độ Vercel: APP_URL được ưu tiên hơn host do proxy đặt; không có APP_URL (preview) dùng host + proto của Vercel', async () => {
      emailServiceOn();
      const t7 = await startT7App({ clientIpSource: 'vercel' });
      try {
        process.env.APP_URL = 'https://union-hust.example.com';
        let u = await registerUser();
        const vercelHeaders = { 'X-Forwarded-Host': 'preview-abc.vercel.app', 'X-Forwarded-Proto': 'https', Origin: 'https://preview-abc.vercel.app' };
        assert.equal((await t7.call('POST', '/api/auth/forgot-password', { body: { email: u.email }, headers: vercelHeaders })).status, 200);
        assert.match(lastEmailTo(u.email)!.text, /https:\/\/union-hust\.example\.com\/reset-password\?token=/);
        delete process.env.APP_URL;
        await clearRateLimits();
        u = await registerUser();
        assert.equal((await t7.call('POST', '/api/auth/forgot-password', { body: { email: u.email }, headers: vercelHeaders })).status, 200);
        assert.match(lastEmailTo(u.email)!.text, /https:\/\/preview-abc\.vercel\.app\/reset-password\?token=/);
      } finally {
        await t7.close();
      }
    });

    // ---------------------------------------------------------------- hộp thư giả lập cho developer
    it('dev-outbox (localhost, bật tường minh): đăng ký → thư vào hộp thư giả lập, KHÔNG gọi Resend; liên kết lấy từ /api/dev/mail xác minh được email', async () => {
      devOutboxEnv();
      emailServiceOn(); // có cả RESEND_API_KEY: dev-outbox bật tường minh vẫn được ưu tiên ⇒ không gửi email thật khi kiểm thử
      const t7 = await startT7App({ allowDevOutbox: true });
      try {
        assert.equal(t7.email.transport(), 'dev-outbox');
        assert.equal((await t7.call('GET', '/api/auth/capabilities')).data.emailServiceConfigured, true);
        const resendCalls = outbox.length;
        const email = nextEmail('t7dev');
        await sql("DELETE FROM auth_rate_limits WHERE limit_key LIKE 'register:%'");
        const reg = await t7.call('POST', '/api/auth/register', { body: { email, password: STRONG_PW, confirmPassword: STRONG_PW } });
        assert.equal(reg.status, 201);
        assert.equal(reg.data.verificationEmailSent, true);
        assert.equal(outbox.length, resendCalls, 'không gọi api.resend.com');

        const box = await t7.devMail(email);
        assert.equal(box.status, 200);
        assert.equal(box.headers.get('cache-control'), 'no-store');
        assert.equal(box.data.transport, 'dev-outbox');
        assert.equal(box.data.messages.length, 1);
        const msg = box.data.messages[0];
        assert.deepEqual(Object.keys(msg).sort(), ['createdAt', 'id', 'links', 'subject', 'text', 'to']);
        assert.equal(msg.to, email);
        assert.equal(msg.subject, 'Xác minh email tài khoản UNION HUST');
        assert.equal(msg.links.length, 1);
        const link = new URL(msg.links[0]);
        assert.equal(link.pathname, '/verify-email');
        const token = link.searchParams.get('token')!;
        assert.match(token, /^[0-9a-f]{64}$/);

        const verify = await t7.call('POST', '/api/auth/verify-email', { body: { token } });
        assert.equal(verify.status, 200);
        assert.equal(verify.data.user.emailVerified, true);

        // Gửi lại (đã xác minh) / quên mật khẩu cũng đi vào hộp thư giả lập.
        const resend = await t7.call('POST', '/api/auth/verify-email/resend', { cookie: reg.cookie });
        assert.equal(resend.status, 200);
        assert.equal(resend.data.message, 'Email tài khoản này đã được xác minh.');
        const forgot = await t7.call('POST', '/api/auth/forgot-password', { body: { email } });
        assert.equal(forgot.status, 200);
        const after = await t7.devMail(email);
        assert.equal(after.data.messages.length, 2);
        assert.equal(after.data.messages[0].subject, 'Đặt lại mật khẩu tài khoản UNION HUST');
        assert.equal(outbox.length - resendCalls, 2, 'chỉ hai thư (do bộ test chép từ hộp thư giả lập), không có lời gọi Resend');

        // Giao diện HTML cho trình duyệt: liên kết bấm được, không có script.
        const html = await realFetch(`${t7.url}/api/dev/mail`, { headers: { Accept: 'text/html' } });
        const page = await html.text();
        assert.match(html.headers.get('content-type') ?? '', /text\/html/);
        assert.match(html.headers.get('content-security-policy') ?? '', /default-src 'none'/);
        assert.ok(page.includes('<a href="http://'));
        assert.ok(!page.includes('<script'));
      } finally {
        t7.email.devOutbox?.clear();
        await t7.close();
      }
    });

    it('dev-outbox: Host không phải loopback (DNS rebinding) → 404; không bật allowDevOutbox (như api/index.ts) → 404 và không dùng hộp thư giả lập', async () => {
      devOutboxEnv();
      const t7 = await startT7App({ allowDevOutbox: true });
      const plain = await startT7App();
      try {
        // Thiếu Host: chính Node.js từ chối (400) trước khi tới route – cũng không đọc được hộp thư.
        assert.notEqual((await t7.rawCall('GET', '/api/dev/mail', { host: '' })).status, 200);
        for (const hostHeader of ['evil.example.com', 'evil.example.com:80', `localhost.evil.example.com:${t7.port}`, 'localhost@evil.example.com']) {
          const r = await t7.rawCall('GET', '/api/dev/mail', { host: hostHeader });
          assert.equal(r.status, 404, hostHeader);
          assert.deepEqual(r.data, { error: API_NOT_FOUND_MESSAGE });
        }
        assert.equal((await t7.rawCall('GET', '/api/dev/mail', { host: `localhost:${t7.port}` })).status, 200);
        assert.equal((await t7.rawCall('GET', '/api/dev/mail', { host: `[::1]:${t7.port}` })).status, 200);

        emailServiceOff();
        assert.equal(plain.email.transport(), 'none');
        assert.equal(plain.email.devOutbox, null);
        const r = await plain.call('GET', '/api/dev/mail', { collect: false });
        assert.equal(r.status, 404);
        assert.equal((await plain.call('GET', '/api/auth/capabilities')).data.emailServiceConfigured, false);
      } finally {
        await t7.close();
        await plain.close();
      }
    });

    it('dev-outbox KHÔNG BAO GIỜ hoạt động trên production / staging / Vercel, kể cả khi EMAIL_TRANSPORT=dev-outbox và allowDevOutbox', async () => {
      const cases: Record<string, string>[] = [
        { NODE_ENV: 'production' },
        { APP_ENV: 'production' },
        { APP_ENV: 'staging' },
        { VERCEL: '1' },
        { VERCEL_ENV: 'preview' },
        { VERCEL_ENV: 'production' },
      ];
      const t7 = await startT7App({ allowDevOutbox: true });
      const vercel = await startT7App({ allowDevOutbox: true, clientIpSource: 'vercel' });
      try {
        for (const extra of cases) {
          devOutboxEnv();
          emailServiceOff();
          Object.assign(process.env, extra);
          assert.equal(t7.email.transport(), 'none', JSON.stringify(extra));
          assert.equal((await t7.call('GET', '/api/dev/mail', { collect: false })).status, 404, JSON.stringify(extra));
          assert.equal((await t7.call('GET', '/api/auth/capabilities')).data.emailServiceConfigured, false, JSON.stringify(extra));
          emailServiceOn();
          assert.equal(t7.email.transport(), 'resend', 'có RESEND_API_KEY thì dùng Resend thật như trước');
          for (const k of Object.keys(extra)) delete process.env[k];
        }
        devOutboxEnv();
        assert.equal((await vercel.call('GET', '/api/dev/mail', { collect: false })).status, 404, 'chế độ Vercel không bao giờ mở hộp thư giả lập');
      } finally {
        await t7.close();
        await vercel.close();
      }
    });

    // ---------------------------------------------------------------- requireVerifiedEmail
    it('requireVerifiedEmail (chưa gắn vào route nào): 401 khi chưa đăng nhập; 403 khi chưa xác minh (bỏ qua dữ liệu client tự khai); qua được sau khi xác minh', async () => {
      emailServiceOn();
      const sessions = createSessionManager(store);
      const guardApp = express();
      guardApp.use(express.json());
      guardApp.post('/guarded', createRequireVerifiedEmail(sessions), (_req, res) => {
        res.json({ ok: true, userId: verifiedAuthOf(res)?.user.id });
      });
      const srv = await new Promise<Server>((resolve) => { const s = guardApp.listen(0, '127.0.0.1', () => resolve(s)); });
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/guarded`;
      const post = async (cookie?: string, body: unknown = {}, headers: Record<string, string> = {}) => {
        const res = await realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: JSON.stringify(body) });
        return { status: res.status, data: await res.json() as any };
      };
      try {
        const anon = await post();
        assert.equal(anon.status, 401);
        assert.deepEqual(anon.data, { error: LOGIN_REQUIRED_MESSAGE });
        const u = await registerUser();
        const token = tokenFrom(lastEmailTo(u.email), '/verify-email');
        const unverified = await post(u.cookie, { emailVerified: true, user: { emailVerified: true } }, { 'X-Email-Verified': 'true' });
        assert.equal(unverified.status, 403);
        assert.deepEqual(unverified.data, { error: EMAIL_VERIFICATION_REQUIRED_MESSAGE, emailVerificationRequired: true });
        assert.equal((await api('POST', '/api/auth/verify-email', { body: { token } })).status, 200);
        const ok = await post(u.cookie);
        assert.equal(ok.status, 200);
        assert.deepEqual(ok.data, { ok: true, userId: u.id });
        // Trạng thái đọc lại từ database mỗi request: thay đổi trong DB có hiệu lực ngay.
        await sql('UPDATE users SET email_verified = FALSE WHERE id = $1', [u.id]);
        assert.equal((await post(u.cookie)).status, 403);
        await api('POST', '/api/auth/logout', { cookie: u.cookie });
        assert.equal((await post(u.cookie)).status, 401);
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    });

    it('người dùng CHƯA xác minh email vẫn dùng được các chức năng hiện có (hồ sơ, quyền riêng tư, mời Thử thách 3 phút, đổi mật khẩu)', async () => {
      const u = await registerUser();
      assert.equal(u.user.emailVerified, false);
      assert.equal((await api('POST', '/api/profile/complete', { cookie: u.cookie, body: VALID_ONBOARDING })).status, 200);
      assert.equal((await api('PATCH', '/api/profile', { cookie: u.cookie, body: { ...VALID_ONBOARDING, bio: 'Chưa xác minh vẫn sửa được.' } })).status, 200);
      assert.equal((await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: true } })).status, 200);
      const invite = await api('POST', '/api/challenge/invite', { cookie: u.cookie, body: { targetUserId: 'u-demo-target' } });
      assert.ok(![401, 403].includes(invite.status), invite.text);
      const pw = 'ChuaXacMinhPass2026';
      assert.equal((await api('POST', '/api/auth/change-password', { cookie: u.cookie, body: { currentPassword: u.password, newPassword: pw, confirmNewPassword: pw } })).status, 200);
      assert.equal((await me(u.cookie)).data.user.emailVerified, false);
    });

    it('không phản hồi / dòng log nào chứa RESEND_API_KEY, token trong email (kể cả hộp thư giả lập), hay liên kết email', async () => {
      const tokens = new Set<string>();
      for (const mail of outbox) for (const m of mail.text.matchAll(/token=([0-9a-f]{64})/g)) tokens.add(m[1]);
      assert.ok(tokens.size > 20, `${tokens.size} token`);
      for (const line of logLines) {
        assert.ok(!line.includes('re_contract_test_fake_key'), line);
        assert.ok(!/verify-email\?token|reset-password\?token/.test(line), line);
        for (const t of tokens) assert.ok(!line.includes(t), line);
      }
      for (const { where, text } of collected) {
        assert.ok(!text.includes('re_contract_test_fake_key'), where);
        for (const t of tokens) assert.ok(!text.includes(t), where);
      }
    });
  });

  describe('B1-FINAL – nhiều tab: Backend từ chối thao tác ghi khi tài khoản của giao diện khác phiên thực tế', () => {
    const H = 'X-Union-Account-Id';
    const userRow = async (id: string) =>
      (await sql('SELECT full_name, bio, show_in_discover, show_email_on_profile, password_hash FROM users WHERE id = $1', [id]))[0];

    it('cookie là B nhưng giao diện là A ⇒ 409 ACCOUNT_MISMATCH cho mọi thao tác ghi; dữ liệu của A và B không đổi', async () => {
      const a = await onboardedUser();
      const b = await onboardedUser();
      const beforeA = await userRow(a.id);
      const beforeB = await userRow(b.id);
      const mismatch = { cookie: b.cookie, headers: { [H]: a.id } };
      const writes: Array<[string, string, unknown]> = [
        ['PATCH', '/api/profile', { ...VALID_ONBOARDING, fullName: 'Ghi Nhầm Tài Khoản', bio: 'Không được ghi vào tài khoản khác.' }],
        ['PATCH', `/api/profile/${b.id}`, { fullName: 'Ghi Nhầm Tài Khoản' }],
        ['PATCH', '/api/account/privacy', { showInDiscover: false, showEmailOnProfile: true }],
        ['PATCH', `/api/account/${b.id}/privacy`, { showInDiscover: false }],
        ['POST', '/api/profile/complete', VALID_ONBOARDING],
        ['POST', '/api/auth/change-password', { currentPassword: STRONG_PW, newPassword: 'MatKhauMoi#2026', confirmNewPassword: 'MatKhauMoi#2026' }],
        ['POST', '/api/auth/verify-email/resend', undefined],
        ['POST', '/api/challenge/invite', { targetUserId: 'quang-huy' }],
      ];
      for (const [method, path, body] of writes) {
        const r = await api(method, path, { ...mismatch, ...(body !== undefined ? { body } : {}) });
        assertErrorBody(r, 409);
        assert.equal(r.data.code, 'ACCOUNT_MISMATCH', `${method} ${path}`);
        assert.match(r.data.error, /tab khác/);
        assert.equal(r.setCookies.length, 0, 'không đổi cookie');
      }
      assert.deepEqual(await userRow(a.id), beforeA);
      assert.deepEqual(await userRow(b.id), beforeB);
      // Phiên B vẫn còn nguyên (không bị đăng xuất), /me vẫn là B.
      const me = await api('GET', '/api/auth/me', { cookie: b.cookie, headers: { [H]: a.id } });
      assert.equal(me.status, 200);
      assert.equal(me.data.user.id, b.id);
    });

    it('header khớp phiên ⇒ hoạt động như trước; không có header (client khác) ⇒ như trước', async () => {
      const a = await onboardedUser();
      const ok = await api('PATCH', '/api/account/privacy', { cookie: a.cookie, headers: { [H]: a.id }, body: { showEmailOnProfile: true } });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.user.privacy.showEmailOnProfile, true);
      const okSpaces = await api('PATCH', '/api/account/privacy', { cookie: a.cookie, headers: { [H]: `  ${a.id} ` }, body: { showEmailOnProfile: false } });
      assert.equal(okSpaces.status, 200);
      const noHeader = await api('PATCH', '/api/profile', { cookie: a.cookie, body: { bio: 'Cập nhật không kèm header tài khoản (client khác).' } });
      assert.equal(noHeader.status, 200);
      assert.equal(noHeader.data.user.profile.bio, 'Cập nhật không kèm header tài khoản (client khác).');
    });

    it('không có phiên ⇒ route trả 401 như trước (không phải 409); GET không bị chặn', async () => {
      const a = await onboardedUser();
      const r = await api('PATCH', '/api/profile', { headers: { [H]: a.id }, body: { bio: 'Không có phiên đăng nhập.' } });
      assertErrorBody(r, 401);
      const me = await api('GET', '/api/auth/me', { headers: { [H]: a.id } });
      assert.equal(me.status, 200);
      assert.equal(me.data.authenticated, false);
    });

    it('đăng nhập / đăng ký / đăng xuất / quên – đặt lại mật khẩu / xác minh email không bị chặn (tạo hoặc kết thúc phiên, không dựa vào phiên)', async () => {
      const a = await registerUser();
      const b = await registerUser();
      const login = await api('POST', '/api/auth/login', { cookie: b.cookie, headers: { [H]: a.id }, body: { email: a.email, password: a.password } });
      assert.equal(login.status, 200);
      assert.equal(login.data.user.id, a.id);
      const reg = await api('POST', '/api/auth/register', { cookie: b.cookie, headers: { [H]: a.id }, body: { email: nextEmail(), password: STRONG_PW, confirmPassword: STRONG_PW } });
      assert.equal(reg.status, 201);
      const forgot = await api('POST', '/api/auth/forgot-password', { cookie: b.cookie, headers: { [H]: a.id }, body: { email: a.email } });
      assert.notEqual(forgot.status, 409);
      const verify = await api('POST', '/api/auth/verify-email', { cookie: b.cookie, headers: { [H]: a.id }, body: { token: 'x'.repeat(64) } });
      assertErrorBody(verify, 400);
      const reset = await api('POST', '/api/auth/reset-password', { cookie: b.cookie, headers: { [H]: a.id }, body: { token: 'x'.repeat(64), newPassword: 'MatKhauMoi#2026', confirmNewPassword: 'MatKhauMoi#2026' } });
      assertErrorBody(reset, 400);
      const logout = await api('POST', '/api/auth/logout', { cookie: b.cookie, headers: { [H]: a.id } });
      assert.equal(logout.status, 200);
      assert.equal((await api('GET', '/api/auth/me', { cookie: b.cookie })).data.authenticated, false);
    });

    it('thứ tự kiểm tra giữ nguyên: JSON lỗi vẫn 400, body quá lớn vẫn 413 (trước khi so khớp tài khoản)', async () => {
      const a = await onboardedUser();
      const b = await onboardedUser();
      const bad = await api('PATCH', '/api/profile', { cookie: b.cookie, headers: { [H]: a.id }, rawBody: '{"fullName":' });
      assertErrorBody(bad, 400);
      const big = await api('PATCH', '/api/profile', { cookie: b.cookie, headers: { [H]: a.id }, rawBody: JSON.stringify({ bio: 'x'.repeat(800 * 1024) }) });
      assertErrorBody(big, 413);
    });
  });

  describe('Lỗi hệ thống và bảo mật dữ liệu phản hồi', () => {
    it('lỗi không lường trước → 500 { error } chung, không lộ thông tin nội bộ', async () => {
      const u = await registerUser();
      // Không thể gây lỗi nội bộ từ bên ngoài qua API hợp lệ, nên tạm thay một phương thức của store
      // để ném lỗi có chứa dữ liệu nhạy cảm, rồi kiểm tra phản hồi không để lộ dữ liệu đó.
      // ("detail" giống lỗi PostgreSQL thật: chứa giá trị dữ liệu, không bao giờ được ghi log.)
      const original = store.updateUserPrivacy.bind(store);
      (store as any).updateUserPrivacy = async () => {
        throw Object.assign(new Error('lỗi nội bộ: password_hash=deadbeef'), { code: 'XX000', detail: `Key (email)=(${u.email})` });
      };
      try {
        const r = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: false } });
        assert.equal(r.status, 500);
        assert.deepEqual(r.data, { error: GENERIC_500 });
        assert.ok(!r.text.includes('deadbeef') && !r.text.includes(u.email) && !r.text.includes('stack'));
        assert.ok(!logLines.some((l) => l.includes(u.email)), '"detail" của lỗi không được ghi log');
      } finally {
        (store as any).updateUserPrivacy = original;
      }
    });

    it('không phản hồi nào trong toàn bộ bộ test chứa hash/salt mật khẩu, hash token, token phiên hay token email', async () => {
      const secrets = new Set<string>();
      for (const row of await sql('SELECT password_hash, password_salt FROM users')) {
        secrets.add(row.password_hash);
        secrets.add(row.password_salt);
      }
      for (const row of await sql('SELECT token_hash FROM sessions UNION ALL SELECT token_hash FROM auth_tokens')) {
        secrets.add(row.token_hash);
      }
      for (const mail of outbox) {
        for (const m of mail.text.matchAll(/token=([0-9a-f]{64})/g)) secrets.add(m[1]);
      }
      assert.ok(collected.length > 150, `đã thu thập ${collected.length} phản hồi`);
      assert.ok(secrets.size > 50);

      const visit = (node: unknown, where: string) => {
        if (Array.isArray(node)) { node.forEach((n) => visit(n, where)); return; }
        if (node && typeof node === 'object') {
          for (const [k, v] of Object.entries(node)) {
            assert.ok(!FORBIDDEN_KEYS.has(k), `${where}: phản hồi chứa khóa cấm "${k}"`);
            visit(v, where);
          }
        }
      };
      for (const { where, text } of collected) {
        for (const s of secrets) assert.ok(!text.includes(s), `${where}: phản hồi chứa giá trị bí mật`);
        try { visit(JSON.parse(text), where); } catch (e) { if (e instanceof assert.AssertionError) throw e; }
        // Token phiên chỉ nằm trong Set-Cookie (HttpOnly), không bao giờ trong body.
        assert.ok(!/[0-9a-f]{64}/.test(text) || /data:image/.test(text), `${where}: body chứa chuỗi giống token`);
      }
    });

    it('không dòng log nào trong toàn bộ bộ test chứa mật khẩu, hash/salt, token, cookie, email hay query string', async () => {
      const secrets = new Set<string>();
      for (const row of await sql('SELECT password_hash, password_salt FROM users')) {
        secrets.add(row.password_hash);
        secrets.add(row.password_salt);
      }
      for (const row of await sql('SELECT token_hash FROM sessions UNION ALL SELECT token_hash FROM auth_tokens')) {
        secrets.add(row.token_hash);
      }
      for (const mail of outbox) {
        for (const m of mail.text.matchAll(/token=([0-9a-f]{64})/g)) secrets.add(m[1]);
      }
      assert.ok(logLines.length > 300, `đã thu thập ${logLines.length} dòng log`);
      for (const line of logLines) {
        assert.doesNotMatch(line, TEST_PASSWORD_PATTERN, `log chứa mật khẩu: ${line}`);
        assert.doesNotMatch(line, /[0-9a-f]{32,}/, `log chứa chuỗi giống hash/token: ${line}`);
        assert.doesNotMatch(line, /union_session|cookie|authorization|bearer/i, `log chứa cookie/authorization: ${line}`);
        assert.doesNotMatch(line, /@(sis\.)?hust\.edu\.vn|@gmail/i, `log chứa email: ${line}`);
        assert.ok(!line.includes('?'), `log chứa query string: ${line}`);
        for (const s of secrets) assert.ok(!line.includes(s), `log chứa giá trị bí mật: ${line}`);
      }
    });
  });

  // K4 (trước đây là test "todo" trong mục "Lỗi đã biết") đã được sửa ở B1-T6 và chuyển thành test thường
  // trong mục "B1-T6 – K4" ở trên, giữ nguyên nội dung kiểm tra. Hiện không còn lỗi đã biết nào dạng "todo".
});
