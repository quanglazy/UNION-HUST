/**
 * B1-T7 – D2 (+ B1-T7.1 F1/F2 ở cuối file): endpoint cần đăng nhập '/api/auth/verify-email/resend' từng bị nhận nhầm là route công khai
 * '/api/auth/verify-email' (so khớp startsWith) nên 401 của nó không phát sự kiện hết phiên.
 */
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_HEADER,
  ACCOUNT_MISMATCH_EVENT,
  ApiError,
  changeAccountPassword,
  fetchAuthSession,
  getExpectedAccountId,
  isPublicAuthEndpoint,
  loginWithUnionCredentials,
  resendVerificationEmail,
  resolveAuthUserAfterEmailVerification,
  SESSION_EXPIRED_EVENT,
  setExpectedAccountId,
  updatePrivacySettings,
  verifyEmailToken,
  verifyEmailTokenOnce,
} from './authApi';
import type { AuthUser } from '../types/union';
import { resolveDemoModeEnabled } from '../config/featureFlags';

const realFetch = globalThis.fetch;
const g = globalThis as unknown as { window?: EventTarget };
let hadWindow = false;
let expiredEvents = 0;
let nextStatus = 401;
let nextBody: Record<string, unknown> = {};

describe('D2 – nhận diện route xác thực công khai và sự kiện hết phiên', () => {
  beforeEach(() => {
    hadWindow = 'window' in g;
    g.window = new EventTarget();
    expiredEvents = 0;
    g.window.addEventListener(SESSION_EXPIRED_EVENT, () => { expiredEvents += 1; });
    nextStatus = 401;
    nextBody = { error: 'Vui lòng đăng nhập.' };
    globalThis.fetch = (async () => new Response(JSON.stringify(nextBody), { status: nextStatus })) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (!hadWindow) delete g.window;
  });

  it('isPublicAuthEndpoint so khớp CHÍNH XÁC đường dẫn (bỏ query)', () => {
    for (const url of [
      '/api/auth/login', '/api/auth/register', '/api/auth/me', '/api/auth/capabilities',
      '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/verify-email', '/api/auth/me?x=1',
    ]) {
      assert.equal(isPublicAuthEndpoint(url), true, url);
    }
    for (const url of [
      '/api/auth/verify-email/resend', '/api/auth/change-password', '/api/auth/logout',
      '/api/account/privacy', '/api/profile', '/api/auth/login-extra', '/api/auth/meX',
    ]) {
      assert.equal(isPublicAuthEndpoint(url), false, url);
    }
  });

  it('401 từ "gửi lại email xác minh" → phát sự kiện hết phiên (trước đây không phát) và ném ApiError 401', async () => {
    await assert.rejects(resendVerificationEmail(), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 401);
      assert.equal(err.message, 'Vui lòng đăng nhập.');
      return true;
    });
    assert.equal(expiredEvents, 1);
  });

  it('401 từ route cần đăng nhập khác (đổi mật khẩu, quyền riêng tư) → phát sự kiện hết phiên như trước', async () => {
    await assert.rejects(changeAccountPassword({ currentPassword: 'a', newPassword: 'b', confirmNewPassword: 'b' }));
    await assert.rejects(updatePrivacySettings({ showInDiscover: true, allowChallengeInvites: true, showEmailOnProfile: false }));
    assert.equal(expiredEvents, 2);
  });

  it('401 từ route công khai (đăng nhập sai, xác minh email) → KHÔNG phát sự kiện hết phiên (giữ nguyên hành vi)', async () => {
    await assert.rejects(loginWithUnionCredentials('a@sis.hust.edu.vn', 'x'));
    await assert.rejects(verifyEmailToken('t'.repeat(64)));
    assert.equal(expiredEvents, 0);
  });

  it('lỗi khác 401 (429, 503) từ "gửi lại email xác minh" → không phát sự kiện hết phiên', async () => {
    for (const status of [429, 502, 503]) {
      nextStatus = status;
      await assert.rejects(resendVerificationEmail(), (err: unknown) => err instanceof ApiError && err.status === status);
    }
    assert.equal(expiredEvents, 0);
  });

  it('/api/auth/me thành công không bị ảnh hưởng', async () => {
    nextStatus = 200;
    nextBody = { authenticated: false, user: null };
    assert.deepEqual(await fetchAuthSession(), { authenticated: false, user: null });
    assert.equal(expiredEvents, 0);
  });
});

/**
 * B1-T7.1 – F1: màn hình /verify-email từng gửi cùng một token nhiều lần (effect chạy lại mỗi lần App
 * re-render; StrictMode mount → unmount → mount) ⇒ request đầu 200 bị bỏ qua, request sau 400 "đã được sử
 * dụng" ghi đè ⇒ báo lỗi dù email đã xác minh. F2: App đặt authUser bằng user trong phản hồi xác minh.
 */
describe('F1 – mỗi token xác minh chỉ gửi lên Backend một lần', () => {
  let calls: Array<{ url: string; method: string; body: string }> = [];
  let usedTokens = new Set<string>();
  let failNetwork = false;
  let delayMs = 0;
  const storageWrites: string[] = [];
  const g2 = globalThis as unknown as { localStorage?: unknown; sessionStorage?: unknown };
  const fakeStorage = () => ({
    getItem: () => null,
    setItem: (k: string, v: string) => { storageWrites.push(`${k}=${v}`); },
    removeItem: () => {},
    clear: () => {},
  });
  let tokenSeq = 0;
  const newToken = () => `${(++tokenSeq).toString(16).padStart(8, '0')}${'a'.repeat(56)}`;
  const user = { id: 'u-1', email: 'a@sis.hust.edu.vn', emailVerified: true };

  beforeEach(() => {
    calls = [];
    usedTokens = new Set();
    failNetwork = false;
    delayMs = 0;
    storageWrites.length = 0;
    g.window = new EventTarget();
    g2.localStorage = fakeStorage();
    g2.sessionStorage = fakeStorage();
    // Backend giả lập: token dùng một lần – lần đầu 200, các lần sau 400.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      calls.push({ url: String(input), method: String(init?.method), body });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (failNetwork) throw new TypeError('Failed to fetch');
      const { token } = JSON.parse(body) as { token: string };
      if (token.startsWith('bad') || usedTokens.has(token)) {
        return new Response(JSON.stringify({ error: 'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.' }), { status: 400 });
      }
      usedTokens.add(token);
      return new Response(JSON.stringify({ ok: true, user }), { status: 200 });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete g.window;
    delete g2.localStorage;
    delete g2.sessionStorage;
  });

  it('nhiều lần gọi đồng thời cùng token (re-render / StrictMode) ⇒ đúng 1 request, tất cả nhận kết quả thành công', async () => {
    const token = newToken();
    delayMs = 20;
    const results = await Promise.all([1, 2, 3, 4].map(() => verifyEmailTokenOnce(token)));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { url: '/api/auth/verify-email', method: 'POST', body: JSON.stringify({ token }) });
    for (const r of results) assert.equal(r.ok, true);
  });

  it('gọi lại SAU khi đã thành công (effect chạy lại, mount lại) ⇒ không gửi lại, không bị 400 ghi đè', async () => {
    const token = newToken();
    assert.equal((await verifyEmailTokenOnce(token)).ok, true);
    // Nếu gửi lại, Backend giả lập sẽ trả 400 (token đã dùng) – điều này KHÔNG được xảy ra.
    assert.equal((await verifyEmailTokenOnce(token)).ok, true);
    assert.equal((await verifyEmailTokenOnce(token)).ok, true);
    assert.equal(calls.length, 1);
  });

  it('bản cũ (verifyEmailToken gọi lặp) tái hiện lỗi: lần 2 nhận 400 ⇒ lý do cần verifyEmailTokenOnce', async () => {
    const token = newToken();
    assert.equal((await verifyEmailToken(token)).ok, true);
    await assert.rejects(verifyEmailToken(token), (err: unknown) => err instanceof ApiError && err.status === 400);
    assert.equal(calls.length, 2);
  });

  it('token sai / đã dùng ⇒ lỗi 400 với thông báo của Backend, không gửi lặp', async () => {
    const bad = `bad${newToken().slice(3)}`;
    for (let i = 0; i < 3; i += 1) {
      await assert.rejects(verifyEmailTokenOnce(bad), (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.match(err.message, /không hợp lệ/);
        return true;
      });
    }
    assert.equal(calls.length, 1);
    // Token đã được dùng ở nơi khác (tab khác) trước khi trang này mở ⇒ 400 như cũ.
    const used = newToken();
    usedTokens.add(used);
    await assert.rejects(verifyEmailTokenOnce(used), (err: unknown) => err instanceof ApiError && err.status === 400);
  });

  it('các token khác nhau ⇒ request riêng; lỗi mạng không bị ghi nhớ (mở lại trang thử lại được)', async () => {
    const a = newToken();
    const b = newToken();
    await verifyEmailTokenOnce(a);
    await verifyEmailTokenOnce(b);
    assert.equal(calls.length, 2);

    const c = newToken();
    failNetwork = true;
    await assert.rejects(verifyEmailTokenOnce(c), (err: unknown) => err instanceof ApiError && err.status === 0);
    failNetwork = false;
    await new Promise((r) => setTimeout(r, 0));
    assert.equal((await verifyEmailTokenOnce(c)).ok, true);
    assert.equal(calls.length, 4);
  });

  it('chỉ giữ vài token gần nhất trong bộ nhớ; không ghi token vào localStorage/sessionStorage; không phát sự kiện hết phiên', async () => {
    let expired = 0;
    g.window!.addEventListener(SESSION_EXPIRED_EVENT, () => { expired += 1; });
    const first = newToken();
    await verifyEmailTokenOnce(first);
    for (let i = 0; i < 6; i += 1) await verifyEmailTokenOnce(newToken());
    // token đầu đã bị đẩy khỏi bộ nhớ ⇒ gọi lại sẽ gửi request mới (và nhận 400 vì đã dùng)
    await assert.rejects(verifyEmailTokenOnce(first), (err: unknown) => err instanceof ApiError && err.status === 400);
    assert.equal(calls.length, 8);
    assert.deepEqual(storageWrites, []);
    assert.equal(expired, 0);
  });
});

describe('F2 – xác minh email không tạo/đổi trạng thái đăng nhập', () => {
  const base = { email: 'x@sis.hust.edu.vn', profileCompleted: true } as const;
  const a = { ...base, id: 'user-a', email: 'a@sis.hust.edu.vn', emailVerified: false } as unknown as AuthUser;
  const aVerified = { ...a, emailVerified: true } as AuthUser;
  const b = { ...base, id: 'user-b', email: 'b@sis.hust.edu.vn', emailVerified: true } as unknown as AuthUser;

  it('chưa đăng nhập ⇒ vẫn chưa đăng nhập (kể cả khi Backend trả user trong phản hồi xác minh)', () => {
    assert.equal(resolveAuthUserAfterEmailVerification(null, { authenticated: false, user: null }), null);
    assert.equal(resolveAuthUserAfterEmailVerification(null, { authenticated: true, user: b }), null);
  });

  it('đang đăng nhập đúng tài khoản ⇒ cập nhật theo /api/auth/me (emailVerified = true)', () => {
    assert.equal(resolveAuthUserAfterEmailVerification(a, { authenticated: true, user: aVerified }), aVerified);
  });

  it('đang đăng nhập A, mở liên kết của B ⇒ vẫn là A (không chuyển phiên sang B)', () => {
    assert.equal(resolveAuthUserAfterEmailVerification(a, { authenticated: true, user: a }), a);
    assert.equal(resolveAuthUserAfterEmailVerification(a, { authenticated: true, user: b }), a);
  });

  it('/api/auth/me không xác nhận phiên ⇒ giữ nguyên, không tự tạo trạng thái từ dữ liệu khác', () => {
    assert.equal(resolveAuthUserAfterEmailVerification(a, { authenticated: false, user: null }), a);
    assert.equal(resolveAuthUserAfterEmailVerification(a, { authenticated: true, user: null }), a);
  });
});

/**
 * B1-FINAL – nhiều tab: mọi request gửi kèm id tài khoản mà giao diện đang dùng; 409 ACCOUNT_MISMATCH ⇒ sự kiện
 * để App đồng bộ lại theo phiên thực tế.
 */
describe('B1-FINAL – header tài khoản và sự kiện lệch tài khoản', () => {
  let seen: Array<Record<string, string>> = [];
  let mismatchEvents = 0;
  let expiredCount = 0;
  let status = 200;
  let body: Record<string, unknown> = { ok: true };
  beforeEach(() => {
    seen = [];
    mismatchEvents = 0;
    expiredCount = 0;
    status = 200;
    body = { user: { id: 'u-a' }, message: 'ok' };
    g.window = new EventTarget();
    g.window.addEventListener(ACCOUNT_MISMATCH_EVENT, () => { mismatchEvents += 1; });
    g.window.addEventListener(SESSION_EXPIRED_EVENT, () => { expiredCount += 1; });
    globalThis.fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ ...(init?.headers as Record<string, string>) });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
  });
  afterEach(() => {
    setExpectedAccountId(null);
    globalThis.fetch = realFetch;
    delete g.window;
  });

  it('chưa đăng nhập ⇒ không gửi header; đã đăng nhập ⇒ gửi đúng authUser.id ở mọi request', async () => {
    await fetchAuthSession();
    assert.equal(seen[0][ACCOUNT_HEADER], undefined);
    setExpectedAccountId('u-a');
    assert.equal(getExpectedAccountId(), 'u-a');
    await updatePrivacySettings({ showInDiscover: true, allowChallengeInvites: true, showEmailOnProfile: false });
    await fetchAuthSession();
    assert.equal(seen[1][ACCOUNT_HEADER], 'u-a');
    assert.equal(seen[2][ACCOUNT_HEADER], 'u-a');
    assert.equal(seen[1]['X-Requested-With'], 'XMLHttpRequest', 'header CSRF giữ nguyên');
    setExpectedAccountId('u-b');
    await fetchAuthSession();
    assert.equal(seen[3][ACCOUNT_HEADER], 'u-b');
  });

  it('409 ACCOUNT_MISMATCH ⇒ phát sự kiện lệch tài khoản (không phải hết phiên) và ném ApiError 409', async () => {
    setExpectedAccountId('u-a');
    status = 409;
    body = { error: 'Tài khoản đăng nhập trên trình duyệt này đã thay đổi (ví dụ ở một tab khác).', code: 'ACCOUNT_MISMATCH' };
    await assert.rejects(updatePrivacySettings({ showInDiscover: false, allowChallengeInvites: true, showEmailOnProfile: false }), (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 409);
      assert.match(err.message, /tab khác/);
      return true;
    });
    assert.equal(mismatchEvents, 1);
    assert.equal(expiredCount, 0);
  });

  it('409 khác (ví dụ email đã đăng ký) ⇒ không phát sự kiện lệch tài khoản', async () => {
    status = 409;
    body = { error: 'Email này đã được đăng ký.', field: 'email' };
    await assert.rejects(changeAccountPassword({ currentPassword: 'a', newPassword: 'b', confirmNewPassword: 'b' }));
    assert.equal(mismatchEvents, 0);
  });
});

describe('B1-FINAL – Demo A ↔ B chỉ bật ở môi trường phát triển', () => {
  it('Vite dev (DEV = true) ⇒ bật; bản build production / môi trường không phải Vite ⇒ tắt', () => {
    assert.equal(resolveDemoModeEnabled({ DEV: true }), true);
    assert.equal(resolveDemoModeEnabled({ DEV: false }), false);
    assert.equal(resolveDemoModeEnabled({}), false);
    assert.equal(resolveDemoModeEnabled(undefined), false);
  });
});
