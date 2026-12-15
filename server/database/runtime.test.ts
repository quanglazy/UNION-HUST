/**
 * Kiểm thử backend PostgreSQL-only (B1-T3): kiểm tra sẵn sàng khi khởi động, xử lý lỗi kết nối,
 * TLS, concurrency (đăng ký trùng email, rate limit, token), mật khẩu hash bằng cơ chế cũ,
 * và không lộ thông tin nhạy cảm trong log/phản hồi API.
 *
 *   bun run test:db   (cần "bun run db:up")
 *
 * Chỉ dùng database kiểm thử dùng riêng (server/database/testing/testDatabase.ts): kiểm tra tên và
 * địa chỉ thực tế trước mọi thao tác xóa, giữ khóa để không chạy chồng với bộ test khác.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import type { AddressInfo } from 'node:net';
import { parseServerEnv } from '../config/env.ts';
import { createApp, hashPassword, SESSION_COOKIE_NAME, verifyPassword } from '../createApp.ts';
import { createAccountStore, type AccountStore } from '../db.ts';
import { resolvePostgresConnection } from './connection.ts';
import {
  DatabaseConfigError,
  DatabaseSchemaError,
  DatabaseUnavailableError,
  DuplicateEmailError,
} from './errors.ts';
import { MIGRATION_MANIFEST } from './migrationManifest.ts';
import { listMigrationNames, runMigrations, silentLogger } from './migrator.ts';
import { openDisposableTestDatabase, type DisposableTestDatabase } from './testing/testDatabase.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');

// ---------------------------------------------------------------------------
// Tiện ích chung
// ---------------------------------------------------------------------------

async function withEnv<T>(vars: Record<string, string | undefined>, work: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await work();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function captureConsoleError<T>(work: () => Promise<T>): Promise<{ result: T; logs: string[] }> {
  const logs: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '));
  };
  try {
    return { result: await work(), logs };
  } finally {
    console.error = original;
  }
}

async function listen(app: http.RequestListener): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function post(baseUrl: string, urlPath: string, body: unknown, cookie?: string) {
  return fetch(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function runServerProcess(env: Record<string, string>) {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  // Đặt rỗng để giá trị trong .env cục bộ không được nạp (dotenv không ghi đè biến đã có).
  for (const key of ['APP_ENV', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'DATABASE_URL', 'TEST_DATABASE_URL']) {
    childEnv[key] = '';
  }
  return spawnSync(process.execPath, ['server.ts'], {
    cwd: PROJECT_ROOT,
    env: { ...childEnv, PORT: '3999', ...env },
    encoding: 'utf8',
    timeout: 60_000,
  });
}

// ---------------------------------------------------------------------------
// 1. Không cần database
// ---------------------------------------------------------------------------

describe('Cấu hình PostgreSQL-only (không kết nối database)', () => {
  test('danh sách migration tĩnh khớp đúng thư mục migrations (thứ tự và tên)', () => {
    assert.deepEqual([...MIGRATION_MANIFEST], listMigrationNames());
  });

  test('thiếu DATABASE_URL: báo lỗi rõ ràng, không fallback SQLite', async () => {
    await withEnv({ DATABASE_URL: '' }, async () => {
      assert.throws(() => createAccountStore(), (err: Error) => {
        assert.ok(err instanceof DatabaseConfigError);
        assert.match(err.message, /Chưa cấu hình DATABASE_URL/);
        assert.match(err.message, /không còn SQLite/);
        return true;
      });
      await assert.rejects(createApp(), DatabaseConfigError);
    });
  });

  test('mã nguồn không còn SQLite runtime và không bao giờ tắt xác thực chứng chỉ', () => {
    const files = [
      'server/db.ts',
      'server/createApp.ts',
      // B1-T5: mã đã tách khỏi createApp.ts
      ...['routes', 'middleware', 'lib'].flatMap((dir) =>
        fs.readdirSync(path.join(PROJECT_ROOT, 'server', dir))
          .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
          .map((f) => `server/${dir}/${f}`)
      ),
      'server/database/connection.ts',
      'server/database/targets.ts',
      'server/database/migrator.ts',
      'scripts/db-check.ts',
      'scripts/db-migrate.ts',
      'api/index.ts',
      'server.ts',
    ];
    for (const file of files) {
      // Chỉ xét mã thực thi: bỏ chú thích (/* ... */ và // ...).
      const source = fs
        .readFileSync(path.join(PROJECT_ROOT, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      assert.doesNotMatch(source, /rejectUnauthorized:\s*false/, file);
      assert.doesNotMatch(source, /node:sqlite|DatabaseSync/, file);
      assert.doesNotMatch(source, /CREATE TABLE IF NOT EXISTS/i, file);
    }
  });

  test('TLS: cục bộ không TLS; ở xa bắt buộc xác thực chứng chỉ; tham số ssl trong URL không ghi đè được', () => {
    const local = resolvePostgresConnection('postgresql://u:p@localhost:5432/db?sslmode=require');
    assert.equal(local.ssl, false);
    assert.equal(local.isLocal, true);
    assert.doesNotMatch(local.connectionString, /sslmode/);

    for (const url of [
      'postgresql://u:p@db.example.com:5432/app',
      'postgresql://u:p@db.example.com:5432/app?sslmode=require',
      'postgresql://u:p@db.example.com:5432/app?sslmode=verify-full',
      'postgresql://u:p@db.example.com:5432/app?uselibpqcompat=true&sslmode=require',
      'postgresql://u:p@db.example.com:5432/app?sslmode=prefer&application_name=x',
    ]) {
      const cfg = resolvePostgresConnection(url);
      assert.equal(cfg.isLocal, false, url);
      assert.ok(cfg.ssl && cfg.ssl.rejectUnauthorized === true, url);
      // Tham số ssl*/uselibpqcompat bị tách khỏi URL để pg không thể ghi đè chính sách TLS.
      assert.doesNotMatch(cfg.connectionString, /ssl|uselibpqcompat/i, url);
    }
    assert.match(
      resolvePostgresConnection('postgresql://u:p@db.example.com/app?sslmode=prefer&application_name=x').connectionString,
      /application_name=x/
    );

    for (const url of [
      'postgresql://u:p@db.example.com/app?sslmode=disable',
      'postgresql://u:p@db.example.com/app?sslmode=allow',
      'postgresql://u:p@db.example.com/app?sslmode=no-verify',
      'postgresql://u:p@db.example.com/app?ssl=false',
      'postgresql://u:p@db.example.com/app?sslmode=bogus',
      'postgresql://u:p@db.example.com/app?sslcert=/c.pem&sslkey=/k.pem',
    ]) {
      assert.throws(() => resolvePostgresConnection(url), DatabaseConfigError, url);
    }
  });

  test('TLS: CA riêng từ DATABASE_SSL_CA (PEM, kể cả dạng một dòng có "\\n"), DATABASE_SSL_CA_FILE hoặc sslrootcert', () => {
    const pem = '-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n';
    const remote = 'postgresql://u:p@db.example.com/app';
    const fromEnv = resolvePostgresConnection(remote, { databaseSslCa: pem.replace(/\n/g, '\\n') });
    assert.ok(fromEnv.ssl && fromEnv.ssl.rejectUnauthorized === true);
    assert.equal(fromEnv.ssl && fromEnv.ssl.ca, pem);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'union-ca-'));
    try {
      const file = path.join(dir, 'ca.pem');
      fs.writeFileSync(file, pem);
      const fromFile = resolvePostgresConnection(remote, { databaseSslCaFile: file });
      assert.equal(fromFile.ssl && fromFile.ssl.ca, pem);
      const fromRootCert = resolvePostgresConnection(`${remote}?sslrootcert=${encodeURIComponent(file)}`);
      assert.equal(fromRootCert.ssl && fromRootCert.ssl.ca, pem);
      assert.throws(
        () => resolvePostgresConnection(remote, { databaseSslCaFile: path.join(dir, 'missing.pem') }),
        DatabaseConfigError
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.throws(() => resolvePostgresConnection(remote, { databaseSslCa: 'not a pem' }), DatabaseConfigError);
    assert.throws(() =>
      parseServerEnv({ DATABASE_SSL_CA: pem, DATABASE_SSL_CA_FILE: '/x.pem' })
    );
    assert.ok(
      parseServerEnv({ SQLITE_DB_PATH: 'data/x.sqlite' }).warnings.some((w) => w.includes('SQLITE_DB_PATH'))
    );
  });

  test('mật khẩu: scrypt bất đồng bộ tương thích hai chiều với cơ chế scryptSync cũ', async () => {
    const password = 'UnionLegacy2026';
    const legacySalt = crypto.randomBytes(16).toString('hex');
    const legacyHash = crypto.scryptSync(password, legacySalt, 64).toString('hex');
    assert.equal(await verifyPassword(password, legacySalt, legacyHash), true);
    assert.equal(await verifyPassword('WrongLegacy2026', legacySalt, legacyHash), false);

    const fresh = await hashPassword(password);
    assert.equal(fresh.salt.length, 32);
    assert.equal(fresh.hash.length, 128);
    assert.equal(crypto.scryptSync(password, fresh.salt, 64).toString('hex'), fresh.hash);
    assert.equal(await verifyPassword(password, fresh.salt, 'abcd'), false);
  });

  test('lỗi database khi xử lý request: log an toàn, phản hồi chung, đúng mã 503/500', async () => {
    let mode: 'down' | 'constraint' = 'down';
    const fakeStore = {
      provider: 'postgresql',
      init: async () => undefined,
      close: async () => undefined,
      findSession: async () => {
        if (mode === 'down') {
          throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
        }
        throw Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
          code: '23505',
          detail: 'Key (email)=(bi.mat@sis.hust.edu.vn) already exists.',
        });
      },
    } as unknown as AccountStore;
    const { app } = await createApp({ store: fakeStore });
    const server = await listen(app);
    const cookie = `${SESSION_COOKIE_NAME}=${'a'.repeat(64)}`;
    try {
      const down = await captureConsoleError(async () => {
        const res = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
        return { status: res.status, body: await res.json() };
      });
      assert.equal(down.result.status, 503);
      assert.match(down.result.body.error, /tạm thời không khả dụng/);
      assert.doesNotMatch(JSON.stringify(down.result.body), /ECONNREFUSED|5432/);
      assert.ok(down.logs.some((l) => l.includes('ECONNREFUSED')), 'chi tiết phải có trong log máy chủ');

      mode = 'constraint';
      const other = await captureConsoleError(async () => {
        const res = await fetch(`${server.baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
        return { status: res.status, body: await res.json() };
      });
      assert.equal(other.result.status, 500);
      assert.equal(other.result.body.error, 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.');
      assert.ok(other.logs.some((l) => l.includes('23505')));
      assert.ok(other.logs.every((l) => !l.includes('bi.mat@sis.hust.edu.vn')), 'log không chứa dữ liệu người dùng');
    } finally {
      await server.close();
    }
  });
});

// ---------------------------------------------------------------------------
// 2. TLS thật với máy chủ giả lập giao thức PostgreSQL (127.0.0.2 được coi là máy ở xa)
// ---------------------------------------------------------------------------

function findOpenssl(): string | null {
  const candidates = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/ucrt64/bin/openssl.exe'];
  for (const bin of candidates) {
    const r = spawnSync(bin, ['version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return null;
}

function makeSelfSignedCert(openssl: string, dir: string, name: string, san: string) {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.crt`);
  const r = spawnSync(
    openssl,
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2',
      '-subj', `/CN=${name}`, '-addext', `subjectAltName=${san}`],
    { encoding: 'utf8' }
  );
  assert.equal(r.status, 0, r.stderr);
  return { key: fs.readFileSync(key, 'utf8'), cert: fs.readFileSync(cert, 'utf8') };
}

/** Máy chủ trả lời SSLRequest của PostgreSQL bằng "S" rồi bắt tay TLS, sau đó đóng kết nối. */
async function startFakeTlsPostgres(cert: string, key: string) {
  const state = { handshakes: 0 };
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    socket.once('data', (buf) => {
      if (buf.length >= 8 && buf.readInt32BE(4) === 80877103) {
        socket.write('S');
        const secure = new tls.TLSSocket(socket, { isServer: true, cert, key });
        secure.on('secure', () => {
          state.handshakes += 1;
          secure.end();
        });
        secure.on('error', () => undefined);
      } else {
        socket.destroy();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.2', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

describe('TLS khi kết nối PostgreSQL ở xa (máy chủ giả lập cục bộ)', () => {
  const openssl = findOpenssl();

  test('chứng chỉ không tin cậy bị từ chối; CA riêng được chấp nhận; sai hostname bị từ chối', { skip: openssl ? false : 'không có openssl để tạo chứng chỉ thử' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'union-tls-'));
    const secret = 'TlsSecret-should-not-leak';
    try {
      const good = makeSelfSignedCert(openssl!, dir, 'union-db-test', 'IP:127.0.0.2');
      const wrongHost = makeSelfSignedCert(openssl!, dir, 'db-other', 'DNS:db.other.example');
      const url = (port: number) => `postgresql://u:${secret}@127.0.0.2:${port}/union_tls_test`;

      // a) Chứng chỉ tự ký, không có CA riêng ⇒ từ chối (xác thực chứng chỉ đang bật).
      const fake = await startFakeTlsPostgres(good.cert, good.key);
      try {
        await withEnv({ DATABASE_SSL_CA: undefined, DATABASE_SSL_CA_FILE: undefined }, async () => {
          const store = createAccountStore({ databaseUrl: url(fake.port) });
          await assert.rejects(store.init(), (err: Error) => {
            assert.ok(err instanceof DatabaseUnavailableError);
            assert.match(err.message, /self[- ]signed|certificate/i);
            assert.ok(!err.message.includes(secret), 'không lộ mật khẩu');
            return true;
          });
          await store.close();
        });
        assert.equal(fake.state.handshakes, 0, 'bắt tay TLS không được hoàn tất');

        // b) Cung cấp CA riêng ⇒ bắt tay TLS thành công (lỗi sau đó chỉ do máy chủ giả đóng kết nối).
        await withEnv({ DATABASE_SSL_CA: good.cert, DATABASE_SSL_CA_FILE: undefined }, async () => {
          const store = createAccountStore({ databaseUrl: url(fake.port) });
          await assert.rejects(store.init(), (err: Error) => {
            assert.ok(err instanceof DatabaseUnavailableError);
            assert.doesNotMatch(err.message, /self[- ]signed|certificate|altnames/i);
            return true;
          });
          await store.close();
        });
        assert.equal(fake.state.handshakes, 1, 'bắt tay TLS hoàn tất với CA riêng');
      } finally {
        await fake.close();
      }

      // c) CA tin cậy nhưng chứng chỉ cấp cho hostname khác ⇒ từ chối.
      const other = await startFakeTlsPostgres(wrongHost.cert, wrongHost.key);
      try {
        await withEnv({ DATABASE_SSL_CA: wrongHost.cert, DATABASE_SSL_CA_FILE: undefined }, async () => {
          const store = createAccountStore({ databaseUrl: url(other.port) });
          await assert.rejects(store.init(), (err: Error) => {
            assert.ok(err instanceof DatabaseUnavailableError);
            assert.match(err.message, /altnames|does not match|hostname/i);
            return true;
          });
          await store.close();
        });
        assert.equal(other.state.handshakes, 0);
      } finally {
        await other.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Trên database kiểm thử dùng riêng
// ---------------------------------------------------------------------------

describe('PostgreSQL runtime trên database kiểm thử', () => {
  let testDb: DisposableTestDatabase;
  let databaseUrl: string;

  async function resetAndMigrate(count?: number) {
    await testDb.reset();
    await runMigrations(testDb.client, { direction: 'up', count, logger: silentLogger });
  }

  async function startApp() {
    const store = createAccountStore({ databaseUrl });
    const { app } = await createApp({ store });
    const server = await listen(app);
    return {
      store,
      baseUrl: server.baseUrl,
      close: async () => {
        await server.close();
        await store.close();
      },
    };
  }

  before(async () => {
    testDb = await openDisposableTestDatabase();
    databaseUrl = testDb.target.connectionString;
  });

  after(async () => {
    if (testDb) {
      await testDb.reset();
      await testDb.release();
    }
  });

  test('từ chối hoạt động khi database chưa migrate, thiếu migration, có migration lạ hoặc schema lệch', async () => {
    const expectSchemaError = async (pattern: RegExp) => {
      const store = createAccountStore({ databaseUrl });
      try {
        await assert.rejects(store.init(), (err: Error) => {
          assert.ok(err instanceof DatabaseSchemaError, err.message);
          assert.match(err.message, pattern);
          return true;
        });
        await assert.rejects(createApp({ store }), DatabaseSchemaError);
      } finally {
        await store.close();
      }
    };

    await testDb.reset();
    await expectSchemaError(/chưa được migrate/);

    await resetAndMigrate(1);
    await expectSchemaError(
      /Còn 5 migration chưa chạy: 20261214180100000_sessions-expires-at-index, 20261215090000000_social-foundation, 20261215150000000_interaction-foundation, 20261216090000000_feed-and-media, 20261217090000000_photo-tombstones/
    );

    // B2: thiếu migration xã hội (và tương tác, chạy sau nó).
    await resetAndMigrate(2);
    await expectSchemaError(
      /Còn 4 migration chưa chạy: 20261215090000000_social-foundation, 20261215150000000_interaction-foundation, 20261216090000000_feed-and-media, 20261217090000000_photo-tombstones/
    );

    // B3.1: thiếu riêng migration tương tác.
    await resetAndMigrate(3);
    await expectSchemaError(/Còn 3 migration chưa chạy: 20261215150000000_interaction-foundation, 20261216090000000_feed-and-media, 20261217090000000_photo-tombstones/);

    // B3.2: thiếu riêng migration Bảng tin / ảnh.
    await resetAndMigrate(4);
    await expectSchemaError(/Còn 2 migration chưa chạy: 20261216090000000_feed-and-media, 20261217090000000_photo-tombstones/);

    // B4: thiếu riêng migration dấu vết ảnh đã xóa.
    await resetAndMigrate(5);
    await expectSchemaError(/Còn 1 migration chưa chạy: 20261217090000000_photo-tombstones/);

    await resetAndMigrate();
    await testDb.client.query(`INSERT INTO pgmigrations (name, run_on) VALUES ('29991231000000000_from-the-future', NOW())`);
    await expectSchemaError(/mã nguồn hiện tại không có: 29991231000000000_from-the-future/);

    await resetAndMigrate();
    await testDb.client.query('DROP INDEX idx_sessions_expires_at');
    await expectSchemaError(/không khớp[\s\S]*thiếu index "idx_sessions_expires_at"/);

    await resetAndMigrate();
    await testDb.client.query('ALTER TABLE users ADD COLUMN nickname text');
    await expectSchemaError(/có cột thừa "nickname"/);

    // B2: schema readiness phủ cả các bảng xã hội.
    await resetAndMigrate();
    await testDb.client.query('DROP INDEX uq_friend_requests_pending_pair');
    await expectSchemaError(/không khớp[\s\S]*thiếu index "uq_friend_requests_pending_pair"/);

    await resetAndMigrate();
    await testDb.client.query('DROP TABLE user_presence');
    await expectSchemaError(/user_presence/);

    // B3.1: schema readiness phủ cả các bảng tương tác.
    await resetAndMigrate();
    await testDb.client.query('DROP INDEX idx_direct_messages_pair');
    await expectSchemaError(/không khớp[\s\S]*thiếu index "idx_direct_messages_pair"/);

    await resetAndMigrate();
    await testDb.client.query('DROP TABLE challenge_rooms');
    await expectSchemaError(/challenge_rooms/);

    await resetAndMigrate();
    await testDb.client.query('ALTER TABLE conversation_prefs ADD COLUMN extra_col TEXT');
    await expectSchemaError(/có cột thừa "extra_col"/);
  });

  test('kiểm tra schema chạy một lần khi khởi tạo, không lặp lại ở mỗi request', async () => {
    await resetAndMigrate();
    const store = createAccountStore({ databaseUrl });
    try {
      await store.init();
      await store.init();
      // Làm lệch schema SAU khi khởi tạo: store đang chạy không kiểm tra lại (không tốn truy vấn catalog).
      await testDb.client.query('DROP INDEX idx_sessions_expires_at');
      assert.equal(await store.findUserByEmail('khong.co@sis.hust.edu.vn'), null);
      // Tiến trình mới khởi động sẽ phát hiện sai lệch.
      const fresh = createAccountStore({ databaseUrl });
      await assert.rejects(fresh.init(), DatabaseSchemaError);
      await fresh.close();
    } finally {
      await store.close();
    }
  });

  test('PostgreSQL không hoạt động, sai mật khẩu, database không tồn tại: lỗi rõ ràng, không lộ mật khẩu', async () => {
    const secret = 'WrongSecret-should-not-leak';
    const base = new URL(databaseUrl);
    const cases: { url: string; pattern: RegExp }[] = [
      { url: `postgresql://union:${secret}@127.0.0.1:1/union_hust_test`, pattern: /ECONNREFUSED/ },
      {
        url: `postgresql://${base.username}:${secret}@${base.host}/union_hust_test`,
        pattern: /password authentication failed/,
      },
      {
        url: `postgresql://${base.username}:${encodeURIComponent(decodeURIComponent(base.password))}@${base.host}/union_hust_missing_test`,
        pattern: /does not exist/,
      },
    ];
    for (const c of cases) {
      const store = createAccountStore({ databaseUrl: c.url });
      try {
        await assert.rejects(store.init(), (err: Error) => {
          assert.ok(err instanceof DatabaseUnavailableError, err.message);
          assert.match(err.message, c.pattern);
          assert.ok(!err.message.includes(secret), 'thông báo lỗi không chứa mật khẩu');
          return true;
        });
      } finally {
        await store.close();
      }
    }
  });

  test('server.ts từ chối khởi động: thiếu DATABASE_URL / PostgreSQL không hoạt động / chưa migrate', async () => {
    const secret = 'StartupSecret-should-not-leak';
    const missing = runServerProcess({ DATABASE_URL: '' });
    assert.equal(missing.status, 1, missing.stderr);
    assert.match(missing.stderr, /Chưa cấu hình DATABASE_URL/);

    const down = runServerProcess({ DATABASE_URL: `postgresql://union:${secret}@127.0.0.1:1/union_hust_dev` });
    assert.equal(down.status, 1, down.stderr);
    assert.match(down.stderr, /Không thể kết nối PostgreSQL/);
    assert.ok(!(down.stdout + down.stderr).includes(secret), 'log khởi động không chứa mật khẩu');

    await testDb.reset();
    const unmigrated = runServerProcess({ DATABASE_URL: databaseUrl });
    assert.equal(unmigrated.status, 1, unmigrated.stderr);
    assert.match(unmigrated.stderr, /Từ chối khởi động: Database chưa được migrate/);
    assert.doesNotMatch(unmigrated.stdout, /listening/);
  });

  test('mật khẩu hash bằng cơ chế cũ (scryptSync) vẫn đăng nhập được', async () => {
    await resetAndMigrate();
    const app = await startApp();
    try {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync('UnionLegacy2026', salt, 64).toString('hex');
      await app.store.createUser({
        id: 'u-legacy-hash',
        email: 'cu.matkhau@sis.hust.edu.vn',
        passwordSalt: salt,
        passwordHash: hash,
        defaultAvatar: '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
      });
      const wrong = await post(app.baseUrl, '/api/auth/login', { email: 'cu.matkhau@sis.hust.edu.vn', password: 'UnionWrong2026' });
      assert.equal(wrong.status, 401);
      const ok = await post(app.baseUrl, '/api/auth/login', { email: 'cu.matkhau@sis.hust.edu.vn', password: 'UnionLegacy2026' });
      assert.equal(ok.status, 200);
      assert.equal((await ok.json()).user.id, 'u-legacy-hash');
    } finally {
      await app.close();
    }
  });

  test('đăng ký đồng thời cùng một email: đúng 1 thành công (201), còn lại 409, chỉ 1 tài khoản', async () => {
    await resetAndMigrate();
    const app = await startApp();
    try {
      const body = { email: 'dong.thoi@sis.hust.edu.vn', password: 'UnionRace2026', confirmPassword: 'UnionRace2026' };
      // 8 yêu cầu (< ngưỡng 10 lần đăng ký / IP) để không chạm rate limit.
      const responses = await Promise.all(Array.from({ length: 8 }, () => post(app.baseUrl, '/api/auth/register', body)));
      const statuses = responses.map((r) => r.status).sort();
      assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409, 409, 409]);
      for (const r of responses.filter((x) => x.status === 409)) {
        const data = await r.json();
        assert.equal(data.field, 'email');
        assert.match(data.error, /đã được đăng ký/);
      }
      const count = await testDb.client.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [body.email]);
      assert.equal(count.rows[0].n, 1);
      // Tầng lưu trữ báo đúng loại lỗi khi trùng email.
      await assert.rejects(
        app.store.createUser({ id: 'u-dup', email: body.email, passwordSalt: 's', passwordHash: 'h', defaultAvatar: '' }),
        DuplicateEmailError
      );
    } finally {
      await app.close();
    }
  });

  test('rate limit đăng nhập với 20 yêu cầu sai đồng thời: đúng 5 lần được thử (401), 15 lần bị chặn (429)', async () => {
    await resetAndMigrate();
    const app = await startApp();
    try {
      const reg = await post(app.baseUrl, '/api/auth/register', {
        email: 'gioi.han@sis.hust.edu.vn', password: 'UnionLimit2026', confirmPassword: 'UnionLimit2026',
      });
      assert.equal(reg.status, 201);
      const attempts = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          post(app.baseUrl, '/api/auth/login', { email: 'gioi.han@sis.hust.edu.vn', password: `UnionWrong${i}X` })
        )
      );
      const statuses = attempts.map((r) => r.status);
      assert.equal(statuses.filter((s) => s === 401).length, 5, statuses.join(','));
      assert.equal(statuses.filter((s) => s === 429).length, 15, statuses.join(','));
      // Đang bị chặn thì mật khẩu đúng cũng bị từ chối (giữ nguyên hành vi cũ).
      const correct = await post(app.baseUrl, '/api/auth/login', { email: 'gioi.han@sis.hust.edu.vn', password: 'UnionLimit2026' });
      assert.equal(correct.status, 429);
    } finally {
      await app.close();
    }
  });

  test('rate limit ở tầng lưu trữ: nguyên tử khi đồng thời và giữ nguyên quy tắc cũ', async () => {
    await resetAndMigrate();
    const store = createAccountStore({ databaseUrl });
    try {
      const results = await Promise.all(
        Array.from({ length: 50 }, () => store.checkAndRecordRateLimit('dong-thoi', 5, 60_000, 60_000))
      );
      assert.equal(results.filter((r) => r.allowed).length, 5);
      assert.ok(results.filter((r) => !r.allowed).every((r) => r.retryAfterSec >= 59 && r.retryAfterSec <= 60));

      // Quy tắc tuần tự: 5 lần cho phép, lần 6 chặn 60 giây, đang chặn thì không tăng bộ đếm.
      const key = 'tuan-tu';
      for (let i = 0; i < 5; i += 1) {
        assert.deepEqual(await store.checkAndRecordRateLimit(key, 5, 60_000, 60_000), { allowed: true, retryAfterSec: 0 });
      }
      assert.deepEqual(await store.checkAndRecordRateLimit(key, 5, 60_000, 60_000), { allowed: false, retryAfterSec: 60 });
      await store.checkAndRecordRateLimit(key, 5, 60_000, 60_000);
      const row = async () =>
        (await testDb.client.query('SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE limit_key = $1', [key])).rows[0];
      assert.equal((await row()).attempts, 6);

      // Hết thời gian chặn nhưng còn trong cửa sổ: lần thử tiếp theo bị chặn lại (như cũ).
      await testDb.client.query('UPDATE auth_rate_limits SET blocked_until = $1, window_start = $2 WHERE limit_key = $3', [
        Date.now() - 1, Date.now() - 1000, key,
      ]);
      const reblocked = await store.checkAndRecordRateLimit(key, 5, 60_000, 60_000);
      assert.equal(reblocked.allowed, false);
      assert.equal((await row()).attempts, 7);

      // Hết cửa sổ: đặt lại bộ đếm về 1 và cho phép.
      await testDb.client.query('UPDATE auth_rate_limits SET blocked_until = 0, window_start = $1 WHERE limit_key = $2', [
        Date.now() - 61_000, key,
      ]);
      assert.deepEqual(await store.checkAndRecordRateLimit(key, 5, 60_000, 60_000), { allowed: true, retryAfterSec: 0 });
      const reset = await row();
      assert.equal(reset.attempts, 1);
      assert.equal(Number(reset.blocked_until), 0);

      await store.clearRateLimit(key);
      assert.equal(await row(), undefined);
    } finally {
      await store.close();
    }
  });

  test('token xác minh/đặt lại mật khẩu: dùng đồng thời chỉ thành công 1 lần; tạo đồng thời chỉ còn 1 token hiệu lực', async () => {
    await resetAndMigrate();
    const store = createAccountStore({ databaseUrl });
    try {
      await store.createUser({ id: 'u-token', email: 'token@sis.hust.edu.vn', passwordSalt: 's', passwordHash: 'h', defaultAvatar: '' });
      await store.createAuthToken('u-token', 'password_reset', 'hash-one', Date.now() + 60_000);
      const consumed = await Promise.all(Array.from({ length: 10 }, () => store.consumeAuthToken('password_reset', 'hash-one')));
      assert.equal(consumed.filter((c) => c !== null).length, 1);

      await Promise.all(
        Array.from({ length: 10 }, (_, i) => store.createAuthToken('u-token', 'email_verification', `verify-${i}`, Date.now() + 60_000))
      );
      const unused = await testDb.client.query(
        `SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = 'u-token' AND purpose = 'email_verification' AND used_at IS NULL`
      );
      assert.equal(unused.rows[0].n, 1);
    } finally {
      await store.close();
    }
  });

  test('6 migration hiện tại khớp đúng tên đã ghi trong pgmigrations', async () => {
    await resetAndMigrate();
    const res = await testDb.client.query<{ name: string }>('SELECT name FROM pgmigrations ORDER BY id');
    assert.deepEqual(res.rows.map((r) => r.name), [...MIGRATION_MANIFEST]);
    assert.equal(MIGRATION_MANIFEST.length, 6);
  });

  test('api/index.ts (Vercel): lỗi cấu hình trả 503 chung, request sau tự khởi tạo lại khi đã sửa', async () => {
    await resetAndMigrate();
    const { default: handler } = await import('../../api/index.ts');
    const server = await listen((req, res) => {
      void handler(req, res);
    });
    try {
      await withEnv({ DATABASE_URL: '' }, async () => {
        const { result } = await captureConsoleError(async () => {
          const res = await fetch(`${server.baseUrl}/api/auth/capabilities`);
          return { status: res.status, body: await res.json() };
        });
        assert.equal(result.status, 503);
        assert.match(result.body.error, /tạm thời không khả dụng/);
        assert.doesNotMatch(JSON.stringify(result.body), /DATABASE_URL|postgres/i);
      });
      await withEnv({ DATABASE_URL: databaseUrl }, async () => {
        const res = await fetch(`${server.baseUrl}/api/auth/capabilities`);
        assert.equal(res.status, 200);
        assert.equal((await res.json()).databaseProvider, 'postgresql');
      });
    } finally {
      await server.close();
    }
  });
});
