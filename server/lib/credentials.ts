/**
 * Email HUST, mật khẩu và token: các quy tắc dùng chung cho nhóm route xác thực.
 * Giữ NGUYÊN hành vi từ createApp.ts trước B1-T5 (chỉ chuyển chỗ).
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';

export const HUST_EMAIL_REGEX =
  /^[a-z0-9._%+-]+@([a-z0-9-]+\.)?hust\.edu\.vn$/i;

// scrypt bất đồng bộ (không chặn event loop). Tham số GIỮ NGUYÊN như scryptSync trước đây
// (khóa 64 byte, N=16384, r=8, p=1 mặc định của Node) nên mật khẩu đã hash bằng cơ chế cũ vẫn xác minh được.
const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export async function hashPassword(
  password: string
): Promise<{ salt: string; hash: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)).toString('hex');
  return { salt, hash: derived };
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const actual = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/** Token ngẫu nhiên 32 byte dạng hex (64 ký tự) cho phiên, xác minh email và đặt lại mật khẩu. */
export function generateRawToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8 || password.length > 128) {
    return 'Mật khẩu cần từ 8 đến 128 ký tự.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Mật khẩu cần có ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.';
  }
  return null;
}
