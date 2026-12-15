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
 *   Thiếu sót cấu hình ở production chỉ là cảnh báo (warning) để không chặn deploy hiện tại,
 *   NGOẠI TRỪ APP_URL khi KHỞI ĐỘNG ỨNG DỤNG (B1-T7, assertAppStartupEnv – server.ts, api/index.ts):
 *   production bắt buộc có APP_URL hợp lệ vì liên kết xác minh email và đặt lại mật khẩu chỉ được dựng
 *   từ địa chỉ đáng tin cậy. Công cụ db:* không gửi email nên không cần APP_URL.
 * - EMAIL_TRANSPORT (B1-T7): "" | "resend" | "dev-outbox". "dev-outbox" chỉ dành cho máy phát triển
 *   (xem server/email.ts); ở staging/production bị bỏ qua và chỉ cảnh báo.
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
  /** B1-T7: cách gửi email đã chọn ("" = tự động). */
  emailTransport: EmailTransportSetting;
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

/** Cách gửi email do người cấu hình chọn (B1-T7). "" = tự động (Resend nếu có RESEND_API_KEY). */
export type EmailTransportSetting = '' | 'resend' | 'dev-outbox';
const EMAIL_TRANSPORT_SETTINGS: readonly string[] = ['resend', 'dev-outbox'];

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

/** Môi trường ứng dụng, không ném lỗi (APP_ENV sai ⇒ suy ra như khi để trống). Dùng lúc chạy. */
export function resolveAppEnvironment(raw: RawEnv = process.env): AppEnvironment {
  return resolveAppEnv(raw, []);
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Tên máy loopback (localhost, 127.0.0.1, ::1) – chỉ trỏ về chính máy đang chạy. */
export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
}

/**
 * APP_URL hợp lệ (B1-T7): http(s)://host[:port], có thể có "/" cuối; không chứa thông tin đăng nhập,
 * đường dẫn con, query hay fragment (liên kết email = APP_URL + "/verify-email?token=…").
 * Trả về origin chuẩn hóa (không có "/" cuối) hoặc null nếu không hợp lệ.
 */
export function parseAppUrlValue(value: string | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== '/' && url.pathname !== '') return null;
    if (!/^https?:\/\/[^/?#]+\/?$/i.test(trimmed)) return null;
    return url.origin;
  } catch {
    return null;
  }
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

function parseAppUrl(raw: RawEnv, problems: string[]): string | null {
  const value = read(raw, 'APP_URL');
  if (!value) return null;
  const origin = parseAppUrlValue(value);
  if (!origin) {
    problems.push(
      `APP_URL phải là URL gốc dạng http(s)://tên-miền[:cổng], không có đường dẫn con, query, fragment hay thông tin đăng nhập (hiện tại: "${value}").`
    );
  }
  return origin;
}

function parseEmailTransport(raw: RawEnv, problems: string[]): EmailTransportSetting {
  const value = read(raw, 'EMAIL_TRANSPORT');
  if (!value) return '';
  if (EMAIL_TRANSPORT_SETTINGS.includes(value)) return value as EmailTransportSetting;
  problems.push(
    `EMAIL_TRANSPORT="${value}" không hợp lệ. Để trống, hoặc chọn: ${EMAIL_TRANSPORT_SETTINGS.join(', ')}.`
  );
  return '';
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
  const appUrl = parseAppUrl(raw, problems);
  const database = parsePostgresUrl(raw, 'DATABASE_URL', problems);
  const testDatabase = parsePostgresUrl(raw, 'TEST_DATABASE_URL', problems);
  const sqliteDbPath = read(raw, 'SQLITE_DB_PATH');
  const databaseSslCa = read(raw, 'DATABASE_SSL_CA');
  const databaseSslCaFile = read(raw, 'DATABASE_SSL_CA_FILE');
  const resendApiKey = read(raw, 'RESEND_API_KEY');
  const emailFrom = read(raw, 'EMAIL_FROM');
  const emailTransport = parseEmailTransport(raw, problems);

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
    // B1-T7: thiếu APP_URL ⇒ server ứng dụng từ chối khởi động (assertAppStartupEnv); ở đây chỉ cảnh báo
    // để công cụ db:* vẫn chạy.
    if (!read(raw, 'APP_URL')) {
      warnings.push(
        'Production chưa cấu hình APP_URL: server ứng dụng sẽ từ chối khởi động (bắt buộc từ B1-T7).'
      );
    } else if (appUrl && appUrl.startsWith('http:')) {
      // B1-T7.1: production bắt buộc https://. Ngoại lệ DUY NHẤT: chạy bản build production ngay trên máy
      // (npm start, không phải Vercel) với APP_URL loopback (localhost/127.0.0.1/[::1]) – liên kết khi đó
      // chỉ mở được trên chính máy đó. Trên Vercel (VERCEL/VERCEL_ENV) không có ngoại lệ.
      const onVercel = Boolean(read(raw, 'VERCEL') || read(raw, 'VERCEL_ENV'));
      if (onVercel || !isLoopbackHostname(new URL(appUrl).hostname)) {
        problems.push(`APP_URL trên production phải dùng https:// (hiện tại: "${appUrl}").`);
      }
    }
    if (!resendApiKey) {
      warnings.push(
        'Production chưa cấu hình RESEND_API_KEY: chưa thể gửi email xác minh và đặt lại mật khẩu.'
      );
    }
  }

  if (emailTransport === 'dev-outbox' && (appEnv === 'staging' || appEnv === 'production')) {
    warnings.push(
      `EMAIL_TRANSPORT="dev-outbox" bị bỏ qua trên môi trường ${appEnv} (chỉ dùng trên máy phát triển).`
    );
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
      emailTransport,
    },
    warnings,
  };
}

export const APP_URL_REQUIRED_MESSAGE =
  'Production bắt buộc cấu hình APP_URL (ví dụ https://union-hust.vercel.app) để dựng liên kết xác minh email và đặt lại mật khẩu từ địa chỉ đáng tin cậy.';

/**
 * B1-T7: điều kiện để SERVER ỨNG DỤNG được khởi động (server.ts, api/index.ts) – chặt hơn parseServerEnv.
 * Production thiếu APP_URL ⇒ EnvConfigError (server.ts thoát; api/index.ts trả 503 không lộ chi tiết).
 */
export function assertAppStartupEnv(env: ServerEnv): void {
  if (env.isProduction && !env.appUrl) {
    throw new EnvConfigError([APP_URL_REQUIRED_MESSAGE]);
  }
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
