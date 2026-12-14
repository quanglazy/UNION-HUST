/**
 * Đọc cấu trúc thực tế của các bảng trong PostgreSQL (qua pg_catalog) và so sánh với schema chuẩn.
 *
 * Dùng cho:
 * - Migration baseline: tiếp nhận schema cũ (do cơ chế tự tạo bảng trong server/db.ts tạo ra)
 *   CHỈ KHI schema đó khớp hoàn toàn; nếu lệch thì dừng và liệt kê từng khác biệt.
 * - Lệnh db:migrate:status: phát hiện schema bị sửa tay (drift) sau khi đã migrate.
 * - Kiểm thử migration.
 *
 * So sánh nghiêm ngặt: cột (kiểu, NOT NULL, mặc định, identity/generated), ràng buộc
 * (khóa chính, khóa ngoại, unique, check, exclusion), index và trigger. Cột/ràng buộc/index/trigger
 * THỪA cũng bị coi là sai lệch. Thứ tự cột không được so sánh vì không ảnh hưởng nghiệp vụ.
 *
 * Module chỉ ĐỌC catalog, không thay đổi database.
 */

export interface ColumnSpec {
  /** Kiểu theo format_type(), ví dụ: text, bigint, integer, boolean. */
  type: string;
  nullable: boolean;
  /** Biểu thức mặc định theo pg_get_expr(), ví dụ: false, '[]'::text, 0. null = không có. */
  default: string | null;
}

export interface ConstraintSpec {
  /** p = primary key, u = unique, f = foreign key, c = check, x = exclusion. */
  type: 'p' | 'u' | 'f' | 'c' | 'x';
  /** Định nghĩa theo pg_get_constraintdef(). */
  definition: string;
}

export interface TableSpec {
  columns: Record<string, ColumnSpec>;
  constraints: Record<string, ConstraintSpec>;
  /** Tên index -> định nghĩa theo pg_indexes.indexdef (đã bỏ tiền tố schema). */
  indexes: Record<string, string>;
  /** Tên trigger do người dùng tạo (không tính trigger nội bộ của khóa ngoại). */
  triggers: string[];
}

export type SchemaSpec = Record<string, TableSpec>;

/** Bảng đọc được từ database: thêm relkind (r = bảng thường, v = view, ...). */
export interface InspectedTable extends TableSpec {
  kind: string;
}

export type InspectedSchema = Record<string, InspectedTable>;

/** Tối thiểu cần có: pg.Client, pg.PoolClient hoặc pgm.db của node-pg-migrate. */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: any[] }>;
}

export class SchemaMismatchError extends Error {
  readonly differences: string[];

  constructor(message: string, differences: string[]) {
    super(`${message}\n${differences.map((d) => `  - ${d}`).join('\n')}`);
    this.name = 'SchemaMismatchError';
    this.differences = differences;
  }
}

const CONSTRAINT_TYPE_LABEL: Record<ConstraintSpec['type'], string> = {
  p: 'khóa chính',
  u: 'unique',
  f: 'khóa ngoại',
  c: 'check',
  x: 'exclusion',
};

/** Trả về danh sách bảng thường (BASE TABLE) có trong schema hiện tại, trong số các tên đưa vào. */
export async function listExistingTables(
  db: Queryable,
  tableNames: readonly string[]
): Promise<string[]> {
  const res = await db.query(
    `SELECT c.relname AS name
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relname = ANY($1::text[])
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      ORDER BY c.relname`,
    [tableNames]
  );
  return res.rows.map((r) => String(r.name));
}

function stripSchemaPrefix(indexDefinition: string): string {
  // "CREATE INDEX x ON public.sessions USING ..." -> "CREATE INDEX x ON sessions USING ..."
  return indexDefinition.replace(/ ON (?:ONLY )?(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)\./, ' ON ');
}

/** Đọc cấu trúc thực tế của các bảng có tên trong danh sách (bảng không tồn tại sẽ không có mặt). */
export async function inspectSchema(
  db: Queryable,
  tableNames: readonly string[]
): Promise<InspectedSchema> {
  const tables = await db.query(
    `SELECT c.relname AS name, c.relkind AS kind
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relname = ANY($1::text[])
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')`,
    [tableNames]
  );

  const result: InspectedSchema = {};
  for (const row of tables.rows) {
    result[row.name] = {
      columns: {},
      constraints: {},
      indexes: {},
      triggers: [],
      kind: String(row.kind),
    };
  }
  const present = Object.keys(result);
  if (present.length === 0) return result;

  const columns = await db.query(
    `SELECT c.relname AS table_name,
            a.attname AS column_name,
            pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
            a.attnotnull AS not_null,
            pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_expr,
            a.attidentity AS identity,
            a.attgenerated AS generated
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = current_schema()
        AND c.relname = ANY($1::text[])
        AND a.attnum > 0
        AND NOT a.attisdropped`,
    [present]
  );
  for (const row of columns.rows) {
    let type = String(row.type);
    if (row.identity) type += ` GENERATED ${row.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY`;
    if (row.generated) type += ' GENERATED (computed)';
    result[row.table_name].columns[row.column_name] = {
      type,
      nullable: !row.not_null,
      default: row.default_expr === null ? null : String(row.default_expr),
    };
  }

  // contype 'n' (NOT NULL lưu dạng ràng buộc từ PostgreSQL 18) đã được kiểm qua cột -> bỏ qua.
  // contype 't' (constraint trigger) được kiểm ở phần trigger.
  const constraints = await db.query(
    `SELECT c.relname AS table_name,
            co.conname AS name,
            co.contype AS type,
            pg_catalog.pg_get_constraintdef(co.oid) AS definition
       FROM pg_catalog.pg_constraint co
       JOIN pg_catalog.pg_class c ON c.oid = co.conrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relname = ANY($1::text[])
        AND co.contype IN ('p', 'u', 'f', 'c', 'x')`,
    [present]
  );
  for (const row of constraints.rows) {
    result[row.table_name].constraints[row.name] = {
      type: row.type,
      definition: String(row.definition),
    };
  }

  const indexes = await db.query(
    `SELECT tablename AS table_name, indexname AS name, indexdef AS definition
       FROM pg_catalog.pg_indexes
      WHERE schemaname = current_schema()
        AND tablename = ANY($1::text[])`,
    [present]
  );
  for (const row of indexes.rows) {
    result[row.table_name].indexes[row.name] = stripSchemaPrefix(String(row.definition));
  }

  const triggers = await db.query(
    `SELECT c.relname AS table_name, t.tgname AS name
       FROM pg_catalog.pg_trigger t
       JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema()
        AND c.relname = ANY($1::text[])
        AND NOT t.tgisinternal
      ORDER BY t.tgname`,
    [present]
  );
  for (const row of triggers.rows) {
    result[row.table_name].triggers.push(String(row.name));
  }

  return result;
}

function describeColumn(spec: ColumnSpec): string {
  return `${spec.type}${spec.nullable ? '' : ' NOT NULL'}${
    spec.default === null ? '' : ` DEFAULT ${spec.default}`
  }`;
}

/**
 * So sánh schema thực tế với schema chuẩn. Trả về danh sách khác biệt (tiếng Việt);
 * mảng rỗng nghĩa là khớp hoàn toàn.
 */
export function diffSchema(
  expected: SchemaSpec,
  actual: InspectedSchema
): string[] {
  const diffs: string[] = [];

  for (const [tableName, exp] of Object.entries(expected)) {
    const act = actual[tableName];
    if (!act) {
      diffs.push(`Thiếu bảng "${tableName}".`);
      continue;
    }
    if (act.kind !== 'r') {
      diffs.push(
        `"${tableName}" không phải bảng thường (relkind=${act.kind}); cần bảng thường (relkind=r).`
      );
    }

    for (const [col, expCol] of Object.entries(exp.columns)) {
      const actCol = act.columns[col];
      if (!actCol) {
        diffs.push(`Bảng "${tableName}": thiếu cột "${col}" (cần ${describeColumn(expCol)}).`);
        continue;
      }
      if (actCol.type !== expCol.type) {
        diffs.push(
          `Bảng "${tableName}", cột "${col}": kiểu dữ liệu là ${actCol.type}, cần ${expCol.type}.`
        );
      }
      if (actCol.nullable !== expCol.nullable) {
        diffs.push(
          `Bảng "${tableName}", cột "${col}": ${
            actCol.nullable ? 'đang cho phép NULL, cần NOT NULL' : 'đang NOT NULL, cần cho phép NULL'
          }.`
        );
      }
      if (actCol.default !== expCol.default) {
        diffs.push(
          `Bảng "${tableName}", cột "${col}": giá trị mặc định là ${
            actCol.default ?? '(không có)'
          }, cần ${expCol.default ?? '(không có)'}.`
        );
      }
    }
    for (const [col, actCol] of Object.entries(act.columns)) {
      if (!exp.columns[col]) {
        diffs.push(
          `Bảng "${tableName}": có cột thừa "${col}" (${describeColumn(actCol)}) không có trong schema chuẩn.`
        );
      }
    }

    for (const [name, expCon] of Object.entries(exp.constraints)) {
      const actCon = act.constraints[name];
      const label = CONSTRAINT_TYPE_LABEL[expCon.type];
      if (!actCon) {
        diffs.push(`Bảng "${tableName}": thiếu ràng buộc ${label} "${name}" (${expCon.definition}).`);
        continue;
      }
      if (actCon.type !== expCon.type || actCon.definition !== expCon.definition) {
        diffs.push(
          `Bảng "${tableName}": ràng buộc "${name}" là "${actCon.definition}", cần "${expCon.definition}".`
        );
      }
    }
    for (const [name, actCon] of Object.entries(act.constraints)) {
      if (!exp.constraints[name]) {
        diffs.push(
          `Bảng "${tableName}": có ràng buộc ${CONSTRAINT_TYPE_LABEL[actCon.type]} thừa "${name}" (${actCon.definition}).`
        );
      }
    }

    for (const [name, expIdx] of Object.entries(exp.indexes)) {
      const actIdx = act.indexes[name];
      if (!actIdx) {
        diffs.push(`Bảng "${tableName}": thiếu index "${name}" (${expIdx}).`);
        continue;
      }
      if (actIdx !== expIdx) {
        diffs.push(`Bảng "${tableName}": index "${name}" là "${actIdx}", cần "${expIdx}".`);
      }
    }
    for (const [name, actIdx] of Object.entries(act.indexes)) {
      if (!exp.indexes[name]) {
        diffs.push(`Bảng "${tableName}": có index thừa "${name}" (${actIdx}).`);
      }
    }

    const expTriggers = new Set(exp.triggers);
    for (const name of exp.triggers) {
      if (!act.triggers.includes(name)) diffs.push(`Bảng "${tableName}": thiếu trigger "${name}".`);
    }
    for (const name of act.triggers) {
      if (!expTriggers.has(name)) diffs.push(`Bảng "${tableName}": có trigger thừa "${name}".`);
    }
  }

  return diffs;
}
