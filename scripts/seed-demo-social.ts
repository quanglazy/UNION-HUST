/**
 * Tạo dữ liệu xã hội mẫu (bài đăng, quan tâm, bình luận, bạn bè, lời mời, thông báo) cho 10 tài khoản demo.
 *
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:demo-social                          # dry-run (mặc định, không ghi)
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:demo-social -- --confirm-production  # ghi thật, hỏi xác nhận SEED-SOCIAL
 *
 * Bảo vệ: CHỈ đọc SEED_DATABASE_URL; host phải là Neon (*.neon.tech), database phải là "neondb";
 * ghi thật cần cờ --confirm-production VÀ người dùng gõ đúng SEED-SOCIAL tại terminal (không có terminal tương tác ⇒ từ chối);
 * một transaction, lỗi ⇒ rollback; chỉ INSERT. Không in chuỗi kết nối.
 */
import readline from 'node:readline/promises';
import pg from 'pg';
import { caSourceFromEnv, resolvePostgresConnection } from '../server/database/connection.ts';
import {
  SOCIAL_CONFIRM_PHRASE,
  SOCIAL_TARGETS,
  isValidConfirmation,
  seedDemoSocial,
  type SocialSummary,
} from '../server/demo/demoSocial.ts';
import { assertNeonTarget } from './seed-demo-accounts.ts';

export interface RunOptions {
  confirmProduction: boolean;
  /** Hỏi người dùng; trả về chuỗi họ gõ. Mặc định: readline trên terminal. */
  ask: (question: string) => Promise<string>;
  /** Có terminal tương tác không (mặc định: stdin là TTY). */
  interactive: boolean;
  log?: (line: string) => void;
}

export type RunOutcome = 'dry-run' | 'written' | 'nothing-to-write' | 'declined' | 'refused';

function printSummary(log: (l: string) => void, s: SocialSummary, written: boolean): void {
  const row = (label: string, x: { total: number; created: number }, target?: number) =>
    log(`  ${label.padEnd(28)} mục tiêu ${String(target ?? x.total).padStart(3)} | ${written ? 'đã tạo' : 'sẽ tạo'} ${String(x.created).padStart(3)} | đã có ${String(x.total - x.created).padStart(3)}`);
  row('Bài đăng', s.posts, SOCIAL_TARGETS.posts);
  row('Lượt quan tâm', s.interests, SOCIAL_TARGETS.interests);
  row('Bình luận', s.comments, SOCIAL_TARGETS.comments);
  row('Quan hệ bạn bè', s.friendships, SOCIAL_TARGETS.friendships);
  row('Lời mời đã chấp nhận (lịch sử)', s.friendRequestsAccepted, SOCIAL_TARGETS.friendships);
  row('Lời mời đang chờ', s.pending, SOCIAL_TARGETS.pending);
  row('Thông báo', s.notifications);
}

/** Toàn bộ luồng dry-run → (xác nhận) → ghi, tách khỏi kết nối để kiểm thử được. */
export async function runSeedSocial(client: pg.ClientBase, opts: RunOptions): Promise<RunOutcome> {
  const log = opts.log ?? console.log;
  // Bước 1: luôn dry-run (READ ONLY) trước để hiển thị bảng tổng kết.
  const dry = await seedDemoSocial(client, { dryRun: true });
  log('Tổng kết (chỉ INSERT, chỉ liên quan 10 tài khoản @demo.hust.edu.vn):');
  printSummary(log, dry.summary, false);
  for (const r of dry.plan.replacements) log(`  ~ ${r}`);
  for (const w of dry.plan.warnings) log(`  ! ${w}`);
  for (const c of dry.plan.conflicts) log(`  X XUNG ĐỘT: ${c}`);

  if (!opts.confirmProduction) {
    log('Dry-run xong, KHÔNG ghi gì. Thêm --confirm-production để ghi thật (sẽ hỏi xác nhận).');
    return 'dry-run';
  }
  if (dry.plan.conflicts.length > 0) throw new Error('Có xung đột dữ liệu. Dừng, không ghi.');
  if (!opts.interactive) {
    log('Từ chối: cần terminal tương tác để nhập xác nhận. Không ghi gì.');
    return 'refused';
  }
  if (dry.summary.notifications.created + dry.summary.posts.created + dry.summary.interests.created + dry.summary.comments.created
      + dry.summary.friendships.created + dry.summary.friendRequestsAccepted.created + dry.summary.pending.created === 0) {
    log('Mọi dữ liệu đã có sẵn, không có gì để ghi.');
    return 'nothing-to-write';
  }
  const answer = (await opts.ask(`Nhập chính xác ${SOCIAL_CONFIRM_PHRASE} để GHI THẬT vào database đích (Enter hoặc nội dung khác = hủy): `)).trim();
  if (!isValidConfirmation(answer)) {
    log('Xác nhận không đúng. Đã hủy, không ghi gì.');
    return 'declined';
  }
  const done = await seedDemoSocial(client, { dryRun: false, confirmation: answer });
  log('Đã ghi (một transaction, đã COMMIT):');
  printSummary(log, done.summary, true);
  return 'written';
}

async function main(): Promise<void> {
  const confirm = process.argv.includes('--confirm-production');
  const raw = process.env.SEED_DATABASE_URL;
  const target = assertNeonTarget(raw);
  console.log(`Đích: ${target.databaseName} @ ${target.host}  |  chế độ: ${confirm ? 'GHI THẬT (cần xác nhận)' : 'DRY-RUN (không ghi)'}`);

  const resolved = resolvePostgresConnection(raw!.trim(), caSourceFromEnv(process.env));
  const client = new pg.Client({ connectionString: resolved.connectionString, ssl: resolved.ssl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const info = await client.query<{ db: string }>('SELECT current_database() AS db');
    if (info.rows[0].db !== 'neondb') throw new Error('Database thực tế không phải neondb. Dừng.');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      await runSeedSocial(client, {
        confirmProduction: confirm,
        interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
        ask: (q) => rl.question(q),
      });
    } finally {
      rl.close();
    }
  } finally {
    await client.end();
  }
}

if (import.meta.main ?? process.argv[1]?.endsWith('seed-demo-social.ts')) {
  main().catch((err) => {
    console.error(`LỖI: ${err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/\S+/g, '[ẩn]') : 'không xác định'}`);
    process.exit(1);
  });
}

