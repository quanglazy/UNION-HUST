/**
 * Kiểm tra kết nối PostgreSQL (B1-T1) – CHỈ ĐỌC, không tạo/sửa/xóa dữ liệu hay bảng.
 *
 * Chạy: bun run db:check   (hoặc: npx tsx scripts/db-check.ts)
 *
 * Nguồn chuỗi kết nối:
 * - Database chính: DATABASE_URL; nếu để trống (giai đoạn chuyển tiếp, app vẫn dùng SQLite)
 *   thì dựng từ POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB / POSTGRES_PORT của Docker cục bộ.
 * - Database test: TEST_DATABASE_URL; nếu để trống thì dùng union_hust_test trên cùng máy chủ Docker.
 */
import pg from 'pg';
import {
  EnvConfigError,
  loadServerEnv,
  maskConnectionString,
} from '../server/config/env.ts';

interface Target {
  label: string;
  url: string;
  source: string;
}

function isLocalHost(connectionString: string): boolean {
  const host = new URL(connectionString).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function dockerUrl(databaseName: string): string {
  const user = encodeURIComponent(process.env.POSTGRES_USER?.trim() || 'union');
  const password = encodeURIComponent(
    process.env.POSTGRES_PASSWORD?.trim() || 'union_dev_password'
  );
  const port = process.env.POSTGRES_PORT?.trim() || '5432';
  return `postgresql://${user}:${password}@localhost:${port}/${databaseName}`;
}

async function checkTarget(target: Target): Promise<boolean> {
  console.log(`\n▶ ${target.label}`);
  console.log(`  Nguồn cấu hình : ${target.source}`);
  console.log(`  Kết nối tới    : ${maskConnectionString(target.url)}`);

  const client = new pg.Client({
    connectionString: target.url,
    connectionTimeoutMillis: 5000,
    // Máy chủ cloud: bắt buộc TLS có xác thực chứng chỉ. Docker cục bộ: không dùng TLS.
    ssl: isLocalHost(target.url) ? false : { rejectUnauthorized: true },
  });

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
    if (isLocalHost(target.url)) {
      console.log('    Gợi ý: chạy "bun run db:up" và kiểm tra Docker Desktop đang hoạt động.');
    }
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function main() {
  const { env } = loadServerEnv();

  const targets: Target[] = [
    env.databaseUrl
      ? { label: 'Database chính', url: env.databaseUrl, source: 'DATABASE_URL' }
      : {
          label: 'Database chính (Docker cục bộ)',
          url: dockerUrl(process.env.POSTGRES_DB?.trim() || 'union_hust_dev'),
          source:
            'POSTGRES_* (DATABASE_URL đang để trống – ứng dụng vẫn dùng SQLite tới B1-T3)',
        },
  ];

  if (!env.isProduction) {
    targets.push(
      env.testDatabaseUrl
        ? { label: 'Database kiểm thử', url: env.testDatabaseUrl, source: 'TEST_DATABASE_URL' }
        : {
            label: 'Database kiểm thử (Docker cục bộ)',
            url: dockerUrl('union_hust_test'),
            source: 'POSTGRES_* + union_hust_test',
          }
    );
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
