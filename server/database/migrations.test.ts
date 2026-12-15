/**
 * Kiểm thử migration PostgreSQL (B1-T2) – CHỈ chạy trên database kiểm thử dùng riêng.
 *
 *   bun run test:db      (cần "bun run db:up" trước)
 *
 * Bộ test XÓA TOÀN BỘ schema public của database kiểm thử nhiều lần. Trước mỗi lần xóa đều kiểm tra
 * trên kết nối thực tế (server/database/testing/testDatabase.ts): current_database() kết thúc "_test",
 * khác database dev, và socket kết nối tới địa chỉ loopback. Giữ khóa riêng để không chạy chồng
 * với bộ test xóa dữ liệu khác.
 *
 * Từ B1-T3 ứng dụng không còn tự tạo bảng; "schema cũ" được tạo bằng DDL cũ nguyên văn
 * (server/database/testing/legacySchema.ts) và dữ liệu cũ được ghi bằng đúng câu lệnh SQL cũ.
 * Database dev và production không bao giờ bị kết nối bởi bộ test này
 * (các test lớp bảo vệ dùng địa chỉ không tồn tại để chứng minh bị chặn trước khi kết nối).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type pg from 'pg';
import { loadServerEnv, parseServerEnv } from '../config/env.ts';
import { createAccountStore, type AccountStore } from '../db.ts';
import { isSameDatabase, resolveDatabaseTarget, type DatabaseTarget } from './targets.ts';
import { openDisposableTestDatabase, type DisposableTestDatabase } from './testing/testDatabase.ts';
import { LEGACY_AUTH_SCHEMA_SQL } from './testing/legacySchema.ts';
import {
  assertMigrationAllowed,
  connectToTarget,
  getMigrationStatus,
  listMigrationNames,
  MigrationGuardError,
  runMigrations,
  silentLogger,
} from './migrator.ts';
import { diffSchema, inspectSchema } from './schemaCheck.ts';
import { AUTH_BASELINE_SCHEMA, AUTH_TABLES } from './schema/authBaseline.ts';
import { EXPECTED_SCHEMA, TRACKED_TABLES } from './schema/expected.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');
const { env } = loadServerEnv();
const testTarget = resolveDatabaseTarget('test', env);
const devTarget = resolveDatabaseTarget('dev', env);
const MIGRATIONS = listMigrationNames();

let testDb: DisposableTestDatabase;
let client: pg.Client;

/** Xóa sạch schema public của database KIỂM THỬ (bảng, index, pgmigrations) sau khi kiểm tra an toàn. */
async function resetTestDatabase(): Promise<void> {
  await testDb.reset();
}

function migrateUp(db: pg.Client = client, count?: number) {
  return runMigrations(db, { direction: 'up', count, logger: silentLogger });
}

function migrateDown(count?: number) {
  return runMigrations(client, { direction: 'down', count, logger: silentLogger });
}

async function appliedMigrations(): Promise<string[]> {
  const res = await client.query<{ name: string }>('SELECT name FROM pgmigrations ORDER BY id');
  return res.rows.map((r) => r.name);
}

async function publicTables(): Promise<string[]> {
  const res = await client.query<{ t: string }>(
    `SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`
  );
  return res.rows.map((r) => r.t);
}

const PRIMARY_KEYS: Record<string, string> = {
  users: 'id',
  sessions: 'token_hash',
  auth_tokens: 'token_hash',
  auth_rate_limits: 'limit_key',
};

/** Ảnh chụp toàn bộ dữ liệu của các bảng auth đang tồn tại. */
async function snapshotData(): Promise<Record<string, unknown[]>> {
  const existing = new Set(await publicTables());
  const result: Record<string, unknown[]> = {};
  for (const tableName of AUTH_TABLES) {
    if (!existing.has(tableName)) continue;
    const res = await client.query(`SELECT * FROM ${tableName} ORDER BY ${PRIMARY_KEYS[tableName]}`);
    result[tableName] = res.rows;
  }
  return result;
}

/** Tạo bảng bằng ĐÚNG DDL của cơ chế tự tạo bảng cũ (PostgresAccountStore.init() trước B1-T3). */
async function createLegacySchema(): Promise<void> {
  await testDb.assertDisposable();
  await client.query(LEGACY_AUTH_SCHEMA_SQL);
}

function newStore(): AccountStore {
  const store = createAccountStore({ databaseUrl: testTarget.connectionString });
  assert.equal(store.provider, 'postgresql');
  return store;
}

const FUTURE = () => Date.now() + 60 * 60 * 1000;

/**
 * Dữ liệu mẫu trên schema CŨ (chưa migrate), ghi bằng đúng các câu lệnh SQL mà phiên bản cũ dùng.
 * Kết quả tương đương seedSampleData() bên dưới.
 */
async function seedLegacyData(): Promise<void> {
  const now = Date.now();
  const future = FUTURE();
  const insertUser = `INSERT INTO users (
        id, email, password_salt, password_hash,
        email_verified, profile_completed,
        full_name, cohort, faculty, courses_json, interests_json, bio, purposes_json, avatar,
        show_in_discover, show_email_on_profile, allow_challenge_invites,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, FALSE, FALSE, '', '', '', '[]', '[]', '', '[]', $5, TRUE, FALSE, TRUE, $6, $7)`;
  await client.query(insertUser, ['u-sample-1', 'mau.mot@sis.hust.edu.vn', 'salt-1', 'hash-1', '/src/assets/images/avatar-1.jpg', now, now]);
  await client.query(
    `UPDATE users
       SET full_name = $1, cohort = $2, faculty = $3,
           courses_json = $4, interests_json = $5, bio = $6, purposes_json = $7, avatar = $8,
           updated_at = $9, profile_completed = TRUE
       WHERE id = $10`,
    ['Nguyễn Văn Mẫu', 'K67', 'Trường Công nghệ Thông tin và Truyền thông', JSON.stringify(['IT3011', 'IT3080']),
      JSON.stringify(['AI', 'Bóng đá']), 'Xin chào – dữ liệu mẫu có dấu tiếng Việt.', JSON.stringify(['study_buddy']),
      '/src/assets/images/avatar-2.jpg', now, 'u-sample-1']
  );
  await client.query(
    `UPDATE users
       SET show_in_discover = $1, show_email_on_profile = $2, allow_challenge_invites = $3, updated_at = $4
       WHERE id = $5`,
    [false, true, false, now, 'u-sample-1']
  );
  await client.query('UPDATE users SET email_verified = TRUE, updated_at = $1 WHERE id = $2', [now, 'u-sample-1']);
  await client.query(insertUser, ['u-sample-2', 'mau.hai@sis.hust.edu.vn', 'salt-2', 'hash-2', '/src/assets/images/avatar-3.jpg', now, now]);
  const insertSession = 'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)';
  await client.query(insertSession, ['session-hash-1', 'u-sample-1', future, now]);
  await client.query(insertSession, ['session-hash-2', 'u-sample-2', future, now]);
  const insertToken =
    'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at) VALUES ($1, $2, $3, $4, NULL, $5)';
  await client.query(insertToken, ['token-hash-verify', 'u-sample-2', 'email_verification', future, now]);
  await client.query(insertToken, ['token-hash-reset', 'u-sample-1', 'password_reset', future, now]);
  await client.query(
    `INSERT INTO auth_rate_limits (limit_key, attempts, window_start, blocked_until) VALUES ($1, 1, $2, 0)`,
    ['login:203.0.113.7', now]
  );
}

/** Dữ liệu mẫu ghi qua chính các hàm nghiệp vụ hiện có. */
async function seedSampleData(store: AccountStore): Promise<void> {
  await store.createUser({
    id: 'u-sample-1',
    email: 'mau.mot@sis.hust.edu.vn',
    passwordSalt: 'salt-1',
    passwordHash: 'hash-1',
    defaultAvatar: '/src/assets/images/avatar-1.jpg',
  });
  await store.updateUserProfile('u-sample-1', {
    fullName: 'Nguyễn Văn Mẫu',
    cohort: 'K67',
    faculty: 'Trường Công nghệ Thông tin và Truyền thông',
    courses: ['IT3011', 'IT3080'],
    interests: ['AI', 'Bóng đá'],
    bio: 'Xin chào – dữ liệu mẫu có dấu tiếng Việt.',
    purposes: ['study_buddy'],
    avatar: '/src/assets/images/avatar-2.jpg',
    markCompleted: true,
  });
  await store.updateUserPrivacy('u-sample-1', {
    showInDiscover: false,
    showEmailOnProfile: true,
    allowChallengeInvites: false,
  });
  await store.markEmailVerified('u-sample-1');
  await store.createUser({
    id: 'u-sample-2',
    email: 'mau.hai@sis.hust.edu.vn',
    passwordSalt: 'salt-2',
    passwordHash: 'hash-2',
    defaultAvatar: '/src/assets/images/avatar-3.jpg',
  });
  await store.createSession('u-sample-1', 'session-hash-1', FUTURE());
  await store.createSession('u-sample-2', 'session-hash-2', FUTURE());
  await store.createAuthToken('u-sample-2', 'email_verification', 'token-hash-verify', FUTURE());
  await store.createAuthToken('u-sample-1', 'password_reset', 'token-hash-reset', FUTURE());
  await store.checkAndRecordRateLimit('login:203.0.113.7', 5, 60_000, 60_000);
}

async function expectPgError(promise: Promise<unknown>, code: string, constraint?: string) {
  await assert.rejects(promise, (err: any) => {
    assert.equal(err.code, code, `mã lỗi mong đợi ${code}, nhận ${err.code}: ${err.message}`);
    if (constraint) assert.equal(err.constraint, constraint);
    return true;
  });
}

describe('PostgreSQL migration (database kiểm thử dùng riêng)', () => {
  before(async () => {
    assert.ok(testTarget.databaseName.endsWith('_test'));
    assert.ok(!isSameDatabase(testTarget, devTarget), 'database test phải khác database dev');
    assert.ok(testTarget.isLocal, 'bộ test chỉ chạy với database kiểm thử cục bộ');
    testDb = await openDisposableTestDatabase();
    client = testDb.client;
  });

  after(async () => {
    if (testDb) {
      await resetTestDatabase();
      await testDb.release();
    }
  });

  test('database test tách biệt database dev', async () => {
    const res = await client.query<{ db: string }>('SELECT current_database() AS db');
    assert.equal(res.rows[0].db, testTarget.databaseName);
    assert.notEqual(testTarget.databaseName, devTarget.databaseName);
    assert.match(testTarget.databaseName, /_test$/);
    // Cấu hình nguy hiểm bị chặn ngay ở tầng đọc biến môi trường.
    assert.throws(() =>
      parseServerEnv({
        DATABASE_URL: 'postgresql://u:p@localhost:5432/union_hust_test',
        TEST_DATABASE_URL: 'postgresql://u:p@localhost:5432/union_hust_test',
      })
    );
    assert.throws(() =>
      parseServerEnv({ TEST_DATABASE_URL: 'postgresql://u:p@localhost:5432/union_hust_dev' })
    );
  });

  test('database trống: up tạo đủ 4 bảng auth + 5 bảng xã hội + 8 bảng tương tác + 6 bảng Bảng tin/ảnh, ghi nhận đủ migration, schema khớp', async () => {
    await resetTestDatabase();
    const ran = await migrateUp();
    assert.deepEqual(ran, MIGRATIONS);
    assert.deepEqual(await appliedMigrations(), MIGRATIONS);
    assert.deepEqual(await publicTables(), [
      'auth_rate_limits',
      'auth_tokens',
      'challenge_cooldowns',
      'challenge_invites',
      'challenge_rooms',
      'conversation_icebreakers',
      'conversation_prefs',
      'deleted_photo_keys',
      'direct_messages',
      'feed_comments',
      'feed_interests',
      'feed_posts',
      'friend_requests',
      'friendships',
      'hidden_suggestions',
      'icebreaker_cards',
      'notifications',
      'pgmigrations',
      'safety_reports',
      'sessions',
      'user_blocks',
      'user_media_prefs',
      'user_photos',
      'user_presence',
      'users',
    ]);
    const status = await getMigrationStatus(client);
    assert.deepEqual(status.pending, []);
    assert.deepEqual(status.schemaDifferences, []);
    assert.deepEqual(diffSchema(EXPECTED_SCHEMA, await inspectSchema(client, TRACKED_TABLES)), []);
  });

  test('schema do baseline tạo GIỐNG HỆT schema do cơ chế tự tạo bảng cũ tạo', async () => {
    await resetTestDatabase();
    await migrateUp(client, 1);
    const fromMigration = await inspectSchema(client, AUTH_TABLES);

    await resetTestDatabase();
    await createLegacySchema();
    const fromLegacy = await inspectSchema(client, AUTH_TABLES);

    assert.deepEqual(fromMigration, fromLegacy);
    assert.deepEqual(diffSchema(AUTH_BASELINE_SCHEMA, fromLegacy), []);
  });

  test('chạy up nhiều lần: không tạo trùng bảng, migration hay dữ liệu', async () => {
    await resetTestDatabase();
    await migrateUp();
    const store = newStore();
    await seedSampleData(store);
    await store.close();
    const before = await snapshotData();

    for (let i = 0; i < 3; i += 1) {
      assert.deepEqual(await migrateUp(), [], `lần chạy lại thứ ${i + 1} phải không làm gì`);
    }
    assert.deepEqual(await appliedMigrations(), MIGRATIONS);
    const dup = await client.query(
      'SELECT name, count(*) FROM pgmigrations GROUP BY name HAVING count(*) > 1'
    );
    assert.equal(dup.rowCount, 0);
    assert.equal((await publicTables()).length, 25);
    assert.deepEqual(await snapshotData(), before);
    assert.equal(before.users.length, 2);
  });

  test('ràng buộc: khóa chính, unique, khóa ngoại + CASCADE, NOT NULL, mặc định, index', async () => {
    await resetTestDatabase();
    await migrateUp();
    const now = Date.now();
    const insertUser = (id: string, email: string) =>
      client.query(
        `INSERT INTO users (id, email, password_salt, password_hash, created_at, updated_at)
         VALUES ($1, $2, 's', 'h', $3, $3)`,
        [id, email, now]
      );

    // Giá trị mặc định
    await insertUser('u-1', 'mot@sis.hust.edu.vn');
    const u = (await client.query('SELECT * FROM users WHERE id = $1', ['u-1'])).rows[0];
    assert.equal(u.email_verified, false);
    assert.equal(u.profile_completed, false);
    assert.equal(u.full_name, '');
    assert.equal(u.courses_json, '[]');
    assert.equal(u.interests_json, '[]');
    assert.equal(u.purposes_json, '[]');
    assert.equal(u.avatar, '');
    assert.equal(u.show_in_discover, true);
    assert.equal(u.show_email_on_profile, false);
    assert.equal(u.allow_challenge_invites, true);
    await client.query(
      'INSERT INTO auth_rate_limits (limit_key, attempts, window_start) VALUES ($1, 1, $2)',
      ['k', now]
    );
    const rl = (await client.query('SELECT blocked_until FROM auth_rate_limits')).rows[0];
    assert.equal(Number(rl.blocked_until), 0);

    // BIGINT giữ được mốc thời gian mili-giây
    assert.equal(Number(u.created_at), now);

    // Khóa chính & unique
    await expectPgError(insertUser('u-1', 'khac@sis.hust.edu.vn'), '23505', 'users_pkey');
    await expectPgError(insertUser('u-2', 'mot@sis.hust.edu.vn'), '23505', 'users_email_key');
    await client.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $3)',
      ['s-1', 'u-1', now]
    );
    await expectPgError(
      client.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $3)',
        ['s-1', 'u-1', now]
      ),
      '23505',
      'sessions_pkey'
    );

    // NOT NULL
    await expectPgError(
      client.query(
        `INSERT INTO users (id, email, password_salt, created_at, updated_at) VALUES ('u-3', 'ba@sis.hust.edu.vn', 's', 1, 1)`
      ),
      '23502'
    );

    // Khóa ngoại
    await expectPgError(
      client.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $3)',
        ['s-x', 'khong-ton-tai', now]
      ),
      '23503',
      'sessions_user_id_fkey'
    );
    await expectPgError(
      client.query(
        `INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, created_at)
         VALUES ('t-x', 'khong-ton-tai', 'password_reset', $1, $1)`,
        [now]
      ),
      '23503',
      'auth_tokens_user_id_fkey'
    );

    // ON DELETE CASCADE
    await client.query(
      `INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, created_at)
       VALUES ('t-1', 'u-1', 'email_verification', $1, $1)`,
      [now]
    );
    await client.query('DELETE FROM users WHERE id = $1', ['u-1']);
    assert.equal((await client.query('SELECT 1 FROM sessions')).rowCount, 0);
    assert.equal((await client.query('SELECT 1 FROM auth_tokens')).rowCount, 0);

    // Index tồn tại và được dùng cho truy vấn dọn phiên hết hạn
    const idx = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = ANY($1::text[]) ORDER BY 1`,
      [AUTH_TABLES]
    );
    assert.deepEqual(
      idx.rows.map((r) => r.indexname),
      [
        'auth_rate_limits_pkey',
        'auth_tokens_pkey',
        'idx_auth_tokens_user_purpose',
        'idx_sessions_expires_at',
        'idx_sessions_user_id',
        'sessions_pkey',
        'users_email_key',
        'users_pkey',
      ]
    );
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL enable_seqscan = off');
      const plan = await client.query('EXPLAIN DELETE FROM sessions WHERE expires_at < 1');
      const text = plan.rows.map((r) => r['QUERY PLAN']).join('\n');
      assert.match(text, /idx_sessions_expires_at/);
    } finally {
      await client.query('ROLLBACK');
    }
  });

  test('rollback từng bước và migrate lại', async () => {
    await resetTestDatabase();
    await migrateUp();
    const store = newStore();
    await seedSampleData(store);
    await store.close();
    const before = await snapshotData();

    // B4: lùi migration dấu vết ảnh đã xóa: chỉ mất 1 bảng.
    assert.deepEqual(await migrateDown(), [MIGRATIONS[5]]);
    assert.equal((await publicTables()).length, 24);
    assert.deepEqual(await snapshotData(), before);

    // B3.2: lùi migration Bảng tin / ảnh: chỉ mất 6 bảng mới, dữ liệu còn nguyên.
    assert.deepEqual(await migrateDown(), [MIGRATIONS[4]]);
    assert.deepEqual(await appliedMigrations(), [MIGRATIONS[0], MIGRATIONS[1], MIGRATIONS[2], MIGRATIONS[3]]);
    assert.equal((await publicTables()).length, 18);
    assert.deepEqual(await snapshotData(), before);

    // B3.1: lùi migration tương tác: chỉ mất 8 bảng tương tác, bảng auth + xã hội và dữ liệu còn nguyên.
    assert.deepEqual(await migrateDown(), [MIGRATIONS[3]]);
    assert.deepEqual(await appliedMigrations(), [MIGRATIONS[0], MIGRATIONS[1], MIGRATIONS[2]]);
    assert.equal((await publicTables()).length, 10);
    assert.deepEqual(await snapshotData(), before);

    // B2: lùi migration xã hội: chỉ mất 5 bảng xã hội, bảng auth và dữ liệu còn nguyên.
    assert.deepEqual(await migrateDown(), [MIGRATIONS[2]]);
    assert.deepEqual(await appliedMigrations(), [MIGRATIONS[0], MIGRATIONS[1]]);
    assert.deepEqual(await publicTables(), [
      'auth_rate_limits',
      'auth_tokens',
      'pgmigrations',
      'sessions',
      'users',
    ]);
    assert.deepEqual(await snapshotData(), before);

    // Lùi migration index: chỉ mất index, dữ liệu còn nguyên.
    assert.deepEqual(await migrateDown(), [MIGRATIONS[1]]);
    assert.deepEqual(await appliedMigrations(), [MIGRATIONS[0]]);
    const idx = await client.query(
      `SELECT 1 FROM pg_indexes WHERE indexname = 'idx_sessions_expires_at'`
    );
    assert.equal(idx.rowCount, 0);
    assert.deepEqual(await snapshotData(), before);
    assert.deepEqual(
      diffSchema(AUTH_BASELINE_SCHEMA, await inspectSchema(client, AUTH_TABLES)),
      []
    );

    // Lùi baseline: xóa 4 bảng (chỉ được phép trên database kiểm thử).
    assert.deepEqual(await migrateDown(), [MIGRATIONS[0]]);
    assert.deepEqual(await appliedMigrations(), []);
    assert.deepEqual(await publicTables(), ['pgmigrations']);

    // Migrate lại từ đầu.
    assert.deepEqual(await migrateUp(), MIGRATIONS);
    assert.deepEqual((await getMigrationStatus(client)).schemaDifferences, []);

    // Lùi toàn bộ trong một lệnh rồi migrate lại.
    assert.deepEqual(await migrateDown(Number.POSITIVE_INFINITY), [...MIGRATIONS].reverse());
    assert.deepEqual(await publicTables(), ['pgmigrations']);
    assert.deepEqual(await migrateUp(), MIGRATIONS);
    assert.deepEqual((await getMigrationStatus(client)).schemaDifferences, []);
  });

  test('tiếp nhận schema cũ tương thích: không đổi cấu trúc, bảo toàn dữ liệu', async () => {
    await resetTestDatabase();
    await createLegacySchema();
    await seedLegacyData();
    const before = await snapshotData();
    const statusBefore = await getMigrationStatus(client);
    assert.equal(statusBefore.migrationsTableExists, false, 'status phải chỉ đọc');
    assert.deepEqual(statusBefore.existingTables, [...AUTH_TABLES].sort());

    assert.deepEqual(await migrateUp(), MIGRATIONS);
    assert.deepEqual(await snapshotData(), before);
    assert.deepEqual((await getMigrationStatus(client)).schemaDifferences, []);

    // Mã nghiệp vụ hiện có vẫn đọc/ghi bình thường trên schema đã tiếp nhận.
    const store = newStore();
    const account = await store.findUserByEmail('mau.mot@sis.hust.edu.vn');
    assert.ok(account);
    assert.equal(account.profile.fullName, 'Nguyễn Văn Mẫu');
    assert.deepEqual(account.profile.courses, ['IT3011', 'IT3080']);
    assert.equal(account.emailVerified, true);
    assert.equal(account.profileCompleted, true);
    assert.deepEqual(account.privacy, {
      showInDiscover: false,
      showEmailOnProfile: true,
      allowChallengeInvites: false,
    });
    assert.equal((await store.findSession('session-hash-1'))?.userId, 'u-sample-1');
    assert.deepEqual(await store.consumeAuthToken('email_verification', 'token-hash-verify'), {
      userId: 'u-sample-2',
    });
    assert.equal(await store.consumeAuthToken('email_verification', 'token-hash-verify'), null);

    // DDL cũ (phiên bản trước T3 nếu còn chạy ở đâu đó) chạy lại trên schema đã migrate: không đổi gì.
    await createLegacySchema();
    await store.close();
    assert.deepEqual((await getMigrationStatus(client)).schemaDifferences, []);
  });

  const INCOMPATIBLE_CASES: { name: string; sql: string; expect: RegExp }[] = [
    {
      name: 'thiếu cột',
      sql: 'ALTER TABLE users DROP COLUMN avatar',
      expect: /Bảng "users": thiếu cột "avatar"/,
    },
    {
      name: 'boolean bị lưu dạng integer (kiểu SQLite)',
      sql: `ALTER TABLE users ALTER COLUMN email_verified DROP DEFAULT,
              ALTER COLUMN email_verified TYPE integer USING (CASE WHEN email_verified THEN 1 ELSE 0 END),
              ALTER COLUMN email_verified SET DEFAULT 0`,
      expect: /cột "email_verified": kiểu dữ liệu là integer, cần boolean/,
    },
    {
      name: 'bigint bị thu hẹp thành integer',
      sql: 'ALTER TABLE auth_tokens ALTER COLUMN used_at TYPE integer',
      expect: /cột "used_at": kiểu dữ liệu là integer, cần bigint/,
    },
    {
      name: 'cột bắt buộc lại cho phép NULL',
      sql: 'ALTER TABLE users ALTER COLUMN full_name DROP NOT NULL',
      expect: /cột "full_name": đang cho phép NULL, cần NOT NULL/,
    },
    {
      name: 'sai giá trị mặc định',
      sql: 'ALTER TABLE users ALTER COLUMN show_in_discover SET DEFAULT false',
      expect: /cột "show_in_discover": giá trị mặc định là false, cần true/,
    },
    {
      name: 'thiếu khóa ngoại',
      sql: 'ALTER TABLE sessions DROP CONSTRAINT sessions_user_id_fkey',
      expect: /thiếu ràng buộc khóa ngoại "sessions_user_id_fkey"/,
    },
    {
      name: 'khóa ngoại không có ON DELETE CASCADE',
      sql: `ALTER TABLE auth_tokens DROP CONSTRAINT auth_tokens_user_id_fkey;
            ALTER TABLE auth_tokens ADD CONSTRAINT auth_tokens_user_id_fkey
              FOREIGN KEY (user_id) REFERENCES users(id)`,
      expect: /ràng buộc "auth_tokens_user_id_fkey" là "FOREIGN KEY \(user_id\) REFERENCES users\(id\)", cần ".*ON DELETE CASCADE"/,
    },
    {
      name: 'thiếu unique email',
      sql: 'ALTER TABLE users DROP CONSTRAINT users_email_key',
      expect: /thiếu ràng buộc unique "users_email_key"/,
    },
    {
      name: 'thiếu index',
      sql: 'DROP INDEX idx_sessions_user_id',
      expect: /thiếu index "idx_sessions_user_id"/,
    },
    {
      name: 'có cột thừa',
      sql: 'ALTER TABLE users ADD COLUMN nickname text',
      expect: /có cột thừa "nickname"/,
    },
    {
      name: 'có ràng buộc CHECK thừa',
      sql: `ALTER TABLE users ADD CONSTRAINT users_email_not_blank CHECK (email <> '')`,
      expect: /ràng buộc check thừa "users_email_not_blank"/,
    },
    {
      name: 'có index thừa',
      sql: 'CREATE INDEX idx_sessions_expires_at ON sessions (expires_at)',
      expect: /có index thừa "idx_sessions_expires_at"/,
    },
    {
      name: 'chỉ có một phần bảng',
      sql: 'DROP TABLE auth_rate_limits',
      expect: /Thiếu bảng "auth_rate_limits"/,
    },
  ];

  test('phát hiện và TỪ CHỐI schema cũ không tương thích (không thay đổi gì)', async (t) => {
    for (const c of INCOMPATIBLE_CASES) {
      await t.test(c.name, async () => {
        await resetTestDatabase();
        await createLegacySchema();
        await seedLegacyData();
        await client.query(c.sql);
        const dataBefore = await snapshotData();
        const schemaBefore = await inspectSchema(client, AUTH_TABLES);

        await assert.rejects(migrateUp(), (err: Error) => {
          assert.equal(err.name, 'SchemaMismatchError');
          assert.match(err.message, /KHÔNG tương thích với baseline/);
          assert.match(err.message, c.expect);
          return true;
        });

        assert.deepEqual(await appliedMigrations(), [], 'không được ghi nhận migration');
        assert.deepEqual(await inspectSchema(client, AUTH_TABLES), schemaBefore, 'schema giữ nguyên');
        assert.deepEqual(await snapshotData(), dataBefore, 'dữ liệu giữ nguyên');
      });
    }
  });

  test('status phát hiện schema bị sửa tay sau khi migrate (drift)', async () => {
    await resetTestDatabase();
    await migrateUp();
    await client.query('DROP INDEX idx_sessions_expires_at');
    const status = await getMigrationStatus(client);
    assert.deepEqual(status.pending, []);
    assert.ok(status.schemaDifferences?.some((d) => /thiếu index "idx_sessions_expires_at"/.test(d)));
  });

  test('hai tiến trình migrate đồng thời: chỉ một bên chạy, không trùng lặp', async () => {
    await resetTestDatabase();
    const other = await connectToTarget(testTarget);
    try {
      const results = await Promise.allSettled([migrateUp(client), migrateUp(other)]);
      const ranLists = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      for (const r of results) {
        if (r.status === 'rejected') {
          assert.match(String(r.reason?.message), /Another migration is already running/);
        }
      }
      assert.equal(ranLists.flat().length, MIGRATIONS.length, 'mỗi migration chạy đúng một lần');
      assert.deepEqual(await appliedMigrations(), MIGRATIONS);
      assert.deepEqual((await getMigrationStatus(client)).schemaDifferences, []);
    } finally {
      await other.end();
    }
  });
});

describe('Lớp bảo vệ migration (không kết nối database)', () => {
  const localDev = 'postgresql://union:x@localhost:5432/union_hust_dev';
  const envOf = (raw: NodeJS.ProcessEnv) => parseServerEnv(raw).env;
  const target = (name: 'dev' | 'test', raw: NodeJS.ProcessEnv) =>
    resolveDatabaseTarget(name, envOf(raw), raw);
  const guard = (raw: NodeJS.ProcessEnv, t: DatabaseTarget, command: 'up' | 'down' | 'status', options = {}) =>
    () => assertMigrationAllowed({ env: envOf(raw), raw, target: t, command, options });

  test('production luôn bị từ chối (APP_ENV, NODE_ENV, VERCEL_ENV, VERCEL)', () => {
    const cases: NodeJS.ProcessEnv[] = [
      { APP_ENV: 'production', DATABASE_URL: localDev },
      { NODE_ENV: 'production', DATABASE_URL: localDev },
      { VERCEL_ENV: 'production', DATABASE_URL: localDev },
      { VERCEL: '1', VERCEL_ENV: 'preview', DATABASE_URL: localDev },
    ];
    for (const raw of cases) {
      for (const command of ['up', 'down', 'status'] as const) {
        assert.throws(guard(raw, target('dev', raw), command, { allowDestructive: true }), MigrationGuardError);
      }
    }
  });

  test('máy chủ ở xa cần --allow-remote VÀ --confirm-database đúng tên', () => {
    const raw = { DATABASE_URL: 'postgresql://u:p@db.example.invalid:5432/union_staging' };
    const t = target('dev', raw);
    assert.equal(t.isLocal, false);
    assert.throws(guard(raw, t, 'up'), /máy chủ ở xa/);
    assert.throws(guard(raw, t, 'up', { allowRemote: true }), /--confirm-database=union_staging/);
    assert.throws(guard(raw, t, 'up', { allowRemote: true, confirmDatabase: 'sai_ten' }), MigrationGuardError);
    assert.doesNotThrow(guard(raw, t, 'up', { allowRemote: true, confirmDatabase: 'union_staging' }));
  });

  test('down trên database không phải "_test" bị từ chối nếu không có --allow-destructive', () => {
    const raw = { DATABASE_URL: localDev };
    assert.throws(guard(raw, target('dev', raw), 'down'), /chỉ chạy trên database kiểm thử/i);
    assert.doesNotThrow(guard(raw, target('dev', raw), 'down', { allowDestructive: true }));
    assert.doesNotThrow(guard(raw, target('test', raw), 'down'));
    assert.doesNotThrow(guard(raw, target('dev', raw), 'up'));
  });

  test('target test phải là "_test" và khác database dev', () => {
    const raw = { DATABASE_URL: 'postgresql://union:x@127.0.0.1:5432/union_hust_test' };
    // DATABASE_URL trỏ vào union_hust_test -> target test mặc định trùng database dev.
    assert.throws(guard(raw, target('test', raw), 'up'), /trùng với database dev/);
    const fake = { ...target('test', { DATABASE_URL: localDev }), databaseName: 'union_hust_dev' };
    assert.throws(guard({ DATABASE_URL: localDev }, fake, 'up'), /kết thúc bằng "_test"/);
  });

  test('CLI dừng TRƯỚC khi kết nối khi bị chặn', () => {
    const unreachable = 'postgresql://union:x@127.0.0.1:1/union_hust_dev';
    const run = (args: string[], extraEnv: NodeJS.ProcessEnv) => {
      const childEnv: NodeJS.ProcessEnv = { ...process.env };
      // Đặt rỗng (thay vì xóa) để giá trị trong file .env cục bộ không được nạp vào tiến trình con:
      // dotenv không ghi đè biến đã tồn tại, và giá trị rỗng được coi là "chưa đặt".
      for (const key of ['APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'DATABASE_URL', 'TEST_DATABASE_URL']) {
        childEnv[key] = '';
      }
      return spawnSync(process.execPath, ['scripts/db-migrate.ts', ...args], {
        cwd: PROJECT_ROOT,
        env: { ...childEnv, ...extraEnv },
        encoding: 'utf8',
        timeout: 60_000,
      });
    };

    const prod = run(['up'], { APP_ENV: 'production', DATABASE_URL: unreachable });
    assert.equal(prod.status, 1, prod.stderr);
    assert.match(prod.stderr, /PRODUCTION/);
    assert.doesNotMatch(prod.stdout + prod.stderr, /ECONNREFUSED|Kết nối tới|union_hust_dev:/);

    const downDev = run(['down'], { DATABASE_URL: unreachable });
    assert.equal(downDev.status, 1, downDev.stderr);
    assert.match(downDev.stderr, /"down" có thể xóa bảng và dữ liệu/);
    assert.doesNotMatch(downDev.stdout + downDev.stderr, /ECONNREFUSED/);

    const remote = run(['status'], {
      DATABASE_URL: 'postgresql://u:p@db.example.invalid:5432/union_staging',
    });
    assert.equal(remote.status, 1, remote.stderr);
    assert.match(remote.stderr, /máy chủ ở xa/);
    assert.doesNotMatch(remote.stdout + remote.stderr, /ENOTFOUND|EAI_AGAIN/);
  });
});
