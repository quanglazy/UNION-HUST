import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ASSETS } from '../data/mockData';
import {
  createInitialDemoFriendshipState,
  DEMO_ACCOUNT_PROFILES,
  parsePersistedDemoSnapshot,
  serializeDemoSnapshot,
} from './friendshipLogic';
import {
  addOrUpdateCourseList,
  applyDemoProfileOverride,
  formatFileSizeLabel,
  getPublicGalleryPhotosForProfile,
  hasUnsavedProfileChanges,
  MAX_GALLERY_PHOTOS,
  MAX_PHOTO_SIZE_BYTES,
  moveGalleryItem,
  ProfileEditDraft,
  reorderGalleryItems,
  validateGalleryBatchSelection,
  validatePhotoFile,
  validateProfileEditDraft,
} from './profileGalleryLogic';

describe('Photo gallery validation & limits', () => {
  it('accepts valid PNG, JPG, JPEG, and WebP files under 5 MB', () => {
    const validFiles = [
      { name: 'campus.png', type: 'image/png', size: 120_000 },
      { name: 'library.jpg', type: 'image/jpeg', size: 2_500_000 },
      { name: 'club.jpeg', type: 'image/jpeg', size: 800_000 },
      { name: 'coffee.webp', type: 'image/webp', size: MAX_PHOTO_SIZE_BYTES },
    ];
    for (const file of validFiles) {
      const res = validatePhotoFile(file);
      assert.equal(res.valid, true, `Expected ${file.name} to be valid`);
    }
  });

  it('rejects unsupported file formats (PDF, GIF, SVG, TXT) before processing', () => {
    const invalidFiles = [
      { name: 'notes.pdf', type: 'application/pdf', size: 100_000 },
      { name: 'anim.gif', type: 'image/gif', size: 100_000 },
      { name: 'vector.svg', type: 'image/svg+xml', size: 10_000 },
      { name: 'script.txt', type: 'text/plain', size: 2_000 },
    ];
    for (const file of invalidFiles) {
      const res = validatePhotoFile(file);
      assert.equal(res.valid, false, `Expected ${file.name} to be rejected`);
      assert.ok(res.error && res.error.includes('JPG'));
    }
  });

  it('rejects files over 5 MB or empty files', () => {
    const tooLarge = validatePhotoFile({
      name: 'huge.jpg',
      type: 'image/jpeg',
      size: MAX_PHOTO_SIZE_BYTES + 1,
    });
    assert.equal(tooLarge.valid, false);
    assert.ok(tooLarge.error && tooLarge.error.includes('5 MB'));

    const empty = validatePhotoFile({
      name: 'empty.png',
      type: 'image/png',
      size: 0,
    });
    assert.equal(empty.valid, false);
  });

  it('deduplicates files in a batch and enforces the 8-photo gallery limit', () => {
    const existingCount = 6;
    const incoming = [
      { name: 'a.jpg', type: 'image/jpeg', size: 50_000, lastModified: 100 },
      { name: 'a.jpg', type: 'image/jpeg', size: 50_000, lastModified: 100 }, // duplicate
      { name: 'bad.pdf', type: 'application/pdf', size: 10_000, lastModified: 101 }, // invalid
      { name: 'b.png', type: 'image/png', size: 60_000, lastModified: 102 },
      { name: 'c.webp', type: 'image/webp', size: 70_000, lastModified: 103 }, // exceeds 8
    ];

    const res = validateGalleryBatchSelection(
      existingCount,
      [],
      incoming,
      MAX_GALLERY_PHOTOS
    );
    assert.equal(res.accepted.length, 2);
    assert.deepEqual(
      res.accepted.map((f) => f.name),
      ['a.jpg', 'b.png']
    );
    assert.equal(res.duplicateCount, 1);
    assert.equal(res.limitReached, true);
    assert.ok(res.errors.length >= 2);
  });

  it('blocks new additions cleanly when gallery is already at 8/8', () => {
    const res = validateGalleryBatchSelection(
      MAX_GALLERY_PHOTOS,
      [],
      [{ name: 'extra.png', type: 'image/png', size: 20_000 }],
      MAX_GALLERY_PHOTOS
    );
    assert.equal(res.accepted.length, 0);
    assert.equal(res.limitReached, true);
    assert.ok(res.errors[0].includes('8/8'));
  });
});

describe('Gallery reordering & formatting', () => {
  it('moves gallery items left and right while reindexing order immutably', () => {
    const items = [
      { id: 'p1', order: 0 },
      { id: 'p2', order: 1 },
      { id: 'p3', order: 2 },
    ];
    const movedRight = moveGalleryItem(items, 'p1', 'next');
    assert.deepEqual(
      movedRight.map((i) => `${i.id}:${i.order}`),
      ['p2:0', 'p1:1', 'p3:2']
    );
    // Original unchanged
    assert.equal(items[0].id, 'p1');

    const movedLeft = moveGalleryItem(movedRight, 'p3', 'prev');
    assert.deepEqual(
      movedLeft.map((i) => `${i.id}:${i.order}`),
      ['p2:0', 'p3:1', 'p1:2']
    );

    // Out-of-bounds is a no-op
    assert.equal(reorderGalleryItems(items, 0, -1), items);
    assert.equal(formatFileSizeLabel(512_000), '500 KB');
    assert.equal(formatFileSizeLabel(2 * 1024 * 1024), '2.0 MB');
  });
});

describe('Profile edit validation, courses CRUD & unsaved changes guard', () => {
  const validDraft: ProfileEditDraft = {
    name: 'Nguyễn Minh Anh',
    year: 'K69',
    faculty: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
    courses: ['ITSS2 (IT4549)', 'Cơ sở dữ liệu'],
    bio: 'Sinh viên SoICT Bách khoa thích xem phim indie và cầu lông.',
    interests: ['Xem phim', 'Âm nhạc', 'Cầu lông'],
    purposes: ['Tìm bạn trò chuyện'],
    avatar: ASSETS.minhAnh,
  };

  it('passes validation for a complete valid profile draft', () => {
    const errors = validateProfileEditDraft(validDraft);
    assert.deepEqual(errors, {});
  });

  it('returns clear per-field errors for missing/invalid profile inputs', () => {
    const errors = validateProfileEditDraft({
      ...validDraft,
      name: ' ',
      year: 'K99',
      faculty: 'Không hợp lệ',
      courses: [],
      bio: 'Quá ngắn',
      interests: ['Xem phim', 'Âm nhạc'],
      purposes: [],
      avatar: '',
    });
    assert.ok(errors.fullName);
    assert.ok(errors.cohort);
    assert.ok(errors.faculty);
    assert.ok(errors.courses);
    assert.ok(errors.bio);
    assert.ok(errors.interests);
    assert.ok(errors.purposes);
    assert.ok(errors.avatar);
  });

  it('supports adding, editing, and deduplicating courses up to 10 items', () => {
    const added = addOrUpdateCourseList(['ITSS2 (IT4549)'], 'Mạng máy tính');
    assert.deepEqual(added.courses, ['ITSS2 (IT4549)', 'Mạng máy tính']);
    assert.equal(added.error, undefined);

    const dup = addOrUpdateCourseList(added.courses, 'itss2 (it4549)');
    assert.ok(dup.error);
    assert.equal(dup.courses.length, 2);

    const edited = addOrUpdateCourseList(added.courses, 'Mạng máy tính (IT3080)', 1);
    assert.deepEqual(edited.courses, [
      'ITSS2 (IT4549)',
      'Mạng máy tính (IT3080)',
    ]);
  });

  it('accurately detects unsaved profile changes for cancel confirmation', () => {
    assert.equal(hasUnsavedProfileChanges(validDraft, { ...validDraft }), false);
    assert.equal(
      hasUnsavedProfileChanges(validDraft, { ...validDraft, name: 'Tên mới' }),
      true
    );
    assert.equal(
      hasUnsavedProfileChanges(validDraft, { ...validDraft }, true),
      true
    );
  });
});

describe('Demo A/B profile persistence, isolation & gallery privacy', () => {
  it('merges Demo overrides and respects showGalleryOnPublicProfile privacy toggle', () => {
    const sampleGallery = [
      {
        id: 'g1',
        url: 'blob:mock-1',
        fileName: 'hust1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 12_000,
        order: 0,
        createdAt: 1,
        isLocalOnly: true,
      },
    ];
    const mergedPublic = applyDemoProfileOverride(
      DEMO_ACCOUNT_PROFILES['demo-a'],
      {
        name: 'Minh Anh K69 (Đã sửa)',
        year: 'K69',
        faculty: DEMO_ACCOUNT_PROFILES['demo-a'].faculty,
        courses: ['ITSS2 (IT4549)'],
        bio: 'Hồ sơ Demo A đã cập nhật.',
        interests: ['Xem phim', 'Âm nhạc', 'Cầu lông'],
        purposes: ['Tìm bạn trò chuyện'],
        showGalleryOnPublicProfile: true,
        updatedAt: 1000,
      },
      null,
      sampleGallery
    );
    assert.equal(mergedPublic.name, 'Minh Anh K69 (Đã sửa)');
    assert.equal(getPublicGalleryPhotosForProfile(mergedPublic).length, 1);

    const mergedPrivate = applyDemoProfileOverride(
      DEMO_ACCOUNT_PROFILES['demo-a'],
      {
        name: 'Minh Anh K69 (Ẩn ảnh)',
        year: 'K69',
        faculty: DEMO_ACCOUNT_PROFILES['demo-a'].faculty,
        courses: ['ITSS2 (IT4549)'],
        bio: 'Hồ sơ Demo A ẩn thư viện ảnh phụ.',
        interests: ['Xem phim', 'Âm nhạc', 'Cầu lông'],
        purposes: ['Tìm bạn trò chuyện'],
        showGalleryOnPublicProfile: false,
        updatedAt: 1001,
      },
      null,
      sampleGallery
    );
    assert.equal(getPublicGalleryPhotosForProfile(mergedPrivate).length, 0);
  });

  it('persists Demo A and Demo B profile metadata independently and strips any base64 avatar data from localStorage', () => {
    const raw = serializeDemoSnapshot({
      enabled: true,
      activePersona: 'demo-a',
      state: createInitialDemoFriendshipState(1000),
      demoProfiles: {
        'demo-a': {
          name: 'Minh Anh Custom A',
          year: 'K69',
          faculty: DEMO_ACCOUNT_PROFILES['demo-a'].faculty,
          courses: ['ITSS2 (IT4549)'],
          bio: 'Bio riêng của Demo A.',
          interests: ['Xem phim', 'Âm nhạc', 'Cầu lông'],
          purposes: ['Tìm bạn trò chuyện'],
          avatarPreset: 'data:image/png;base64,SHOULD_BE_STRIPPED',
          hasCustomAvatarBlob: true,
          showGalleryOnPublicProfile: true,
          updatedAt: 2000,
        },
        'demo-b': {
          name: 'Quang Huy Custom B',
          year: 'K68',
          faculty: DEMO_ACCOUNT_PROFILES['demo-b'].faculty,
          courses: ['Cơ sở dữ liệu'],
          bio: 'Bio riêng của Demo B.',
          interests: ['Lập trình', 'Âm nhạc', 'Xem phim'],
          purposes: ['Học nhóm cùng tiến bộ'],
          avatarPreset: ASSETS.quangHuy,
          hasCustomAvatarBlob: false,
          showGalleryOnPublicProfile: false,
          updatedAt: 2001,
        },
      },
    });

    assert.equal(raw.includes('SHOULD_BE_STRIPPED'), false);
    const parsed = parsePersistedDemoSnapshot(raw);
    assert.ok(parsed?.demoProfiles?.['demo-a']);
    assert.ok(parsed?.demoProfiles?.['demo-b']);
    assert.equal(parsed?.demoProfiles?.['demo-a']?.name, 'Minh Anh Custom A');
    assert.equal(parsed?.demoProfiles?.['demo-a']?.avatarPreset, undefined);
    assert.equal(parsed?.demoProfiles?.['demo-a']?.hasCustomAvatarBlob, true);
    assert.equal(parsed?.demoProfiles?.['demo-b']?.name, 'Quang Huy Custom B');
    assert.equal(parsed?.demoProfiles?.['demo-b']?.avatarPreset, ASSETS.quangHuy);
    assert.equal(
      parsed?.demoProfiles?.['demo-b']?.showGalleryOnPublicProfile,
      false
    );
  });
});
