/**
 * Chuẩn hóa cấu hình kết nối PostgreSQL và chính sách TLS (B1-T3).
 * Dùng chung cho ứng dụng (server/db.ts) và công cụ dòng lệnh (db-check, db-migrate).
 *
 * Chính sách:
 * - localhost / 127.0.0.1 / ::1 (Docker cục bộ): không dùng TLS.
 * - Máy chủ ở xa: BẮT BUỘC TLS + xác thực chứng chỉ (rejectUnauthorized: true, kiểm tra hostname).
 *   KHÔNG BAO GIỜ dùng rejectUnauthorized: false.
 * - CA riêng của nhà cung cấp: DATABASE_SSL_CA (nội dung PEM) hoặc DATABASE_SSL_CA_FILE (đường dẫn),
 *   hoặc tham số sslrootcert=<đường dẫn> trong chuỗi kết nối.
 *
 * Thư viện pg cho tham số trong chuỗi kết nối GHI ĐÈ tùy chọn ssl truyền vào (ví dụ sslmode=no-verify
 * sẽ tắt xác thực chứng chỉ). Vì vậy mọi tham số ssl* / uselibpqcompat bị tách khỏi chuỗi kết nối;
 * giá trị không an toàn bị từ chối thay vì âm thầm bỏ qua.
 */
import fs from 'node:fs';
import type { ConnectionOptions } from 'node:tls';
import { DatabaseConfigError } from './errors.ts';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const INSECURE_SSLMODES = new Set(['disable', 'allow', 'no-verify']);
const SECURE_SSLMODES = new Set(['prefer', 'require', 'verify-ca', 'verify-full']);

export interface CaSource {
  /** Nội dung PEM (cho phép "\n" dạng chữ, tiện đặt trong biến môi trường một dòng). */
  databaseSslCa?: string | null;
  /** Đường dẫn file PEM. */
  databaseSslCaFile?: string | null;
}

export interface PostgresConnectionConfig {
  /** Chuỗi kết nối đã bỏ các tham số ssl* (mật khẩu vẫn còn – không được in ra). */
  connectionString: string;
  ssl: false | ConnectionOptions;
  host: string;
  port: string;
  databaseName: string;
  isLocal: boolean;
  /** Mô tả an toàn để ghi log: "<database> @ <host>:<port> (TLS ...)". */
  label: string;
}

function readCaFile(filePath: string, source: string): string {
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new DatabaseConfigError(`Không đọc được file chứng chỉ CA (${source}).`);
  }
  return validatePem(content, source);
}

function validatePem(content: string, source: string): string {
  const pem = content.includes('\\n') && !content.includes('\n') ? content.replace(/\\n/g, '\n') : content;
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    throw new DatabaseConfigError(`${source} không phải chứng chỉ PEM hợp lệ (thiếu "BEGIN CERTIFICATE").`);
  }
  return pem;
}

export function resolvePostgresConnection(
  rawConnectionString: string,
  caSource: CaSource = {}
): PostgresConnectionConfig {
  let url: URL;
  try {
    url = new URL(rawConnectionString);
  } catch {
    throw new DatabaseConfigError('DATABASE_URL không phải chuỗi kết nối hợp lệ.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new DatabaseConfigError('DATABASE_URL phải bắt đầu bằng postgres:// hoặc postgresql://.');
  }
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!url.hostname || !databaseName) {
    throw new DatabaseConfigError('DATABASE_URL phải có máy chủ (host) và tên database.');
  }

  const params = url.searchParams;
  const sslmode = params.get('sslmode')?.toLowerCase() ?? null;
  const sslFlag = params.get('ssl')?.toLowerCase() ?? null;
  const sslrootcert = params.get('sslrootcert');
  const hasClientCert = params.has('sslcert') || params.has('sslkey');
  for (const key of [...params.keys()]) {
    if (key.toLowerCase().startsWith('ssl') || key.toLowerCase() === 'uselibpqcompat') {
      params.delete(key);
    }
  }

  const host = url.hostname;
  const port = url.port || '5432';
  const isLocal = LOCAL_HOSTS.has(host.toLowerCase());

  if (isLocal) {
    return {
      connectionString: url.toString(),
      ssl: false,
      host,
      port,
      databaseName,
      isLocal,
      label: `${databaseName} @ ${host}:${port} (cục bộ, không TLS)`,
    };
  }

  if ((sslmode && INSECURE_SSLMODES.has(sslmode)) || sslFlag === 'false' || sslFlag === '0') {
    throw new DatabaseConfigError(
      'Kết nối PostgreSQL ở xa bắt buộc TLS có xác thực chứng chỉ. Không dùng sslmode=disable/allow/no-verify hoặc ssl=false.'
    );
  }
  if (sslmode && !SECURE_SSLMODES.has(sslmode)) {
    throw new DatabaseConfigError(`Giá trị sslmode="${sslmode}" không được hỗ trợ.`);
  }
  if (hasClientCert) {
    throw new DatabaseConfigError(
      'Chứng chỉ phía client (sslcert/sslkey) chưa được hỗ trợ. Liên hệ người phụ trách để bổ sung.'
    );
  }

  let ca: string | undefined;
  if (caSource.databaseSslCa) {
    ca = validatePem(caSource.databaseSslCa, 'DATABASE_SSL_CA');
  } else if (caSource.databaseSslCaFile) {
    ca = readCaFile(caSource.databaseSslCaFile, 'DATABASE_SSL_CA_FILE');
  } else if (sslrootcert && sslrootcert !== 'system') {
    ca = readCaFile(sslrootcert, 'sslrootcert');
  }

  return {
    connectionString: url.toString(),
    ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true },
    host,
    port,
    databaseName,
    isLocal,
    label: `${databaseName} @ ${host}:${port} (TLS, xác thực chứng chỉ${ca ? ', CA riêng' : ''})`,
  };
}

/** Đọc nguồn CA từ biến môi trường thô (khi không có ServerEnv). */
export function caSourceFromEnv(raw: NodeJS.ProcessEnv = process.env): CaSource {
  return {
    databaseSslCa: raw.DATABASE_SSL_CA?.trim() || null,
    databaseSslCaFile: raw.DATABASE_SSL_CA_FILE?.trim() || null,
  };
}
