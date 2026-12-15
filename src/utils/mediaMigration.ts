/**
 * B3.2 – Chuyển ảnh thư viện cũ trong IndexedDB (cục bộ trên trình duyệt) lên Backend.
 *
 * An toàn dữ liệu:
 *   - Chỉ chuyển ảnh của CHÍNH tài khoản đang đăng nhập (khóa chủ sở hữu "real:<authUser.id>").
 *   - KHÔNG xóa / sửa bất kỳ bản ghi IndexedDB nào (kể cả khi đã tải lên thành công).
 *   - Chạy lại nhiều lần không nhân đôi ảnh: mỗi ảnh gửi kèm khóa client = id bản ghi IndexedDB, Backend bỏ qua
 *     khóa đã có. Ảnh nào tải lên lỗi thì giữ nguyên và thử lại ở lần đăng nhập sau.
 */
import type { StoredPhotoRecord } from './profileGalleryStorage';

export interface MigrationPlanItem {
  record: StoredPhotoRecord;
  clientKey: string;
}

/** Ảnh cục bộ cần chuyển: đúng chủ sở hữu, đúng vai trò thư viện, chưa có trên server; giữ thứ tự cũ. */
export function planLocalGalleryMigration(
  records: StoredPhotoRecord[],
  ownerKey: string,
  serverClientKeys: ReadonlySet<string>
): MigrationPlanItem[] {
  return records
    .filter((r) => r.ownerKey === ownerKey && r.role === 'gallery' && !serverClientKeys.has(r.id))
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    .map((record) => ({ record, clientKey: record.id }));
}

export interface MigrationResult {
  uploaded: number;
  failed: number;
  /** true khi server báo thư viện đã đầy (dừng sớm, các ảnh còn lại giữ nguyên ở IndexedDB). */
  galleryFull: boolean;
}

export async function runLocalGalleryMigration(
  plan: MigrationPlanItem[],
  upload: (item: MigrationPlanItem) => Promise<void>,
  shouldContinue: () => boolean = () => true
): Promise<MigrationResult> {
  const result: MigrationResult = { uploaded: 0, failed: 0, galleryFull: false };
  for (const item of plan) {
    if (!shouldContinue()) break;
    try {
      await upload(item);
      result.uploaded += 1;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'GALLERY_FULL') {
        result.galleryFull = true;
        break;
      }
      result.failed += 1;
    }
  }
  return result;
}
