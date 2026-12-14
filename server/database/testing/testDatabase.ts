/**
 * Tiện ích cho các bộ test CÓ XÓA DỮ LIỆU trên database kiểm thử (B1-T3).
 *
 * Trước MỌI thao tác phá hủy dữ liệu đều kiểm tra trên kết nối thực tế:
 *   - current_database() đúng tên database kiểm thử, kết thúc "_test", khác database dev;
 *   - cấu hình trỏ tới máy cục bộ VÀ socket thực sự kết nối tới địa chỉ loopback (127.0.0.1 / ::1).
 * Mỗi bộ test giữ một advisory lock riêng trong suốt thời gian chạy, nên hai bộ test xóa dữ liệu
 * không bao giờ chạy chồng lên nhau (kể cả khi bị chạy song song từ hai cửa sổ dòng lệnh).
 * Database dev và production không bao giờ bị kết nối bởi tiện ích này.
 */
import assert from 'node:assert/strict';
import type pg from 'pg';
import { loadServerEnv } from '../../config/env.ts';
import { connectToTarget } from '../migrator.ts';
import { isSameDatabase, resolveDatabaseTarget, type DatabaseTarget } from '../targets.ts';

/** Khác PG_MIGRATE_LOCK_ID (7241865325823964) của node-pg-migrate. */
const TEST_SUITE_LOCK_ID = 7241865325823999;
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export interface DisposableTestDatabase {
  client: pg.Client;
  target: DatabaseTarget;
  devTarget: DatabaseTarget;
  /** Kiểm tra lại toàn bộ điều kiện an toàn trên kết nối thực tế. */
  assertDisposable(): Promise<void>;
  /** Xóa sạch schema public (bảng, index, pgmigrations) – sau khi kiểm tra an toàn. */
  reset(): Promise<void>;
  /** Nhả khóa và đóng kết nối. */
  release(): Promise<void>;
}

function remoteAddressOf(client: pg.Client): string | undefined {
  const connection = (client as unknown as { connection?: { stream?: { remoteAddress?: string } } })
    .connection;
  return connection?.stream?.remoteAddress;
}

export async function openDisposableTestDatabase(): Promise<DisposableTestDatabase> {
  const { env } = loadServerEnv();
  const target = resolveDatabaseTarget('test', env);
  const devTarget = resolveDatabaseTarget('dev', env);

  assert.match(target.databaseName, /_test$/, 'database kiểm thử phải có tên kết thúc "_test"');
  assert.ok(!isSameDatabase(target, devTarget), 'database kiểm thử phải khác database dev');
  assert.ok(target.isLocal, 'bộ test xóa dữ liệu chỉ chạy với database kiểm thử cục bộ');

  const client = await connectToTarget(target);

  const assertDisposable = async () => {
    const res = await client.query<{ db: string }>('SELECT current_database() AS db');
    const actual = res.rows[0].db;
    assert.equal(actual, target.databaseName, 'kết nối không trỏ tới database kiểm thử đã cấu hình');
    assert.match(actual, /_test$/, `Từ chối: "${actual}" không phải database kiểm thử`);
    assert.notEqual(actual, devTarget.databaseName, 'Từ chối: trùng database dev');
    const address = remoteAddressOf(client);
    assert.ok(
      address && LOOPBACK_ADDRESSES.has(address),
      `Từ chối: kết nối thực tế tới "${address ?? 'không xác định'}", không phải máy cục bộ`
    );
  };

  try {
    await assertDisposable();
    // Chờ tới lượt nếu bộ test xóa dữ liệu khác đang chạy.
    await client.query('SELECT pg_advisory_lock($1)', [TEST_SUITE_LOCK_ID]);
  } catch (err) {
    await client.end().catch(() => undefined);
    throw err;
  }

  return {
    client,
    target,
    devTarget,
    assertDisposable,
    async reset() {
      await assertDisposable();
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    },
    async release() {
      await client.query('SELECT pg_advisory_unlock($1)', [TEST_SUITE_LOCK_ID]).catch(() => undefined);
      await client.end();
    },
  };
}
