import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertAppStartupEnv,
  EnvConfigError,
  maskConnectionString,
  parseServerEnv,
} from './env.ts';

const DEV_DB = 'postgresql://union:secret@localhost:5432/union_hust_dev';
const TEST_DB = 'postgresql://union:secret@localhost:5432/union_hust_test';

test('empty environment keeps current local defaults (SQLite fallback, port 3000)', () => {
  const { env, warnings } = parseServerEnv({});
  assert.equal(env.appEnv, 'development');
  assert.equal(env.isProduction, false);
  assert.equal(env.port, 3000);
  assert.equal(env.databaseUrl, null);
  assert.equal(env.appUrl, null);
  assert.deepEqual(warnings, []);
});

test('blank strings (as in .env.example) are treated as unset', () => {
  const { env } = parseServerEnv({
    DATABASE_URL: '',
    APP_URL: '  ',
    RESEND_API_KEY: '',
    APP_ENV: '',
  });
  assert.equal(env.databaseUrl, null);
  assert.equal(env.appUrl, null);
  assert.equal(env.resendApiKey, null);
  assert.equal(env.appEnv, 'development');
});

test('valid full local configuration is accepted', () => {
  const { env, warnings } = parseServerEnv({
    PORT: '4000',
    APP_URL: 'http://localhost:4000/',
    DATABASE_URL: DEV_DB,
    TEST_DATABASE_URL: TEST_DB,
  });
  assert.equal(env.port, 4000);
  assert.equal(env.appUrl, 'http://localhost:4000');
  assert.equal(env.databaseUrl, DEV_DB);
  assert.equal(env.testDatabaseUrl, TEST_DB);
  assert.deepEqual(warnings, []);
});

const PROD_APP_URL = 'https://union-hust.example.com';

test('app environment is derived from NODE_ENV / VERCEL_ENV when APP_ENV is empty', () => {
  assert.equal(parseServerEnv({ NODE_ENV: 'production' }).env.appEnv, 'production');
  assert.equal(parseServerEnv({ NODE_ENV: 'test' }).env.appEnv, 'test');
  assert.equal(parseServerEnv({ VERCEL_ENV: 'preview', NODE_ENV: 'production' }).env.appEnv, 'staging');
  assert.equal(parseServerEnv({ VERCEL_ENV: 'production' }).env.appEnv, 'production');
  assert.equal(parseServerEnv({ APP_ENV: 'staging', NODE_ENV: 'production' }).env.appEnv, 'staging');
});

test('malformed values are rejected with clear Vietnamese messages', () => {
  assert.throws(
    () =>
      parseServerEnv({
        APP_ENV: 'prod',
        PORT: 'abc',
        APP_URL: 'localhost:3000',
        DATABASE_URL: 'mysql://root@localhost/db',
      }),
    (err: unknown) => {
      assert.ok(err instanceof EnvConfigError);
      assert.equal(err.problems.length, 4);
      assert.match(err.message, /APP_ENV/);
      assert.match(err.message, /PORT/);
      assert.match(err.message, /APP_URL/);
      assert.match(err.message, /DATABASE_URL/);
      return true;
    }
  );
});

test('test database must end with _test and differ from the main database', () => {
  assert.throws(
    () => parseServerEnv({ DATABASE_URL: DEV_DB, TEST_DATABASE_URL: DEV_DB }),
    (err: unknown) => {
      assert.ok(err instanceof EnvConfigError);
      assert.ok(err.problems.some((p) => p.includes('_test')));
      assert.ok(err.problems.some((p) => p.includes('không được trùng')));
      return true;
    }
  );
});

test('production never accepts a test database', () => {
  assert.throws(
    () => parseServerEnv({ APP_ENV: 'production', TEST_DATABASE_URL: TEST_DB }),
    EnvConfigError
  );
});

test('production with missing optional services only warns (does not block current deploys)', () => {
  const { env, warnings } = parseServerEnv({ APP_ENV: 'production' });
  assert.equal(env.isProduction, true);
  assert.ok(warnings.some((w) => w.includes('DATABASE_URL')));
  assert.ok(warnings.some((w) => w.includes('APP_URL')));
  assert.ok(warnings.some((w) => w.includes('RESEND_API_KEY')));
});

test('B1-T7: the app server requires a valid https APP_URL in production (email links only from a trusted address)', () => {
  const startup = (raw: Record<string, string | undefined>) => assertAppStartupEnv(parseServerEnv(raw).env);
  for (const raw of [
    { APP_ENV: 'production' },
    { NODE_ENV: 'production' },
    { VERCEL_ENV: 'production' },
    { APP_ENV: 'production', APP_URL: '   ' },
    { APP_ENV: 'production', APP_URL: 'http://union-hust.example.com' },
    { APP_ENV: 'production', APP_URL: 'https://union-hust.example.com/app' },
  ]) {
    assert.throws(() => startup(raw), (err: unknown) => {
      assert.ok(err instanceof EnvConfigError, JSON.stringify(raw));
      assert.match(err.message, /APP_URL/);
      return true;
    });
  }
  assert.doesNotThrow(() => startup({ APP_ENV: 'production', APP_URL: PROD_APP_URL }));
  // Chạy bản production trên máy (npm start) với APP_URL loopback http vẫn được phép.
  assert.doesNotThrow(() => startup({ NODE_ENV: 'production', APP_URL: 'http://localhost:3000' }));
  assert.equal(parseServerEnv({ NODE_ENV: 'production', APP_URL: 'http://localhost:3000' }).env.appUrl, 'http://localhost:3000');
  assert.equal(parseServerEnv({ APP_ENV: 'production', APP_URL: 'https://union-hust.example.com/' }).env.appUrl, PROD_APP_URL);
  // Ngoài production APP_URL vẫn tùy chọn (staging/preview dùng host do Vercel đặt).
  assert.doesNotThrow(() => startup({ VERCEL_ENV: 'preview' }));
  assert.doesNotThrow(() => startup({}));
});

test('B1-T7: APP_URL must be a bare origin in every environment', () => {
  for (const bad of ['https://a.example.com/path', 'https://a.example.com/?x=1', 'https://a.example.com/#x', 'https://user:pw@a.example.com', 'ftp://a.example.com']) {
    assert.throws(() => parseServerEnv({ APP_URL: bad }), EnvConfigError, bad);
  }
  assert.equal(parseServerEnv({ APP_URL: 'http://127.0.0.1:3107' }).env.appUrl, 'http://127.0.0.1:3107');
});

test('B1-T7.1: APP_URL policy per environment – http allowed in development/test, production requires https (only local loopback exception, never on Vercel)', () => {
  const startup = (raw: Record<string, string | undefined>) => assertAppStartupEnv(parseServerEnv(raw).env);
  // development / test: APP_URL tùy chọn, http://localhost (và http khác) được phép.
  for (const raw of [
    {},
    { APP_URL: 'http://localhost:3000' },
    { NODE_ENV: 'test', APP_URL: 'http://localhost:3000' },
    { APP_ENV: 'test', APP_URL: 'http://127.0.0.1:3107' },
    { APP_ENV: 'development', APP_URL: 'http://[::1]:3000' },
  ]) {
    assert.doesNotThrow(() => startup(raw), JSON.stringify(raw));
  }
  assert.equal(parseServerEnv({ NODE_ENV: 'test', APP_URL: 'http://localhost:3000/' }).env.appUrl, 'http://localhost:3000');
  // production: https bắt buộc.
  assert.doesNotThrow(() => startup({ APP_ENV: 'production', APP_URL: 'https://union-hust.example.com' }));
  assert.doesNotThrow(() => startup({ VERCEL: '1', VERCEL_ENV: 'production', APP_URL: 'https://union-hust.example.com' }));
  for (const raw of [
    { APP_ENV: 'production', APP_URL: 'http://union-hust.example.com' },
    { APP_ENV: 'production', APP_URL: 'http://192.168.1.10:3000' },
    // Trên Vercel không có ngoại lệ loopback.
    { VERCEL: '1', VERCEL_ENV: 'production', APP_URL: 'http://localhost:3000' },
    { VERCEL_ENV: 'production', APP_URL: 'http://127.0.0.1:3000' },
    { APP_ENV: 'production', VERCEL: '1', APP_URL: 'http://localhost:3000' },
  ]) {
    assert.throws(() => startup(raw), (err: unknown) => {
      assert.ok(err instanceof EnvConfigError, JSON.stringify(raw));
      assert.match(err.message, /https:\/\//);
      return true;
    });
  }
  // Ngoại lệ duy nhất: bản build production chạy trên chính máy (không phải Vercel) với APP_URL loopback.
  for (const url of ['http://localhost:3108', 'http://127.0.0.1:3108', 'http://[::1]:3108']) {
    assert.doesNotThrow(() => startup({ NODE_ENV: 'production', APP_URL: url }), url);
  }
});

test('B1-T7: EMAIL_TRANSPORT accepts "", resend, dev-outbox; dev-outbox is ignored (warning) on staging/production', () => {
  assert.equal(parseServerEnv({}).env.emailTransport, '');
  assert.equal(parseServerEnv({ EMAIL_TRANSPORT: 'resend' }).env.emailTransport, 'resend');
  const dev = parseServerEnv({ EMAIL_TRANSPORT: 'dev-outbox' });
  assert.equal(dev.env.emailTransport, 'dev-outbox');
  assert.deepEqual(dev.warnings, []);
  assert.throws(() => parseServerEnv({ EMAIL_TRANSPORT: 'smtp' }), EnvConfigError);
  const prod = parseServerEnv({ APP_ENV: 'production', APP_URL: PROD_APP_URL, EMAIL_TRANSPORT: 'dev-outbox' });
  assert.ok(prod.warnings.some((w) => w.includes('dev-outbox')));
  const staging = parseServerEnv({ VERCEL_ENV: 'preview', EMAIL_TRANSPORT: 'dev-outbox' });
  assert.ok(staging.warnings.some((w) => w.includes('dev-outbox')));
});

test('connection strings are masked before logging', () => {
  const masked = maskConnectionString(DEV_DB);
  assert.ok(!masked.includes('secret'));
  assert.ok(masked.includes('****'));
  assert.ok(masked.includes('union_hust_dev'));
});
