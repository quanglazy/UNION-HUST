/**
 * B1-T7 – requireVerifiedEmail, kiểm thử độc lập (không cần database: SessionManager giả).
 * Kiểm thử với database thật nằm trong server/api.contract.test.ts. Chạy trong "test:unit".
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import type { StoredAccount } from '../db.ts';
import type { AuthenticatedSession, SessionManager } from '../lib/session.ts';
import {
  createRequireVerifiedEmail,
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  LOGIN_REQUIRED_MESSAGE,
  verifiedAuthOf,
} from './requireVerifiedEmail.ts';

function fakeSessions(result: AuthenticatedSession | null | Error): SessionManager & { calls: number } {
  const sessions = {
    calls: 0,
    async getAuthenticatedSession() {
      sessions.calls += 1;
      if (result instanceof Error) throw result;
      return result;
    },
    async issueSessionForUser() { return ''; },
    async revokeRequestSessions() {},
  };
  return sessions;
}

function session(emailVerified: unknown): AuthenticatedSession {
  return { user: { id: 'u-0123456789abcdef0123', emailVerified } as unknown as StoredAccount, tokenHash: 'h' };
}

async function run(sessions: SessionManager, req: Partial<Request> = {}) {
  const res: any = { statusCode: 200, body: undefined, locals: {} };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: unknown) => { res.body = body; return res; };
  let nextArg: unknown = 'not-called';
  await createRequireVerifiedEmail(sessions)(
    { headers: {}, body: {}, ...req } as Request,
    res as Response,
    ((err?: unknown) => { nextArg = err; }) as NextFunction
  );
  return { res, nextArg };
}

describe('requireVerifiedEmail (B1-T7, chưa gắn vào route nào)', () => {
  it('không có phiên → 401 { error }, không gọi next', async () => {
    const { res, nextArg } = await run(fakeSessions(null));
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { error: LOGIN_REQUIRED_MESSAGE });
    assert.equal(nextArg, 'not-called');
  });

  it('đã đăng nhập, email chưa xác minh → 403 { error, emailVerificationRequired: true }', async () => {
    const { res, nextArg } = await run(fakeSessions(session(false)));
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { error: EMAIL_VERIFICATION_REQUIRED_MESSAGE, emailVerificationRequired: true });
    assert.equal(nextArg, 'not-called');
  });

  it('chỉ đúng giá trị boolean true mới được coi là đã xác minh', async () => {
    for (const value of [1, 'true', 'TRUE', null, undefined, {}]) {
      assert.equal((await run(fakeSessions(session(value)))).res.statusCode, 403, String(value));
    }
  });

  it('bỏ qua mọi giá trị client tự khai (body, header, query)', async () => {
    const { res } = await run(fakeSessions(session(false)), {
      body: { emailVerified: true },
      headers: { 'x-email-verified': 'true' },
      query: { emailVerified: 'true' } as any,
    });
    assert.equal(res.statusCode, 403);
  });

  it('đã xác minh → next() không đối số, phiên gắn vào res.locals.auth', async () => {
    const auth = session(true);
    const { res, nextArg } = await run(fakeSessions(auth));
    assert.equal(nextArg, undefined);
    assert.equal(res.body, undefined);
    assert.equal(verifiedAuthOf(res), auth);
  });

  it('lỗi khi đọc phiên (database) → chuyển cho error handler chung qua next(err)', async () => {
    const boom = new Error('db down');
    const { res, nextArg } = await run(fakeSessions(boom));
    assert.equal(nextArg, boom);
    assert.equal(res.body, undefined);
  });
});
