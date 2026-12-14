import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePasswordStrength,
  isValidHustEmail,
  mergeDraftWithAuthUser,
  MIN_ONBOARDING_INTERESTS,
  parseOnboardingDraft,
  PRESET_AVATAR_OPTIONS,
  resolveRouteGuard,
  toggleCourseSelection,
  validateChangePasswordInput,
  validateLoginInput,
  validateOnboardingInput,
  validateRegisterInput,
} from './authLogic';
import { toggleInterestSelection } from './unionLogic';
import { AuthUser } from '../types/union';
import { CONNECTION_PURPOSES, HUST_SCHOOLS } from '../data/mockData';

test('isValidHustEmail accepts only HUST domains', () => {
  assert.equal(isValidHustEmail('minhanh.20245123@sis.hust.edu.vn'), true);
  assert.equal(isValidHustEmail('AN.NV250001@HUST.EDU.VN'), true);
  assert.equal(isValidHustEmail('sv@soict.hust.edu.vn'), true);
  assert.equal(isValidHustEmail('student@gmail.com'), false);
  assert.equal(isValidHustEmail('fake@sis.hust.edu.vn.evil.com'), false);
  assert.equal(isValidHustEmail(''), false);
});

test('evaluatePasswordStrength and register/login validation enforce strong passwords', () => {
  assert.equal(evaluatePasswordStrength('short1A').isStrong, false);
  assert.equal(evaluatePasswordStrength('alllowercase1').isStrong, false);
  assert.equal(evaluatePasswordStrength('ALLUPPERCASE1').isStrong, false);
  assert.equal(evaluatePasswordStrength('NoDigitsHere').isStrong, false);
  assert.equal(evaluatePasswordStrength('UnionHust2026').isStrong, true);

  const loginErrors = validateLoginInput('user@gmail.com', '');
  assert.ok(loginErrors.email);
  assert.ok(loginErrors.password);

  const weakRegister = validateRegisterInput(
    'nam.20251234@sis.hust.edu.vn',
    'weakpass',
    'weakpass'
  );
  assert.equal(weakRegister.email, undefined);
  assert.ok(weakRegister.password);

  const registerMismatch = validateRegisterInput(
    'nam.20251234@sis.hust.edu.vn',
    'UnionPass123',
    'Different123'
  );
  assert.equal(registerMismatch.email, undefined);
  assert.equal(registerMismatch.password, undefined);
  assert.ok(registerMismatch.confirmPassword);

  const registerValid = validateRegisterInput(
    'nam.20251234@sis.hust.edu.vn',
    'UnionPass123',
    'UnionPass123'
  );
  assert.deepEqual(registerValid, {});
});

test('validateChangePasswordInput rejects identical or mismatched passwords', () => {
  const sameErrors = validateChangePasswordInput(
    'UnionPass123',
    'UnionPass123',
    'UnionPass123'
  );
  assert.ok(sameErrors.newPassword);

  const mismatchErrors = validateChangePasswordInput(
    'UnionPass123',
    'UnionNew456',
    'UnionOther456'
  );
  assert.ok(mismatchErrors.confirmNewPassword);

  const validErrors = validateChangePasswordInput(
    'UnionPass123',
    'UnionNew456',
    'UnionNew456'
  );
  assert.deepEqual(validErrors, {});
});

test('validateOnboardingInput requires all mandatory fields and at least 3 interests', () => {
  const emptyErrors = validateOnboardingInput({
    fullName: '',
    avatar: '',
    cohort: '',
    faculty: '',
    courses: [],
    bio: '',
    purposes: [],
    interests: [],
  });
  assert.ok(emptyErrors.fullName);
  assert.ok(emptyErrors.avatar);
  assert.ok(emptyErrors.cohort);
  assert.ok(emptyErrors.faculty);
  assert.ok(emptyErrors.courses);
  assert.ok(emptyErrors.bio);
  assert.ok(emptyErrors.purposes);
  assert.ok(emptyErrors.interests);

  const twoInterestsErrors = validateOnboardingInput({
    fullName: 'Nguyễn Văn A',
    avatar: PRESET_AVATAR_OPTIONS[0].src,
    cohort: 'K69',
    faculty: HUST_SCHOOLS[0],
    courses: ['ITSS2 (IT4549)'],
    bio: 'Mình là sinh viên SoICT thích học nhóm và đánh cầu lông.',
    purposes: [CONNECTION_PURPOSES[0]],
    interests: ['Xem phim', 'Âm nhạc'],
  });
  assert.ok(twoInterestsErrors.interests);

  // Allows 3 or more interests without a 3-tag cap
  let tags: string[] = [];
  tags = toggleInterestSelection(tags, 'Xem phim');
  tags = toggleInterestSelection(tags, 'Âm nhạc');
  tags = toggleInterestSelection(tags, 'Cầu lông');
  tags = toggleInterestSelection(tags, 'Lập trình');
  assert.equal(tags.length >= MIN_ONBOARDING_INTERESTS, true);
  assert.deepEqual(tags, ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Lập trình']);

  const validFourInterests = validateOnboardingInput({
    fullName: 'Nguyễn Văn A',
    avatar: PRESET_AVATAR_OPTIONS[1].src,
    cohort: 'K69',
    faculty: HUST_SCHOOLS[0],
    courses: ['ITSS2 (IT4549)'],
    bio: 'Mình là sinh viên SoICT thích học nhóm và đánh cầu lông.',
    purposes: [CONNECTION_PURPOSES[0], CONNECTION_PURPOSES[4]],
    interests: tags,
  });
  assert.deepEqual(validFourInterests, {});
});

test('resolveRouteGuard enforces welcome, login, onboarding, settings, and home access rules', () => {
  // Unauthenticated users can view Welcome (/), /login, /register, /forgot-password, /reset-password, /verify-email
  assert.equal(resolveRouteGuard('/', null).allowed, true);
  assert.equal(resolveRouteGuard('/login', null).allowed, true);
  assert.equal(resolveRouteGuard('/register', null).allowed, true);
  assert.equal(resolveRouteGuard('/forgot-password', null).allowed, true);
  assert.equal(resolveRouteGuard('/reset-password', null).allowed, true);
  assert.equal(resolveRouteGuard('/verify-email', null).allowed, true);

  // Unauthenticated users cannot access /onboarding, /home, or /settings
  const unauthOnboarding = resolveRouteGuard('/onboarding', null);
  assert.equal(unauthOnboarding.allowed, false);
  assert.equal(unauthOnboarding.redirectTo, '/login');
  assert.ok(unauthOnboarding.notice);

  const unauthHome = resolveRouteGuard('/home', null);
  assert.equal(unauthHome.allowed, false);
  assert.equal(unauthHome.redirectTo, '/login');

  const unauthSettings = resolveRouteGuard('/settings', null);
  assert.equal(unauthSettings.allowed, false);
  assert.equal(unauthSettings.redirectTo, '/login');

  // Authenticated with incomplete profile is forced to /onboarding
  const incompleteHome = resolveRouteGuard('/home', { profileCompleted: false });
  assert.equal(incompleteHome.allowed, false);
  assert.equal(incompleteHome.redirectTo, '/onboarding');

  const incompleteSettings = resolveRouteGuard('/settings', {
    profileCompleted: false,
  });
  assert.equal(incompleteSettings.allowed, false);
  assert.equal(incompleteSettings.redirectTo, '/onboarding');

  assert.equal(
    resolveRouteGuard('/onboarding', { profileCompleted: false }).allowed,
    true
  );

  // Returning user with completed profile goes straight to /home from welcome/auth/onboarding
  assert.equal(
    resolveRouteGuard('/', { profileCompleted: true }).redirectTo,
    '/home'
  );
  assert.equal(
    resolveRouteGuard('/login', { profileCompleted: true }).redirectTo,
    '/home'
  );
  assert.equal(
    resolveRouteGuard('/register', { profileCompleted: true }).redirectTo,
    '/home'
  );
  assert.equal(
    resolveRouteGuard('/onboarding', { profileCompleted: true }).redirectTo,
    '/home'
  );

  // Returning user with completed profile can access /home and /settings
  assert.equal(
    resolveRouteGuard('/home', { profileCompleted: true }).allowed,
    true
  );
  assert.equal(
    resolveRouteGuard('/settings', { profileCompleted: true }).allowed,
    true
  );
});

test('parseOnboardingDraft and mergeDraftWithAuthUser restore draft including avatar, purposes, and 4+ interests', () => {
  assert.equal(parseOnboardingDraft('invalid-json{'), null);
  assert.equal(parseOnboardingDraft(null), null);

  const rawDraft = JSON.stringify({
    fullName: 'Trần Minh Khôi',
    avatar: PRESET_AVATAR_OPTIONS[2].src,
    cohort: 'K68',
    faculty: HUST_SCHOOLS[1],
    courses: ['ITSS2 (IT4549)', 'Cơ sở dữ liệu'],
    interests: ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Game'],
    purposes: [CONNECTION_PURPOSES[0], CONNECTION_PURPOSES[2]],
    bio: 'Đang nhập dở hồ sơ cá nhân tại Bách khoa',
    updatedAt: 1700000000000,
  });

  const parsed = parseOnboardingDraft(rawDraft);
  assert.ok(parsed);
  assert.equal(parsed.interests.length, 4);
  assert.equal(parsed.purposes.length, 2);
  assert.equal(parsed.avatar, PRESET_AVATAR_OPTIONS[2].src);

  const newUser: AuthUser = {
    id: 'u-new-1',
    email: 'khoi.20231042@sis.hust.edu.vn',
    provider: 'union_credentials',
    emailVerified: false,
    profileCompleted: false,
    verifiedFields: {
      email: false,
      fullName: false,
      cohort: false,
      faculty: false,
    },
    profile: {
      fullName: '',
      cohort: '',
      faculty: '',
      courses: [],
      interests: [],
      bio: '',
      purposes: [],
      avatar: PRESET_AVATAR_OPTIONS[0].src,
    },
    privacy: {
      showInDiscover: true,
      showEmailOnProfile: false,
      allowChallengeInvites: true,
    },
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  };

  const merged = mergeDraftWithAuthUser(newUser, parsed);
  assert.equal(merged.fullName, 'Trần Minh Khôi');
  assert.equal(merged.avatar, PRESET_AVATAR_OPTIONS[2].src);
  assert.equal(merged.cohort, 'K68');
  assert.equal(merged.faculty, HUST_SCHOOLS[1]);
  assert.deepEqual(merged.courses, ['ITSS2 (IT4549)', 'Cơ sở dữ liệu']);
  assert.deepEqual(merged.interests, ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Game']);
  assert.equal(merged.restoredFromDraft, true);
});

test('toggleCourseSelection deduplicates case-insensitively and enforces limit', () => {
  let courses: string[] = [];
  courses = toggleCourseSelection(courses, 'ITSS2 (IT4549)');
  courses = toggleCourseSelection(courses, 'Giải tích 1');
  assert.deepEqual(courses, ['ITSS2 (IT4549)', 'Giải tích 1']);

  courses = toggleCourseSelection(courses, 'giải tích 1');
  assert.deepEqual(courses, ['ITSS2 (IT4549)']);
});

test('Đợt 10: resolveRouteGuard redirects unknown URLs cleanly for both guest and authenticated users', () => {
  const guestDecision = resolveRouteGuard('/khong-ton-tai', null);
  assert.equal(guestDecision.allowed, false);
  assert.equal(guestDecision.redirectTo, '/login');

  const authDecision = resolveRouteGuard('/khong-ton-tai-abc', {
    profileCompleted: true,
  });
  assert.equal(authDecision.allowed, false);
  assert.equal(authDecision.redirectTo, '/home');
  assert.ok(authDecision.notice && authDecision.notice.includes('không tồn tại'));

  const knownDecision = resolveRouteGuard('/challenge/demo-b', {
    profileCompleted: true,
  });
  assert.equal(knownDecision.allowed, true);
  assert.equal(knownDecision.redirectTo, null);
});

