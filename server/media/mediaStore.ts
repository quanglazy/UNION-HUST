/**
 * B3.2 – Kho ảnh (PostgreSQL, cột bytea): ảnh đại diện và thư viện ảnh của người dùng thật.
 *
 * Nguyên tắc:
 *   - Ảnh đã được trình duyệt nén trước khi tải lên; server kiểm tra lại định dạng bằng "chữ ký" tệp
 *     (JPEG / PNG / WebP – không tin Content-Type) và kích thước. Mỗi yêu cầu chỉ một ảnh (≤ 1 MB) nên luôn
 *     nằm dưới giới hạn payload 4,5 MB của Vercel.
 *   - Chủ sở hữu luôn là phiên đăng nhập. Ảnh KHÔNG bao giờ nằm trong JSON (chỉ trả địa chỉ /api/photos/:id).
 *   - Quyền xem (cũng áp dụng cho chính API ảnh):
 *       ảnh đại diện: chủ sở hữu, hoặc người không bị chặn hai chiều;
 *       thư viện ảnh: chủ sở hữu, hoặc người xem được hồ sơ (như Khám phá) VÀ chủ ảnh đang bật hiện thư viện công khai.
 *     Không đủ quyền ⇒ 404 chung (không lộ ảnh tồn tại hay việc bị chặn).
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { SocialError } from '../social/socialStore.ts';

export const MAX_GALLERY_PHOTOS = 8;
export const MAX_AVATAR_BYTES = 400 * 1024;
export const MAX_GALLERY_PHOTO_BYTES = 900 * 1024;
export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];

/** Nhận diện định dạng ảnh theo chữ ký tệp; null nếu không phải JPEG / PNG / WebP. */
export function sniffImageMime(buf: Buffer): ImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export interface PhotoItemDto {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  order: number;
  createdAt: number;
  /** Khóa do trình duyệt đặt khi chuyển ảnh cũ từ IndexedDB (để chạy lại không nhân đôi). */
  clientKey?: string;
}

export interface MyMediaDto {
  gallery: PhotoItemDto[];
  showGalleryPublic: boolean;
  avatarPhotoId: string | null;
}

export interface ServedPhoto {
  mimeType: string;
  etag: string;
  /** Chỉ có khi cần gửi nội dung (không phải 304). */
  load: () => Promise<Buffer | null>;
}

const NOT_FOUND = () => new SocialError(404, 'Ảnh này hiện không còn khả dụng.', 'NOT_FOUND');
const DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/;

interface PhotoRow {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sort_order: number;
  created_at: string;
  client_key: string | null;
}

function toDto(r: PhotoRow): PhotoItemDto {
  return {
    id: r.id,
    url: `/api/photos/${r.id}`,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    order: r.sort_order,
    createdAt: Number(r.created_at),
    ...(r.client_key ? { clientKey: r.client_key } : {}),
  };
}

/** Thư viện công khai của các chủ ảnh (đã được xác nhận người xem xem được hồ sơ). Dùng cho hồ sơ / Khám phá. */
export async function publicGalleries(
  db: pg.Pool | pg.PoolClient,
  viewerId: string,
  ownerIds: string[]
): Promise<Map<string, PhotoItemDto[]>> {
  const out = new Map<string, PhotoItemDto[]>();
  const ids = ownerIds.filter((id) => id && id !== viewerId);
  if (ids.length === 0) return out;
  const res = await db.query<PhotoRow & { user_id: string }>(
    `SELECT p.id, p.user_id, p.file_name, p.mime_type, p.size_bytes, p.sort_order, p.created_at, p.client_key
       FROM user_photos p
       LEFT JOIN user_media_prefs m ON m.user_id = p.user_id
      WHERE p.role = 'gallery' AND p.user_id = ANY($1::text[]) AND COALESCE(m.show_gallery_public, TRUE) = TRUE
      ORDER BY p.user_id, p.sort_order, p.created_at, p.id`,
    [ids]
  );
  for (const r of res.rows) {
    const list = out.get(r.user_id) ?? [];
    list.push(toDto(r));
    out.set(r.user_id, list);
  }
  return out;
}

export class MediaStore {
  private readonly pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  private async tx<T>(work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private validateImage(data: unknown, maxBytes: number): { buf: Buffer; mime: ImageMime } {
    if (!Buffer.isBuffer(data) || data.length === 0) {
      throw new SocialError(400, 'Không nhận được dữ liệu ảnh. Vui lòng chọn lại ảnh (PNG, JPG, WebP).', 'INVALID_IMAGE');
    }
    if (data.length > maxBytes) {
      throw new SocialError(413, `Ảnh sau khi nén vẫn quá lớn (tối đa ${Math.round(maxBytes / 1024)} KB). Vui lòng chọn ảnh nhẹ hơn.`, 'IMAGE_TOO_LARGE');
    }
    const mime = sniffImageMime(data);
    if (!mime) throw new SocialError(415, 'Tệp không phải ảnh hợp lệ (chỉ hỗ trợ PNG, JPG, WebP).', 'INVALID_IMAGE');
    return { buf: data, mime };
  }

  private cleanName(raw: string | undefined): string {
    return (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  }

  // ---------- Của chính mình ----------

  async myMedia(userId: string): Promise<MyMediaDto> {
    const [gallery, prefs, avatar] = await Promise.all([
      this.pool.query<PhotoRow>(
        `SELECT id, file_name, mime_type, size_bytes, sort_order, created_at, client_key FROM user_photos
          WHERE user_id = $1 AND role = 'gallery' ORDER BY sort_order, created_at, id`,
        [userId]
      ),
      this.pool.query<{ show_gallery_public: boolean }>('SELECT show_gallery_public FROM user_media_prefs WHERE user_id = $1', [userId]),
      this.pool.query<{ avatar: string }>('SELECT avatar FROM users WHERE id = $1', [userId]),
    ]);
    const avatarMatch = /^\/api\/photos\/([A-Za-z0-9-]+)$/.exec(avatar.rows[0]?.avatar ?? '');
    return {
      gallery: gallery.rows.map(toDto),
      showGalleryPublic: prefs.rows[0]?.show_gallery_public ?? true,
      avatarPhotoId: avatarMatch ? avatarMatch[1] : null,
    };
  }

  /** Ảnh đại diện mới thuộc người dùng này? (dùng khi lưu hồ sơ với avatar = /api/photos/:id). */
  async ownsAvatarPhoto(userId: string, photoId: string): Promise<boolean> {
    const res = await this.pool.query("SELECT 1 FROM user_photos WHERE id = $1 AND user_id = $2 AND role = 'avatar'", [photoId, userId]);
    return res.rows.length > 0;
  }

  /** Lưu ảnh đại diện (đã nén). Trả về địa chỉ ảnh để gắn vào hồ sơ; ảnh đại diện cũ không còn dùng sẽ bị dọn. */
  async saveAvatar(userId: string, data: unknown, fileName?: string, now = Date.now()): Promise<{ id: string; url: string }> {
    const { buf, mime } = this.validateImage(data, MAX_AVATAR_BYTES);
    return this.tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const current = await c.query<{ avatar: string }>('SELECT avatar FROM users WHERE id = $1', [userId]);
      const currentMatch = /^\/api\/photos\/([A-Za-z0-9-]+)$/.exec(current.rows[0]?.avatar ?? '');
      const id = `ph-${randomUUID()}`;
      await c.query(
        `INSERT INTO user_photos (id, user_id, role, mime_type, size_bytes, data, file_name, sort_order, created_at)
         VALUES ($1,$2,'avatar',$3,$4,$5,$6,0,$7)`,
        [id, userId, mime, buf.length, buf, this.cleanName(fileName), now]
      );
      // Chỉ dọn ảnh đại diện tải lên nhưng chưa được hồ sơ dùng (giữ ảnh đang dùng và ảnh vừa tải).
      await c.query("DELETE FROM user_photos WHERE user_id = $1 AND role = 'avatar' AND id <> $2 AND id <> $3", [
        userId,
        id,
        currentMatch ? currentMatch[1] : '',
      ]);
      return { id, url: `/api/photos/${id}` };
    });
  }

  async addGalleryPhoto(
    userId: string,
    data: unknown,
    meta: { fileName?: string; clientKey?: string },
    now = Date.now()
  ): Promise<{ photo: PhotoItemDto | null; created: boolean }> {
    const { buf, mime } = this.validateImage(data, MAX_GALLERY_PHOTO_BYTES);
    const clientKey = meta.clientKey && meta.clientKey.length <= 200 ? meta.clientKey : undefined;
    return this.tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (clientKey) {
        // Ảnh cũ đã bị người dùng xóa trên server: không khôi phục từ IndexedDB.
        const gone = await c.query('SELECT 1 FROM deleted_photo_keys WHERE user_id = $1 AND client_key = $2', [userId, clientKey]);
        if (gone.rows.length > 0) return { photo: null, created: false };
        const dup = await c.query<PhotoRow>(
          `SELECT id, file_name, mime_type, size_bytes, sort_order, created_at, client_key FROM user_photos
            WHERE user_id = $1 AND client_key = $2`,
          [userId, clientKey]
        );
        if (dup.rows.length > 0) return { photo: toDto(dup.rows[0]), created: false };
      }
      const stats = await c.query<{ n: string; next: string }>(
        `SELECT COUNT(*) AS n, COALESCE(MAX(sort_order) + 1, 0) AS next FROM user_photos WHERE user_id = $1 AND role = 'gallery'`,
        [userId]
      );
      if (Number(stats.rows[0].n) >= MAX_GALLERY_PHOTOS) {
        throw new SocialError(400, `Thư viện đã đạt giới hạn tối đa ${MAX_GALLERY_PHOTOS}/${MAX_GALLERY_PHOTOS} ảnh phụ.`, 'GALLERY_FULL');
      }
      const id = `ph-${randomUUID()}`;
      const order = Number(stats.rows[0].next);
      const fileName = this.cleanName(meta.fileName);
      await c.query(
        `INSERT INTO user_photos (id, user_id, role, mime_type, size_bytes, data, file_name, sort_order, client_key, created_at)
         VALUES ($1,$2,'gallery',$3,$4,$5,$6,$7,$8,$9)`,
        [id, userId, mime, buf.length, buf, fileName, order, clientKey ?? null, now]
      );
      return {
        photo: { id, url: `/api/photos/${id}`, fileName, mimeType: mime, sizeBytes: buf.length, order, createdAt: now, ...(clientKey ? { clientKey } : {}) },
        created: true,
      };
    });
  }

  async reorderGallery(userId: string, orderedIds: string[]): Promise<void> {
    await this.tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const own = await c.query<{ id: string }>(
        `SELECT id FROM user_photos WHERE user_id = $1 AND role = 'gallery' ORDER BY sort_order, created_at, id`,
        [userId]
      );
      const ownIds = own.rows.map((r) => r.id);
      const valid = orderedIds.length === ownIds.length && new Set(orderedIds).size === ownIds.length && orderedIds.every((id) => ownIds.includes(id));
      if (!valid) throw new SocialError(400, 'Danh sách ảnh cần sắp xếp không khớp thư viện hiện tại. Vui lòng tải lại trang.', 'VALIDATION');
      for (let i = 0; i < orderedIds.length; i += 1) {
        await c.query("UPDATE user_photos SET sort_order = $3 WHERE id = $1 AND user_id = $2 AND role = 'gallery'", [orderedIds[i], userId, i]);
      }
    });
  }

  async deleteGalleryPhoto(userId: string, photoId: string): Promise<void> {
    await this.tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const res = await c.query<{ client_key: string | null }>(
        "DELETE FROM user_photos WHERE id = $1 AND user_id = $2 AND role = 'gallery' RETURNING client_key",
        [photoId, userId]
      );
      if ((res.rowCount ?? 0) === 0) throw NOT_FOUND();
      const key = res.rows[0].client_key;
      if (key) {
        await c.query(
          'INSERT INTO deleted_photo_keys (user_id, client_key, deleted_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
          [userId, key, Date.now()]
        );
      }
      // Đánh số lại liên tục (0..n-1) như thư viện cục bộ trước đây.
      await c.query(
        `UPDATE user_photos p SET sort_order = r.rn FROM (
           SELECT id, (ROW_NUMBER() OVER (ORDER BY sort_order, created_at, id) - 1) AS rn
             FROM user_photos WHERE user_id = $1 AND role = 'gallery') r
          WHERE p.id = r.id`,
        [userId]
      );
    });
  }

  async setShowGalleryPublic(userId: string, show: boolean): Promise<void> {
    await this.pool.query(
      `INSERT INTO user_media_prefs (user_id, show_gallery_public) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET show_gallery_public = EXCLUDED.show_gallery_public`,
      [userId, show]
    );
  }

  // ---------- Phục vụ ảnh (API ảnh riêng, kiểm tra quyền xem) ----------

  /** Biểu thức SQL "viewer được xem ảnh p (chủ u)"; viewer là biểu thức SQL (tham số hoặc cột). Dùng chung cho mọi đường phục vụ ảnh. */
  private static visibleSql(viewer: string): string {
    return `(p.user_id = ${viewer} OR (
                NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ${viewer} AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = ${viewer}))
                AND (p.role = 'avatar' OR (
                  COALESCE(m.show_gallery_public, TRUE) = TRUE AND u.profile_completed = TRUE AND (
                    u.show_in_discover = TRUE
                    OR EXISTS (SELECT 1 FROM friendships f WHERE f.pair_key = CASE WHEN ${viewer} < u.id THEN ${viewer} || '::' || u.id ELSE u.id || '::' || ${viewer} END)
                    OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.status = 'pending' AND r.pair_key = CASE WHEN ${viewer} < u.id THEN ${viewer} || '::' || u.id ELSE u.id || '::' || ${viewer} END)
                  )))
              ))`;
  }

  /** Ảnh theo id. Trả null (⇒ 404) khi không tồn tại hoặc người xem không đủ quyền. */
  async servePhoto(viewerId: string, photoId: string): Promise<ServedPhoto | null> {
    const res = await this.pool.query<{ user_id: string; role: string; mime_type: string; visible: boolean }>(
      `SELECT p.user_id, p.role, p.mime_type, ${MediaStore.visibleSql('$1')} AS visible
         FROM user_photos p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN user_media_prefs m ON m.user_id = p.user_id
        WHERE p.id = $2`,
      [viewerId, photoId]
    );
    const row = res.rows[0];
    if (!row || !row.visible) return null;
    return {
      mimeType: row.mime_type,
      etag: `"${photoId}"`,
      load: async () => {
        const data = await this.pool.query<{ data: Buffer }>('SELECT data FROM user_photos WHERE id = $1', [photoId]);
        return data.rows[0]?.data ?? null;
      },
    };
  }

  /**
   * Đường nhanh cho GET /api/photos/:id: xác thực phiên + kiểm tra quyền xem + (tùy chọn) lấy dữ liệu ảnh trong MỘT truy vấn.
   *   - Phiên: giống SessionManager (băm token khớp bảng sessions, chưa hết hạn, người dùng còn tồn tại).
   *   - Quyền: cùng biểu thức với servePhoto (visibleSql). Dữ liệu ảnh chỉ được trả khi đủ quyền VÀ wantData = true
   *     (yêu cầu có điều kiện If-None-Match khớp ETag ⇒ wantData = false, không đọc bytea).
   */
  async servePhotoForSession(
    tokenHashes: string[],
    photoId: string,
    wantData: boolean,
    now = Date.now()
  ): Promise<
    | { kind: 'unauthenticated' }
    | { kind: 'not_found' }
    | { kind: 'ok'; mimeType: string; etag: string; data: Buffer | null }
  > {
    if (tokenHashes.length === 0) return { kind: 'unauthenticated' };
    const res = await this.pool.query<{ viewer_id: string; found: boolean; visible: boolean | null; mime_type: string | null; data: Buffer | null }>(
      `WITH v AS (
         SELECT s.user_id AS viewer_id
           FROM sessions s JOIN users vu ON vu.id = s.user_id
          WHERE s.token_hash = ANY($1::text[]) AND s.expires_at >= $3
          LIMIT 1
       ), x AS (
         SELECT v.viewer_id, p.id AS photo_id, p.mime_type, p.data,
                ${MediaStore.visibleSql('v.viewer_id')} AS visible
           FROM v
           LEFT JOIN user_photos p ON p.id = $2
           LEFT JOIN users u ON u.id = p.user_id
           LEFT JOIN user_media_prefs m ON m.user_id = p.user_id
       )
       SELECT viewer_id, (photo_id IS NOT NULL) AS found, visible, mime_type,
              CASE WHEN visible AND $4::boolean THEN data END AS data
         FROM x`,
      [tokenHashes, photoId, now, wantData]
    );
    const row = res.rows[0];
    if (!row) return { kind: 'unauthenticated' };
    if (!row.found || !row.visible) return { kind: 'not_found' };
    return { kind: 'ok', mimeType: row.mime_type ?? 'application/octet-stream', etag: `"${photoId}"`, data: row.data };
  }

  /** Ảnh đại diện của một người (chủ yếu cho ảnh cũ dạng data URL). Không bị chặn hai chiều ⇒ xem được. */
  async serveAvatarOf(viewerId: string, targetId: string): Promise<{ redirectTo?: string; mimeType?: string; etag?: string; load?: () => Promise<Buffer | null> } | null> {
    const res = await this.pool.query<{ avatar_md5: string; is_data: boolean; photo: string | null; preset: string | null; blocked: boolean }>(
      `SELECT md5(u.avatar) AS avatar_md5, (u.avatar LIKE 'data:%') AS is_data,
              CASE WHEN u.avatar LIKE '/api/photos/%' THEN substring(u.avatar FROM 13) END AS photo,
              CASE WHEN u.avatar NOT LIKE 'data:%' AND u.avatar NOT LIKE '/api/photos/%' THEN u.avatar END AS preset,
              ($1 <> u.id AND EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))) AS blocked
         FROM users u WHERE u.id = $2`,
      [viewerId, targetId]
    );
    const row = res.rows[0];
    if (!row || row.blocked) return null;
    if (row.photo) return { redirectTo: `/api/photos/${row.photo}` };
    if (row.preset) return { redirectTo: row.preset };
    if (!row.is_data) return null;
    return {
      etag: `"av-${row.avatar_md5}"`,
      load: async () => {
        const r = await this.pool.query<{ avatar: string }>('SELECT avatar FROM users WHERE id = $1', [targetId]);
        const m = DATA_URL_REGEX.exec(r.rows[0]?.avatar ?? '');
        if (!m) return null;
        const buf = Buffer.from(m[2], 'base64');
        return sniffImageMime(buf) ? buf : null;
      },
    };
  }
}
