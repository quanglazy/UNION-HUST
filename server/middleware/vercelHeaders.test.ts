/** B4 – vercel.json (trang giao diện do CDN Vercel phục vụ) phải khớp chính sách header của server.ts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spaCspDirectives } from './securityHeaders.ts';

const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

test('vercel.json: CSP report-only của trang giao diện khớp spaCspDirectives(production)', () => {
  const rule = config.headers.find((h: { source: string }) => h.source.includes('(?!api/)'));
  assert.ok(rule, 'phải có quy tắc header cho trang giao diện (không áp dụng cho /api)');
  const header = (name: string) => rule.headers.find((h: { key: string }) => h.key === name)?.value as string | undefined;
  const expected = Object.entries(spaCspDirectives(false)).map(([k, v]) => `${kebab(k)} ${v.join(' ')}`).join('; ');
  assert.equal(header('Content-Security-Policy-Report-Only'), expected);
  assert.equal(header('X-Content-Type-Options'), 'nosniff');
  assert.match(header('Strict-Transport-Security') ?? '', /max-age=\d{7,}/);
  assert.ok(header('X-Frame-Options') && header('Referrer-Policy') && header('Permissions-Policy'));
});

test('vercel.json: /api đi vào hàm, còn lại là trang giao diện; không chứa bí mật', () => {
  assert.deepEqual(config.rewrites[0], { source: '/api/(.*)', destination: '/api/index' });
  assert.equal(config.rewrites.at(-1).destination, '/index.html');
  assert.ok(!/postgres(ql)?:\/\/|re_[A-Za-z0-9]{10,}|api[_-]?key/i.test(JSON.stringify(config)));
});
