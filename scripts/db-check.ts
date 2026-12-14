/**
 * Kiểm tra kết nối PostgreSQL (B1-T1) – CHỈ ĐỌC, không tạo/sửa/xóa dữ liệu hay bảng.
 *
 * Chạy: bun run db:check   (hoặc: npx tsx scripts/db-check.ts)
 *
 * Nguồn chuỗi kết nối (xem server/database/targets.ts):
 * - Database chính: DATABASE_URL; nếu để trống (chỉ áp dụng cho công cụ db:*, ứng dụng vẫn bắt buộc DATABASE_URL)
 *   thì dựng từ POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB / POSTGRES_PORT của Docker cục bộ.
 * - Database test: TEST_DATABASE_URL; nếu để trống thì dùng union_hust_test trên cùng máy chủ Docker.
 */
import pg from 'pg';
import {
  EnvConfigError,
  loadServerEnv,
  maskConnectionString,
} from '../server/config/env.ts';
import {
  resolveDatabaseTarget,
  pgConfigFor,
  type DatabaseTarget,
} from '../server/database/targets.ts';

async function checkTarget(target: DatabaseTarget): Promise<boolean> {
  console.log(`\n▶ ${target.label}`);
  console.log(`  Nguồn cấu hình : ${target.source}`);
  console.log(`  Kết nối tới    : ${maskConnectionString(target.connectionString)}`);

  let client: pg.Client;
  try {
    // Máy chủ cloud: bắt buộc TLS có xác thực chứng chỉ (hỗ trợ CA riêng). Docker cục bộ: không TLS.
    client = new pg.Client({ ...pgConfigFor(target), connectionTimeoutMillis: 5000 });
  } catch (err) {
    console.log(`  ✘ Cấu hình kết nối không hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }

  try {
    await client.connect();
    const info = await client.query<{
      db: string;
      usr: string;
      version: string;
      server_time: string;
      tables: string;
    }>(
      `SELECT current_database() AS db,
              current_user AS usr,
              current_setting('server_version') AS version,
              now()::text AS server_time,
              (SELECT count(*) FROM information_schema.tables
                WHERE table_schema = 'public')::text AS tables`
    );
    const row = info.rows[0];
    console.log(`  ✔ Kết nối thành công`);
    console.log(`    Database       : ${row.db}`);
    console.log(`    User           : ${row.usr}`);
    console.log(`    PostgreSQL     : ${row.version}`);
    console.log(`    Giờ máy chủ    : ${row.server_time}`);
    console.log(`    Số bảng public : ${row.tables}`);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`  ✘ Không thể kết nối: ${message}`);
    if (target.isLocal) {
      console.log('    Gợi ý: chạy "bun run db:up" và kiểm tra Docker Desktop đang hoạt động.');
    }
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function main() {
  const { env } = loadServerEnv();

  const targets: DatabaseTarget[] = [resolveDatabaseTarget('dev', env)];
  if (!env.isProduction) {
    targets.push(resolveDatabaseTarget('test', env));
  }

  console.log(`UNION HUST – kiểm tra kết nối PostgreSQL (APP_ENV=${env.appEnv})`);
  let allOk = true;
  for (const target of targets) {
    const ok = await checkTarget(target);
    allOk = allOk && ok;
  }
  console.log(allOk ? '\nKết quả: TẤT CẢ KẾT NỐI ĐẠT' : '\nKết quả: CÓ KẾT NỐI THẤT BẠI');
  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  if (err instanceof EnvConfigError) {
    console.error(err.message);
  } else {
    console.error('Lỗi không mong đợi khi kiểm tra kết nối:', err);
  }
  process.exit(1);
});
