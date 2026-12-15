/**
 * Nhóm route xác thực: /api/auth/*
 * capabilities, me, register, login, logout, change-password, forgot/reset password, verify email.
 * Mã xử lý được chuyển NGUYÊN VẸN từ server/createApp.ts (B1-T5); hợp đồng: docs/API_CONTRACT.md.
 * B1-T6: IP client tin cậy (K4, lib/request.ts), Retry-After cho 429, xác minh mật khẩu giả khi email
 * chưa đăng ký (K5), đổi/đặt lại mật khẩu và xác minh email trong transaction (K6), đăng xuất hủy phiên
 * của mọi cookie union_session gửi lên. Status, body và thông báo giữ nguyên.
 * B1-T7: gửi email qua EmailService (deps.email – Resend / hộp thư giả lập cho developer); quên mật khẩu
 * có thời gian phản hồi tối thiểu (giảm chênh lệch thời gian giữa email đã/chưa đăng ký) và giới hạn
 * số email đặt lại mật khẩu gửi tới MỘT tài khoản; liên kết email chỉ dựng từ nguồn tin cậy (getBaseAppUrl).
 */
import crypto from 'node:crypto';
import express, { type Response, type Router } from 'express';
import { DuplicateEmailError } from '../database/errors.ts';
import type { StoredAccount } from '../db.ts';
import {
  HUST_EMAIL_REGEX,
  hashPassword,
  hashToken,
  prepareDummyCredential,
  validatePasswordStrength,
  verifyAgainstDummyCredential,
  verifyPassword,
} from '../lib/credentials.ts';
import { DEFAULT_AVATAR } from '../lib/profileRules.ts';
import { toPublicAccount } from '../lib/publicAccount.ts';
import { getBaseAppUrl, getClientIp } from '../lib/request.ts';
import { clearSessionCookie } from '../lib/session.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { RouteDeps } from './deps.ts';

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * B1-T7 (R1): POST /api/auth/forgot-password trả phản hồi thành công không sớm hơn mốc này kể từ khi
 * nhận request, dù email đã đăng ký (tạo token + gửi email) hay chưa (không làm gì). Che chênh lệch
 * khi nhà cung cấp email phản hồi trong khoảng thời gian này; xem docs/API_CONVENTIONS.md mục 9.
 */
export const DEFAULT_FORGOT_PASSWORD_MIN_RESPONSE_MS = 1000;

/** B1-T7: tối đa 3 email đặt lại mật khẩu / tài khoản / 15 phút (ngoài giới hạn 5 yêu cầu / IP). */
const FORGOT_PER_ACCOUNT_MAX = 3;
const FORGOT_PER_ACCOUNT_WINDOW_MS = 15 * 60 * 1000;

export interface AuthRouterOptions {
  /** Thời gian phản hồi tối thiểu của forgot-password (mặc định 1000ms). */
  forgotPasswordMinResponseMs?: number;
}

function waitUntil(deadline: number): Promise<void> {
  const remaining = deadline - Date.now();
  return remaining > 0 ? new Promise((resolve) => setTimeout(resolve, remaining)) : Promise.resolve();
}

/** D5 (B1-T6): 429 kèm Retry-After = số giây chờ thực tế (cùng giá trị dùng trong câu thông báo). */
function setRetryAfter(res: Response, retryAfterSec: number) {
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil(retryAfterSec))));
}

export function createAuthRouter(
  { store, sessions, email: mailer, social }: RouteDeps,
  options: AuthRouterOptions = {}
): Router {
  const router = express.Router();
  const forgotMinResponseMs = Math.max(
    0,
    options.forgotPasswordMinResponseMs ?? DEFAULT_FORGOT_PASSWORD_MIN_RESPONSE_MS
  );
  const isEmailServiceConfigured = () => mailer.isConfigured();
  // K5: tạo sẵn hash giả để lần đăng nhập đầu tiên với email chưa đăng ký không chậm hơn bình thường.
  prepareDummyCredential().catch(() => undefined);

  // Capabilities endpoint (honest service status for email & DB)
  router.get('/api/auth/capabilities', (_req, res) => {
    res.json({
      emailServiceConfigured: isEmailServiceConfigured(),
      databaseProvider: store.provider,
    });
  });

  // Check current session
  router.get('/api/auth/me', async (req, res, next) => {
    try {
      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) {
        res.json({
          authenticated: false,
          user: null,
          emailServiceConfigured: isEmailServiceConfigured(),
          databaseProvider: store.provider,
        });
        return;
      }
      res.json({
        authenticated: true,
        user: toPublicAccount(auth.user),
        emailServiceConfigured: isEmailServiceConfigured(),
        databaseProvider: store.provider,
      });
    } catch (err) {
      next(err);
    }
  });

  // Register real UNION HUST account
  router.post('/api/auth/register', verifyMutationCsrf, async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = await store.checkAndRecordRateLimit(
        `register:${ip}`,
        10,
        15 * 60 * 1000,
        15 * 60 * 1000
      );
      if (!rate.allowed) {
        setRetryAfter(res, rate.retryAfterSec);
        res.status(429).json({
          error: `Bạn đã gửi quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
        });
        return;
      }

      const emailRaw =
        typeof req.body?.email === 'string' ? req.body.email : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string'
          ? req.body.confirmPassword
          : '';

      const email = emailRaw.trim().toLowerCase();
      if (!email || !HUST_EMAIL_REGEX.test(email)) {
        res.status(400).json({
          error:
            'Chỉ chấp nhận email sinh viên Đại học Bách khoa Hà Nội (@sis.hust.edu.vn hoặc @hust.edu.vn).',
          field: 'email',
        });
        return;
      }

      const strengthError = validatePasswordStrength(password);
      if (strengthError) {
        res.status(400).json({ error: strengthError, field: 'password' });
        return;
      }

      if (password !== confirmPassword) {
        res.status(400).json({
          error: 'Mật khẩu xác nhận không khớp.',
          field: 'confirmPassword',
        });
        return;
      }

      const existing = await store.findUserByEmail(email);
      if (existing) {
        res.status(409).json({
          error:
            'Email này đã được đăng ký tài khoản UNION HUST. Vui lòng chuyển sang trang Đăng nhập.',
          field: 'email',
        });
        return;
      }

      const { salt, hash } = await hashPassword(password);
      const userId = `u-${crypto.randomBytes(10).toString('hex')}`;
      let created: StoredAccount;
      try {
        created = await store.createUser({
          id: userId,
          email,
          passwordSalt: salt,
          passwordHash: hash,
          defaultAvatar: DEFAULT_AVATAR,
        });
      } catch (err) {
        // Đăng ký đồng thời cùng email: yêu cầu đến sau nhận đúng phản hồi 409 như khi đăng ký tuần tự.
        if (err instanceof DuplicateEmailError) {
          res.status(409).json({
            error:
              'Email này đã được đăng ký tài khoản UNION HUST. Vui lòng chuyển sang trang Đăng nhập.',
            field: 'email',
          });
          return;
        }
        throw err;
      }

      // Attempt real verification email ONLY if email provider is configured (never fake verification)
      let verificationEmailSent = false;
      if (isEmailServiceConfigured()) {
        const rawVerifyToken = crypto.randomBytes(32).toString('hex');
        await store.createAuthToken(
          created.id,
          'email_verification',
          hashToken(rawVerifyToken),
          Date.now() + VERIFY_TOKEN_TTL_MS
        );
        const verifyUrl = `${getBaseAppUrl(req)}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
        const delivery = await mailer.sendVerificationEmail(created.email, verifyUrl);
        verificationEmailSent = delivery.sent;
      }

      await sessions.issueSessionForUser(res, created.id);
      res.status(201).json({
        user: toPublicAccount(created),
        verificationEmailSent,
        emailServiceConfigured: isEmailServiceConfigured(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Login with real UNION HUST credentials + brute-force rate limit
  router.post('/api/auth/login', verifyMutationCsrf, async (req, res, next) => {
    try {
      const emailRaw =
        typeof req.body?.email === 'string' ? req.body.email : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';
      const email = emailRaw.trim().toLowerCase();

      if (!email || !HUST_EMAIL_REGEX.test(email)) {
        res.status(400).json({
          error:
            'Vui lòng nhập email sinh viên HUST hợp lệ (@sis.hust.edu.vn hoặc @hust.edu.vn).',
          field: 'email',
        });
        return;
      }
      if (!password) {
        res.status(400).json({
          error: 'Vui lòng nhập mật khẩu tài khoản UNION HUST.',
          field: 'password',
        });
        return;
      }

      const ip = getClientIp(req);
      const rateKey = `login:${ip}:${email}`;
      const rate = await store.checkAndRecordRateLimit(
        rateKey,
        5,
        15 * 60 * 1000,
        15 * 60 * 1000
      );
      if (!rate.allowed) {
        setRetryAfter(res, rate.retryAfterSec);
        res.status(429).json({
          error: `Tài khoản tạm thời bị giới hạn do nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
        });
        return;
      }

      const user = await store.findUserByEmail(email);
      // K5: email chưa đăng ký vẫn chạy scrypt với hash giả ⇒ thời gian xử lý tương đương sai mật khẩu.
      const passwordOk = user
        ? await verifyPassword(password, user.passwordSalt, user.passwordHash)
        : await verifyAgainstDummyCredential(password);
      if (!user || !passwordOk) {
        res.status(401).json({
          error:
            'Email hoặc mật khẩu tài khoản UNION HUST chưa chính xác. Vui lòng kiểm tra lại.',
        });
        return;
      }

      await store.clearRateLimit(rateKey);
      await sessions.issueSessionForUser(res, user.id);
      res.json({ user: toPublicAccount(user) });
    } catch (err) {
      next(err);
    }
  });

  // Logout (invalidates DB session + clears cookie)
  router.post('/api/auth/logout', verifyMutationCsrf, async (req, res, next) => {
    try {
      // B2: hiện Offline ngay khi đăng xuất (best-effort, không làm hỏng đăng xuất).
      if (social) {
        const current = await sessions.getAuthenticatedSession(req).catch(() => null);
        if (current) await social.markOffline(current.user.id).catch(() => undefined);
      }
      // Hủy phiên của mọi giá trị union_session gửi lên (kể cả cookie kiểu cũ trước B1-T6).
      await sessions.revokeRequestSessions(req);
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Change password
  router.post(
    '/api/auth/change-password',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await sessions.getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Vui lòng đăng nhập để thay đổi mật khẩu.',
          });
          return;
        }

        const currentPassword =
          typeof req.body?.currentPassword === 'string'
            ? req.body.currentPassword
            : '';
        const newPassword =
          typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
        const confirmNewPassword =
          typeof req.body?.confirmNewPassword === 'string'
            ? req.body.confirmNewPassword
            : '';

        if (!currentPassword) {
          res.status(400).json({
            error: 'Vui lòng nhập mật khẩu hiện tại.',
            field: 'currentPassword',
          });
          return;
        }

        const rateKey = `change-pw:${auth.user.id}`;
        const rate = await store.checkAndRecordRateLimit(
          rateKey,
          5,
          15 * 60 * 1000,
          15 * 60 * 1000
        );
        if (!rate.allowed) {
          setRetryAfter(res, rate.retryAfterSec);
          res.status(429).json({
            error: `Bạn đã nhập sai mật khẩu hiện tại quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
          });
          return;
        }

        if (
          !(await verifyPassword(
            currentPassword,
            auth.user.passwordSalt,
            auth.user.passwordHash
          ))
        ) {
          res.status(400).json({
            error: 'Mật khẩu hiện tại chưa chính xác.',
            field: 'currentPassword',
          });
          return;
        }

        const strengthError = validatePasswordStrength(newPassword);
        if (strengthError) {
          res
            .status(400)
            .json({ error: strengthError, field: 'newPassword' });
          return;
        }

        if (newPassword === currentPassword) {
          res.status(400).json({
            error: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
            field: 'newPassword',
          });
          return;
        }

        if (newPassword !== confirmNewPassword) {
          res.status(400).json({
            error: 'Xác nhận mật khẩu mới không khớp.',
            field: 'confirmNewPassword',
          });
          return;
        }

        const { salt, hash } = await hashPassword(newPassword);
        // K6: đổi mật khẩu + xóa bộ đếm + hủy mọi phiên khác trong MỘT transaction; kiểm tra lại
        // phiên hiện tại và mật khẩu hiện tại bên trong transaction (yêu cầu đồng thời).
        const outcome = await store.changePasswordAtomic({
          userId: auth.user.id,
          expectedPasswordHash: auth.user.passwordHash,
          keepSessionTokenHash: auth.tokenHash,
          passwordSalt: salt,
          passwordHash: hash,
          clearRateLimitKey: rateKey,
        });
        if (outcome === 'session_revoked') {
          // Như khi gửi tuần tự sau lúc phiên bị hủy.
          res.status(401).json({
            error: 'Vui lòng đăng nhập để thay đổi mật khẩu.',
          });
          return;
        }
        if (outcome === 'current_password_changed') {
          // Như khi gửi tuần tự sau lúc mật khẩu đã được đổi: mật khẩu hiện tại không còn đúng.
          res.status(400).json({
            error: 'Mật khẩu hiện tại chưa chính xác.',
            field: 'currentPassword',
          });
          return;
        }

        res.json({
          ok: true,
          message: 'Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được đăng xuất.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Forgot password — real email flow with non-enumerating responses; honest 503 if email service is not configured
  router.post(
    '/api/auth/forgot-password',
    verifyMutationCsrf,
    async (req, res, next) => {
      // R1 (B1-T7): mốc phản hồi sớm nhất, tính từ khi nhận request.
      const respondNotBefore = Date.now() + forgotMinResponseMs;
      try {
        const ip = getClientIp(req);
        const rate = await store.checkAndRecordRateLimit(
          `forgot:${ip}`,
          5,
          15 * 60 * 1000,
          15 * 60 * 1000
        );
        if (!rate.allowed) {
          setRetryAfter(res, rate.retryAfterSec);
          res.status(429).json({
            error: `Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
          });
          return;
        }

        const emailRaw =
          typeof req.body?.email === 'string' ? req.body.email : '';
        const email = emailRaw.trim().toLowerCase();
        if (!email || !HUST_EMAIL_REGEX.test(email)) {
          res.status(400).json({
            error:
              'Vui lòng nhập email sinh viên HUST hợp lệ (@sis.hust.edu.vn hoặc @hust.edu.vn).',
            field: 'email',
          });
          return;
        }

        if (!isEmailServiceConfigured()) {
          res.status(503).json({
            error:
              'Chức năng gửi email đặt lại mật khẩu chưa thể thực hiện vì máy chủ chưa cấu hình dịch vụ email (RESEND_API_KEY). Hệ thống không giả lập gửi email thành công.',
            emailServiceConfigured: false,
          });
          return;
        }

        const user = await store.findUserByEmail(email);
        if (user) {
          // B1-T7: giới hạn số email gửi tới MỘT tài khoản (chống spam hộp thư khi kẻ gửi đổi IP).
          // Vượt giới hạn: không tạo token mới (liên kết đã gửi vẫn dùng được), phản hồi giữ nguyên.
          const perAccount = await store.checkAndRecordRateLimit(
            `forgot-account:${user.id}`,
            FORGOT_PER_ACCOUNT_MAX,
            FORGOT_PER_ACCOUNT_WINDOW_MS,
            FORGOT_PER_ACCOUNT_WINDOW_MS
          );
          if (perAccount.allowed) {
            const rawResetToken = crypto.randomBytes(32).toString('hex');
            await store.createAuthToken(
              user.id,
              'password_reset',
              hashToken(rawResetToken),
              Date.now() + RESET_TOKEN_TTL_MS
            );
            const resetUrl = `${getBaseAppUrl(req)}/reset-password?token=${encodeURIComponent(rawResetToken)}`;
            // Gửi xong mới phản hồi (không gửi nền: trên Vercel tác vụ sau khi phản hồi không chắc hoàn thành).
            await mailer.sendPasswordResetEmail(user.email, resetUrl);
          }
        }

        // R1 (B1-T7): email đã đăng ký hay chưa đều phản hồi tại cùng mốc thời gian tối thiểu.
        await waitUntil(respondNotBefore);

        // Non-enumerating response: never disclose whether the email is registered
        res.json({
          ok: true,
          message:
            'Nếu địa chỉ email này đã được đăng ký tại UNION HUST, liên kết đặt lại mật khẩu (hiệu lực 30 phút, dùng 1 lần) đã được gửi tới hộp thư của bạn.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Reset password using single-use, time-limited token
  router.post(
    '/api/auth/reset-password',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const token =
          typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        const newPassword =
          typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
        const confirmNewPassword =
          typeof req.body?.confirmNewPassword === 'string'
            ? req.body.confirmNewPassword
            : '';

        if (!token || token.length < 32) {
          res.status(400).json({
            error: 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.',
          });
          return;
        }

        const strengthError = validatePasswordStrength(newPassword);
        if (strengthError) {
          res
            .status(400)
            .json({ error: strengthError, field: 'newPassword' });
          return;
        }

        if (newPassword !== confirmNewPassword) {
          res.status(400).json({
            error: 'Xác nhận mật khẩu mới không khớp.',
            field: 'confirmNewPassword',
          });
          return;
        }

        // K6: băm mật khẩu mới TRƯỚC (không giữ khóa database trong lúc chạy scrypt), rồi trong MỘT
        // transaction: kiểm tra lại token, đánh dấu đã dùng, đổi mật khẩu, hủy mọi phiên.
        const { salt, hash } = await hashPassword(newPassword);
        const consumed = await store.resetPasswordWithToken({
          tokenHash: hashToken(token),
          passwordSalt: salt,
          passwordHash: hash,
        });
        if (!consumed) {
          res.status(400).json({
            error:
              'Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng.',
          });
          return;
        }

        res.json({
          ok: true,
          message:
            'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Verify email using real single-use token
  router.post(
    '/api/auth/verify-email',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const token =
          typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        if (!token || token.length < 32) {
          res.status(400).json({
            error: 'Liên kết xác minh email không hợp lệ.',
          });
          return;
        }

        // K6: dùng token + đánh dấu đã xác minh trong MỘT transaction.
        const verified = await store.verifyEmailWithToken(hashToken(token));
        if (!verified) {
          res.status(400).json({
            error:
              'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.',
          });
          return;
        }

        // B4 (L4): người gọi có thể chưa đăng nhập ⇒ không trả thông tin tài khoản; giao diện tự đọc lại
        // trạng thái qua /api/auth/me khi có phiên.
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // Resend verification email (only if real email service is configured)
  router.post(
    '/api/auth/verify-email/resend',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await sessions.getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Vui lòng đăng nhập để gửi lại email xác minh.',
          });
          return;
        }

        if (auth.user.emailVerified) {
          res.json({ ok: true, message: 'Email tài khoản này đã được xác minh.' });
          return;
        }

        if (!isEmailServiceConfigured()) {
          res.status(503).json({
            error:
              'Máy chủ chưa cấu hình dịch vụ email (RESEND_API_KEY), nên chưa thể gửi liên kết xác minh thực tế.',
            emailServiceConfigured: false,
          });
          return;
        }

        const rate = await store.checkAndRecordRateLimit(
          `verify-resend:${auth.user.id}`,
          3,
          15 * 60 * 1000,
          15 * 60 * 1000
        );
        if (!rate.allowed) {
          setRetryAfter(res, rate.retryAfterSec);
          res.status(429).json({
            error: `Bạn đã gửi lại email xác minh quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
          });
          return;
        }

        const rawVerifyToken = crypto.randomBytes(32).toString('hex');
        await store.createAuthToken(
          auth.user.id,
          'email_verification',
          hashToken(rawVerifyToken),
          Date.now() + VERIFY_TOKEN_TTL_MS
        );
        const verifyUrl = `${getBaseAppUrl(req)}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
        const delivery = await mailer.sendVerificationEmail(auth.user.email, verifyUrl);
        if (!delivery.sent) {
          res.status(502).json({
            error: delivery.error || 'Không thể gửi email xác minh lúc này.',
          });
          return;
        }

        res.json({
          ok: true,
          message: 'Đã gửi liên kết xác minh mới tới hộp thư của bạn.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
