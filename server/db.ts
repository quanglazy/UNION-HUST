import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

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

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigError';
  }
}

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

class SqliteAccountStore implements AccountStore {
  readonly provider = 'sqlite' as const;
  private dbPath: string;
  // Loaded dynamically so bundlers on runtimes without node:sqlite (if using DATABASE_URL) stay clean
  private db: import('node:sqlite').DatabaseSync | null = null;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  private async ensureDb(): Promise<import('node:sqlite').DatabaseSync> {
    if (this.db) return this.db;
    let targetPath = this.dbPath;
    try {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.accessSync(dir, fs.constants.W_OK);
    } catch {
      const fallbackDir = path.join(os.tmpdir(), 'union-hust-data');
      if (!fs.existsSync(fallbackDir)) {
        fs.mkdirSync(fallbackDir, { recursive: true });
      }
      targetPath = path.join(fallbackDir, path.basename(this.dbPath));
      this.dbPath = targetPath;
    }
    const sqliteModule = await import('node:sqlite');
    const db = new sqliteModule.DatabaseSync(targetPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    this.db = db;
    return db;
  }

  async init(): Promise<void> {
    const db = await this.ensureDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        email_verified INTEGER NOT NULL DEFAULT 0,
        profile_completed INTEGER NOT NULL DEFAULT 0,
        full_name TEXT NOT NULL DEFAULT '',
        cohort TEXT NOT NULL DEFAULT '',
        faculty TEXT NOT NULL DEFAULT '',
        courses_json TEXT NOT NULL DEFAULT '[]',
        interests_json TEXT NOT NULL DEFAULT '[]',
        bio TEXT NOT NULL DEFAULT '',
        purposes_json TEXT NOT NULL DEFAULT '[]',
        avatar TEXT NOT NULL DEFAULT '',
        show_in_discover INTEGER NOT NULL DEFAULT 1,
        show_email_on_profile INTEGER NOT NULL DEFAULT 0,
        allow_challenge_invites INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS auth_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        purpose TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens(user_id, purpose);

      CREATE TABLE IF NOT EXISTS auth_rate_limits (
        limit_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL,
        window_start INTEGER NOT NULL,
        blocked_until INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async findUserByEmail(email: string): Promise<StoredAccount | null> {
    const db = await this.ensureDb();
    const row = db
      .prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
      .get(email) as RawUserRow | undefined;
    return row ? rowToStoredAccount(row) : null;
  }

  async findUserById(id: string): Promise<StoredAccount | null> {
    const db = await this.ensureDb();
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(id) as RawUserRow | undefined;
    return row ? rowToStoredAccount(row) : null;
  }

  async createUser(input: CreateAccountInput): Promise<StoredAccount> {
    const db = await this.ensureDb();
    const now = Date.now();
    db.prepare(
      `INSERT INTO users (
        id, email, password_salt, password_hash,
        email_verified, profile_completed,
        full_name, cohort, faculty, courses_json, interests_json, bio, purposes_json, avatar,
        show_in_discover, show_email_on_profile, allow_challenge_invites,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 0, 0, '', '', '', '[]', '[]', '', '[]', ?, 1, 0, 1, ?, ?)`
    ).run(
      input.id,
      input.email,
      input.passwordSalt,
      input.passwordHash,
      input.defaultAvatar,
      now,
      now
    );

    const created = await this.findUserById(input.id);
    if (!created) {
      throw new Error('Không thể đọc lại tài khoản vừa tạo.');
    }
    return created;
  }

  async updateUserProfile(
    userId: string,
    input: UpdateProfileInput
  ): Promise<StoredAccount | null> {
    const db = await this.ensureDb();
    const now = Date.now();
    const setCompletedSql = input.markCompleted
      ? ', profile_completed = 1'
      : '';
    db.prepare(
      `UPDATE users
       SET full_name = ?, cohort = ?, faculty = ?,
           courses_json = ?, interests_json = ?, bio = ?, purposes_json = ?, avatar = ?,
           updated_at = ?${setCompletedSql}
       WHERE id = ?`
    ).run(
      input.fullName,
      input.cohort,
      input.faculty,
      JSON.stringify(input.courses),
      JSON.stringify(input.interests),
      input.bio,
      JSON.stringify(input.purposes),
      input.avatar,
      now,
      userId
    );
    return this.findUserById(userId);
  }

  async updateUserPrivacy(
    userId: string,
    privacy: AccountPrivacySettings
  ): Promise<StoredAccount | null> {
    const db = await this.ensureDb();
    db.prepare(
      `UPDATE users
       SET show_in_discover = ?, show_email_on_profile = ?, allow_challenge_invites = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      privacy.showInDiscover ? 1 : 0,
      privacy.showEmailOnProfile ? 1 : 0,
      privacy.allowChallengeInvites ? 1 : 0,
      Date.now(),
      userId
    );
    return this.findUserById(userId);
  }

  async updateUserPassword(
    userId: string,
    passwordSalt: string,
    passwordHash: string
  ): Promise<void> {
    const db = await this.ensureDb();
    db.prepare(
      'UPDATE users SET password_salt = ?, password_hash = ?, updated_at = ? WHERE id = ?'
    ).run(passwordSalt, passwordHash, Date.now(), userId);
  }

  async markEmailVerified(userId: string): Promise<StoredAccount | null> {
    const db = await this.ensureDb();
    db.prepare(
      'UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?'
    ).run(Date.now(), userId);
    return this.findUserById(userId);
  }

  async createSession(
    userId: string,
    tokenHash: string,
    expiresAt: number
  ): Promise<void> {
    const db = await this.ensureDb();
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).run(tokenHash, userId, expiresAt, now);
  }

  async findSession(
    tokenHash: string
  ): Promise<{ userId: string; expiresAt: number } | null> {
    const db = await this.ensureDb();
    const row = db
      .prepare(
        'SELECT user_id, expires_at FROM sessions WHERE token_hash = ? LIMIT 1'
      )
      .get(tokenHash) as { user_id: string; expires_at: number } | undefined;
    if (!row) return null;
    if (Number(row.expires_at) < Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return { userId: row.user_id, expiresAt: Number(row.expires_at) };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  async deleteUserSessions(
    userId: string,
    exceptTokenHash?: string
  ): Promise<void> {
    const db = await this.ensureDb();
    if (exceptTokenHash) {
      db.prepare(
        'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'
      ).run(userId, exceptTokenHash);
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }
  }

  async createAuthToken(
    userId: string,
    purpose: AuthTokenPurpose,
    tokenHash: string,
    expiresAt: number
  ): Promise<void> {
    const db = await this.ensureDb();
    const now = Date.now();
    // Invalidate older unused tokens of the same purpose for this user
    db.prepare(
      'DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL'
    ).run(userId, purpose);
    db.prepare(
      'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
    ).run(tokenHash, userId, purpose, expiresAt, now);
  }

  async consumeAuthToken(
    purpose: AuthTokenPurpose,
    tokenHash: string
  ): Promise<{ userId: string } | null> {
    const db = await this.ensureDb();
    const now = Date.now();
    const row = db
      .prepare(
        'SELECT user_id, expires_at, used_at FROM auth_tokens WHERE token_hash = ? AND purpose = ? LIMIT 1'
      )
      .get(tokenHash, purpose) as
      | { user_id: string; expires_at: number; used_at: number | null }
      | undefined;

    if (!row || row.used_at !== null || Number(row.expires_at) < now) {
      return null;
    }

    const updated = db
      .prepare(
        'UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND purpose = ? AND used_at IS NULL'
      )
      .run(now, tokenHash, purpose);
    if (Number(updated.changes) === 0) {
      return null;
    }
    return { userId: row.user_id };
  }

  async checkAndRecordRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number,
    blockMs: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const db = await this.ensureDb();
    const now = Date.now();
    const row = db
      .prepare(
        'SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE limit_key = ? LIMIT 1'
      )
      .get(key) as
      | { attempts: number; window_start: number; blocked_until: number }
      | undefined;

    if (row && Number(row.blocked_until) > now) {
      return {
        allowed: false,
        retryAfterSec: Math.max(
          1,
          Math.ceil((Number(row.blocked_until) - now) / 1000)
        ),
      };
    }

    if (!row || now - Number(row.window_start) > windowMs) {
      db.prepare(
        `INSERT INTO auth_rate_limits (limit_key, attempts, window_start, blocked_until)
         VALUES (?, 1, ?, 0)
         ON CONFLICT(limit_key) DO UPDATE SET attempts = 1, window_start = excluded.window_start, blocked_until = 0`
      ).run(key, now);
      return { allowed: true, retryAfterSec: 0 };
    }

    const nextAttempts = Number(row.attempts) + 1;
    if (nextAttempts > maxAttempts) {
      const blockedUntil = now + blockMs;
      db.prepare(
        'UPDATE auth_rate_limits SET attempts = ?, blocked_until = ? WHERE limit_key = ?'
      ).run(nextAttempts, blockedUntil, key);
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil(blockMs / 1000)),
      };
    }

    db.prepare(
      'UPDATE auth_rate_limits SET attempts = ? WHERE limit_key = ?'
    ).run(nextAttempts, key);
    return { allowed: true, retryAfterSec: 0 };
  }

  async clearRateLimit(key: string): Promise<void> {
    const db = await this.ensureDb();
    db.prepare('DELETE FROM auth_rate_limits WHERE limit_key = ?').run(key);
  }
}

class PostgresAccountStore implements AccountStore {
  readonly provider = 'postgresql' as const;
  private pool: pg.Pool;
  private initialized = false;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      ssl:
        connectionString.includes('localhost') ||
        connectionString.includes('127.0.0.1')
          ? undefined
          : { rejectUnauthorized: false },
    });
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        email_verified BOOLEAN NOT NULL DEFAULT FALSE,
        profile_completed BOOLEAN NOT NULL DEFAULT FALSE,
        full_name TEXT NOT NULL DEFAULT '',
        cohort TEXT NOT NULL DEFAULT '',
        faculty TEXT NOT NULL DEFAULT '',
        courses_json TEXT NOT NULL DEFAULT '[]',
        interests_json TEXT NOT NULL DEFAULT '[]',
        bio TEXT NOT NULL DEFAULT '',
        purposes_json TEXT NOT NULL DEFAULT '[]',
        avatar TEXT NOT NULL DEFAULT '',
        show_in_discover BOOLEAN NOT NULL DEFAULT TRUE,
        show_email_on_profile BOOLEAN NOT NULL DEFAULT FALSE,
        allow_challenge_invites BOOLEAN NOT NULL DEFAULT TRUE,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS auth_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        used_at BIGINT,
        created_at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens(user_id, purpose);

      CREATE TABLE IF NOT EXISTS auth_rate_limits (
        limit_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL,
        window_start BIGINT NOT NULL,
        blocked_until BIGINT NOT NULL DEFAULT 0
      );
    `);
    this.initialized = true;
  }

  async close(): Promise<void> {
    await this.pool.end();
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

  async createSession(
    userId: string,
    tokenHash: string,
    expiresAt: number
  ): Promise<void> {
    await this.init();
    const now = Date.now();
    await this.pool.query('DELETE FROM sessions WHERE expires_at < $1', [now]);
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
    await this.pool.query(
      'DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
      [userId, purpose]
    );
    await this.pool.query(
      'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at) VALUES ($1, $2, $3, $4, NULL, $5)',
      [tokenHash, userId, purpose, expiresAt, now]
    );
  }

  async consumeAuthToken(
    purpose: AuthTokenPurpose,
    tokenHash: string
  ): Promise<{ userId: string } | null> {
    await this.init();
    const now = Date.now();
    const res = await this.pool.query<{ user_id: string }>(
      `UPDATE auth_tokens
       SET used_at = $1
       WHERE token_hash = $2 AND purpose = $3 AND used_at IS NULL AND expires_at >= $1
       RETURNING user_id`,
      [now, tokenHash, purpose]
    );
    return res.rows[0] ? { userId: res.rows[0].user_id } : null;
  }

  async checkAndRecordRateLimit(
    key: string,
    maxAttempts: number,
    windowMs: number,
    blockMs: number
  ): Promise<{ allowed: boolean; retryAfterSec: number }> {
    await this.init();
    const now = Date.now();
    const existing = await this.pool.query<{
      attempts: number;
      window_start: string;
      blocked_until: string;
    }>(
      'SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE limit_key = $1 LIMIT 1',
      [key]
    );
    const row = existing.rows[0];

    if (row && Number(row.blocked_until) > now) {
      return {
        allowed: false,
        retryAfterSec: Math.max(
          1,
          Math.ceil((Number(row.blocked_until) - now) / 1000)
        ),
      };
    }

    if (!row || now - Number(row.window_start) > windowMs) {
      await this.pool.query(
        `INSERT INTO auth_rate_limits (limit_key, attempts, window_start, blocked_until)
         VALUES ($1, 1, $2, 0)
         ON CONFLICT (limit_key) DO UPDATE SET attempts = 1, window_start = EXCLUDED.window_start, blocked_until = 0`,
        [key, now]
      );
      return { allowed: true, retryAfterSec: 0 };
    }

    const nextAttempts = Number(row.attempts) + 1;
    if (nextAttempts > maxAttempts) {
      const blockedUntil = now + blockMs;
      await this.pool.query(
        'UPDATE auth_rate_limits SET attempts = $1, blocked_until = $2 WHERE limit_key = $3',
        [nextAttempts, blockedUntil, key]
      );
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil(blockMs / 1000)),
      };
    }

    await this.pool.query(
      'UPDATE auth_rate_limits SET attempts = $1 WHERE limit_key = $2',
      [nextAttempts, key]
    );
    return { allowed: true, retryAfterSec: 0 };
  }

  async clearRateLimit(key: string): Promise<void> {
    await this.init();
    await this.pool.query('DELETE FROM auth_rate_limits WHERE limit_key = $1', [
      key,
    ]);
  }
}

export function createAccountStore(options?: {
  databaseUrl?: string;
  sqlitePath?: string;
}): AccountStore {
  const databaseUrl = (
    options?.databaseUrl ??
    process.env.DATABASE_URL ??
    ''
  ).trim();
  if (databaseUrl) {
    return new PostgresAccountStore(databaseUrl);
  }

  if (process.env.VERCEL === '1') {
    throw new DatabaseConfigError(
      'Chưa cấu hình biến môi trường DATABASE_URL (PostgreSQL) trên Vercel. Vui lòng thiết lập PostgreSQL (Neon/Supabase/Vercel Postgres) để lưu trữ tài khoản bền vững.'
    );
  }

  const sqlitePath =
    options?.sqlitePath ||
    process.env.SQLITE_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'union-hust.sqlite');
  return new SqliteAccountStore(sqlitePath);
}
