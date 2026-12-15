/**
 * Kiểm thử script seed 10 tài khoản demo – CHỈ trên database kiểm thử (union_hust_test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME, verifyPassword } from './createApp.ts';
import { createAccountStore } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { DEMO_ACCOUNTS, generateDemoPassword, seedDemoAccounts, validateDemoSpecs } from './demo/demoAccounts.ts';
import { assertNeonTarget } from '../scripts/seed-demo-accounts.ts';

test('dữ liệu demo hợp lệ theo danh mục hiện tại; mật khẩu sinh ra đủ mạnh', () => {
  validateDemoSpecs();
  assert.equal(DEMO_ACCOUNTS.length, 10);
  assert.notEqual(generateDemoPassword(), generateDemoPassword());
});

test('lớp bảo vệ database: chỉ Neon + neondb, thiếu biến ⇒ dừng', () => {
  assert.throws(() => assertNeonTarget(undefined), /SEED_DATABASE_URL/);
  assert.throws(() => assertNeonTarget('postgresql://u:p@localhost:5432/neondb'), /Neon/);
  assert.throws(() => assertNeonTarget('postgresql://u:p@ep-x.neon.tech/union_hust_dev'), /neondb/);
  assert.throws(() => assertNeonTarget('postgresql://u:p@evil.com/neondb?x=.neon.tech'), /Neon/);
  assert.throws(() => assertNeonTarget('not a url'), /hợp lệ/);
  assert.deepEqual(assertNeonTarget('postgresql://u:p@ep-x-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'), {
    host: 'ep-x-123.ap-southeast-1.aws.neon.tech',
    databaseName: 'neondb',
  });
});

test('seed: dry-run không ghi, ghi thật đủ 10, idempotent, không đụng tài khoản thật, hiện trong Khám phá', async () => {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const db = testDb.client;
  const password = generateDemoPassword();
  try {
    // Tài khoản "thật" có sẵn (đăng ký qua API, hoàn thiện hồ sơ) để kiểm tra không bị thay đổi.
    const realPwd = 'RealUser2026';
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ email: 'real.user@sis.hust.edu.vn', password: realPwd, confirmPassword: realPwd }),
    });
    assert.equal(reg.status, 201);
    const cookie = reg.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.startsWith(`${SESSION_COOKIE_NAME}=;`))!.split(';')[0];
    const realId = ((await reg.json()) as any).user.id as string;
    const done = await fetch(`${baseUrl}/api/profile/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', Cookie: cookie, 'X-Union-Account-Id': realId },
      body: JSON.stringify({ fullName: 'Người Dùng Thật', cohort: 'K68', faculty: DEMO_ACCOUNTS[0].faculty, courses: ['ITSS2'], interests: ['Âm nhạc', 'Game', 'Lập trình'], bio: 'Tài khoản thật để đối chứng.', purposes: ['Tìm bạn trò chuyện'], avatar: DEMO_ACCOUNTS[0].avatar }),
    });
    assert.equal(done.status, 200);
    const snap = async () => (await db.query('SELECT * FROM users WHERE id = $1', [realId])).rows[0];
    const before = await snap();
    const countUsers = async () => Number((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n);
    assert.equal(await countUsers(), 1);

    // Dry-run: báo sẽ tạo 10 nhưng không ghi gì.
    const dry = await seedDemoAccounts(db, password, { dryRun: true });
    assert.equal(dry.created.length, 10);
    assert.equal(await countUsers(), 1);

    // Ghi thật.
    const first = await seedDemoAccounts(db, password, { dryRun: false });
    assert.equal(first.created.length, 10);
    assert.equal(first.skipped.length, 0);
    assert.equal(await countUsers(), 11);

    // Idempotent.
    const second = await seedDemoAccounts(db, password, { dryRun: false });
    assert.equal(second.created.length, 0);
    assert.equal(second.skipped.length, 10);
    assert.equal(await countUsers(), 11);

    // Tài khoản thật không đổi.
    assert.deepEqual(await snap(), before);

    // Mật khẩu: không plaintext, verifyPassword đúng/sai; hồ sơ hoàn chỉnh; chưa xác minh email.
    const rows = (await db.query("SELECT * FROM users WHERE email LIKE '%@demo.hust.edu.vn'")).rows;
    assert.equal(rows.length, 10);
    for (const r of rows) {
      assert.equal(await verifyPassword(password, r.password_salt, r.password_hash), true);
      assert.equal(await verifyPassword('Sai-Mat-Khau-1', r.password_salt, r.password_hash), false);
      assert.ok(!JSON.stringify(r).includes(password));
      assert.equal(r.profile_completed, true);
      assert.equal(r.show_in_discover, true);
      assert.equal(r.email_verified, false);
      assert.ok(r.full_name && r.cohort && r.faculty && r.bio);
    }
    assert.equal(new Set(rows.map((r) => r.full_name)).size, 10);

    // Không tạo dữ liệu xã hội / email.
    for (const t of ['feed_posts', 'friendships', 'messages', 'auth_tokens']) {
      const exists = await db.query('SELECT to_regclass($1) AS r', [`public.${t}`]);
      if (exists.rows[0].r) assert.equal(Number((await db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n), 0, t);
    }

    // Đăng nhập thật bằng API với một tài khoản demo + Khám phá thấy đủ 10.
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ email: DEMO_ACCOUNTS[3].email, password }),
    });
    assert.equal(login.status, 200);
    const disc = await fetch(`${baseUrl}/api/discover?limit=50`, { headers: { Cookie: cookie } });
    assert.equal(disc.status, 200);
    const body = (await disc.json()) as any;
    assert.equal(body.total, 10);
    assert.equal(body.profiles.length, 10);
  } finally {
    await new Promise((r) => server.close(r));
    await testDb.release();
  }
});
