import crypto from 'node:crypto';
import { promisify } from 'node:util';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  type AccountStore,
  createAccountStore,
  type StoredAccount,
} from './db.ts';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  DuplicateEmailError,
  describeDatabaseError,
  isConnectivityError,
} from './database/errors.ts';
import {
  isEmailServiceConfigured,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from './email.ts';

export const SESSION_COOKIE_NAME = 'union_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const HUST_EMAIL_REGEX =
  /^[a-z0-9._%+-]+@([a-z0-9-]+\.)?hust\.edu\.vn$/i;

const HUST_COHORTS = new Set([
  'K65',
  'K66',
  'K67',
  'K68',
  'K69',
  'K70',
  'K71',
]);

const HUST_SCHOOLS = new Set([
  'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
  'Trường Điện - Điện tử (SEEE)',
  'Trường Cơ khí (SME)',
  'Trường Hóa & Khoa học Sự sống (SCLS)',
  'Trường Vật liệu (SMSE)',
  'Trường Kinh tế (SEM)',
  'Khoa Toán - Tin (FAMI)',
  'Khoa Ngoại ngữ (SOFL)',
]);

const ALL_INTEREST_TAGS = new Set([
  'Xem phim',
  'Âm nhạc',
  'Game',
  'Anime',
  'Bóng đá',
  'Cầu lông',
  'Du lịch',
  'Nhiếp ảnh',
  'Đọc sách',
  'Lập trình',
  'Học tiếng Nhật',
]);

const VALID_PURPOSES = new Set([
  'Tìm bạn trò chuyện',
  'Học nhóm cùng tiến bộ',
  'Chơi thể thao cuối tuần',
  'Đi workshop & sự kiện HUST',
  'Khám phá quán cà phê quanh Bách khoa',
]);

const PRESET_AVATARS = new Set([
  '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
  '/src/assets/images/avatar_quang_huy_1794933122544.jpg',
  '/src/assets/images/avatar_duc_minh_1794933123806.jpg',
  '/src/assets/images/avatar_thao_linh_1794933124049.jpg',
]);

const DEFAULT_AVATAR = '/src/assets/images/avatar_minh_anh_1794933122152.jpg';
const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LENGTH = 480_000;

// scrypt bất đồng bộ (không chặn event loop). Tham số GIỮ NGUYÊN như scryptSync trước đây
// (khóa 64 byte, N=16384, r=8, p=1 mặc định của Node) nên mật khẩu đã hash bằng cơ chế cũ vẫn xác minh được.
const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export async function hashPassword(
  password: string
): Promise<{ salt: string; hash: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)).toString('hex');
  return { salt, hash: derived };
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const actual = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8 || password.length > 128) {
    return 'Mật khẩu cần từ 8 đến 128 ký tự.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Mật khẩu cần có ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.';
  }
  return null;
}

function validateAvatar(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (PRESET_AVATARS.has(trimmed)) return trimmed;
  if (
    trimmed.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    SAFE_DATA_IMAGE_REGEX.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

function toPublicAccount(user: StoredAccount) {
  return {
    id: user.id,
    email: user.email,
    provider: 'union_credentials' as const,
    emailVerified: user.emailVerified,
    profileCompleted: user.profileCompleted,
    verifiedFields: {
      email: user.emailVerified,
      fullName: false,
      cohort: false,
      faculty: false,
    },
    profile: {
      fullName: user.profile.fullName,
      cohort: user.profile.cohort,
      faculty: user.profile.faculty,
      courses: [...user.profile.courses],
      interests: [...user.profile.interests],
      bio: user.profile.bio,
      purposes: [...user.profile.purposes],
      avatar: user.profile.avatar || DEFAULT_AVATAR,
    },
    privacy: {
      showInDiscover: user.privacy.showInDiscover,
      showEmailOnProfile: user.privacy.showEmailOnProfile,
      allowChallengeInvites: user.privacy.allowChallengeInvites,
    },
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function parseCookies(
  cookieHeader: string | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(res: Response, rawToken: string) {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
  );
}

function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getBaseAppUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto =
    (typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol) || 'http';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.headers.host) || 'localhost:3000';
  return `${proto}://${host}`;
}

function verifyMutationCsrf(req: Request, res: Response, next: NextFunction) {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'XMLHttpRequest') {
    res
      .status(403)
      .json({ error: 'Yêu cầu không hợp lệ (thiếu header xác thực).' });
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const hostHeader =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : req.headers.host) || '';
    try {
      const originHost = new URL(origin).host;
      if (hostHeader && originHost !== hostHeader) {
        res.status(403).json({ error: 'Nguồn gửi yêu cầu không được phép.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' });
      return;
    }
  }

  next();
}

function sanitizeCourses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 60) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= 10) break;
  }
  return result;
}

function sanitizeInterests(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (!ALL_INTEREST_TAGS.has(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

function sanitizePurposes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!VALID_PURPOSES.has(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export interface CreateAppOptions {
  store?: AccountStore;
}

export async function createApp(
  options?: CreateAppOptions
): Promise<{ app: Express; store: AccountStore }> {
  const store = options?.store ?? createAccountStore();
  await store.init();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '700kb' }));

  const getAuthenticatedSession = async (
    req: Request
  ): Promise<{ user: StoredAccount; tokenHash: string } | null> => {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken || rawToken.length < 32) return null;

    const tokenHash = hashToken(rawToken);
    const session = await store.findSession(tokenHash);
    if (!session) return null;

    const user = await store.findUserById(session.userId);
    if (!user) {
      await store.deleteSession(tokenHash);
      return null;
    }
    return { user, tokenHash };
  };

  const issueSessionForUser = async (
    res: Response,
    userId: string
  ): Promise<string> => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    await store.createSession(userId, tokenHash, Date.now() + SESSION_TTL_MS);
    setSessionCookie(res, rawToken);
    return tokenHash;
  };

  // Capabilities endpoint (honest service status for email & DB)
  app.get('/api/auth/capabilities', (_req, res) => {
    res.json({
      emailServiceConfigured: isEmailServiceConfigured(),
      databaseProvider: store.provider,
    });
  });

  // Check current session
  app.get('/api/auth/me', async (req, res, next) => {
    try {
      const auth = await getAuthenticatedSession(req);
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
  app.post('/api/auth/register', verifyMutationCsrf, async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const rate = await store.checkAndRecordRateLimit(
        `register:${ip}`,
        10,
        15 * 60 * 1000,
        15 * 60 * 1000
      );
      if (!rate.allowed) {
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
        const delivery = await sendVerificationEmail(created.email, verifyUrl);
        verificationEmailSent = delivery.sent;
      }

      await issueSessionForUser(res, created.id);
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
  app.post('/api/auth/login', verifyMutationCsrf, async (req, res, next) => {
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
        res.status(429).json({
          error: `Tài khoản tạm thời bị giới hạn do nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(rate.retryAfterSec / 60)} phút.`,
        });
        return;
      }

      const user = await store.findUserByEmail(email);
      if (
        !user ||
        !(await verifyPassword(password, user.passwordSalt, user.passwordHash))
      ) {
        res.status(401).json({
          error:
            'Email hoặc mật khẩu tài khoản UNION HUST chưa chính xác. Vui lòng kiểm tra lại.',
        });
        return;
      }

      await store.clearRateLimit(rateKey);
      await issueSessionForUser(res, user.id);
      res.json({ user: toPublicAccount(user) });
    } catch (err) {
      next(err);
    }
  });

  // Logout (invalidates DB session + clears cookie)
  app.post('/api/auth/logout', verifyMutationCsrf, async (req, res, next) => {
    try {
      const auth = await getAuthenticatedSession(req);
      if (auth) {
        await store.deleteSession(auth.tokenHash);
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Change password
  app.post(
    '/api/auth/change-password',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await getAuthenticatedSession(req);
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
        await store.updateUserPassword(auth.user.id, salt, hash);
        await store.clearRateLimit(rateKey);
        // Revoke all other sessions on password change
        await store.deleteUserSessions(auth.user.id, auth.tokenHash);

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
  app.post(
    '/api/auth/forgot-password',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const ip = getClientIp(req);
        const rate = await store.checkAndRecordRateLimit(
          `forgot:${ip}`,
          5,
          15 * 60 * 1000,
          15 * 60 * 1000
        );
        if (!rate.allowed) {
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
          const rawResetToken = crypto.randomBytes(32).toString('hex');
          await store.createAuthToken(
            user.id,
            'password_reset',
            hashToken(rawResetToken),
            Date.now() + RESET_TOKEN_TTL_MS
          );
          const resetUrl = `${getBaseAppUrl(req)}/reset-password?token=${encodeURIComponent(rawResetToken)}`;
          await sendPasswordResetEmail(user.email, resetUrl);
        }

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
  app.post(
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

        const consumed = await store.consumeAuthToken(
          'password_reset',
          hashToken(token)
        );
        if (!consumed) {
          res.status(400).json({
            error:
              'Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng.',
          });
          return;
        }

        const { salt, hash } = await hashPassword(newPassword);
        await store.updateUserPassword(consumed.userId, salt, hash);
        await store.deleteUserSessions(consumed.userId);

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
  app.post(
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

        const consumed = await store.consumeAuthToken(
          'email_verification',
          hashToken(token)
        );
        if (!consumed) {
          res.status(400).json({
            error:
              'Liên kết xác minh email không hợp lệ, đã hết hạn hoặc đã được sử dụng.',
          });
          return;
        }

        const updated = await store.markEmailVerified(consumed.userId);
        res.json({
          ok: true,
          user: updated ? toPublicAccount(updated) : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Resend verification email (only if real email service is configured)
  app.post(
    '/api/auth/verify-email/resend',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await getAuthenticatedSession(req);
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
        const delivery = await sendVerificationEmail(auth.user.email, verifyUrl);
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

  // Protected: Account info with strict per-user ownership enforcement
  app.get('/api/account/:userId', async (req, res, next) => {
    try {
      const auth = await getAuthenticatedSession(req);
      if (!auth) {
        res.status(401).json({ error: 'Vui lòng đăng nhập để xem thông tin tài khoản.' });
        return;
      }
      const targetId = req.params.userId;
      if (targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền xem dữ liệu riêng tư của tài khoản khác.',
        });
        return;
      }
      res.json({ user: toPublicAccount(auth.user) });
    } catch (err) {
      next(err);
    }
  });

  // Protected: Update privacy settings (strict ownership check)
  const handlePrivacyUpdate = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const auth = await getAuthenticatedSession(req);
      if (!auth) {
        res
          .status(401)
          .json({ error: 'Vui lòng đăng nhập để cập nhật cài đặt quyền riêng tư.' });
        return;
      }
      const targetId = req.params.userId;
      if (targetId && targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền chỉnh sửa cài đặt của tài khoản khác.',
        });
        return;
      }

      const showInDiscover =
        typeof req.body?.showInDiscover === 'boolean'
          ? req.body.showInDiscover
          : auth.user.privacy.showInDiscover;
      const showEmailOnProfile =
        typeof req.body?.showEmailOnProfile === 'boolean'
          ? req.body.showEmailOnProfile
          : auth.user.privacy.showEmailOnProfile;
      const allowChallengeInvites =
        typeof req.body?.allowChallengeInvites === 'boolean'
          ? req.body.allowChallengeInvites
          : auth.user.privacy.allowChallengeInvites;

      const updated = await store.updateUserPrivacy(auth.user.id, {
        showInDiscover,
        showEmailOnProfile,
        allowChallengeInvites,
      });

      res.json({
        user: updated ? toPublicAccount(updated) : toPublicAccount(auth.user),
        message: 'Đã lưu cài đặt quyền riêng tư.',
      });
    } catch (err) {
      next(err);
    }
  };

  app.patch('/api/account/privacy', verifyMutationCsrf, handlePrivacyUpdate);
  app.patch(
    '/api/account/:userId/privacy',
    verifyMutationCsrf,
    handlePrivacyUpdate
  );

  // Protected: Complete onboarding profile (requires all mandatory fields + at least 3 interests)
  app.post(
    '/api/profile/complete',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Bạn cần đăng nhập trước khi hoàn thiện hồ sơ cá nhân.',
          });
          return;
        }

        const fullName =
          typeof req.body?.fullName === 'string'
            ? req.body.fullName.trim()
            : '';
        const cohort =
          typeof req.body?.cohort === 'string' ? req.body.cohort.trim() : '';
        const faculty =
          typeof req.body?.faculty === 'string' ? req.body.faculty.trim() : '';
        const courses = sanitizeCourses(req.body?.courses);
        const interests = sanitizeInterests(req.body?.interests);
        const purposes = sanitizePurposes(req.body?.purposes);
        const bio =
          typeof req.body?.bio === 'string' ? req.body.bio.trim() : '';
        const avatar = validateAvatar(req.body?.avatar);

        if (fullName.length < 2 || fullName.length > 80) {
          res.status(400).json({
            error: 'Họ và tên cần từ 2 đến 80 ký tự.',
            field: 'fullName',
          });
          return;
        }
        if (!avatar) {
          res.status(400).json({
            error: 'Vui lòng chọn hoặc tải lên ảnh đại diện hợp lệ (PNG, JPG, WebP).',
            field: 'avatar',
          });
          return;
        }
        if (!HUST_COHORTS.has(cohort)) {
          res.status(400).json({
            error: 'Vui lòng chọn khóa học hợp lệ tại HUST.',
            field: 'cohort',
          });
          return;
        }
        if (!HUST_SCHOOLS.has(faculty)) {
          res.status(400).json({
            error: 'Vui lòng chọn Trường / Khoa / Viện trực thuộc HUST.',
            field: 'faculty',
          });
          return;
        }
        if (courses.length === 0) {
          res.status(400).json({
            error: 'Vui lòng chọn hoặc thêm ít nhất 1 môn học / lớp học hiện tại.',
            field: 'courses',
          });
          return;
        }
        if (bio.length < 10 || bio.length > 280) {
          res.status(400).json({
            error: 'Giới thiệu bản thân cần từ 10 đến 280 ký tự.',
            field: 'bio',
          });
          return;
        }
        if (purposes.length === 0) {
          res.status(400).json({
            error: 'Vui lòng chọn ít nhất 1 mục đích kết bạn.',
            field: 'purposes',
          });
          return;
        }
        if (interests.length < 3) {
          res.status(400).json({
            error: 'Vui lòng chọn ít nhất 3 sở thích.',
            field: 'interests',
          });
          return;
        }

        const updated = await store.updateUserProfile(auth.user.id, {
          fullName,
          cohort,
          faculty,
          courses,
          interests,
          bio,
          purposes,
          avatar,
          markCompleted: true,
        });

        res.json({
          user: updated ? toPublicAccount(updated) : toPublicAccount(auth.user),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Protected: Update existing profile (strict ownership check)
  const handleProfilePatch = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const auth = await getAuthenticatedSession(req);
      if (!auth) {
        res.status(401).json({ error: 'Vui lòng đăng nhập để cập nhật hồ sơ.' });
        return;
      }

      const targetId = req.params.userId;
      if (targetId && targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền chỉnh sửa hồ sơ của tài khoản khác.',
        });
        return;
      }

      const user = auth.user;
      const fullName =
        typeof req.body?.fullName === 'string'
          ? req.body.fullName.trim()
          : user.profile.fullName;
      const cohort =
        typeof req.body?.cohort === 'string' &&
        HUST_COHORTS.has(req.body.cohort.trim())
          ? req.body.cohort.trim()
          : user.profile.cohort;
      const faculty =
        typeof req.body?.faculty === 'string' &&
        HUST_SCHOOLS.has(req.body.faculty.trim())
          ? req.body.faculty.trim()
          : user.profile.faculty;
      const courses =
        req.body?.courses !== undefined
          ? sanitizeCourses(req.body.courses)
          : user.profile.courses;
      const interests =
        req.body?.interests !== undefined
          ? sanitizeInterests(req.body.interests)
          : user.profile.interests;
      const bio =
        typeof req.body?.bio === 'string'
          ? req.body.bio.trim().slice(0, 280)
          : user.profile.bio;
      const purposes =
        req.body?.purposes !== undefined
          ? sanitizePurposes(req.body.purposes)
          : user.profile.purposes;
      const avatar =
        req.body?.avatar !== undefined
          ? validateAvatar(req.body.avatar)
          : user.profile.avatar || DEFAULT_AVATAR;

      if (fullName.length < 2 || fullName.length > 80) {
        res.status(400).json({ error: 'Họ và tên cần từ 2 đến 80 ký tự.' });
        return;
      }
      if (!avatar) {
        res.status(400).json({ error: 'Ảnh đại diện không hợp lệ.' });
        return;
      }
      if (interests.length < 3) {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất 3 sở thích.' });
        return;
      }
      if (bio.length < 10) {
        res
          .status(400)
          .json({ error: 'Giới thiệu bản thân cần tối thiểu 10 ký tự.' });
        return;
      }

      const updated = await store.updateUserProfile(user.id, {
        fullName,
        cohort,
        faculty,
        courses: courses.length > 0 ? courses : user.profile.courses,
        interests,
        bio,
        purposes: purposes.length > 0 ? purposes : user.profile.purposes,
        avatar,
      });

      res.json({
        user: updated ? toPublicAccount(updated) : toPublicAccount(user),
      });
    } catch (err) {
      next(err);
    }
  };

  app.patch('/api/profile', verifyMutationCsrf, handleProfilePatch);
  app.patch('/api/profile/:userId', verifyMutationCsrf, handleProfilePatch);

  // Preserved existing Discover 3-minute challenge invite route (untouched behavior)
  const VALID_DISCOVER_IDS = new Set(['quang-huy', 'duc-minh', 'thao-linh']);
  app.post(
    '/api/challenge/invite',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Vui lòng đăng nhập để gửi lời mời trò chuyện 3 phút.',
          });
          return;
        }

        const targetUserId =
          typeof req.body?.targetUserId === 'string'
            ? req.body.targetUserId.trim()
            : '';

        if (
          !targetUserId ||
          targetUserId === 'me' ||
          targetUserId === auth.user.id
        ) {
          res.status(400).json({
            error: 'Bạn không thể gửi lời mời trò chuyện tới chính hồ sơ của mình.',
          });
          return;
        }

        if (!VALID_DISCOVER_IDS.has(targetUserId)) {
          res.status(404).json({
            error: 'Hồ sơ này hiện không còn khả dụng.',
          });
          return;
        }

        const sentAt = Date.now();
        res.status(201).json({
          invite: {
            userId: targetUserId,
            status: 'pending',
            sentAt,
            expiresAt: sentAt + 24 * 60 * 60 * 1000,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Unified JSON error handler for API routes.
  // Chi tiết lỗi chỉ ghi vào log máy chủ (không có mật khẩu, chuỗi kết nối hay dữ liệu người dùng);
  // phản hồi API luôn là thông báo chung.
  app.use(
    (err: unknown, req: Request, res: Response, _next: NextFunction) => {
      const databaseDown =
        err instanceof DatabaseConfigError ||
        err instanceof DatabaseSchemaError ||
        err instanceof DatabaseUnavailableError ||
        isConnectivityError(err);
      console.error(
        `[api] ${req.method} ${req.path} thất bại: ${describeDatabaseError(err)}`
      );
      if (databaseDown) {
        res.status(503).json({
          error:
            'Hệ thống dữ liệu UNION HUST tạm thời không khả dụng. Vui lòng thử lại sau.',
        });
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(500).json({
          error: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
        });
        return;
      }
      res.status(500).send('Internal Server Error');
    }
  );

  return { app, store };
}
