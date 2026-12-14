import test from 'node:test';
import assert from 'node:assert/strict';
import {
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

test('connection strings are masked before logging', () => {
  const masked = maskConnectionString(DEV_DB);
  assert.ok(!masked.includes('secret'));
  assert.ok(masked.includes('****'));
  assert.ok(masked.includes('union_hust_dev'));
});
