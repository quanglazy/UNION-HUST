/**
 * Kiểm tra database sẵn sàng cho ứng dụng (B1-T3) – chạy MỘT LẦN khi khởi tạo, không chạy mỗi request.
 *
 * Ứng dụng KHÔNG tự tạo hay sửa schema và KHÔNG tự migrate. Nếu:
 *   - chưa có bảng pgmigrations (chưa migrate),
 *   - còn migration chưa chạy,
 *   - database có migration mà mã nguồn không biết (database mới hơn mã nguồn),
 *   - schema thực tế khác schema mong đợi,
 * thì ném DatabaseSchemaError và ứng dụng từ chối hoạt động.
 * Chỉ ĐỌC catalog và bảng pgmigrations.
 */
import { DatabaseSchemaError } from './errors.ts';
import { MIGRATION_MANIFEST } from './migrationManifest.ts';
import { diffSchema, inspectSchema, type Queryable } from './schemaCheck.ts';
import { EXPECTED_SCHEMA, TRACKED_TABLES } from './schema/expected.ts';

const MIGRATIONS_TABLE = 'pgmigrations';
const HINT = 'Chạy "bun run db:migrate" (xem docs/DATABASE.md). Ứng dụng không tự migrate.';

export interface DatabaseReadiness {
  appliedMigrations: string[];
}

export async function checkDatabaseReadiness(db: Queryable): Promise<DatabaseReadiness> {
  const tableRes = await db.query('SELECT to_regclass($1) IS NOT NULL AS exists', [
    MIGRATIONS_TABLE,
  ]);
  if (!tableRes.rows[0]?.exists) {
    throw new DatabaseSchemaError('Database chưa được migrate (không có bảng pgmigrations).', [
      HINT,
    ]);
  }

  const appliedRes = await db.query(`SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY run_on, id`);
  const applied = appliedRes.rows.map((r) => String(r.name));
  const appliedSet = new Set(applied);
  const known = new Set(MIGRATION_MANIFEST);

  const problems: string[] = [];
  const pending = MIGRATION_MANIFEST.filter((name) => !appliedSet.has(name));
  if (pending.length > 0) {
    problems.push(`Còn ${pending.length} migration chưa chạy: ${pending.join(', ')}. ${HINT}`);
  }
  const unknown = applied.filter((name) => !known.has(name));
  if (unknown.length > 0) {
    problems.push(
      `Database có migration mà mã nguồn hiện tại không có: ${unknown.join(', ')} ` +
        '(database mới hơn mã nguồn hoặc migration đã bị xóa).'
    );
  }
  if (problems.length > 0) {
    throw new DatabaseSchemaError('Trạng thái migration không khớp với mã nguồn.', problems);
  }

  const differences = diffSchema(EXPECTED_SCHEMA, await inspectSchema(db, TRACKED_TABLES));
  if (differences.length > 0) {
    throw new DatabaseSchemaError(
      'Schema database không khớp với schema mong đợi (có thể đã bị sửa tay).',
      differences
    );
  }

  return { appliedMigrations: applied };
}
