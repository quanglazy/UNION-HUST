import { ProfilePhotoItem } from '../types/union';

const DB_NAME = 'union_hust_profile_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'photos';
const OWNER_INDEX = 'by_owner';

export interface StoredPhotoRecord {
  id: string;
  ownerKey: string;
  role: 'avatar' | 'gallery';
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  order: number;
  createdAt: number;
  caption?: string;
}

export interface LoadedOwnerMedia {
  avatarRecord: StoredPhotoRecord | null;
  galleryRecords: StoredPhotoRecord[];
}

export class MediaStorageError extends Error {
  code: 'QUOTA_EXCEEDED' | 'UNSUPPORTED' | 'IO_ERROR';

  constructor(
    message: string,
    code: 'QUOTA_EXCEEDED' | 'UNSUPPORTED' | 'IO_ERROR'
  ) {
    super(message);
    this.name = 'MediaStorageError';
    this.code = code;
  }
}

export function getRealMediaOwnerKey(userId: string): string {
  return `real:${userId}`;
}

export function getDemoMediaOwnerKey(personaId: 'demo-a' | 'demo-b'): string {
  return `demo:${personaId}`;
}

export function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    (typeof e.message === 'string' &&
      e.message.toLowerCase().includes('quota'))
  );
}

function openMediaDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(
      new MediaStorageError(
        'Trình duyệt hiện tại không hỗ trợ IndexedDB để lưu ảnh cục bộ.',
        'UNSUPPORTED'
      )
    );
  }

  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(OWNER_INDEX, 'ownerKey', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      const err = request.error;
      if (isQuotaError(err)) {
        reject(
          new MediaStorageError(
            'Bộ nhớ trình duyệt không đủ dung lượng để lưu ảnh cục bộ. Hãy xóa bớt ảnh cũ hoặc chọn ảnh nhẹ hơn.',
            'QUOTA_EXCEEDED'
          )
        );
      } else {
        reject(
          new MediaStorageError(
            'Không thể mở bộ nhớ ảnh cục bộ của trình duyệt.',
            'IO_ERROR'
          )
        );
      }
    };
  });
}

export async function loadMediaByOwner(
  ownerKey: string
): Promise<LoadedOwnerMedia> {
  if (!isIndexedDbAvailable()) {
    return { avatarRecord: null, galleryRecords: [] };
  }

  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(OWNER_INDEX);
    const req = index.getAll(IDBKeyRange.only(ownerKey));

    req.onsuccess = () => {
      const records = (req.result || []) as StoredPhotoRecord[];
      let avatarRecord: StoredPhotoRecord | null = null;
      const galleryRecords: StoredPhotoRecord[] = [];
      for (const rec of records) {
        if (rec.role === 'avatar') {
          if (!avatarRecord || rec.createdAt > avatarRecord.createdAt) {
            avatarRecord = rec;
          }
        } else {
          galleryRecords.push(rec);
        }
      }
      galleryRecords.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
      resolve({ avatarRecord, galleryRecords });
    };

    req.onerror = () => {
      reject(
        new MediaStorageError(
          'Không thể đọc thư viện ảnh đã lưu cục bộ.',
          'IO_ERROR'
        )
      );
    };

    tx.oncomplete = () => db.close();
  });
}

export async function saveOwnerAvatarBlob(
  ownerKey: string,
  file: Blob,
  meta: { fileName: string; mimeType: string }
): Promise<StoredPhotoRecord> {
  const db = await openMediaDatabase();
  const record: StoredPhotoRecord = {
    id: `${ownerKey}::avatar`,
    ownerKey,
    role: 'avatar',
    blob: file,
    fileName: meta.fileName,
    mimeType: meta.mimeType || file.type || 'image/jpeg',
    sizeBytes: file.size,
    order: -1,
    createdAt: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);

    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      const err = tx.error;
      db.close();
      if (isQuotaError(err)) {
        reject(
          new MediaStorageError(
            'Trình duyệt hết dung lượng lưu ảnh cục bộ. Vui lòng xóa bớt ảnh cũ hoặc chọn ảnh nhẹ hơn.',
            'QUOTA_EXCEEDED'
          )
        );
      } else {
        reject(
          new MediaStorageError(
            'Không thể lưu ảnh đại diện cục bộ vào trình duyệt.',
            'IO_ERROR'
          )
        );
      }
    };
    tx.onabort = () => {
      const err = tx.error;
      db.close();
      if (isQuotaError(err)) {
        reject(
          new MediaStorageError(
            'Trình duyệt hết dung lượng lưu ảnh cục bộ. Vui lòng xóa bớt ảnh cũ hoặc chọn ảnh nhẹ hơn.',
            'QUOTA_EXCEEDED'
          )
        );
      } else {
        reject(
          new MediaStorageError(
            'Thao tác lưu ảnh đại diện bị hủy bởi trình duyệt.',
            'IO_ERROR'
          )
        );
      }
    };
  });
}

export async function deleteOwnerAvatarBlob(ownerKey: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(`${ownerKey}::avatar`);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(
        new MediaStorageError('Không thể xóa ảnh đại diện cục bộ.', 'IO_ERROR')
      );
    };
  });
}

export async function addGalleryPhotoBlobs(
  ownerKey: string,
  files: Array<{ blob: Blob; fileName: string; mimeType: string }>,
  startOrder: number
): Promise<StoredPhotoRecord[]> {
  const db = await openMediaDatabase();
  const now = Date.now();
  const records: StoredPhotoRecord[] = files.map((item, idx) => ({
    id: `${ownerKey}::gal::${now}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
    ownerKey,
    role: 'gallery',
    blob: item.blob,
    fileName: item.fileName,
    mimeType: item.mimeType || item.blob.type || 'image/jpeg',
    sizeBytes: item.blob.size,
    order: startOrder + idx,
    createdAt: now + idx,
  }));

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const rec of records) {
      store.put(rec);
    }

    tx.oncomplete = () => {
      db.close();
      resolve(records);
    };
    tx.onerror = () => {
      const err = tx.error;
      db.close();
      if (isQuotaError(err)) {
        reject(
          new MediaStorageError(
            'Trình duyệt không đủ dung lượng để lưu thêm ảnh cục bộ. Vui lòng xóa bớt ảnh cũ hoặc chọn ảnh dung lượng nhỏ hơn.',
            'QUOTA_EXCEEDED'
          )
        );
      } else {
        reject(
          new MediaStorageError(
            'Không thể lưu ảnh vào thư viện cục bộ của trình duyệt.',
            'IO_ERROR'
          )
        );
      }
    };
    tx.onabort = () => {
      const err = tx.error;
      db.close();
      if (isQuotaError(err)) {
        reject(
          new MediaStorageError(
            'Trình duyệt không đủ dung lượng để lưu thêm ảnh cục bộ. Vui lòng xóa bớt ảnh cũ hoặc chọn ảnh dung lượng nhỏ hơn.',
            'QUOTA_EXCEEDED'
          )
        );
      } else {
        reject(
          new MediaStorageError(
            'Thao tác lưu ảnh bị gián đoạn. Vui lòng thử lại.',
            'IO_ERROR'
          )
        );
      }
    };
  });
}

export async function getPhotoRecordById(
  id: string
): Promise<StoredPhotoRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as StoredPhotoRecord) || null);
    req.onerror = () =>
      reject(new MediaStorageError('Không thể đọc ảnh từ bộ nhớ cục bộ.', 'IO_ERROR'));
    tx.oncomplete = () => db.close();
  });
}

export async function updateGalleryPhotoOrder(
  orderedIds: string[]
): Promise<void> {
  if (!isIndexedDbAvailable() || orderedIds.length === 0) return;
  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    orderedIds.forEach((id, idx) => {
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredPhotoRecord | undefined;
        if (rec) {
          store.put({ ...rec, order: idx });
        }
      };
    });

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(
        new MediaStorageError('Không thể cập nhật thứ tự ảnh.', 'IO_ERROR')
      );
    };
  });
}

export async function deletePhotoRecordById(id: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(
        new MediaStorageError('Không thể xóa ảnh khỏi bộ nhớ cục bộ.', 'IO_ERROR')
      );
    };
  });
}

export async function clearMediaByOwner(ownerKey: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(OWNER_INDEX);
    const req = index.getAllKeys(IDBKeyRange.only(ownerKey));

    req.onsuccess = () => {
      const keys = req.result || [];
      for (const key of keys) {
        store.delete(key);
      }
    };

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(
        new MediaStorageError('Không thể dọn dẹp ảnh cục bộ.', 'IO_ERROR')
      );
    };
  });
}

export async function clearAllDemoMedia(): Promise<void> {
  await Promise.all([
    clearMediaByOwner(getDemoMediaOwnerKey('demo-a')),
    clearMediaByOwner(getDemoMediaOwnerKey('demo-b')),
  ]);
}

export function storedRecordToPhotoItem(
  record: StoredPhotoRecord,
  objectUrl: string
): ProfilePhotoItem {
  return {
    id: record.id,
    url: objectUrl,
    fileName: record.fileName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    order: record.order,
    createdAt: record.createdAt,
    isLocalOnly: true,
    caption: record.caption,
  };
}

/**
 * Resizes an image Blob/File to a compact JPEG data URL (<= 512px) compatible with the
 * existing real-account PATCH /api/profile endpoint (max 480KB avatar payload).
 */
export async function resizeBlobToServerAvatarDataUrl(
  blob: Blob
): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('Tệp ảnh không hợp lệ hoặc bị hỏng.'));
      img.onload = () => {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh đại diện.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        if (dataUrl.length > 470_000) {
          resolve(canvas.toDataURL('image/jpeg', 0.65));
          return;
        }
        resolve(dataUrl);
      };
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
