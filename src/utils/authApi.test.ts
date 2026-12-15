/**
 * B1-T7 – D2: endpoint cần đăng nhập '/api/auth/verify-email/resend' từng bị nhận nhầm là route công khai
 * '/api/auth/verify-email' (so khớp startsWith) nên 401 của nó không phát sự kiện hết phiên.
 */
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  changeAccountPassword,
  fetchAuthSession,
  isPublicAuthEndpoint,
  loginWithUnionCredentials,
  resendVerificationEmail,
  SESSION_EXPIRED_EVENT,
  updatePrivacySettings,
  verifyEmailToken,
} from './authApi';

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
