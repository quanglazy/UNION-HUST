/**
 * Xác định database đích (dev / test) cho các công cụ dòng lệnh: db-check, db-migrate.
 *
 * - dev : DATABASE_URL; nếu để trống (ứng dụng sẽ báo lỗi, nhưng công cụ dòng lệnh vẫn chạy được)
 *         thì dựng từ POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB / POSTGRES_PORT của Docker cục bộ.
 * - test: TEST_DATABASE_URL; nếu để trống thì dùng union_hust_test trên cùng máy chủ Docker.
 *
 * Module này KHÔNG mở kết nối. Ứng dụng web không dùng module này.
 */
import type { ConnectionOptions } from 'node:tls';
import type { ServerEnv } from '../config/env.ts';
import { caSourceFromEnv, resolvePostgresConnection } from './connection.ts';

export type DatabaseTargetName = 'dev' | 'test';

export interface DatabaseTarget {
  name: DatabaseTargetName;
  label: string;
  /** Mô tả nguồn cấu hình (để in ra màn hình, không chứa mật khẩu). */
  source: string;
  connectionString: string;
  host: string;
  port: string;
  databaseName: string;
  isLocal: boolean;
}

export const DEFAULT_DEV_DATABASE = 'union_hust_dev';
export const DEFAULT_TEST_DATABASE = 'union_hust_test';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname.toLowerCase());
}

function rawValue(raw: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = raw[key]?.trim();
  return value ? value : undefined;
}

export function dockerConnectionString(
  databaseName: string,
  raw: NodeJS.ProcessEnv = process.env
): string {
  const user = encodeURIComponent(rawValue(raw, 'POSTGRES_USER') ?? 'union');
  const password = encodeURIComponent(
    rawValue(raw, 'POSTGRES_PASSWORD') ?? 'union_dev_password'
  );
  const port = rawValue(raw, 'POSTGRES_PORT') ?? '5432';
  return `postgresql://${user}:${password}@localhost:${port}/${databaseName}`;
}

function describe(
  name: DatabaseTargetName,
  label: string,
  source: string,
  connectionString: string
): DatabaseTarget {
  const url = new URL(connectionString);
  return {
    name,
    label,
    source,
    connectionString,
    host: url.hostname,
    port: url.port || '5432',
    databaseName: decodeURIComponent(url.pathname.replace(/^\//, '')),
    isLocal: isLocalHost(url.hostname),
  };
}

export function resolveDatabaseTarget(
  name: DatabaseTargetName,
  env: ServerEnv,
  raw: NodeJS.ProcessEnv = process.env
): DatabaseTarget {
  if (name === 'dev') {
    if (env.databaseUrl) {
      return describe('dev', 'Database chính', 'DATABASE_URL', env.databaseUrl);
    }
    return describe(
      'dev',
      'Database chính (Docker cục bộ)',
      'POSTGRES_* (DATABASE_URL đang để trống – ứng dụng web cần DATABASE_URL để khởi động)',
      dockerConnectionString(rawValue(raw, 'POSTGRES_DB') ?? DEFAULT_DEV_DATABASE, raw)
    );
  }

  if (env.testDatabaseUrl) {
    return describe('test', 'Database kiểm thử', 'TEST_DATABASE_URL', env.testDatabaseUrl);
  }
  return describe(
    'test',
    'Database kiểm thử (Docker cục bộ)',
    `POSTGRES_* + ${DEFAULT_TEST_DATABASE}`,
    dockerConnectionString(DEFAULT_TEST_DATABASE, raw)
  );
}

/** Cùng máy chủ + cùng cổng + cùng tên database ⇒ là một database. */
export function isSameDatabase(a: DatabaseTarget, b: DatabaseTarget): boolean {
  const normalizeHost = (h: string) => (isLocalHost(h) ? 'localhost' : h.toLowerCase());
  return (
    normalizeHost(a.host) === normalizeHost(b.host) &&
    a.port === b.port &&
    a.databaseName === b.databaseName
  );
}

/**
 * Cấu hình kết nối pg cho target: dùng chung chính sách TLS với ứng dụng
 * (cục bộ: không TLS; ở xa: bắt buộc xác thực chứng chỉ, hỗ trợ CA riêng).
 */
export function pgConfigFor(
  target: DatabaseTarget,
  raw: NodeJS.ProcessEnv = process.env
): { connectionString: string; ssl: false | ConnectionOptions } {
  const resolved = resolvePostgresConnection(target.connectionString, caSourceFromEnv(raw));
  return { connectionString: resolved.connectionString, ssl: resolved.ssl };
}
