/**
 * Lỗi của tầng database (B1-T3). Thông điệp KHÔNG chứa mật khẩu hay chuỗi kết nối.
 * Thông điệp chi tiết chỉ dùng cho log máy chủ / dòng lệnh; API trả thông báo chung.
 */

/** Thiếu hoặc sai cấu hình kết nối (DATABASE_URL, TLS, CA...). */
export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseConfigError';
  }
}

/** Không kết nối được PostgreSQL (máy chủ tắt, sai thông tin đăng nhập, lỗi TLS...). */
export class DatabaseUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DatabaseUnavailableError';
  }
}

/** Database chưa migrate, thiếu migration hoặc schema không khớp với mã nguồn. */
export class DatabaseSchemaError extends Error {
  readonly problems: string[];

  constructor(message: string, problems: string[]) {
    super(`${message}\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'DatabaseSchemaError';
    this.problems = problems;
  }
}

/** Email đã tồn tại (vi phạm unique users_email_key, kể cả khi đăng ký đồng thời). */
export class DuplicateEmailError extends Error {
  constructor() {
    super('Email đã được đăng ký.');
    this.name = 'DuplicateEmailError';
  }
}

const CONNECTIVITY_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);

/** Lỗi do mất kết nối / máy chủ PostgreSQL không sẵn sàng (không phải lỗi dữ liệu). */
export function isConnectivityError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '');
  if (CONNECTIVITY_CODES.has(code)) return true;
  // 08xxx: connection exception; 57P01-57P03: admin shutdown / crash shutdown / cannot connect now.
  if (/^08/.test(code) || /^57P0[123]$/.test(code)) return true;
  const message = String((err as { message?: unknown }).message ?? '');
  return /Connection terminated|timeout exceeded when trying to connect|connect ECONNREFUSED/i.test(
    message
  );
}

/**
 * Mô tả ngắn, an toàn để ghi log: tên lỗi, mã lỗi PostgreSQL và thông điệp.
 * KHÔNG dùng trường "detail" của PostgreSQL vì có thể chứa dữ liệu người dùng (ví dụ email).
 */
export function describeDatabaseError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const code = (err as { code?: unknown }).code;
  return `${err.name}${code ? ` [${String(code)}]` : ''}: ${err.message}`;
}
