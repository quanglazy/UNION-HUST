/**
 * Auth E2E – chạy trên PostgreSQL (database kiểm thử dùng riêng) từ B1-T3.
 * Kịch bản và tiêu chí giữ nguyên như bản SQLite trước đây; chỉ thay nơi lưu trữ:
 * database kiểm thử được kiểm tra an toàn, xóa sạch và migrate trước khi chạy
 * (server/database/testing/testDatabase.ts). Cần "bun run db:up".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp, hashToken, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';

function extractSessionCookie(res: Response): string | null {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return null;
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return match ? `${SESSION_COOKIE_NAME}=${match[1]}` : null;
}

async function jsonRequest(
  baseUrl: string,
  method: string,
  urlPath: string,
  options?: { body?: unknown; cookie?: string | null; omitCsrf?: boolean }
) {
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (!options?.omitCsrf && method !== 'GET') {
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }
  if (options?.cookie) {
    headers['Cookie'] = options.cookie;
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { res, status: res.status, data, cookie: extractSessionCookie(res) };
}

test('UNION HUST Account System end-to-end persistence, security, ownership, rate limiting, and reset flow', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const databaseUrl = testDb.target.connectionString;
  const prevResend = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;

  const store = createAccountStore({ databaseUrl });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Capabilities honestly reports PostgreSQL and unconfigured email service
    const cap = await jsonRequest(baseUrl, 'GET', '/api/auth/capabilities');
    assert.equal(cap.status, 200);
    assert.equal(cap.data.databaseProvider, 'postgresql');
    assert.equal(cap.data.emailServiceConfigured, false);

    // 2. Reject non-HUST email and weak password on register
    const badEmail = await jsonRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        email: 'outsider@gmail.com',
        password: 'UnionPass2026',
        confirmPassword: 'UnionPass2026',
      },
    });
    assert.equal(badEmail.status, 400);

    const weakPw = await jsonRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        email: 'an.20240001@sis.hust.edu.vn',
        password: 'weakpassword',
        confirmPassword: 'weakpassword',
      },
    });
    assert.equal(weakPw.status, 400);

    // 3. Register Account A successfully
    const regA = await jsonRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        email: 'an.20240001@sis.hust.edu.vn',
        password: 'UnionPass2026',
        confirmPassword: 'UnionPass2026',
      },
    });
    assert.equal(regA.status, 201);
    assert.ok(regA.cookie);
    assert.equal(regA.data.user.email, 'an.20240001@sis.hust.edu.vn');
    assert.equal(regA.data.user.profileCompleted, false);
    assert.equal(regA.data.user.emailVerified, false);
    const cookieA = regA.cookie;
    const userAId = regA.data.user.id as string;

    // Verify password is NEVER stored in plaintext in PostgreSQL
    const rawUserA = await store.findUserByEmail('an.20240001@sis.hust.edu.vn');
    assert.ok(rawUserA);
    assert.notEqual(rawUserA.passwordHash, 'UnionPass2026');
    assert.ok(rawUserA.passwordSalt.length >= 32);
    assert.ok(rawUserA.passwordHash.length >= 64);

    // 4. Duplicate email registration is blocked with 409
    const dupA = await jsonRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        email: 'AN.20240001@SIS.HUST.EDU.VN',
        password: 'UnionPass2026',
        confirmPassword: 'UnionPass2026',
      },
    });
    assert.equal(dupA.status, 409);

    // 5. Onboarding rejects fewer than 3 interests
    const tooFewInterests = await jsonRequest(
      baseUrl,
      'POST',
      '/api/profile/complete',
      {
        cookie: cookieA,
        body: {
          fullName: 'Nguyễn Minh An',
          avatar: '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
          cohort: 'K69',
          faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
          courses: ['ITSS2 (IT4549)'],
          bio: 'Mình là sinh viên SoICT K69 muốn kết bạn học nhóm.',
          purposes: ['Học nhóm cùng tiến bộ'],
          interests: ['Lập trình', 'Âm nhạc'],
        },
      }
    );
    assert.equal(tooFewInterests.status, 400);

    // 6. Complete onboarding with all required fields + 4 interests (including avatar 4)
    const completeA = await jsonRequest(
      baseUrl,
      'POST',
      '/api/profile/complete',
      {
        cookie: cookieA,
        body: {
          fullName: 'Nguyễn Minh An',
          avatar: '/src/assets/images/avatar_thao_linh_1794933124049.jpg',
          cohort: 'K69',
          faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
          courses: ['ITSS2 (IT4549)', 'Cơ sở dữ liệu'],
          bio: 'Mình là sinh viên SoICT K69 muốn kết bạn học nhóm và chơi cầu lông.',
          purposes: ['Học nhóm cùng tiến bộ', 'Chơi thể thao cuối tuần'],
          interests: ['Lập trình', 'Âm nhạc', 'Cầu lông', 'Xem phim'],
        },
      }
    );
    assert.equal(completeA.status, 200);
    assert.equal(completeA.data.user.profileCompleted, true);
    assert.equal(completeA.data.user.profile.fullName, 'Nguyễn Minh An');
    assert.equal(completeA.data.user.profile.interests.length, 4);

    // 7. Update privacy settings for A and confirm persistence across a fresh DB handle
    const privacyA = await jsonRequest(
      baseUrl,
      'PATCH',
      '/api/account/privacy',
      {
        cookie: cookieA,
        body: {
          showInDiscover: false,
          showEmailOnProfile: true,
          allowChallengeInvites: false,
        },
      }
    );
    assert.equal(privacyA.status, 200);
    assert.equal(privacyA.data.user.privacy.showInDiscover, false);
    assert.equal(privacyA.data.user.privacy.showEmailOnProfile, true);
    assert.equal(privacyA.data.user.privacy.allowChallengeInvites, false);

    // Verify true DB persistence by opening a second store instance (new connection pool) on the same database
    const reopenedStore = createAccountStore({ databaseUrl });
    await reopenedStore.init();
    const persistedA = await reopenedStore.findUserById(userAId);
    assert.ok(persistedA);
    assert.equal(persistedA.profileCompleted, true);
    assert.equal(persistedA.profile.fullName, 'Nguyễn Minh An');
    assert.equal(persistedA.privacy.showEmailOnProfile, true);
    await reopenedStore.close();

    // 8. Register Account B and verify strict cross-account ownership isolation (403)
    const regB = await jsonRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        email: 'binh.20240002@sis.hust.edu.vn',
        password: 'UnionUserB2026',
        confirmPassword: 'UnionUserB2026',
      },
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.cookie!;

    const readAByB = await jsonRequest(
      baseUrl,
      'GET',
      `/api/account/${userAId}`,
      { cookie: cookieB }
    );
    assert.equal(readAByB.status, 403);

    const mutatePrivacyAByB = await jsonRequest(
      baseUrl,
      'PATCH',
      `/api/account/${userAId}/privacy`,
      {
        cookie: cookieB,
        body: { showInDiscover: true },
      }
    );
    assert.equal(mutatePrivacyAByB.status, 403);

    const mutateProfileAByB = await jsonRequest(
      baseUrl,
      'PATCH',
      `/api/profile/${userAId}`,
      {
        cookie: cookieB,
        body: { fullName: 'Hacked Name' },
      }
    );
    assert.equal(mutateProfileAByB.status, 403);

    const meB = await jsonRequest(baseUrl, 'GET', '/api/auth/me', {
      cookie: cookieB,
    });
    assert.equal(meB.data.user.email, 'binh.20240002@sis.hust.edu.vn');
    assert.equal(meB.data.user.profileCompleted, false);

    // 9. Change password for Account A
    const badChange = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/change-password',
      {
        cookie: cookieA,
        body: {
          currentPassword: 'WrongPassword1',
          newPassword: 'UnionNewPass2026',
          confirmNewPassword: 'UnionNewPass2026',
        },
      }
    );
    assert.equal(badChange.status, 400);

    const okChange = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/change-password',
      {
        cookie: cookieA,
        body: {
          currentPassword: 'UnionPass2026',
          newPassword: 'UnionNewPass2026',
          confirmNewPassword: 'UnionNewPass2026',
        },
      }
    );
    assert.equal(okChange.status, 200);

    // Logout A -> session invalidated in DB
    const logoutA = await jsonRequest(baseUrl, 'POST', '/api/auth/logout', {
      cookie: cookieA,
    });
    assert.equal(logoutA.status, 200);

    const meAfterLogout = await jsonRequest(baseUrl, 'GET', '/api/auth/me', {
      cookie: cookieA,
    });
    assert.equal(meAfterLogout.data.authenticated, false);

    const unauthPatch = await jsonRequest(baseUrl, 'PATCH', '/api/profile', {
      cookie: cookieA,
      body: { fullName: 'Should Fail' },
    });
    assert.equal(unauthPatch.status, 401);

    // Old password rejected, new password succeeds and preserves completed profile
    const oldLogin = await jsonRequest(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'an.20240001@sis.hust.edu.vn',
        password: 'UnionPass2026',
      },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await jsonRequest(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'an.20240001@sis.hust.edu.vn',
        password: 'UnionNewPass2026',
      },
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.data.user.profileCompleted, true);
    assert.equal(newLogin.data.user.profile.fullName, 'Nguyễn Minh An');

    // 10. Forgot password honestly returns 503 when RESEND_API_KEY is not configured
    const forgotNoEmail = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/forgot-password',
      {
        body: { email: 'an.20240001@sis.hust.edu.vn' },
      }
    );
    assert.equal(forgotNoEmail.status, 503);
    assert.equal(forgotNoEmail.data.emailServiceConfigured, false);

    // 11. Single-use time-limited reset token flow works once and rejects replay
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    await store.createAuthToken(
      userAId,
      'password_reset',
      hashToken(rawResetToken),
      Date.now() + 30 * 60 * 1000
    );

    const resetOk = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/reset-password',
      {
        body: {
          token: rawResetToken,
          newPassword: 'UnionReset2026',
          confirmNewPassword: 'UnionReset2026',
        },
      }
    );
    assert.equal(resetOk.status, 200);

    // Reusing the same token must fail
    const resetReplay = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/reset-password',
      {
        body: {
          token: rawResetToken,
          newPassword: 'UnionReplay2026',
          confirmNewPassword: 'UnionReplay2026',
        },
      }
    );
    assert.equal(resetReplay.status, 400);

    // Login with reset password works
    const afterResetLogin = await jsonRequest(
      baseUrl,
      'POST',
      '/api/auth/login',
      {
        body: {
          email: 'an.20240001@sis.hust.edu.vn',
          password: 'UnionReset2026',
        },
      }
    );
    assert.equal(afterResetLogin.status, 200);

    // 12. Brute-force rate limiting triggers 429 on 6th wrong password attempt for Account B
    for (let i = 0; i < 5; i++) {
      const failAttempt = await jsonRequest(
        baseUrl,
        'POST',
        '/api/auth/login',
        {
          body: {
            email: 'binh.20240002@sis.hust.edu.vn',
            password: `WrongPass${i}A`,
          },
        }
      );
      assert.equal(failAttempt.status, 401);
    }
    const sixthAttempt = await jsonRequest(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'binh.20240002@sis.hust.edu.vn',
        password: 'WrongPass9A',
      },
    });
    assert.equal(sixthAttempt.status, 429);

    // 13. Missing CSRF header is rejected with 403
    const noCsrf = await jsonRequest(baseUrl, 'POST', '/api/auth/logout', {
      omitCsrf: true,
    });
    assert.equal(noCsrf.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await testDb.release();
    if (prevResend !== undefined) {
      process.env.RESEND_API_KEY = prevResend;
    }
  }
});
