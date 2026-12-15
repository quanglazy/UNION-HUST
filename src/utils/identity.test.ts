/**
 * B1-T8 – định danh tài khoản thật (authUser.id), cách ly giữa các tài khoản và với Demo A ↔ B.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySameAccountUpdate,
  classifyAccountTransition,
  isDemoPersonaId,
  isOwnAccountId,
  LEGACY_SELF_PLACEHOLDER_ID,
  resolveActiveViewerId,
  resolveRealViewerId,
  shouldLeaveDemoOnTransition,
} from './identity';
import { authUserToStudentProfile } from './authLogic';
import {
  createInitialStandardRealtimeState,
  getPresenceForUser,
} from './presenceInviteLogic';
import { filterDiscoverProfiles, DEFAULT_DISCOVER_FILTER, pickRandomChallengePartner } from './discoverLogic';
import { DISCOVER_PROFILES } from '../data/mockData';
import type { AuthUser, StudentProfile } from '../types/union';

const ID_A = '6f1c2d3e-0000-4000-8000-00000000000a';
const ID_B = '6f1c2d3e-0000-4000-8000-00000000000b';

function makeUser(id: string, email: string, fullName: string): AuthUser {
  return {
    id,
    email,
    emailVerified: false,
    profileCompleted: true,
    createdAt: 1,
    updatedAt: 1,
    profile: {
      fullName,
      avatar: '',
      cohort: 'K68',
      faculty: '',
      courses: [],
      interests: ['Lập trình', 'Âm nhạc', 'Cầu lông'],
      purposes: [],
      bio: 'Sinh viên kiểm thử định danh.',
    },
    privacy: { showInDiscover: true, showEmailOnProfile: false, allowChallengeInvites: true },
  } as unknown as AuthUser;
}
const userA = makeUser(ID_A, 'a@sis.hust.edu.vn', 'Tài Khoản A');
const userB = makeUser(ID_B, 'b@sis.hust.edu.vn', 'Tài Khoản B');

describe('B1-T8 – định danh chính của tài khoản thật là authUser.id', () => {
  it('người xem thật = authUser.id; chưa đăng nhập ⇒ id giữ chỗ (không thuộc tài khoản nào)', () => {
    assert.equal(resolveRealViewerId(userA), ID_A);
    assert.equal(resolveRealViewerId(userB), ID_B);
    assert.equal(resolveRealViewerId(null), LEGACY_SELF_PLACEHOLDER_ID);
    assert.equal(resolveRealViewerId(undefined), LEGACY_SELF_PLACEHOLDER_ID);
  });

  it('người xem đang hoạt động: Demo ⇒ vai Demo (không phải id thật); tắt Demo ⇒ authUser.id', () => {
    assert.equal(resolveActiveViewerId({ isDemoMode: false, activePersona: 'demo-a', authUser: userA }), ID_A);
    assert.equal(resolveActiveViewerId({ isDemoMode: true, activePersona: 'demo-a', authUser: userA }), 'demo-a');
    assert.equal(resolveActiveViewerId({ isDemoMode: true, activePersona: 'demo-b', authUser: userB }), 'demo-b');
    assert.ok(isDemoPersonaId('demo-a') && isDemoPersonaId('demo-b'));
    assert.ok(!isDemoPersonaId(ID_A) && !isDemoPersonaId('me') && !isDemoPersonaId(null));
  });

  it('so sánh chủ sở hữu chỉ bằng id do Backend cấp – không qua email, tên hay id giả "me"', () => {
    assert.equal(isOwnAccountId(ID_A, userA), true);
    assert.equal(isOwnAccountId(ID_B, userA), false);
    assert.equal(isOwnAccountId('me', userA), false);
    assert.equal(isOwnAccountId(userA.email, userA), false);
    assert.equal(isOwnAccountId('Tài Khoản A', userA), false);
    assert.equal(isOwnAccountId(ID_A, null), false);
    assert.equal(isOwnAccountId('', userA), false);
  });

  it('hồ sơ hiển thị của tài khoản thật mang đúng authUser.id (trước đây là "me")', () => {
    assert.equal(authUserToStudentProfile(userA).id, ID_A);
    assert.equal(authUserToStudentProfile(userB).id, ID_B);
    assert.notEqual(authUserToStudentProfile(userA).id, authUserToStudentProfile(userB).id);
  });

  it('presence ban đầu của tài khoản thật được tạo theo authUser.id (Online, chưa sẵn sàng, không mô phỏng)', () => {
    const rt = createInitialStandardRealtimeState(1_000, ID_A);
    const me = getPresenceForUser(ID_A, rt);
    assert.equal(me.online, true);
    assert.equal(me.readyForChat, false);
    assert.equal(me.isSimulated, false);
    assert.equal(rt.presenceByUserId.me, undefined, 'không còn bản ghi id giả "me"');
    // Hồ sơ mẫu vẫn Offline như trước; tài khoản khác không có presence giả.
    assert.equal(getPresenceForUser('quang-huy', rt).online, false);
    assert.equal(getPresenceForUser(ID_B, rt).online, false);
    // Mặc định (không truyền id) giữ hành vi cũ cho id giữ chỗ.
    assert.equal(createInitialStandardRealtimeState(1_000).presenceByUserId.me.online, true);
  });

  it('Khám phá / Thử thách ngẫu nhiên không bao giờ chọn chính người xem (theo id thật)', () => {
    const self: StudentProfile = { ...authUserToStudentProfile(userA) };
    const pool = [self, ...DISCOVER_PROFILES];
    const visible = filterDiscoverProfiles(pool, DEFAULT_DISCOVER_FILTER, [], ID_A);
    assert.ok(!visible.some((p) => p.id === ID_A));
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const picked = pickRandomChallengePartner(pool, [], null, r, ID_A);
      assert.ok(picked && picked.id !== ID_A);
    }
    // Danh sách hồ sơ mẫu không đổi.
    assert.deepEqual(DISCOVER_PROFILES.map((p) => p.id).slice(0, 1), ['quang-huy']);
  });
});

describe('B1-T8 – cách ly giữa các tài khoản và phản hồi đến muộn', () => {
  it('phản hồi của A chỉ áp dụng khi giao diện vẫn là A', () => {
    const aUpdated = { ...userA, profile: { ...userA.profile, fullName: 'A đã sửa' } } as AuthUser;
    assert.equal(applySameAccountUpdate(userA, aUpdated), aUpdated);
    // A đã đăng xuất, B đang đăng nhập ⇒ phản hồi muộn của A không ghi đè B.
    assert.equal(applySameAccountUpdate(userB, aUpdated), userB);
    // Đã đăng xuất ⇒ không tạo lại trạng thái đăng nhập từ phản hồi muộn.
    assert.equal(applySameAccountUpdate(null, aUpdated), null);
  });

  it('phân loại chuyển tài khoản: F5 (initial) / đăng nhập / đăng xuất / đổi tài khoản / không đổi', () => {
    assert.equal(classifyAccountTransition(undefined, ID_A), 'initial');
    assert.equal(classifyAccountTransition(undefined, null), 'initial');
    assert.equal(classifyAccountTransition(null, ID_A), 'login');
    assert.equal(classifyAccountTransition(ID_A, null), 'logout');
    assert.equal(classifyAccountTransition(ID_A, ID_B), 'switch');
    assert.equal(classifyAccountTransition(ID_A, ID_A), 'none');
    assert.equal(classifyAccountTransition(null, null), 'none');
  });

  it('chế độ Demo: giữ khi F5 cùng phiên; thoát (giữ dữ liệu Demo) khi đăng nhập / đăng xuất / đổi tài khoản', () => {
    assert.equal(shouldLeaveDemoOnTransition('initial'), false);
    assert.equal(shouldLeaveDemoOnTransition('none'), false);
    assert.equal(shouldLeaveDemoOnTransition('login'), true);
    assert.equal(shouldLeaveDemoOnTransition('logout'), true);
    assert.equal(shouldLeaveDemoOnTransition('switch'), true);
  });

  it('chuỗi A → B → A: mỗi bước dùng đúng id, không có bước nào giữ id của tài khoản trước', () => {
    const steps: Array<AuthUser | null> = [userA, null, userB, null, userA];
    let previous: string | null | undefined = undefined;
    const seen: string[] = [];
    for (const u of steps) {
      const next = u?.id ?? null;
      const t = classifyAccountTransition(previous, next);
      seen.push(`${t}:${resolveRealViewerId(u)}`);
      previous = next;
    }
    assert.deepEqual(seen, [`initial:${ID_A}`, 'logout:me', `login:${ID_B}`, 'logout:me', `login:${ID_A}`]);
  });
});
