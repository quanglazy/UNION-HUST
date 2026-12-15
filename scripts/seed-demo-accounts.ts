/**
 * Tạo 10 tài khoản demo (@demo.hust.edu.vn) trên database Neon.
 *
 * Chạy:
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:demo                     # dry-run (mặc định, không ghi)
 *   SEED_DATABASE_URL="postgresql://..." bun run seed:demo -- --confirm-production   # ghi thật
 *
 * Bảo vệ: CHỈ đọc SEED_DATABASE_URL (không đọc DATABASE_URL / .env); host phải là Neon (*.neon.tech),
 * tên database phải là "neondb"; chỉ ghi khi có --confirm-production. Không in chuỗi kết nối.
 * Mật khẩu chung được lưu ở DEMO_ACCOUNTS.local.md (đã nằm trong .gitignore).
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { caSourceFromEnv, resolvePostgresConnection } from '../server/database/connection.ts';
import { DEMO_ACCOUNTS, generateDemoPassword, seedDemoAccounts, validateDemoSpecs } from '../server/demo/demoAccounts.ts';

const CREDENTIALS_FILE = path.resolve(import.meta.dirname, '..', 'DEMO_ACCOUNTS.local.md');
const PASSWORD_LINE = /^Mật khẩu chung: `([^`]+)`/m;

export function assertNeonTarget(raw: string | undefined): { host: string; databaseName: string } {
  if (!raw || !raw.trim()) throw new Error('Thiếu biến môi trường SEED_DATABASE_URL. Dừng.');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('SEED_DATABASE_URL không phải chuỗi kết nối hợp lệ. Dừng.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw new Error('SEED_DATABASE_URL phải là postgres://. Dừng.');
  const host = url.hostname.toLowerCase();
  if (!host.endsWith('.neon.tech')) throw new Error('Host không thuộc Neon (*.neon.tech). Dừng.');
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (databaseName !== 'neondb') throw new Error('Tên database phải là "neondb". Dừng.');
  return { host, databaseName };
}

function loadOrCreatePassword(): { password: string; existed: boolean } {
  if (fs.existsSync(CREDENTIALS_FILE)) {
    const m = PASSWORD_LINE.exec(fs.readFileSync(CREDENTIALS_FILE, 'utf8'));
    if (!m) throw new Error('DEMO_ACCOUNTS.local.md đã có nhưng không đọc được mật khẩu. Dừng (không ghi đè).');
    return { password: m[1], existed: true };
  }
  return { password: generateDemoPassword(), existed: false };
}

function writeCredentials(password: string): void {
  const rows = DEMO_ACCOUNTS.map((a, i) => `| ${i + 1} | ${a.fullName} | ${a.email} |`).join('\n');
  fs.writeFileSync(
    CREDENTIALS_FILE,
    `# Tài khoản demo UNION HUST (BÍ MẬT – không commit)\n\nMật khẩu chung: \`${password}\`\n\n| # | Họ tên | Email |\n|---|--------|-------|\n${rows}\n`,
    { encoding: 'utf8', flag: 'wx' }
  );
}

async function main(): Promise<void> {
  if (process.argv.includes('--init-credentials')) {
    if (fs.existsSync(CREDENTIALS_FILE)) throw new Error('DEMO_ACCOUNTS.local.md đã tồn tại, giữ nguyên.');
    writeCredentials(generateDemoPassword());
    console.log('Đã tạo DEMO_ACCOUNTS.local.md (chưa ghi database).');
    return;
  }
  const confirm = process.argv.includes('--confirm-production');
  const raw = process.env.SEED_DATABASE_URL;
  const target = assertNeonTarget(raw);
  validateDemoSpecs();
  console.log(`Đích: ${target.databaseName} @ ${target.host}  |  chế độ: ${confirm ? 'GHI THẬT' : 'DRY-RUN (không ghi)'}`);

  const { password, existed } = loadOrCreatePassword();
  // Ghi file thông tin đăng nhập TRƯỚC khi commit để không bao giờ mất mật khẩu.
  if (confirm && !existed) writeCredentials(password);

  const resolved = resolvePostgresConnection(raw!.trim(), caSourceFromEnv(process.env));
  const client = new pg.Client({ connectionString: resolved.connectionString, ssl: resolved.ssl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const info = await client.query<{ db: string }>('SELECT current_database() AS db');
    if (info.rows[0].db !== 'neondb') throw new Error('Database thực tế không phải neondb. Dừng.');
    const result = await seedDemoAccounts(client, password, { dryRun: !confirm });
    console.log(`${confirm ? 'Đã tạo' : 'Sẽ tạo'}: ${result.created.length}  |  bỏ qua (đã tồn tại): ${result.skipped.length}`);
    for (const e of result.created) console.log(`  + ${e}`);
    for (const e of result.skipped) console.log(`  = ${e}`);
    if (confirm) console.log(`Thông tin đăng nhập: ${path.basename(CREDENTIALS_FILE)}`);
    else console.log('Dry-run xong. Thêm --confirm-production để ghi thật.');
  } finally {
    await client.end();
  }
}

if (import.meta.main ?? process.argv[1]?.endsWith('seed-demo-accounts.ts')) {
  main().catch((err) => {
    console.error(`LỖI: ${err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/\S+/g, '[ẩn]') : 'không xác định'}`);
    process.exit(1);
  });
}
