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
 * - Lỗi ĐÃ BIẾT (sẽ xử lý ở T5/T6) KHÔNG được ghi thành hợp đồng: chúng được viết dưới dạng
 *   test "todo" mô tả hành vi ĐÚNG mong muốn (không làm hỏng bộ test khi chưa sửa).
 * - Mọi phản hồi trong suốt bộ test được thu thập và quét ở cuối: không được chứa hash/salt
 *   mật khẩu, hash token, token phiên hay token email.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore } from './db.ts';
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
const collected: { where: string; text: string }[] = [];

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
  setCookie: string | null;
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
  if (opts.body !== undefined || opts.rawBody !== undefined) headers['Content-Type'] = 'application/json';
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
  const setCookie = res.headers.get('set-cookie');
  const m = setCookie?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]*)`));
  return {
    status: res.status,
    data,
    text,
    headers: res.headers,
    setCookie,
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

function assertSessionCookieSet(r: ApiResult) {
  assert.ok(r.setCookie, 'thiếu Set-Cookie');
  const value = r.cookie?.split('=')[1] ?? '';
  assert.match(value, /^[0-9a-f]{64}$/, 'token phiên 32 byte ngẫu nhiên dạng hex');
  for (const attr of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=None', 'Partitioned', `Max-Age=${SESSION_MAX_AGE_SECONDS}`]) {
    assert.ok(r.setCookie!.includes(attr), `cookie thiếu thuộc tính ${attr}: ${r.setCookie}`);
  }
}

function assertSessionCookieCleared(r: ApiResult) {
  assert.ok(r.setCookie, 'thiếu Set-Cookie xóa phiên');
  assert.ok(r.setCookie!.startsWith(`${SESSION_COOKIE_NAME}=;`), r.setCookie!);
  assert.ok(r.setCookie!.includes('Max-Age=0'));
  assert.ok(r.setCookie!.includes('HttpOnly'));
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
    const { app } = await createApp({ store });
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
  describe('Lỗi hệ thống và bảo mật dữ liệu phản hồi', () => {
    it('lỗi không lường trước → 500 { error } chung, không lộ thông tin nội bộ', async () => {
      const u = await registerUser();
      // Không thể gây lỗi nội bộ từ bên ngoài qua API hợp lệ, nên tạm thay một phương thức của store
      // để ném lỗi có chứa dữ liệu nhạy cảm, rồi kiểm tra phản hồi không để lộ dữ liệu đó.
      const original = store.updateUserPrivacy.bind(store);
      (store as any).updateUserPrivacy = async () => {
        throw Object.assign(new Error(`lỗi nội bộ: password_hash=deadbeef user=${u.email}`), { code: 'XX000', detail: u.email });
      };
      const prevError = console.error;
      console.error = () => {};
      try {
        const r = await api('PATCH', '/api/account/privacy', { cookie: u.cookie, body: { showInDiscover: false } });
        assert.equal(r.status, 500);
        assert.deepEqual(r.data, { error: GENERIC_500 });
        assert.ok(!r.text.includes('deadbeef') && !r.text.includes(u.email) && !r.text.includes('stack'));
      } finally {
        (store as any).updateUserPrivacy = original;
        console.error = prevError;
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
  });

  // =========================================================================
  // LỖI ĐÃ BIẾT – mô tả hành vi ĐÚNG mong muốn, chưa phải hợp đồng hiện tại.
  // Đánh dấu "todo": không làm hỏng bộ test khi chưa sửa; sẽ chuyển thành test thường khi sửa.
  // =========================================================================
  describe('Lỗi đã biết (todo – không phải hợp đồng)', () => {
    it('JSON sai định dạng → 400 { error } (hiện tại: 500) – xử lý ở T5', { todo: 'KNOWN-ISSUE T5' }, async () => {
      const prevError = console.error;
      console.error = () => {};
      try {
        const r = await api('POST', '/api/auth/login', { rawBody: '{"email": "x@sis.hust.edu.vn",' });
        assertErrorBody(r, 400);
      } finally {
        console.error = prevError;
      }
    });

    it('body vượt giới hạn 700kb → 413 { error } (hiện tại: 500) – đề xuất xử lý cùng T5', { todo: 'KNOWN-ISSUE T5' }, async () => {
      const u = await registerUser();
      const prevError = console.error;
      console.error = () => {};
      try {
        const r = await api('PATCH', '/api/profile', { cookie: u.cookie, body: { bio: 'x'.repeat(800_000) } });
        assertErrorBody(r, 413);
      } finally {
        console.error = prevError;
      }
    });

    it('header X-Forwarded-For do client tự đặt không vượt được giới hạn đăng ký theo IP (hiện tại: vượt được) – cần xác nhận', { todo: 'KNOWN-ISSUE (chờ xác nhận)' }, async () => {
      for (let i = 0; i < 10; i++) {
        assert.equal((await api('POST', '/api/auth/register', { body: { email: 'x@gmail.com' } })).status, 400);
      }
      const spoofed = await api('POST', '/api/auth/register', {
        headers: { 'X-Forwarded-For': '203.0.113.77' },
        body: { email: 'x@gmail.com' },
      });
      assertErrorBody(spoofed, 429);
    });

    it('route /api không tồn tại → 404 JSON { error } (hiện tại: trang HTML mặc định của Express) – cần xác nhận', { todo: 'KNOWN-ISSUE (chờ xác nhận)' }, async () => {
      const r = await api('GET', '/api/khong-ton-tai');
      assertErrorBody(r, 404);
    });
  });
});
