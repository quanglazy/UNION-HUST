/**
 * Công cụ migration PostgreSQL của UNION HUST (B1-T2).
 *
 *   bun run db:migrate                 # chạy migration còn thiếu trên database dev (Docker cục bộ)
 *   bun run db:migrate:status          # xem trạng thái + kiểm tra schema có bị sửa tay không
 *   bun run db:migrate -- --target=test
 *   bun run db:migrate:down -- --target=test            # lùi 1 migration (chỉ database "_test")
 *   bun run db:migrate:down -- --target=test --all      # lùi toàn bộ
 *   bun run db:migrate:create -- add-something          # tạo file migration mới
 *
 * Tùy chọn:
 *   --target=dev|test         database đích (mặc định dev). Xem server/database/targets.ts.
 *   --count=N | --all         số migration cần chạy (up mặc định: tất cả; down mặc định: 1).
 *   --allow-remote --confirm-database=<tên>   bắt buộc khi máy chủ không phải localhost.
 *   --allow-destructive       cho phép "down" trên database không phải "_test" (không bao giờ ở production).
 *
 * Production luôn bị từ chối. Xem docs/DATABASE.md.
 */
import { parseArgs } from 'node:util';
import { EnvConfigError, loadServerEnv, maskConnectionString } from '../server/config/env.ts';
import { resolveDatabaseTarget, type DatabaseTargetName } from '../server/database/targets.ts';
import {
  assertMigrationAllowed,
  connectToTarget,
  createMigrationFile,
  getMigrationStatus,
  listMigrationNames,
  MigrationGuardError,
  runMigrations,
  type MigrationStatus,
} from '../server/database/migrator.ts';

const USAGE =
  'Cách dùng: db-migrate <up|down|status|create> [--target=dev|test] [--count=N|--all] ' +
  '[--allow-remote --confirm-database=<tên>] [--allow-destructive] [tên-migration]';

class UsageError extends Error {}

function printStatus(status: MigrationStatus): boolean {
  console.log(`\n  Bảng theo dõi migration (pgmigrations): ${status.migrationsTableExists ? 'có' : 'chưa có'}`);
  console.log(`  Đã chạy (${status.applied.length}):`);
  for (const a of status.applied) console.log(`    ✔ ${a.name}   (${a.runOn})`);
  console.log(`  Chưa chạy (${status.pending.length}):`);
  for (const p of status.pending) console.log(`    • ${p}`);
  if (status.missingFiles.length > 0) {
    console.log('  ✘ Đã ghi nhận trong database nhưng KHÔNG còn file migration:');
    for (const m of status.missingFiles) console.log(`    - ${m}`);
  }
  console.log(`  Bảng auth đang có: ${status.existingTables.length ? status.existingTables.join(', ') : '(không có)'}`);

  if (status.applied.length === 0 && status.existingTables.length > 0) {
    console.log(
      '  ⚠ Phát hiện bảng do cơ chế tự tạo bảng cũ (server/db.ts) tạo ra. "db:migrate" sẽ kiểm tra\n' +
        '    tương thích: khớp hoàn toàn thì tiếp nhận (giữ nguyên dữ liệu), lệch thì dừng và báo khác biệt.'
    );
  }

  if (status.schemaDifferences === null) {
    console.log('  Kiểm tra schema: bỏ qua (còn migration chưa chạy hoặc thiếu file migration).');
    return false;
  }
  if (status.schemaDifferences.length === 0) {
    console.log('  Kiểm tra schema: ✔ khớp hoàn toàn với schema mong đợi.');
    return true;
  }
  console.log('  Kiểm tra schema: ✘ schema thực tế KHÁC schema mong đợi:');
  for (const d of status.schemaDifferences) console.log(`    - ${d}`);
  return false;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      target: { type: 'string', default: 'dev' },
      count: { type: 'string' },
      all: { type: 'boolean', default: false },
      'allow-remote': { type: 'boolean', default: false },
      'confirm-database': { type: 'string' },
      'allow-destructive': { type: 'boolean', default: false },
    },
  });

  const [command, ...rest] = positionals;
  if (command === 'create') {
    const name = rest[0];
    if (!name) throw new UsageError('Thiếu tên migration. Ví dụ: db:migrate:create -- add-friendships');
    const file = createMigrationFile(name);
    console.log(`Đã tạo: ${file}`);
    console.log('Nhớ thêm tên migration vào server/database/migrationManifest.ts và cập nhật server/database/schema/expected.ts.');
    return 0;
  }
  if (command !== 'up' && command !== 'down' && command !== 'status') {
    throw new UsageError(USAGE);
  }
  if (values.target !== 'dev' && values.target !== 'test') {
    throw new UsageError(`--target chỉ nhận "dev" hoặc "test" (nhận được "${values.target}").`);
  }

  let count: number | undefined;
  if (values.all) count = Number.POSITIVE_INFINITY;
  if (values.count !== undefined) {
    if (values.all) throw new UsageError('Không dùng đồng thời --count và --all.');
    if (!/^[1-9]\d*$/.test(values.count)) throw new UsageError('--count phải là số nguyên dương.');
    count = Number(values.count);
  }

  const { env, warnings } = loadServerEnv();
  for (const w of warnings) console.warn(`[env] Cảnh báo: ${w}`);

  const target = resolveDatabaseTarget(values.target as DatabaseTargetName, env);
  assertMigrationAllowed({
    env,
    target,
    command,
    options: {
      allowRemote: values['allow-remote'],
      confirmDatabase: values['confirm-database'],
      allowDestructive: values['allow-destructive'],
    },
  });

  console.log(`UNION HUST – migration "${command}" (APP_ENV=${env.appEnv})`);
  console.log(`  ${target.label}: ${maskConnectionString(target.connectionString)}`);
  console.log(`  Nguồn cấu hình: ${target.source}`);
  console.log(`  Thư mục migration: ${listMigrationNames().length} file`);

  const client = await connectToTarget(target);
  try {
    if (command === 'status') {
      return printStatus(await getMigrationStatus(client)) ? 0 : 1;
    }

    const before = await getMigrationStatus(client);
    if (command === 'up' && before.applied.length === 0 && before.existingTables.length > 0) {
      console.log(
        `  Phát hiện bảng có sẵn (${before.existingTables.join(', ')}) – kiểm tra tương thích với baseline trước khi tiếp nhận...`
      );
    }

    const ran = await runMigrations(client, { direction: command, count });
    console.log(
      ran.length === 0
        ? '\n  Không có migration nào cần chạy.'
        : `\n  ✔ Đã ${command === 'up' ? 'chạy' : 'lùi'} ${ran.length} migration: ${ran.join(', ')}`
    );
    const after = await getMigrationStatus(client);
    const ok = printStatus(after);
    // Sau "down", còn migration chưa chạy là điều bình thường.
    return command === 'down' ? 0 : ok ? 0 : 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    if (err instanceof UsageError) {
      console.error(err.message);
    } else if (
      err instanceof MigrationGuardError ||
      err instanceof EnvConfigError ||
      (err instanceof Error && err.name === 'DatabaseConfigError')
    ) {
      console.error(`\n${err.message}`);
    } else if (err instanceof Error && err.name === 'SchemaMismatchError') {
      // Lỗi ném từ file migration (được nạp qua jiti nên không so sánh bằng instanceof).
      console.error(`\n✘ ${err.message}`);
      console.error('\nKhông có thay đổi nào được ghi vào database (giao dịch đã rollback).');
    } else {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`\n✘ Migration thất bại: ${message}`);
      console.error('Giao dịch đã rollback; trạng thái migration giữ nguyên như trước khi chạy.');
    }
    process.exit(1);
  });
