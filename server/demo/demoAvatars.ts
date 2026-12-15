/**
 * Gán ảnh đại diện cho 10 tài khoản demo bằng cơ chế ảnh hiện có (user_photos role 'avatar'
 * + users.avatar = '/api/photos/<id>'). Không tạo schema mới, không tạo tài khoản, không xóa ảnh nào.
 * Ánh xạ theo tên file: "NN_tenhodem_ho.webp" ⇒ "tenhodem.ho@demo.hust.edu.vn".
 * Idempotent: id ảnh cố định theo tài khoản; chạy lại không nhân đôi.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type pg from 'pg';
import { DEMO_ACCOUNTS, DEMO_EMAIL_DOMAIN } from './demoAccounts.ts';
import { MAX_AVATAR_BYTES, sniffImageMime } from '../media/mediaStore.ts';

export interface AvatarFile {
  email: string;
  fileName: string;
  data: Buffer;
  mime: string;
  photoId: string;
}

const FILE_REGEX = /^(\d{2})_([a-z]+)_([a-z]+)\.(webp|png|jpe?g)$/;

/** Đọc thư mục ảnh, ánh xạ theo tên file, kiểm tra: đủ 10, đúng tài khoản demo, ảnh hợp lệ và khác nhau. */
export function loadAvatarFiles(dir: string): AvatarFile[] {
  const demoEmails = new Set(DEMO_ACCOUNTS.map((a) => a.email));
  const files: AvatarFile[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const m = FILE_REGEX.exec(name);
    if (!m) continue;
    const email = `${m[2]}.${m[3]}@${DEMO_EMAIL_DOMAIN}`;
    if (!demoEmails.has(email)) throw new Error(`Tên file không khớp tài khoản demo nào: ${name}`);
    const data = fs.readFileSync(path.join(dir, name));
    const mime = sniffImageMime(data);
    if (!mime) throw new Error(`Không phải ảnh hợp lệ: ${name}`);
    if (data.length > MAX_AVATAR_BYTES) throw new Error(`Ảnh quá lớn (> ${MAX_AVATAR_BYTES} byte): ${name}`);
    files.push({ email, fileName: name, data, mime, photoId: `ph-demo-avatar-${m[2]}-${m[3]}` });
  }
  if (files.length !== 10) throw new Error(`Cần đúng 10 ảnh, tìm thấy ${files.length}.`);
  if (new Set(files.map((f) => f.email)).size !== 10) throw new Error('Hai file cùng ánh xạ một tài khoản.');
  if (new Set(files.map((f) => crypto.createHash('sha256').update(f.data).digest('hex'))).size !== 10) {
    throw new Error('Có ảnh trùng nội dung giữa các tài khoản.');
  }
  return files;
}

export interface AvatarResult {
  assigned: string[];
  unchanged: string[];
  /** Tài khoản demo chưa tồn tại (không tạo mới). */
  missing: string[];
  /** Hồ sơ đã có ảnh khác (người dùng tự đổi) ⇒ không ghi đè. */
  customized: string[];
}

export async function applyDemoAvatars(
  client: pg.ClientBase,
  files: AvatarFile[],
  options: { dryRun: boolean }
): Promise<AvatarResult> {
  const presetByEmail = new Map(DEMO_ACCOUNTS.map((a) => [a.email, a.avatar]));
  const result: AvatarResult = { assigned: [], unchanged: [], missing: [], customized: [] };
  await client.query(options.dryRun ? 'BEGIN READ ONLY' : 'BEGIN');
  try {
    for (const f of files) {
      const u = await client.query<{ id: string; avatar: string }>(
        `SELECT id, avatar FROM users WHERE email = $1${options.dryRun ? '' : ' FOR UPDATE'}`,
        [f.email]
      );
      if (!u.rows[0]) {
        result.missing.push(f.email);
        continue;
      }
      const { id: userId, avatar } = u.rows[0];
      const url = `/api/photos/${f.photoId}`;
      if (avatar === url) {
        const cur = await client.query<{ data: Buffer }>("SELECT data FROM user_photos WHERE id = $1 AND user_id = $2 AND role = 'avatar'", [f.photoId, userId]);
        if (cur.rows[0] && cur.rows[0].data.equals(f.data)) {
          result.unchanged.push(f.email);
          continue;
        }
      } else if (avatar !== presetByEmail.get(f.email)) {
        result.customized.push(f.email);
        continue;
      }
      result.assigned.push(f.email);
      if (options.dryRun) continue;
      const now = Date.now();
      await client.query(
        `INSERT INTO user_photos (id, user_id, role, mime_type, size_bytes, data, file_name, sort_order, created_at)
         VALUES ($1,$2,'avatar',$3,$4,$5,$6,0,$7)
         ON CONFLICT (id) DO UPDATE SET mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes, data = EXCLUDED.data
         WHERE user_photos.user_id = EXCLUDED.user_id AND user_photos.role = 'avatar'`,
        [f.photoId, userId, f.mime, f.data.length, f.data, f.fileName, now]
      );
      await client.query('UPDATE users SET avatar = $1, updated_at = $2 WHERE id = $3', [url, now, userId]);
    }
    await client.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
  return result;
}
