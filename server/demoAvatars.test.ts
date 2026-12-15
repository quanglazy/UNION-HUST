/**
 * Kiểm thử gán ảnh đại diện cho tài khoản demo – CHỈ trên database kiểm thử (union_hust_test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { DEMO_ACCOUNTS, generateDemoPassword, seedDemoAccounts } from './demo/demoAccounts.ts';
import { applyDemoAvatars, loadAvatarFiles } from './demo/demoAvatars.ts';

const DIR = path.resolve(import.meta.dirname, '..', 'union-demo-avatars', 'union-demo-avatars');

test('loadAvatarFiles: ánh xạ đúng 10 tài khoản, ảnh khác nhau; từ chối dữ liệu sai', () => {
  const files = loadAvatarFiles(DIR);
  assert.equal(files.length, 10);
  assert.deepEqual([...files.map((f) => f.email)].sort(), DEMO_ACCOUNTS.map((a) => a.email).sort());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-'));
  try {
    fs.writeFileSync(path.join(tmp, '01_abc_def.webp'), files[0].data);
    assert.throws(() => loadAvatarFiles(tmp), /không khớp tài khoản demo/);
    fs.rmSync(path.join(tmp, '01_abc_def.webp'));
    assert.throws(() => loadAvatarFiles(tmp), /đúng 10 ảnh/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('gán ảnh demo: dry-run, đúng tài khoản, API trả ảnh đúng, idempotent, rollback, không đụng tài khoản thật', async () => {
  const files = loadAvatarFiles(DIR);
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
  const hdr = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.startsWith(`${SESSION_COOKIE_NAME}=;`))!.split(';')[0];
  try {
    // Chưa có tài khoản demo ⇒ không tạo mới.
    const none = await applyDemoAvatars(db, files, { dryRun: false });
    assert.equal(none.missing.length, 10);
    assert.equal(Number((await db.query('SELECT count(*)::int n FROM users')).rows[0].n), 0);

    await seedDemoAccounts(db, password, { dryRun: false });

    // Tài khoản thật (có ảnh preset riêng) + một tài khoản demo tự đổi ảnh.
    const reg = await fetch(`${baseUrl}/api/auth/register`, { method: 'POST', headers: hdr, body: JSON.stringify({ email: 'real.user@sis.hust.edu.vn', password: 'RealUser2026', confirmPassword: 'RealUser2026' }) });
    const realCookie = cookieOf(reg);
    const realId = ((await reg.json()) as any).user.id as string;
    const snap = async () => (await db.query('SELECT * FROM users WHERE id = $1', [realId])).rows[0];
    const realBefore = await snap();
    const photosBefore = Number((await db.query('SELECT count(*)::int n FROM user_photos')).rows[0].n);

    // Dry-run: không ghi.
    const dry = await applyDemoAvatars(db, files, { dryRun: true });
    assert.equal(dry.assigned.length, 10);
    assert.equal(Number((await db.query('SELECT count(*)::int n FROM user_photos')).rows[0].n), photosBefore);

    // Rollback: ảnh thứ 10 vi phạm ràng buộc (mime) ⇒ không ảnh nào được ghi.
    const bad = files.map((f, i) => (i === 9 ? { ...f, mime: 'image/gif' } : f));
    await assert.rejects(applyDemoAvatars(db, bad, { dryRun: false }));
    assert.equal(Number((await db.query('SELECT count(*)::int n FROM user_photos')).rows[0].n), photosBefore);
    assert.equal(Number((await db.query("SELECT count(*)::int n FROM users WHERE avatar LIKE '/api/photos/%'")).rows[0].n), 0);

    // Ghi thật.
    const first = await applyDemoAvatars(db, files, { dryRun: false });
    assert.equal(first.assigned.length, 10);
    assert.equal(Number((await db.query("SELECT count(*)::int n FROM user_photos WHERE role = 'avatar'")).rows[0].n), 10);

    // Chạy lại: không nhân đôi, không đổi.
    const second = await applyDemoAvatars(db, files, { dryRun: false });
    assert.equal(second.assigned.length, 0);
    assert.equal(second.unchanged.length, 10);
    assert.equal(Number((await db.query("SELECT count(*)::int n FROM user_photos WHERE role = 'avatar'")).rows[0].n), 10);
    assert.equal(Number((await db.query('SELECT count(*)::int n FROM users')).rows[0].n), 11);
    assert.deepEqual(await snap(), realBefore);

    // Khám phá: đủ 10 URL ảnh khác nhau; mỗi URL trả đúng bytes của file tương ứng.
    const disc = (await (await fetch(`${baseUrl}/api/discover?limit=50`, { headers: { Cookie: realCookie } })).json()) as any;
    assert.equal(disc.profiles.length, 10);
    assert.equal(new Set(disc.profiles.map((p: any) => p.avatar)).size, 10);
    for (const p of disc.profiles) {
      const f = files.find((x) => x.photoId === String(p.avatar).replace('/api/photos/', ''));
      assert.ok(f, `avatar ${p.avatar}`);
      assert.equal(DEMO_ACCOUNTS.find((a) => a.fullName === p.name)!.email, f.email);
      const img = await fetch(`${baseUrl}${p.avatar}`, { headers: { Cookie: realCookie } });
      assert.equal(img.status, 200);
      assert.equal(img.headers.get('content-type'), 'image/webp');
      assert.ok(Buffer.from(await img.arrayBuffer()).equals(f.data));
    }
    // Đúng tài khoản ⇄ đúng ảnh trong database.
    const rows = (await db.query("SELECT u.email, u.avatar, p.data FROM users u JOIN user_photos p ON u.avatar = '/api/photos/' || p.id WHERE p.role='avatar' AND p.user_id = u.id")).rows;
    assert.equal(rows.length, 10);
    for (const r of rows) assert.ok(files.find((f) => f.email === r.email)!.data.equals(r.data));

    // Hồ sơ cá nhân (đăng nhập bằng tài khoản demo) trả đúng ảnh.
    const login = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: hdr, body: JSON.stringify({ email: files[0].email, password }) });
    assert.equal(login.status, 200);
    const me = (await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookieOf(login) } })).json()) as any;
    assert.equal(JSON.stringify(me.user).includes(`/api/photos/${files[0].photoId}`), true);

    // Tài khoản demo đã tự đổi sang ảnh khác ⇒ không bị ghi đè; vẫn giữ nguyên ảnh đã chọn.
    const custom = '/src/assets/images/avatar_quang_huy_1794933122544.jpg';
    await db.query('UPDATE users SET avatar = $1 WHERE email = $2', [custom, files[1].email]);
    const third = await applyDemoAvatars(db, files, { dryRun: false });
    assert.deepEqual(third.customized, [files[1].email]);
    assert.equal(third.assigned.length, 0);
    assert.equal((await db.query('SELECT avatar FROM users WHERE email = $1', [files[1].email])).rows[0].avatar, custom);
  } finally {
    await new Promise((r) => server.close(r));
    await testDb.release();
  }
});
