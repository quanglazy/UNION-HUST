/**
 * Kho lưu trữ tài khoản UNION HUST – CHỈ PostgreSQL (B1-T3).
 *
 * - Không còn SQLite và không còn cơ chế fallback: thiếu DATABASE_URL ⇒ DatabaseConfigError.
 * - Ứng dụng KHÔNG tự tạo/sửa schema. Schema do migration quản lý (server/database/migrations,
 *   chạy bằng "bun run db:migrate"). Khi khởi tạo, init() kiểm tra trạng thái migration và schema
 *   MỘT LẦN; nếu chưa migrate / thiếu migration / schema lệch ⇒ DatabaseSchemaError.
 * - Kết nối ở xa bắt buộc TLS có xác thực chứng chỉ (server/database/connection.ts).
 * - Interface AccountStore và hành vi nghiệp vụ giữ nguyên như trước.
 * - B1-T6 (K6): AccountStore THÊM 3 thao tác nguyên tử (changePasswordAtomic, resetPasswordWithToken,
 *   verifyEmailWithToken); các phương thức cũ giữ nguyên. createSession dọn thêm token hết hạn và
 *   bộ đếm rate limit không còn tác dụng.
 */
import pg from 'pg';
import { caSourceFromEnv, resolvePostgresConnection, type PostgresConnectionConfig } from './database/connection.ts';
import {
  DatabaseConfigError,
  DatabaseUnavailableError,
  DuplicateEmailError,
  describeDatabaseError,
} from './database/errors.ts';
import { checkDatabaseReadiness } from './database/readiness.ts';

export {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  DuplicateEmailError,
} from './database/errors.ts';

const { Pool } = pg;

export interface AccountPrivacySettings {
  showInDiscover: boolean;
  showEmailOnProfile: boolean;
  allowChallengeInvites: boolean;
}

export interface AccountProfileRecord {
  fullName: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  bio: string;
  purposes: string[];
  avatar: string;
}

export interface StoredAccount {
  id: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  emailVerified: boolean;
  profileCompleted: boolean;
  profile: AccountProfileRecord;
  privacy: AccountPrivacySettings;
  createdAt: number;
  updatedAt: number;
}

export interface CreateAccountInput {
  id: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  defaultAvatar: string;
}

export interface UpdateProfileInput {
  fullName: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  bio: string;
  purposes: string[];
  avatar: string;
  markCompleted?: boolean;
}

export type AuthTokenPurpose = 'password_reset' | 'email_verification';

/** K6 (B1-T6): đổi mật khẩu trong MỘT transaction. */
export interface ChangePasswordInput {
  userId: string;
  /** Hash mật khẩu mà route đã dùng để xác minh "mật khẩu hiện tại". Nếu đã đổi ⇒ không cập nhật. */
  expectedPasswordHash: string;
  /** Phiên đang thực hiện yêu cầu: phải còn hiệu lực, và là phiên DUY NHẤT được giữ lại. */
  keepSessionTokenHash: string;
  passwordSalt: string;
  passwordHash: string;
  /** Bộ đếm sai mật khẩu được xóa khi đổi thành công (như trước). */
  clearRateLimitKey: string;
}

/**
 * 'changed'                   – đã đổi mật khẩu, xóa bộ đếm, hủy mọi phiên khác.
 * 'session_revoked'           – phiên hiện tại không còn (bị hủy đồng thời) ⇒ không thay đổi gì.
 * 'current_password_changed'  – mật khẩu đã bị đổi đồng thời sau khi xác minh ⇒ không thay đổi gì.
 */
export type ChangePasswordOutcome = 'changed' | 'session_revoked' | 'current_password_changed';


export interface AccountStore {
  readonly provider: 'postgresql' | 'sqlite';
  init(): Promise<void>;
  close(): Promise<void>;
  findUserByEmail(email: string): Promise<StoredAccount | null>;
  findUserById(id: string): Promise<StoredAccount | null>;
  createUser(input: CreateAccountInput): Promise<StoredAccount>;
  updateUserProfile(
    userId: string,
    input: UpdateProfileInput
  ): Promise<StoredAccount | null>;
  updateUserPrivacy(
    userId: string,
    privacy: AccountPrivacySettings
  ): Promise<StoredAccount | null>;
  updateUserPassword(
    userId: string,
    passwordSalt: string,
    passwordHash: string
  ): Promise<void>;
  markEmailVerified(userId: string): Promise<StoredAccount | null>;
  createSession(
    userId: string,
    tokenHash: string,
    expiresAt: number
  ): Promise<void>;
  findSession(
    tokenHash: string
  ): Promise<{ userId: string; expiresAt: number } | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: string, exceptTokenHash?: string): Promise<void>;
  createAuthToken(
    userId: string,
    purpose: AuthTokenPurpose,
    tokenHash: string,
    expiresAt: number
  ): Promise<void>;
  consumeAuthToken(
    purpose: AuthTokenPurpose,
    tokenHash: string
  ): Promise<{ userId: string } | null>;
  checkAndRecordRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number,
    blockMs: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }>;
  clearRateLimit(key: string): Promise<void>;

  // --- K6 (B1-T6): nghiệp vụ mật khẩu/token nguyên tử. Lỗi ở bất kỳ bước nào ⇒ rollback toàn bộ. ---

  /** Kiểm tra lại phiên + mật khẩu hiện tại, đổi mật khẩu, xóa bộ đếm, hủy các phiên khác. */
  changePasswordAtomic(input: ChangePasswordInput): Promise<ChangePasswordOutcome>;
  /**
   * Kiểm tra lại token đặt lại mật khẩu (chưa dùng, chưa hết hạn, đúng mục đích), đánh dấu đã dùng,
   * đổi mật khẩu, hủy MỌI phiên của tài khoản. Token không hợp lệ ⇒ null, không thay đổi gì.
   */
  resetPasswordWithToken(input: {
    tokenHash: string;
    passwordSalt: string;
    passwordHash: string;
  }): Promise<{ userId: string } | null>;
  /** Kiểm tra lại và dùng token xác minh email, đánh dấu email đã xác minh. Token không hợp lệ ⇒ null. */
  verifyEmailWithToken(tokenHash: string): Promise<{ user: StoredAccount | null } | null>;
}

interface RawUserRow {
  id: string;
  email: string;
  password_salt: string;
  password_hash: string;
  email_verified: number | boolean;
  profile_completed: number | boolean;
  full_name: string;
  cohort: string;
  faculty: string;
  courses_json: string;
  interests_json: string;
  bio: string;
  purposes_json: string;
  avatar: string;
  show_in_discover: number | boolean;
  show_email_on_profile: number | boolean;
  allow_challenge_invites: number | boolean;
  created_at: number | string;
  updated_at: number | string;
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string');
  } catch {
    return [];
  }
}

function rowToStoredAccount(row: RawUserRow): StoredAccount {
  return {
    id: row.id,
    email: row.email,
    passwordSalt: row.password_salt,
    passwordHash: row.password_hash,
    emailVerified: Boolean(row.email_verified),
    profileCompleted: Boolean(row.profile_completed),
    profile: {
      fullName: row.full_name || '',
      cohort: row.cohort || '',
      faculty: row.faculty || '',
      courses: parseJsonStringArray(row.courses_json),
      interests: parseJsonStringArray(row.interests_json),
      bio: row.bio || '',
      purposes: parseJsonStringArray(row.purposes_json),
      avatar: row.avatar || '',
    },
    privacy: {
      showInDiscover: Boolean(row.show_in_discover),
      showEmailOnProfile: Boolean(row.show_email_on_profile),
      allowChallengeInvites: Boolean(row.allow_challenge_invites),
    },
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

const USER_EMAIL_UNIQUE = 'users_email_key';

/**
 * Dòng auth_rate_limits không bị chặn, có cửa sổ bắt đầu quá thời gian này ⇒ được dọn (B1-T6).
 * PHẢI ≥ cửa sổ rate limit dài nhất đang dùng (hiện tại 15 phút).
 */
export const RATE_LIMIT_ROW_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Kiểm tra nhanh khả năng truy vấn database, dùng cho GET /api/health (B1-T5).
 * Tách riêng khỏi AccountStore để interface đó giữ nguyên.
 */
export interface DatabaseHealthProbe {
  ping(): Promise<void>;
}

export function supportsHealthProbe(
  store: AccountStore
): store is AccountStore & DatabaseHealthProbe {
  return typeof (store as Partial<DatabaseHealthProbe>).ping === 'function';
}

/** B2: lấy pool của store PostgreSQL (store giả trong kiểm thử không có ⇒ không có tính năng xã hội). */
export function getStorePool(store: AccountStore): pg.Pool | null {
  const candidate = store as Partial<{ getPool(): pg.Pool }>;
  return typeof candidate.getPool === "function" ? candidate.getPool() : null;
}

class PostgresAccountStore implements AccountStore, DatabaseHealthProbe {
  readonly provider = 'postgresql' as const;
  private readonly pool: pg.Pool;
  private readonly connection: PostgresConnectionConfig;
  private readyPromise: Promise<void> | null = null;

  constructor(connection: PostgresConnectionConfig) {
    this.connection = connection;
    this.pool = new Pool({
      connectionString: connection.connectionString,
      ssl: connection.ssl,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      application_name: 'union-hust-api',
    });
    // Lỗi trên kết nối đang rảnh (ví dụ PostgreSQL khởi động lại) không được làm sập tiến trình.
    this.pool.on('error', (err) => {
      console.error(`[db] Kết nối PostgreSQL rảnh gặp lỗi: ${describeDatabaseError(err)}`);
    });
  }

  /** B2: pool dùng chung cho SocialStore (cùng kết nối, không mở thêm pool). */
  getPool(): pg.Pool {
    return this.pool;
  }

  /** Mô tả an toàn (không mật khẩu) của database đang dùng, để ghi log khi khởi động. */
  get label(): string {
    return this.connection.label;
  }

  /**
   * Kết nối thử và kiểm tra migration/schema MỘT LẦN. Gọi lại sau khi thành công không truy vấn thêm.
   * Nếu thất bại, lần gọi sau sẽ thử lại (hữu ích khi PostgreSQL khởi động chậm).
   */
  init(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.initialize().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    return this.readyPromise;
  }

  private async initialize(): Promise<void> {
    let client: pg.PoolClient;
    try {
      client = await this.pool.connect();
    } catch (err) {
      throw new DatabaseUnavailableError(
        `Không thể kết nối PostgreSQL (${this.connection.label}): ${describeDatabaseError(err)}`,
        { cause: err }
      );
    }
    try {
      await checkDatabaseReadiness(client);
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  /** Một truy vấn rẻ nhất có thể; không kiểm tra lại migration/schema. */
  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  private async withTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<StoredAccount | null> {
    await this.init();
    const res = await this.pool.query<RawUserRow>(
      'SELECT * FROM users WHERE email = $1 LIMIT 1',
      [email]
    );
    return res.rows[0] ? rowToStoredAccount(res.rows[0]) : null;
  }

  async findUserById(id: string): Promise<StoredAccount | null> {
    await this.init();
    const res = await this.pool.query<RawUserRow>(
      'SELECT * FROM users WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] ? rowToStoredAccount(res.rows[0]) : null;
  }

  async createUser(input: CreateAccountInput): Promise<StoredAccount> {
    await this.init();
    const now = Date.now();
    try {
      const res = await this.pool.query<RawUserRow>(
        `INSERT INTO users (
          id, email, password_salt, password_hash,
          email_verified, profile_completed,
          full_name, cohort, faculty, courses_json, interests_json, bio, purposes_json, avatar,
          show_in_discover, show_email_on_profile, allow_challenge_invites,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, FALSE, FALSE, '', '', '', '[]', '[]', '', '[]', $5, TRUE, FALSE, TRUE, $6, $7)
        RETURNING *`,
        [
          input.id,
          input.email,
          input.passwordSalt,
          input.passwordHash,
          input.defaultAvatar,
          now,
          now,
        ]
      );
      return rowToStoredAccount(res.rows[0]);
    } catch (err) {
      // Hai yêu cầu đăng ký cùng email đồng thời: ràng buộc unique là chốt chặn cuối cùng.
      if (
        (err as { code?: string }).code === '23505' &&
        (err as { constraint?: string }).constraint === USER_EMAIL_UNIQUE
      ) {
        throw new DuplicateEmailError();
      }
      throw err;
    }
  }

  async updateUserProfile(
    userId: string,
    input: UpdateProfileInput
  ): Promise<StoredAccount | null> {
    await this.init();
    const now = Date.now();
    const setCompletedSql = input.markCompleted
      ? ', profile_completed = TRUE'
      : '';
    const res = await this.pool.query<RawUserRow>(
      `UPDATE users
       SET full_name = $1, cohort = $2, faculty = $3,
           courses_json = $4, interests_json = $5, bio = $6, purposes_json = $7, avatar = $8,
           updated_at = $9${setCompletedSql}
       WHERE id = $10
       RETURNING *`,
      [
        input.fullName,
        input.cohort,
        input.faculty,
        JSON.stringify(input.courses),
        JSON.stringify(input.interests),
        input.bio,
        JSON.stringify(input.purposes),
        input.avatar,
        now,
        userId,
      ]
    );
    return res.rows[0] ? rowToStoredAccount(res.rows[0]) : null;
  }

  async updateUserPrivacy(
    userId: string,
    privacy: AccountPrivacySettings
  ): Promise<StoredAccount | null> {
    await this.init();
    const res = await this.pool.query<RawUserRow>(
      `UPDATE users
       SET show_in_discover = $1, show_email_on_profile = $2, allow_challenge_invites = $3, updated_at = $4
       WHERE id = $5
       RETURNING *`,
      [
        privacy.showInDiscover,
        privacy.showEmailOnProfile,
        privacy.allowChallengeInvites,
        Date.now(),
        userId,
      ]
    );
    return res.rows[0] ? rowToStoredAccount(res.rows[0]) : null;
  }

  async updateUserPassword(
    userId: string,
    passwordSalt: string,
    passwordHash: string
  ): Promise<void> {
    await this.init();
    await this.pool.query(
      'UPDATE users SET password_salt = $1, password_hash = $2, updated_at = $3 WHERE id = $4',
      [passwordSalt, passwordHash, Date.now(), userId]
    );
  }

  async markEmailVerified(userId: string): Promise<StoredAccount | null> {
    await this.init();
    const res = await this.pool.query<RawUserRow>(
      'UPDATE users SET email_verified = TRUE, updated_at = $1 WHERE id = $2 RETURNING *',
      [Date.now(), userId]
    );
    return res.rows[0] ? rowToStoredAccount(res.rows[0]) : null;
  }

  /**
   * Dọn dữ liệu xác thực KHÔNG CÒN TÁC DỤNG (chạy khi tạo phiên – đăng nhập/đăng ký – như trước T6 đã làm với sessions):
   *   - sessions hết hạn (đã có từ trước);
   *   - auth_tokens hết hạn (B1-T6): consumeAuthToken đã yêu cầu expires_at >= now nên không thể dùng được nữa;
   *   - auth_rate_limits không bị chặn và có cửa sổ bắt đầu quá RATE_LIMIT_ROW_RETENTION_MS (B1-T6):
   *     với mọi cửa sổ ≤ 24 giờ (hiện tại đều 15 phút), dòng như vậy tương đương "chưa có dòng"
   *     (lần thử kế tiếp sẽ đặt lại attempts = 1), nên xóa không đổi hành vi rate limit.
   * Không xóa user, phiên/token còn hiệu lực, hay bộ đếm đang có tác dụng.
   */
  private async purgeExpiredAuthData(now: number): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE expires_at < $1', [now]);
    await this.pool.query('DELETE FROM auth_tokens WHERE expires_at < $1', [now]);
    await this.pool.query(
      'DELETE FROM auth_rate_limits WHERE blocked_until <= $1 AND window_start < $2',
      [now, now - RATE_LIMIT_ROW_RETENTION_MS]
    );
  }

  async createSession(
    userId: string,
    tokenHash: string,
    expiresAt: number
  ): Promise<void> {
    await this.init();
    const now = Date.now();
    await this.purgeExpiredAuthData(now);
    await this.pool.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)',
      [tokenHash, userId, expiresAt, now]
    );
  }

  async findSession(
    tokenHash: string
  ): Promise<{ userId: string; expiresAt: number } | null> {
    await this.init();
    const res = await this.pool.query<{ user_id: string; expires_at: string }>(
      'SELECT user_id, expires_at FROM sessions WHERE token_hash = $1 LIMIT 1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (Number(row.expires_at) < Date.now()) {
      await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [
        tokenHash,
      ]);
      return null;
    }
    return { userId: row.user_id, expiresAt: Number(row.expires_at) };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.init();
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [
      tokenHash,
    ]);
  }

  async deleteUserSessions(
    userId: string,
    exceptTokenHash?: string
  ): Promise<void> {
    await this.init();
    if (exceptTokenHash) {
      await this.pool.query(
        'DELETE FROM sessions WHERE user_id = $1 AND token_hash != $2',
        [userId, exceptTokenHash]
      );
    } else {
      await this.pool.query('DELETE FROM sessions WHERE user_id = $1', [
        userId,
      ]);
    }
  }

  async createAuthToken(
    userId: string,
    purpose: AuthTokenPurpose,
    tokenHash: string,
    expiresAt: number
  ): Promise<void> {
    await this.init();
    const now = Date.now();
    // Hủy token cũ chưa dùng rồi tạo token mới trong MỘT giao dịch, khóa dòng user để hai yêu cầu
    // đồng thời không cùng để lại hai token còn hiệu lực cho cùng một mục đích.
    await this.withTransaction(async (client) => {
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      await client.query(
        'DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
        [userId, purpose]
      );
      await client.query(
        'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at) VALUES ($1, $2, $3, $4, NULL, $5)',
        [tokenHash, userId, purpose, expiresAt, now]
      );
    });
  }

  async consumeAuthToken(
    purpose: AuthTokenPurpose,
    tokenHash: string
  ): Promise<{ userId: string } | null> {
    await this.init();
    const now = Date.now();
    // Một câu lệnh duy nhất: chỉ một yêu cầu đồng thời có thể dùng token.
    const res = await this.pool.query<{ user_id: string }>(
      `UPDATE auth_tokens
       SET used_at = $1
       WHERE token_hash = $2 AND purpose = $3 AND used_at IS NULL AND expires_at >= $1
       RETURNING user_id`,
      [now, tokenHash, purpose]
    );
    return res.rows[0] ? { userId: res.rows[0].user_id } : null;
  }

  /**
   * Ghi nhận một lần thử và quyết định cho phép/chặn – NGUYÊN TỬ (một câu lệnh UPSERT, khóa dòng).
   * Giữ nguyên quy tắc cũ:
   *   1. Đang bị chặn (blocked_until > now)  -> chặn, không đổi bộ đếm.
   *   2. Chưa có / hết cửa sổ                 -> attempts = 1, window_start = now, blocked_until = 0, cho phép.
   *   3. attempts + 1 > maxAttempts           -> attempts + 1, blocked_until = now + blockMs, chặn.
   *   4. Còn lại                              -> attempts + 1, cho phép.
   */
  async checkAndRecordRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number,
    blockMs: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    await this.init();
    const now = Date.now();
    const res = await this.pool.query<{ attempts: number; blocked_until: string }>(
      `INSERT INTO auth_rate_limits AS r (limit_key, attempts, window_start, blocked_until)
       VALUES ($1, 1, $2, 0)
       ON CONFLICT (limit_key) DO UPDATE SET
         attempts = CASE
           WHEN r.blocked_until > $2 THEN r.attempts
           WHEN $2 - r.window_start > $3 THEN 1
           ELSE r.attempts + 1
         END,
         window_start = CASE
           WHEN r.blocked_until > $2 THEN r.window_start
           WHEN $2 - r.window_start > $3 THEN $2
           ELSE r.window_start
         END,
         blocked_until = CASE
           WHEN r.blocked_until > $2 THEN r.blocked_until
           WHEN $2 - r.window_start > $3 THEN 0
           WHEN r.attempts + 1 > $4 THEN $2 + $5
           ELSE r.blocked_until
         END
       RETURNING attempts, blocked_until`,
      [key, now, windowMs, maxAttempts, blockMs]
    );
    const row = res.rows[0];
    const attempts = Number(row.attempts);
    const blockedUntil = Number(row.blocked_until);
    if (blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
      };
    }
    if (attempts > maxAttempts) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil(blockMs / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  async clearRateLimit(key: string): Promise<void> {
    await this.init();
    await this.pool.query('DELETE FROM auth_rate_limits WHERE limit_key = $1', [
      key,
    ]);
  }

  // -------------------------------------------------------------------------
  // K6 (B1-T6) – nghiệp vụ mật khẩu/token trong MỘT transaction.
  // Thứ tự khóa thống nhất: dòng users (FOR UPDATE) TRƯỚC, rồi tới auth_tokens/sessions – giống
  // createAuthToken – để các yêu cầu đồng thời được xếp hàng theo tài khoản và không gây deadlock.
  // -------------------------------------------------------------------------

  /**
   * Khóa tài khoản sở hữu token rồi dùng token (kiểm tra lại: đúng mục đích, chưa dùng, chưa hết hạn).
   * Trả về userId nếu dùng được, ngược lại null.
   */
  private async lockOwnerAndConsumeToken(
    client: pg.PoolClient,
    purpose: AuthTokenPurpose,
    tokenHash: string
  ): Promise<string | null> {
    const owner = await client.query<{ user_id: string }>(
      'SELECT user_id FROM auth_tokens WHERE token_hash = $1 AND purpose = $2',
      [tokenHash, purpose]
    );
    const userId = owner.rows[0]?.user_id;
    if (!userId) return null;
    await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const now = Date.now();
    const consumed = await client.query(
      `UPDATE auth_tokens
       SET used_at = $1
       WHERE token_hash = $2 AND purpose = $3 AND user_id = $4 AND used_at IS NULL AND expires_at >= $1
       RETURNING user_id`,
      [now, tokenHash, purpose, userId]
    );
    return consumed.rowCount === 1 ? userId : null;
  }

  async changePasswordAtomic(input: ChangePasswordInput): Promise<ChangePasswordOutcome> {
    await this.init();
    return this.withTransaction(async (client) => {
      const now = Date.now();
      const user = await client.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1 FOR UPDATE',
        [input.userId]
      );
      if (!user.rows[0]) return 'session_revoked';
      const session = await client.query(
        'SELECT 1 FROM sessions WHERE token_hash = $1 AND user_id = $2 AND expires_at >= $3',
        [input.keepSessionTokenHash, input.userId, now]
      );
      if (session.rowCount !== 1) return 'session_revoked';
      if (user.rows[0].password_hash !== input.expectedPasswordHash) {
        return 'current_password_changed';
      }
      await client.query(
        'UPDATE users SET password_salt = $1, password_hash = $2, updated_at = $3 WHERE id = $4',
        [input.passwordSalt, input.passwordHash, now, input.userId]
      );
      await client.query('DELETE FROM auth_rate_limits WHERE limit_key = $1', [
        input.clearRateLimitKey,
      ]);
      await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash != $2', [
        input.userId,
        input.keepSessionTokenHash,
      ]);
      return 'changed';
    });
  }

  async resetPasswordWithToken(input: {
    tokenHash: string;
    passwordSalt: string;
    passwordHash: string;
  }): Promise<{ userId: string } | null> {
    await this.init();
    return this.withTransaction(async (client) => {
      const userId = await this.lockOwnerAndConsumeToken(client, 'password_reset', input.tokenHash);
      if (!userId) return null;
      await client.query(
        'UPDATE users SET password_salt = $1, password_hash = $2, updated_at = $3 WHERE id = $4',
        [input.passwordSalt, input.passwordHash, Date.now(), userId]
      );
      await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
      return { userId };
    });
  }

  async verifyEmailWithToken(tokenHash: string): Promise<{ user: StoredAccount | null } | null> {
    await this.init();
    return this.withTransaction(async (client) => {
      const userId = await this.lockOwnerAndConsumeToken(client, 'email_verification', tokenHash);
      if (!userId) return null;
      const res = await client.query<RawUserRow>(
        'UPDATE users SET email_verified = TRUE, updated_at = $1 WHERE id = $2 RETURNING *',
        [Date.now(), userId]
      );
      return { user: res.rows[0] ? rowToStoredAccount(res.rows[0]) : null };
    });
  }
}

export function createAccountStore(options?: {
  databaseUrl?: string;
}): AccountStore & DatabaseHealthProbe & { readonly label: string } {
  const databaseUrl = (
    options?.databaseUrl ??
    process.env.DATABASE_URL ??
    ''
  ).trim();
  if (!databaseUrl) {
    throw new DatabaseConfigError(
      'Chưa cấu hình DATABASE_URL. UNION HUST chỉ dùng PostgreSQL (không còn SQLite). ' +
        'Cục bộ: chạy "bun run db:up" và "bun run db:migrate", rồi đặt DATABASE_URL trong .env (xem .env.example). ' +
        'Vercel: đặt DATABASE_URL trỏ tới PostgreSQL trên cloud.'
    );
  }
  return new PostgresAccountStore(resolvePostgresConnection(databaseUrl, caSourceFromEnv()));
}
