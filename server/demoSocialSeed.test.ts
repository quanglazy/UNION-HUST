/**
 * Kiểm thử seed dữ liệu xã hội cho 10 tài khoản demo – CHỈ trên database kiểm thử (union_hust_test).
 * Bao gồm: dry-run, ghi thật, idempotent, không đụng tài khoản thật, chặn, xung đột ID, rollback,
 * cơ chế xác nhận SEED-SOCIAL, và đối chiếu khuôn thông báo với luồng thật của ứng dụng.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, SESSION_COOKIE_NAME } from './createApp.ts';
import { createAccountStore } from './db.ts';
import { runMigrations, silentLogger } from './database/migrator.ts';
import { openDisposableTestDatabase } from './database/testing/testDatabase.ts';
import { DEMO_ACCOUNTS, generateDemoPassword, seedDemoAccounts } from './demo/demoAccounts.ts';
import {
  DEMO_SOCIAL_POSTS,
  SOCIAL_CONFIRM_PHRASE,
  SOCIAL_TARGETS,
  demoPostId,
  isValidConfirmation,
  seedDemoSocial,
  validateSocialSpec,
} from './demo/demoSocial.ts';
import { FEED_FILTER_TAGS } from '../src/utils/feedLogic.ts';
import { runSeedSocial } from '../scripts/seed-demo-social.ts';

const SOCIAL_TABLES = ['feed_posts', 'feed_interests', 'feed_comments', 'friend_requests', 'friendships', 'notifications'] as const;

interface Ctx {
  db: import('pg').Client;
  baseUrl: string;
  password: string;
  demoIds: string[];
  close(): Promise<void>;
}

async function setup(options: { withAccounts?: boolean } = {}): Promise<Ctx> {
  const testDb = await openDisposableTestDatabase();
  await testDb.reset();
  await runMigrations(testDb.client, { direction: 'up', logger: silentLogger });
  const store = createAccountStore({ databaseUrl: testDb.target.connectionString });
  const { app } = await createApp({ store });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const password = generateDemoPassword();
  let demoIds: string[] = [];
  if (options.withAccounts !== false) {
    await seedDemoAccounts(testDb.client, password, { dryRun: false });
    const rows = (await testDb.client.query<{ id: string; email: string }>("SELECT id, email FROM users WHERE email LIKE '%@demo.hust.edu.vn'")).rows;
    demoIds = DEMO_ACCOUNTS.map((a) => rows.find((r) => r.email === a.email)!.id);
  }
  return {
    db: testDb.client,
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    password,
    demoIds,
    async close() {
      await new Promise((r) => server.close(r));
      await testDb.release();
    },
  };
}

const count = async (db: Ctx['db'], table: string) => Number((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);
const counts = async (db: Ctx['db']) => {
  const out: Record<string, number> = {};
  for (const t of SOCIAL_TABLES) out[t] = await count(db, t);
  return out;
};
const ZERO = Object.fromEntries(SOCIAL_TABLES.map((t) => [t, 0]));

interface Session { id: string; cookie: string }

function cookieOf(res: Response): string {
  const c = res.headers.getSetCookie().find((x) => x.startsWith(`${SESSION_COOKIE_NAME}=`) && !x.startsWith(`${SESSION_COOKIE_NAME}=;`));
  assert.ok(c, 'phải có cookie phiên');
  return c.split(';')[0];
}

async function api(ctx: Ctx, method: string, urlPath: string, as: Session, body?: unknown) {
  const headers: Record<string, string> = { Cookie: as.cookie, 'X-Union-Account-Id': as.id };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest';
  const res = await fetch(`${ctx.baseUrl}${urlPath}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: (await res.json().catch(() => null)) as any };
}

async function loginDemo(ctx: Ctx, index: number): Promise<Session> {
  const res = await fetch(`${ctx.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ email: DEMO_ACCOUNTS[index].email, password: ctx.password }),
  });
  assert.equal(res.status, 200);
  return { id: ctx.demoIds[index], cookie: cookieOf(res) };
}

async function registerReal(ctx: Ctx, email = 'real.user@sis.hust.edu.vn'): Promise<Session> {
  const pwd = 'RealUser2026';
  const reg = await fetch(`${ctx.baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ email, password: pwd, confirmPassword: pwd }),
  });
  assert.equal(reg.status, 201);
  const cookie = cookieOf(reg);
  const id = ((await reg.json()) as any).user.id as string;
  const done = await api(ctx, 'POST', '/api/profile/complete', { id, cookie }, {
    fullName: 'Người Dùng Thật', cohort: DEMO_ACCOUNTS[0].cohort, faculty: DEMO_ACCOUNTS[0].faculty, courses: ['ITSS2'],
    interests: ['Âm nhạc', 'Game', 'Lập trình'], bio: 'Tài khoản thật để đối chứng.', purposes: ['Tìm bạn trò chuyện'], avatar: DEMO_ACCOUNTS[0].avatar,
  });
  assert.equal(done.status, 200);
  return { id, cookie };
}

const usersSnapshot = async (db: Ctx['db']) => (await db.query('SELECT * FROM users ORDER BY id')).rows;

test('dữ liệu mẫu hợp lệ: đúng số lượng mục tiêu, tag thuộc FEED_FILTER_TAGS, cụm xác nhận chính xác', () => {
  validateSocialSpec();
  assert.equal(DEMO_SOCIAL_POSTS.length, 20);
  assert.equal(DEMO_SOCIAL_POSTS.reduce((n, p) => n + p.interested.length, 0), 50);
  assert.equal(DEMO_SOCIAL_POSTS.reduce((n, p) => n + p.comments.length, 0), 32);
  for (const p of DEMO_SOCIAL_POSTS) assert.ok(FEED_FILTER_TAGS.includes(p.tag) && p.tag !== 'Tất cả');
  const perAuthor = new Map<number, number>();
  for (const p of DEMO_SOCIAL_POSTS) perAuthor.set(p.author, (perAuthor.get(p.author) ?? 0) + 1);
  assert.equal(perAuthor.size, 10);
  for (const n of perAuthor.values()) assert.equal(n, 2);
  assert.equal(isValidConfirmation(SOCIAL_CONFIRM_PHRASE), true);
  assert.equal(SOCIAL_CONFIRM_PHRASE, 'SEED-SOCIAL');
  for (const bad of ['seed-social', ' SEED-SOCIAL', 'SEED-SOCIAL ', 'SEED SOCIAL', '', undefined, null]) assert.equal(isValidConfirmation(bad as any), false);
});

test('mã nguồn: script chỉ dùng SEED_DATABASE_URL; seed chỉ INSERT (không UPDATE/DELETE)', () => {
  const script = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'scripts', 'seed-demo-social.ts'), 'utf8');
  const logic = fs.readFileSync(path.resolve(import.meta.dirname, 'demo', 'demoSocial.ts'), 'utf8');
  assert.match(script, /SEED_DATABASE_URL/);
  assert.match(script, /assertNeonTarget/);
  assert.doesNotMatch(script, /process\.env\.DATABASE_URL/);
  assert.doesNotMatch(script + logic, /\bUPDATE\s+\w+\s+SET\b/i);
  assert.doesNotMatch(script + logic, /\bDELETE\s+FROM\b/i);
  assert.doesNotMatch(script + logic, /\b(DROP|TRUNCATE|ALTER)\s+(TABLE|SCHEMA)\b/i);
});

test('seed xã hội: dry-run không ghi, ghi thật đúng số lượng, idempotent, không đụng tài khoản thật, API đúng', async () => {
  const ctx = await setup();
  const { db } = ctx;
  try {
    const real = await registerReal(ctx);
    const usersBefore = await usersSnapshot(db);
    assert.equal(usersBefore.length, 11);
    assert.deepEqual(await counts(db), ZERO);
    const demoSet = ctx.demoIds;

    // Dry-run: báo sẽ tạo đủ nhưng không ghi gì.
    const dry = await seedDemoSocial(db, { dryRun: true });
    assert.equal(dry.summary.posts.created, 20);
    assert.equal(dry.summary.interests.created, 50);
    assert.equal(dry.summary.comments.created, 32);
    assert.equal(dry.summary.friendships.created, 13);
    assert.equal(dry.summary.pending.created, 3);
    assert.deepEqual(await counts(db), ZERO);

    // Không có / sai xác nhận ⇒ không ghi.
    await assert.rejects(seedDemoSocial(db, { dryRun: false }), /xác nhận/);
    await assert.rejects(seedDemoSocial(db, { dryRun: false, confirmation: 'seed-social' }), /xác nhận/);
    assert.deepEqual(await counts(db), ZERO);

    // Ghi thật.
    const t0 = Date.now();
    const first = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.deepEqual(first.plan.conflicts, []);
    assert.deepEqual(first.plan.replacements, []);
    const c1 = await counts(db);
    assert.equal(c1.feed_posts, SOCIAL_TARGETS.posts);
    assert.equal(c1.feed_interests, SOCIAL_TARGETS.interests);
    assert.equal(c1.feed_comments, SOCIAL_TARGETS.comments);
    assert.equal(c1.friendships, SOCIAL_TARGETS.friendships);
    assert.equal(c1.friend_requests, SOCIAL_TARGETS.friendships + SOCIAL_TARGETS.pending);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM friend_requests WHERE status = 'pending'")).rows[0].n, 3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM friend_requests WHERE status = 'accepted'")).rows[0].n, 13);
    const byType = Object.fromEntries((await db.query('SELECT type, count(*)::int AS n FROM notifications GROUP BY type')).rows.map((r) => [r.type, r.n]));
    assert.deepEqual(byType, { feed_interest: 50, feed_comment: 27, friend_request_received: 16, friend_request_accepted: 13, friend_notice: 13 });
    assert.equal(c1.notifications, 119);

    // Mỗi tài khoản đúng 2 bài; tag hợp lệ; thời gian trong 3 ngày gần nhất.
    const posts = (await db.query('SELECT author_id, tag, created_at::bigint AS t FROM feed_posts')).rows;
    for (const id of demoSet) assert.equal(posts.filter((p) => p.author_id === id).length, 2);
    for (const p of posts) {
      assert.ok(FEED_FILTER_TAGS.includes(p.tag));
      assert.ok(Number(p.t) >= t0 - 3 * 86_400_000 - 60_000 && Number(p.t) <= Date.now());
    }
    // Bình luận / quan tâm không xảy ra trước bài; không tự quan tâm bài của mình.
    assert.equal((await db.query('SELECT count(*)::int AS n FROM feed_comments c JOIN feed_posts p ON p.id = c.post_id WHERE c.created_at < p.created_at')).rows[0].n, 0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM feed_interests i JOIN feed_posts p ON p.id = i.post_id WHERE i.created_at < p.created_at OR i.user_id = p.author_id')).rows[0].n, 0);

    // Mọi bản ghi mới chỉ tham chiếu 10 tài khoản demo.
    const refChecks: [string, string][] = [
      ['feed_posts', 'author_id'], ['feed_interests', 'user_id'], ['feed_comments', 'author_id'],
      ['friend_requests', 'sender_id'], ['friend_requests', 'receiver_id'], ['friendships', 'user_a'], ['friendships', 'user_b'],
      ['notifications', 'recipient_id'], ['notifications', 'actor_id'], ['notifications', 'partner_id'],
    ];
    for (const [table, col] of refChecks) {
      const bad = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> ALL($1::text[])`, [demoSet]);
      assert.equal(bad.rows[0].n, 0, `${table}.${col} tham chiếu ngoài danh sách demo`);
    }
    // Không có quan hệ nào trùng cặp; cặp lời mời chờ không đồng thời là bạn bè.
    assert.equal((await db.query('SELECT count(*)::int AS n FROM friend_requests r JOIN friendships f ON f.pair_key = r.pair_key WHERE r.status = $1', ['pending'])).rows[0].n, 0);

    // Tài khoản (kể cả tài khoản thật) không bị thay đổi.
    assert.deepEqual(await usersSnapshot(db), usersBefore);

    // Idempotent.
    const second = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal(second.summary.posts.created + second.summary.interests.created + second.summary.comments.created
      + second.summary.friendships.created + second.summary.pending.created + second.summary.notifications.created, 0);
    assert.deepEqual(await counts(db), c1);
    assert.deepEqual(await usersSnapshot(db), usersBefore);

    // ---- API: Bảng tin ----
    const khoi = await loginDemo(ctx, 0);
    const tuanAnh = await loginDemo(ctx, 6);
    const feedKhoi = await api(ctx, 'GET', '/api/feed/sync', khoi);
    assert.equal(feedKhoi.status, 200);
    assert.equal(feedKhoi.data.posts.length, 20);
    const p1 = feedKhoi.data.posts.find((p: any) => p.id === demoPostId(0));
    assert.equal(p1.authorId, ctx.demoIds[0]);
    assert.equal(p1.authorName, DEMO_ACCOUNTS[0].fullName);
    assert.equal(p1.authorMeta, `${DEMO_ACCOUNTS[0].cohort} · HUST`);
    assert.equal(p1.comments.length, 2);
    assert.equal(p1.comments[0].authorId, ctx.demoIds[6]);
    assert.equal(p1.interestCount, 3);
    assert.equal(p1.interestedByMe, false);
    assert.deepEqual(p1.interestedByUserIds, []);
    assert.ok(p1.authorAvatar);
    assert.equal(feedKhoi.data.posts.reduce((n: number, p: any) => n + p.comments.length, 0), 32);
    assert.equal(feedKhoi.data.posts.reduce((n: number, p: any) => n + p.interestCount, 0), 50);
    // Sắp xếp mới nhất trước.
    const times = feedKhoi.data.posts.map((p: any) => p.createdAt);
    assert.deepEqual(times, [...times].sort((a: number, b: number) => b - a));

    const feedTA = await api(ctx, 'GET', '/api/feed/sync', tuanAnh);
    const p1TA = feedTA.data.posts.find((p: any) => p.id === demoPostId(0));
    assert.equal(p1TA.interestedByMe, true);
    assert.deepEqual(p1TA.interestedByUserIds, [ctx.demoIds[6]]);
    assert.equal(p1TA.baseInterestCount, 2);

    // Tài khoản thật cũng thấy đủ 20 bài (Bảng tin hiển thị cho mọi người dùng không bị chặn).
    const feedReal = await api(ctx, 'GET', '/api/feed/sync', real);
    assert.equal(feedReal.status, 200);
    assert.equal(feedReal.data.posts.length, 20);
    assert.equal(feedReal.data.posts.every((p: any) => p.interestedByMe === false && p.interestedByUserIds.length === 0), true);
    assert.equal(feedReal.data.posts.reduce((n: number, p: any) => n + p.comments.length, 0), 32);

    // ---- API: bạn bè, lời mời, thông báo ----
    const socKhoi = await api(ctx, 'GET', '/api/social/sync', khoi);
    assert.equal(socKhoi.status, 200);
    const khoiFriends = socKhoi.data.friendPairs.flatMap((k: string) => k.split('::')).filter((id: string) => id !== ctx.demoIds[0]).sort();
    assert.deepEqual(khoiFriends, [ctx.demoIds[2], ctx.demoIds[6], ctx.demoIds[7]].sort());
    const pendingForKhoi = socKhoi.data.requests.filter((r: any) => r.status === 'pending');
    assert.equal(pendingForKhoi.length, 1);
    assert.equal(pendingForKhoi[0].senderId, ctx.demoIds[8]);
    assert.equal(pendingForKhoi[0].receiverId, ctx.demoIds[0]);
    assert.equal(pendingForKhoi[0].id, 'fr-demo-8-0');
    assert.ok(socKhoi.data.unreadCount > 0);
    const interestNote = socKhoi.data.notifications.find((n: any) => n.type === 'feed_interest' && n.target.targetId === demoPostId(0));
    assert.ok(interestNote);
    assert.equal(interestNote.target.kind, 'feed_post');
    assert.match(interestNote.title, /quan tâm bài viết của bạn$/);
    assert.ok(interestNote.body.startsWith('"Có ai học Cấu trúc dữ liệu'));
    assert.equal(interestNote.read, false);
    assert.equal(socKhoi.data.friendNotices.length, 3); // Khôi là người gửi 3 lời mời đã được chấp nhận

    const socReal = await api(ctx, 'GET', '/api/social/sync', real);
    assert.deepEqual([socReal.data.friendPairs, socReal.data.requests, socReal.data.notifications, socReal.data.friendNotices], [[], [], [], []]);
    assert.equal(socReal.data.unreadCount, 0);

    // ---- Đối chiếu khuôn thông báo với luồng THẬT của ứng dụng ----
    const seededShape = async (type: string, like: string) => (await db.query(
      'SELECT type, tone, target_kind, (target_id IS NULL) AS no_target, (partner_id = actor_id) AS partner_is_actor, (partner_id IS NULL) AS no_partner, actor_name, title, body FROM notifications WHERE type = $1 AND dedupe_key LIKE $2 LIMIT 1',
      [type, like]
    )).rows[0];
    const realShape = async (type: string, recipient: string, actor: string) => (await db.query(
      'SELECT type, tone, target_kind, (target_id IS NULL) AS no_target, (partner_id = actor_id) AS partner_is_actor, (partner_id IS NULL) AS no_partner, actor_name, title, body FROM notifications WHERE type = $1 AND recipient_id = $2 AND actor_id = $3',
      [type, recipient, actor]
    )).rows[0];
    const template = (r: any) => ({ ...r, actor_name: undefined, title: String(r.title).replace(r.actor_name, '<A>'), body: String(r.body).replace(r.actor_name, '<A>').replace(/"[^"]*"/, '"<T>"') });

    // Người dùng thật quan tâm + bình luận bài của Khôi ⇒ thông báo tới Khôi giống bản seed.
    assert.equal((await api(ctx, 'PUT', `/api/feed/posts/${demoPostId(0)}/interest`, real)).status, 200);
    assert.equal((await api(ctx, 'POST', `/api/feed/posts/${demoPostId(0)}/comments`, real, { text: 'Mình cũng muốn tham gia nhóm này!' })).status, 201);
    assert.deepEqual(template(await realShape('feed_interest', ctx.demoIds[0], real.id)), template(await seededShape('feed_interest', 'feed-interest:%')));
    assert.deepEqual(template(await realShape('feed_comment', ctx.demoIds[0], real.id)), template(await seededShape('feed_comment', 'feed-comment:c-demo-%')));
    // Người thật gửi kết bạn tới demo Ngọc Mai (idx 5), Mai chấp nhận ⇒ cùng khuôn với bản seed.
    const mai = await loginDemo(ctx, 5);
    const sent = await api(ctx, 'POST', '/api/friends/requests', real, { receiverId: mai.id });
    assert.equal(sent.status, 201);
    assert.equal((await api(ctx, 'POST', `/api/friends/requests/${sent.data.request.id}/accept`, mai)).status, 200);
    const realReceived = template(await realShape('friend_request_received', mai.id, real.id));
    const seedReceived = template(await seededShape('friend_request_received', 'friend-req-received:fr-demo-8-0'));
    assert.deepEqual({ ...realReceived, body: undefined, title: realReceived.title }, { ...seedReceived, body: undefined, title: seedReceived.title });
    assert.deepEqual(template(await realShape('friend_request_accepted', real.id, mai.id)), template(await seededShape('friend_request_accepted', 'friend-req-accepted:fr-demo-%')));
    assert.deepEqual(template(await realShape('friend_notice', real.id, mai.id)), template(await seededShape('friend_notice', 'friend-notice:accepted:fr-demo-%')));

    // Chạy lại sau khi người thật đã tương tác: không nhân đôi, không ghi đè nội dung của người thật.
    const afterReal = await counts(db);
    const third = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal(third.summary.notifications.created + third.summary.posts.created + third.summary.interests.created + third.summary.comments.created, 0);
    assert.deepEqual(await counts(db), afterReal);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM feed_comments WHERE author_id = $1 AND text = 'Mình cũng muốn tham gia nhóm này!'", [real.id])).rows[0].n, 1);
  } finally {
    await ctx.close();
  }
});

test('seed xã hội: lỗi giữa transaction ⇒ rollback toàn bộ; thiếu tài khoản demo ⇒ dừng, không tạo tài khoản', async () => {
  const ctx = await setup();
  try {
    const usersBefore = await usersSnapshot(ctx.db);
    await assert.rejects(
      seedDemoSocial(ctx.db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE, beforeCommit: async () => { throw new Error('lỗi giả lập giữa chừng'); } }),
      /lỗi giả lập/
    );
    assert.deepEqual(await counts(ctx.db), ZERO);
    assert.deepEqual(await usersSnapshot(ctx.db), usersBefore);
    // Sau lỗi vẫn ghi lại bình thường.
    await seedDemoSocial(ctx.db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal((await counts(ctx.db)).feed_posts, 20);
  } finally {
    await ctx.close();
  }

  const empty = await setup({ withAccounts: false });
  try {
    await assert.rejects(seedDemoSocial(empty.db, { dryRun: true }), /Thiếu 10 tài khoản demo/);
    await assert.rejects(seedDemoSocial(empty.db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE }), /Thiếu 10 tài khoản demo/);
    assert.equal(await count(empty.db, 'users'), 0);
    assert.deepEqual(await counts(empty.db), ZERO);
  } finally {
    await empty.close();
  }
});

test('seed xã hội: cặp bị chặn được thay bằng cặp khác, đủ số lượng, không vi phạm quy tắc chặn; không thay được ⇒ dừng', async () => {
  const ctx = await setup();
  const { db, demoIds: d } = ctx;
  try {
    const block = (a: number, b: number) => db.query('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES ($1,$2,$3)', [d[a], d[b], Date.now()]);
    // 0–6 (bạn bè + quan tâm + bình luận), 8→0 (lời mời chờ), 1–9 (bạn bè), 7 chặn 0 (quan tâm/bình luận bài của 0).
    await block(0, 6);
    await block(8, 0);
    await block(9, 1);
    await block(7, 0);
    const usersBefore = await usersSnapshot(db);
    const dry = await seedDemoSocial(db, { dryRun: true });
    assert.ok(dry.plan.replacements.length >= 4);
    assert.deepEqual(await counts(db), { ...ZERO });

    const res = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal(res.plan.conflicts.length, 0);
    const c = await counts(db);
    assert.equal(c.feed_posts, 20);
    assert.equal(c.feed_interests, 50);
    assert.equal(c.feed_comments, 32);
    assert.equal(c.friendships, 13);
    assert.equal(c.friend_requests, 16);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM friend_requests WHERE status = 'pending'")).rows[0].n, 3);

    const blocked = (col1: string, col2: string) =>
      `EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ${col1} AND b.blocked_id = ${col2}) OR (b.blocker_id = ${col2} AND b.blocked_id = ${col1}))`;
    const q = async (sql: string) => Number((await db.query(sql)).rows[0].n);
    assert.equal(await q(`SELECT count(*)::int AS n FROM friendships f WHERE ${blocked('f.user_a', 'f.user_b')}`), 0);
    assert.equal(await q(`SELECT count(*)::int AS n FROM friend_requests r WHERE ${blocked('r.sender_id', 'r.receiver_id')}`), 0);
    assert.equal(await q(`SELECT count(*)::int AS n FROM feed_interests i JOIN feed_posts p ON p.id = i.post_id WHERE ${blocked('i.user_id', 'p.author_id')}`), 0);
    assert.equal(await q(`SELECT count(*)::int AS n FROM feed_comments c JOIN feed_posts p ON p.id = c.post_id WHERE c.author_id <> p.author_id AND ${blocked('c.author_id', 'p.author_id')}`), 0);
    assert.equal(await q(`SELECT count(*)::int AS n FROM notifications n WHERE n.actor_id IS NOT NULL AND ${blocked('n.recipient_id', 'n.actor_id')}`), 0);
    assert.deepEqual(await usersSnapshot(db), usersBefore);
    // Chạy lại với cùng trạng thái chặn: không nhân đôi.
    const again = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal(again.summary.posts.created + again.summary.interests.created + again.summary.comments.created + again.summary.friendships.created + again.summary.pending.created + again.summary.notifications.created, 0);
    assert.deepEqual(await counts(db), c);
  } finally {
    await ctx.close();
  }

  // Không thể đạt số lượng an toàn: Khôi (idx 0) chặn cả 9 người còn lại ⇒ bài của Khôi không có ai quan tâm hợp lệ ⇒ dừng, không ghi gì.
  const stuck = await setup();
  try {
    for (let i = 1; i < 10; i++) {
      await stuck.db.query('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES ($1,$2,$3)', [stuck.demoIds[0], stuck.demoIds[i], Date.now()]);
    }
    await assert.rejects(seedDemoSocial(stuck.db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE }), /Không tìm được|Không đủ/);
    assert.deepEqual(await counts(stuck.db), ZERO);
  } finally {
    await stuck.close();
  }
});

test('seed xã hội: ID đã tồn tại thuộc người khác ⇒ xung đột, không ghi đè; bài đã chỉnh sửa được giữ nguyên', async () => {
  const ctx = await setup();
  const { db, demoIds: d } = ctx;
  try {
    // Bài post-demo-01 đã tồn tại nhưng thuộc tác giả khác ⇒ xung đột.
    await db.query('INSERT INTO feed_posts (id, author_id, content, tag, created_at) VALUES ($1,$2,$3,$4,$5)', [demoPostId(0), d[5], 'Nội dung của người khác, không thuộc seed.', 'Học nhóm', Date.now() - 1000]);
    const dry = await seedDemoSocial(db, { dryRun: true });
    assert.equal(dry.plan.conflicts.length, 1);
    await assert.rejects(seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE }), /xung đột/);
    assert.deepEqual(await counts(db), { ...ZERO, feed_posts: 1 });
    assert.equal((await db.query('SELECT content, author_id FROM feed_posts WHERE id = $1', [demoPostId(0)])).rows[0].content, 'Nội dung của người khác, không thuộc seed.');
    await db.query('DELETE FROM feed_posts WHERE id = $1', [demoPostId(0)]);

    // Bài do chính tác giả demo đã sửa nội dung ⇒ giữ nguyên, chỉ cảnh báo.
    await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    await db.query("UPDATE feed_posts SET content = 'Nội dung đã được chủ bài chỉnh sửa.', is_edited = TRUE WHERE id = $1", [demoPostId(1)]);
    const rerun = await seedDemoSocial(db, { dryRun: false, confirmation: SOCIAL_CONFIRM_PHRASE });
    assert.equal(rerun.plan.warnings.length, 1);
    assert.equal(rerun.summary.posts.created, 0);
    assert.equal((await db.query('SELECT content FROM feed_posts WHERE id = $1', [demoPostId(1)])).rows[0].content, 'Nội dung đã được chủ bài chỉnh sửa.');
    assert.equal((await counts(db)).feed_posts, 20);
  } finally {
    await ctx.close();
  }
});

test('script: dry-run mặc định không hỏi và không ghi; ghi thật chỉ khi gõ đúng SEED-SOCIAL trên terminal tương tác', async () => {
  const ctx = await setup();
  try {
    const logs: string[] = [];
    const log = (l: string) => logs.push(l);
    let asked = 0;
    const answer = (text: string) => async () => { asked++; return text; };
    const base = { log };

    // Mặc định (không có --confirm-production): dry-run, không hỏi.
    assert.equal(await runSeedSocial(ctx.db, { ...base, confirmProduction: false, interactive: true, ask: answer('SEED-SOCIAL') }), 'dry-run');
    assert.equal(asked, 0);
    assert.deepEqual(await counts(ctx.db), ZERO);

    // Có --confirm-production nhưng không có terminal tương tác (ví dụ pipe) ⇒ từ chối, không hỏi, không ghi.
    assert.equal(await runSeedSocial(ctx.db, { ...base, confirmProduction: true, interactive: false, ask: answer('SEED-SOCIAL') }), 'refused');
    assert.equal(asked, 0);
    assert.deepEqual(await counts(ctx.db), ZERO);

    // Gõ sai (kể cả khác chữ hoa/thường, rỗng) ⇒ hủy, không ghi.
    for (const wrong of ['seed-social', '', 'yes', 'SEED-SOCIAL!', 'SEED']) {
      assert.equal(await runSeedSocial(ctx.db, { ...base, confirmProduction: true, interactive: true, ask: answer(wrong) }), 'declined');
    }
    assert.equal(asked, 5);
    assert.deepEqual(await counts(ctx.db), ZERO);

    // Gõ đúng ⇒ ghi.
    assert.equal(await runSeedSocial(ctx.db, { ...base, confirmProduction: true, interactive: true, ask: answer('SEED-SOCIAL') }), 'written');
    assert.equal((await counts(ctx.db)).feed_posts, 20);
    assert.equal((await counts(ctx.db)).notifications, 119);

    // Chạy lại: không còn gì để ghi, không hỏi nữa.
    const askedBefore = asked;
    assert.equal(await runSeedSocial(ctx.db, { ...base, confirmProduction: true, interactive: true, ask: answer('SEED-SOCIAL') }), 'nothing-to-write');
    assert.equal(asked, askedBefore);
    assert.ok(logs.some((l) => l.includes('Bài đăng')));
    // Nhật ký không chứa chuỗi kết nối.
    assert.ok(!logs.join('\n').match(/postgres(ql)?:\/\//));
  } finally {
    await ctx.close();
  }
});
