/**
 * Gán ảnh đại diện cho 10 tài khoản demo trên database Neon.
 *
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:avatars                          # dry-run (mặc định)
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:avatars -- --confirm-production  # ghi thật
 *   Tùy chọn: --dir <thư mục ảnh> (mặc định union-demo-avatars/union-demo-avatars)
 *
 * Bảo vệ như seed:demo: chỉ đọc SEED_DATABASE_URL, bắt buộc Neon + neondb, dry-run mặc định, một transaction.
 */
import path from 'node:path';
import pg from 'pg';
import { caSourceFromEnv, resolvePostgresConnection } from '../server/database/connection.ts';
import { applyDemoAvatars, loadAvatarFiles } from '../server/demo/demoAvatars.ts';
import { assertNeonTarget } from './seed-demo-accounts.ts';

async function main(): Promise<void> {
  const confirm = process.argv.includes('--confirm-production');
  const dirIdx = process.argv.indexOf('--dir');
  const dir = path.resolve(dirIdx >= 0 ? process.argv[dirIdx + 1] : path.join(import.meta.dirname, '..', 'union-demo-avatars', 'union-demo-avatars'));
  const raw = process.env.SEED_DATABASE_URL;
  const target = assertNeonTarget(raw);
  const files = loadAvatarFiles(dir);
  console.log(`Đích: ${target.databaseName} @ ${target.host}  |  chế độ: ${confirm ? 'GHI THẬT' : 'DRY-RUN (không ghi)'}  |  ${files.length} ảnh hợp lệ`);

  const resolved = resolvePostgresConnection(raw!.trim(), caSourceFromEnv(process.env));
  const client = new pg.Client({ connectionString: resolved.connectionString, ssl: resolved.ssl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const info = await client.query<{ db: string }>('SELECT current_database() AS db');
    if (info.rows[0].db !== 'neondb') throw new Error('Database thực tế không phải neondb. Dừng.');
    const r = await applyDemoAvatars(client, files, { dryRun: !confirm });
    console.log(`${confirm ? 'Đã gán' : 'Sẽ gán'}: ${r.assigned.length} | không đổi: ${r.unchanged.length} | chưa có tài khoản: ${r.missing.length} | đã tự đổi ảnh (bỏ qua): ${r.customized.length}`);
    for (const e of r.assigned) console.log(`  + ${e}`);
    for (const e of r.missing) console.log(`  ! thiếu ${e}`);
    for (const e of r.customized) console.log(`  ~ giữ ảnh hiện tại ${e}`);
    if (!confirm) console.log('Dry-run xong. Thêm --confirm-production để ghi thật.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(`LỖI: ${err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/\S+/g, '[ẩn]') : 'không xác định'}`);
  process.exit(1);
});
