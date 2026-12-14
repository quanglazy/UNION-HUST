import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/**
 * Cấu hình biến môi trường phía server (B1-T1).
 *
 * Nguyên tắc:
 * - Chỉ đọc và KIỂM TRA, không làm thay đổi hành vi runtime hiện có.
 * - Từ B1-T3 ứng dụng chỉ dùng PostgreSQL: thiếu DATABASE_URL thì server/db.ts báo lỗi khi khởi tạo
 *   (ở đây không coi là lỗi – production chỉ cảnh báo – để công cụ db:* vẫn chạy được).
 * - Lỗi (error) chỉ phát sinh khi một biến được đặt nhưng SAI định dạng.
 *   Thiếu sót cấu hình ở production chỉ là cảnh báo (warning) để không chặn deploy hiện tại.
 */

export type AppEnvironment = 'development' | 'test' | 'staging' | 'production';

const APP_ENVIRONMENTS: readonly AppEnvironment[] = [
  'development',
  'test',
  'staging',
  'production',
];

export interface ServerEnv {
  appEnv: AppEnvironment;
  isProduction: boolean;
  port: number;
  appUrl: string | null;
  databaseUrl: string | null;
  testDatabaseUrl: string | null;
  /** Chứng chỉ CA (PEM) cho PostgreSQL ở xa, khi nhà cung cấp yêu cầu. */
  databaseSslCa: string | null;
  /** Đường dẫn file chứng chỉ CA (PEM) – thay thế cho DATABASE_SSL_CA. */
  databaseSslCaFile: string | null;
  resendApiKey: string | null;
  emailFrom: string | null;
}

export interface ParsedServerEnv {
  env: ServerEnv;
  warnings: string[];
}

export class EnvConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(
      `Cấu hình biến môi trường không hợp lệ:\n- ${problems.join('\n- ')}`
    );
    this.name = 'EnvConfigError';
    this.problems = problems;
  }
}

type RawEnv = Record<string, string | undefined>;

function read(raw: RawEnv, key: string): string | null {
  const value = raw[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function resolveAppEnv(raw: RawEnv, problems: string[]): AppEnvironment {
  const explicit = read(raw, 'APP_ENV');
  if (explicit) {
    if ((APP_ENVIRONMENTS as readonly string[]).includes(explicit)) {
      return explicit as AppEnvironment;
    }
    problems.push(
      `APP_ENV="${explicit}" không hợp lệ. Chỉ chấp nhận: ${APP_ENVIRONMENTS.join(', ')}.`
    );
  }
  const nodeEnv = read(raw, 'NODE_ENV');
  const vercelEnv = read(raw, 'VERCEL_ENV');
  if (nodeEnv === 'test') return 'test';
  if (vercelEnv === 'production' || (!vercelEnv && nodeEnv === 'production')) {
    return 'production';
  }
  if (vercelEnv === 'preview') return 'staging';
  return 'development';
}

function parsePort(raw: RawEnv, problems: string[]): number {
  const value = read(raw, 'PORT');
  if (!value) return 3000;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push(`PORT="${value}" không hợp lệ (cần số nguyên từ 1 đến 65535).`);
    return 3000;
  }
  return port;
}

function parseHttpUrl(
  raw: RawEnv,
  key: string,
  problems: string[]
): string | null {
  const value = read(raw, key);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('protocol');
    }
    return value.replace(/\/+$/, '');
  } catch {
    problems.push(`${key} phải là URL bắt đầu bằng http:// hoặc https:// (hiện tại: "${value}").`);
    return null;
  }
}

function parsePostgresUrl(
  raw: RawEnv,
  key: string,
  problems: string[]
): { value: string; databaseName: string } | null {
  const value = read(raw, key);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
      throw new Error('protocol');
    }
    const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
    if (!url.hostname || !databaseName) {
      throw new Error('incomplete');
    }
    return { value, databaseName };
  } catch {
    problems.push(
      `${key} phải là chuỗi kết nối PostgreSQL dạng postgresql://user:password@host:port/database.`
    );
    return null;
  }
}

/** Kiểm tra cấu hình từ một bộ biến môi trường (hàm thuần, dùng được trong test). */
export function parseServerEnv(raw: RawEnv): ParsedServerEnv {
  const problems: string[] = [];
  const warnings: string[] = [];

  const appEnv = resolveAppEnv(raw, problems);
  const isProduction = appEnv === 'production';
  const port = parsePort(raw, problems);
  const appUrl = parseHttpUrl(raw, 'APP_URL', problems);
  const database = parsePostgresUrl(raw, 'DATABASE_URL', problems);
  const testDatabase = parsePostgresUrl(raw, 'TEST_DATABASE_URL', problems);
  const sqliteDbPath = read(raw, 'SQLITE_DB_PATH');
  const databaseSslCa = read(raw, 'DATABASE_SSL_CA');
  const databaseSslCaFile = read(raw, 'DATABASE_SSL_CA_FILE');
  const resendApiKey = read(raw, 'RESEND_API_KEY');
  const emailFrom = read(raw, 'EMAIL_FROM');

  if (testDatabase) {
    if (!testDatabase.databaseName.endsWith('_test')) {
      problems.push(
        `TEST_DATABASE_URL phải trỏ tới database có hậu tố "_test" (hiện tại: "${testDatabase.databaseName}") để tránh xóa nhầm dữ liệu thật khi chạy test.`
      );
    }
    if (database && database.value === testDatabase.value) {
      problems.push('TEST_DATABASE_URL không được trùng với DATABASE_URL.');
    }
  }

  if (databaseSslCa && databaseSslCaFile) {
    problems.push('Chỉ đặt một trong hai biến DATABASE_SSL_CA hoặc DATABASE_SSL_CA_FILE.');
  }

  if (isProduction && testDatabase) {
    problems.push('Không được đặt TEST_DATABASE_URL trên môi trường production.');
  }

  if (resendApiKey && !emailFrom) {
    warnings.push(
      'Đã có RESEND_API_KEY nhưng thiếu EMAIL_FROM: email sẽ gửi từ địa chỉ mặc định onboarding@resend.dev.'
    );
  }

  if (sqliteDbPath) {
    warnings.push(
      'SQLITE_DB_PATH không còn được sử dụng (từ B1-T3 ứng dụng chỉ dùng PostgreSQL). Có thể xóa biến này.'
    );
  }

  if (isProduction) {
    if (!database) {
      warnings.push(
        'Production chưa cấu hình DATABASE_URL (PostgreSQL): ứng dụng sẽ không khởi động được.'
      );
    }
    if (!appUrl) {
      warnings.push(
        'Production chưa cấu hình APP_URL: liên kết trong email sẽ dựng từ header Host của request.'
      );
    }
    if (!resendApiKey) {
      warnings.push(
        'Production chưa cấu hình RESEND_API_KEY: chưa thể gửi email xác minh và đặt lại mật khẩu.'
      );
    }
  }

  if (problems.length > 0) {
    throw new EnvConfigError(problems);
  }

  return {
    env: {
      appEnv,
      isProduction,
      port,
      appUrl,
      databaseUrl: database?.value ?? null,
      testDatabaseUrl: testDatabase?.value ?? null,
      databaseSslCa,
      databaseSslCaFile,
      resendApiKey,
      emailFrom,
    },
    warnings,
  };
}

let cachedEnv: ParsedServerEnv | null = null;

/**
 * Nạp file .env (nếu có) vào process.env rồi kiểm tra cấu hình.
 * Biến đã có sẵn trong môi trường hệ thống/Vercel luôn được ưu tiên hơn giá trị trong .env.
 */
export function loadServerEnv(options?: { envFile?: string }): ParsedServerEnv {
  if (cachedEnv) return cachedEnv;
  const envFile = options?.envFile ?? path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile, quiet: true });
  }
  cachedEnv = parseServerEnv(process.env);
  return cachedEnv;
}

/** Ẩn mật khẩu trong chuỗi kết nối khi in ra log. */
export function maskConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    if (url.password) url.password = '****';
    return url.toString();
  } catch {
    return '[chuỗi kết nối không hợp lệ]';
  }
}
