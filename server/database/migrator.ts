/**
 * Điều phối migration PostgreSQL bằng node-pg-migrate, kèm các lớp bảo vệ (B1-T2).
 *
 * Lớp bảo vệ (kiểm tra TRƯỚC khi mở kết nối):
 *   1. Từ chối mọi lệnh khi môi trường là production (APP_ENV / NODE_ENV / VERCEL_ENV) hoặc đang
 *      chạy trên Vercel (VERCEL=1). B1 chưa có quy trình migrate production đã được phê duyệt.
 *   2. Máy chủ không phải localhost: bắt buộc --allow-remote VÀ --confirm-database=<tên database>.
 *   3. Target "test": tên database phải kết thúc bằng "_test" và khác database dev.
 *   4. Lệnh "down" (có thể xóa bảng/dữ liệu): chỉ cho phép trên database "_test", trừ khi có
 *      --allow-destructive.
 * Sau khi kết nối: xác nhận current_database() đúng tên đã kiểm tra.
 *
 * Migration luôn chạy trong MỘT giao dịch (singleTransaction) và có advisory lock của
 * node-pg-migrate để hai tiến trình không migrate cùng lúc.
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { runner } from 'node-pg-migrate';
import type { ServerEnv } from '../config/env.ts';
import {
  isSameDatabase,
  resolveDatabaseTarget,
  pgConfigFor,
  type DatabaseTarget,
} from './targets.ts';
import { diffSchema, inspectSchema, listExistingTables, type Queryable } from './schemaCheck.ts';
import { EXPECTED_SCHEMA, TRACKED_TABLES } from './schema/expected.ts';

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, 'migrations');
export const MIGRATIONS_TABLE = 'pgmigrations';
const MIGRATION_FILE_PATTERN = /^(\d{17})_([a-z0-9]+(?:-[a-z0-9]+)*)\.ts$/;

export type MigrationCommand = 'up' | 'down' | 'status';

export interface MigrationGuardOptions {
  allowRemote?: boolean;
  confirmDatabase?: string;
  allowDestructive?: boolean;
}

export class MigrationGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationGuardError';
  }
}

/** Ném MigrationGuardError nếu lệnh không được phép chạy trên target này. Không mở kết nối. */
export function assertMigrationAllowed(input: {
  env: ServerEnv;
  raw?: NodeJS.ProcessEnv;
  target: DatabaseTarget;
  command: MigrationCommand;
  options?: MigrationGuardOptions;
}): void {
  const { env, target, command } = input;
  const raw = input.raw ?? process.env;
  const options = input.options ?? {};

  if (env.isProduction || raw.VERCEL_ENV?.trim() === 'production') {
    throw new MigrationGuardError(
      'Từ chối: môi trường hiện tại là PRODUCTION. Công cụ migration của B1 không được phép ' +
        'kết nối hay thay đổi database production. Cần quy trình migrate production riêng được phê duyệt.'
    );
  }
  if (raw.VERCEL?.trim() === '1') {
    throw new MigrationGuardError(
      'Từ chối: phát hiện môi trường Vercel (VERCEL=1). Không chạy migration trong build/runtime Vercel.'
    );
  }

  if (!target.isLocal) {
    if (!options.allowRemote) {
      throw new MigrationGuardError(
        `Từ chối: database "${target.databaseName}" nằm trên máy chủ ở xa (${target.host}). ` +
          'Chỉ chạy khi chắc chắn KHÔNG phải production, bằng cách thêm ' +
          `--allow-remote --confirm-database=${target.databaseName}.`
      );
    }
    if (options.confirmDatabase !== target.databaseName) {
      throw new MigrationGuardError(
        `Từ chối: cần xác nhận tên database ở xa bằng --confirm-database=${target.databaseName}.`
      );
    }
  }

  if (target.name === 'test') {
    if (!target.databaseName.endsWith('_test')) {
      throw new MigrationGuardError(
        `Từ chối: database kiểm thử "${target.databaseName}" phải có tên kết thúc bằng "_test".`
      );
    }
    const dev = resolveDatabaseTarget('dev', env, raw);
    if (isSameDatabase(dev, target)) {
      throw new MigrationGuardError(
        'Từ chối: database kiểm thử trùng với database dev. Cần một database kiểm thử riêng.'
      );
    }
  }

  if (command === 'down' && !target.databaseName.endsWith('_test') && !options.allowDestructive) {
    throw new MigrationGuardError(
      `Từ chối: "down" có thể xóa bảng và dữ liệu. Chỉ chạy trên database kiểm thử (tên kết thúc "_test"); ` +
        `database hiện tại là "${target.databaseName}". Nếu thật sự muốn hủy dữ liệu trên database cục bộ ` +
        'không phải production, thêm --allow-destructive.'
    );
  }
}

/** Mở kết nối tới target và xác nhận đúng database. Người gọi chịu trách nhiệm client.end(). */
export async function connectToTarget(target: DatabaseTarget): Promise<pg.Client> {
  const client = new pg.Client({
    ...pgConfigFor(target),
    connectionTimeoutMillis: 5000,
    application_name: 'union-hust-migrate',
  });
  await client.connect();
  try {
    const res = await client.query<{ db: string }>('SELECT current_database() AS db');
    const actual = res.rows[0]?.db;
    if (actual !== target.databaseName) {
      throw new MigrationGuardError(
        `Từ chối: đã kết nối tới database "${actual}", không phải "${target.databaseName}" như cấu hình.`
      );
    }
  } catch (err) {
    await client.end().catch(() => undefined);
    throw err;
  }
  return client;
}

/** Tên các migration (không đuôi .ts) theo thứ tự chạy. */
export function listMigrationNames(dir: string = MIGRATIONS_DIR): string[] {
  return fs
    .readdirSync(dir)
    .filter((file) => MIGRATION_FILE_PATTERN.test(file))
    .sort()
    .map((file) => file.replace(/\.ts$/, ''));
}

export interface MigrationLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

const defaultLogger: MigrationLogger = {
  info: (m) => console.log(`  ${m}`),
  warn: (m) => console.warn(`  ${m}`),
  error: (m) => console.error(`  ${m}`),
};

export const silentLogger: MigrationLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface RunMigrationsOptions {
  direction: 'up' | 'down';
  /** up: mặc định chạy hết; down: mặc định 1 migration. */
  count?: number;
  logger?: MigrationLogger;
}

/** Chạy migration trên một client đã kết nối (và đã qua assertMigrationAllowed). */
export async function runMigrations(
  client: pg.Client,
  options: RunMigrationsOptions
): Promise<string[]> {
  const logger = options.logger ?? defaultLogger;
  const count =
    options.count ?? (options.direction === 'up' ? Number.POSITIVE_INFINITY : 1);
  const result = await runner({
    dbClient: client,
    dir: MIGRATIONS_DIR,
    // Bỏ qua mọi file KHÔNG đúng mẫu <17 chữ số>_<ten-migration>.ts (khớp listMigrationNames()).
    ignorePattern: '(?!\\d{17}_[a-z0-9]+(?:-[a-z0-9]+)*\\.ts$).*',
    migrationsTable: MIGRATIONS_TABLE,
    direction: options.direction,
    count,
    singleTransaction: true,
    checkOrder: true,
    logger: { ...logger, debug: () => undefined },
  });
  return result.map((m) => m.name);
}

export interface MigrationStatus {
  migrationsTableExists: boolean;
  applied: { name: string; runOn: string }[];
  pending: string[];
  /** Đã ghi nhận trong database nhưng không còn file migration tương ứng. */
  missingFiles: string[];
  /** Bảng auth đang tồn tại (kể cả khi chưa migrate – do cơ chế tự tạo bảng cũ). */
  existingTables: string[];
  /** null = không kiểm tra (còn migration chưa chạy); [] = schema khớp. */
  schemaDifferences: string[] | null;
}

/** Đọc trạng thái migration. CHỈ ĐỌC: không tạo bảng pgmigrations. */
export async function getMigrationStatus(db: Queryable): Promise<MigrationStatus> {
  const files = listMigrationNames();
  const tableRes = await db.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [
    MIGRATIONS_TABLE,
  ]);
  const migrationsTableExists = Boolean(tableRes.rows[0]?.exists);

  let applied: { name: string; runOn: string }[] = [];
  if (migrationsTableExists) {
    const res = await db.query(
      `SELECT name, to_char(run_on, 'YYYY-MM-DD HH24:MI:SS') AS run_on
         FROM ${MIGRATIONS_TABLE} ORDER BY run_on, id`
    );
    applied = res.rows.map((r) => ({ name: String(r.name), runOn: String(r.run_on) }));
  }

  const appliedNames = new Set(applied.map((a) => a.name));
  const pending = files.filter((f) => !appliedNames.has(f));
  const missingFiles = applied.map((a) => a.name).filter((n) => !files.includes(n));
  const existingTables = await listExistingTables(db, TRACKED_TABLES);

  let schemaDifferences: string[] | null = null;
  if (pending.length === 0 && missingFiles.length === 0) {
    schemaDifferences = diffSchema(EXPECTED_SCHEMA, await inspectSchema(db, TRACKED_TABLES));
  }

  return { migrationsTableExists, applied, pending, missingFiles, existingTables, schemaDifferences };
}

/** Tạo file migration mới (không kết nối database). Trả về đường dẫn file. */
export function createMigrationFile(name: string, now: Date = new Date()): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new MigrationGuardError(
      `Tên migration "${name}" không hợp lệ. Dùng chữ thường, số và dấu gạch ngang, ví dụ: add-friendships.`
    );
  }
  const prefix = now.toISOString().replace(/\D/g, '');
  const existing = listMigrationNames();
  const last = existing[existing.length - 1];
  if (last && last.slice(0, 17) >= prefix) {
    throw new MigrationGuardError(
      `Tiền tố thời gian ${prefix} không lớn hơn migration cuối "${last}". Kiểm tra đồng hồ hệ thống.`
    );
  }
  const file = path.join(MIGRATIONS_DIR, `${prefix}_${name}.ts`);
  const template = `/**
 * Migration: ${name}
 * Mô tả thay đổi, lý do, và ảnh hưởng tới dữ liệu hiện có.
 * Nhớ cập nhật server/database/schema/expected.ts nếu thay đổi các bảng được theo dõi.
 * Nhớ thêm tên migration này vào server/database/migrationManifest.ts (ứng dụng kiểm tra danh sách đó khi khởi động).
 */
import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(\`\`);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(\`\`);
}
`;
  fs.writeFileSync(file, template, { flag: 'wx' });
  return file;
}
