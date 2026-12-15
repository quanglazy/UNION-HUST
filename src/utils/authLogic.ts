import {
  ALL_INTEREST_TAGS,
  ASSETS,
  CONNECTION_PURPOSES,
  HUST_COHORTS,
  HUST_SCHOOLS,
  HUST_UNIVERSITY_NAME,
} from '../data/mockData';
import {
  AuthUser,
  OnboardingDraft,
  StudentProfile,
  VerifiedAuthFields,
} from '../types/union';

export const MIN_ONBOARDING_INTERESTS = 3;
export const MAX_ONBOARDING_COURSES = 10;

export const PRESET_AVATAR_OPTIONS: { label: string; src: string }[] = [
  { label: 'Ảnh mẫu 1', src: ASSETS.minhAnh },
  { label: 'Ảnh mẫu 2', src: ASSETS.quangHuy },
  { label: 'Ảnh mẫu 3', src: ASSETS.ducMinh },
  { label: 'Ảnh mẫu 4', src: ASSETS.thaoLinh },
];

const HUST_EMAIL_REGEX =
  /^[a-z0-9._%+-]+@([a-z0-9-]+\.)?hust\.edu\.vn$/i;

export interface ValidationErrors {
  [field: string]: string;
}

export interface RouteGuardDecision {
  allowed: boolean;
  redirectTo: '/' | '/login' | '/onboarding' | '/home' | null;
  notice?: string;
}

export interface PasswordStrengthInfo {
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasDigit: boolean;
  isStrong: boolean;
  score: number; // 0..4
  label: string;
}

export function normalizeHustEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidHustEmail(raw: string): boolean {
  const email = normalizeHustEmail(raw);
  return HUST_EMAIL_REGEX.test(email);
}

export function evaluatePasswordStrength(password: string): PasswordStrengthInfo {
  const hasMinLength = password.length >= 8 && password.length <= 128;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const score = [hasMinLength, hasUppercase, hasLowercase, hasDigit].filter(
    Boolean
  ).length;
  const isStrong = score === 4;

  let label = 'Chưa đạt';
  if (score === 4) label = 'Mạnh';
  else if (score === 3) label = 'Trung bình';
  else if (score >= 1) label = 'Yếu';

  return {
    hasMinLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    isStrong,
    score,
    label,
  };
}

export function validatePasswordStrength(password: string): string | null {
  if (!password) {
    return 'Vui lòng nhập mật khẩu tài khoản UNION HUST.';
  }
  if (password.length < 8 || password.length > 128) {
    return 'Mật khẩu cần từ 8 đến 128 ký tự.';
  }
  const info = evaluatePasswordStrength(password);
  if (!info.isStrong) {
    return 'Mật khẩu cần có ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.';
  }
  return null;
}

export function validateLoginInput(
  emailRaw: string,
  password: string
): ValidationErrors {
  const errors: ValidationErrors = {};
  const email = normalizeHustEmail(emailRaw);

  if (!email) {
    errors.email = 'Vui lòng nhập email sinh viên HUST.';
  } else if (!isValidHustEmail(email)) {
    errors.email =
      'Chỉ chấp nhận email Đại học Bách khoa Hà Nội (@sis.hust.edu.vn hoặc @hust.edu.vn).';
  }

  if (!password) {
    errors.password = 'Vui lòng nhập mật khẩu tài khoản UNION HUST.';
  }

  return errors;
}

export function validateRegisterInput(
  emailRaw: string,
  password: string,
  confirmPassword: string
): ValidationErrors {
  const errors: ValidationErrors = {};
  const email = normalizeHustEmail(emailRaw);

  if (!email) {
    errors.email = 'Vui lòng nhập email sinh viên HUST.';
  } else if (!isValidHustEmail(email)) {
    errors.email =
      'Chỉ chấp nhận email Đại học Bách khoa Hà Nội (@sis.hust.edu.vn hoặc @hust.edu.vn).';
  }

  const pwError = validatePasswordStrength(password);
  if (pwError) {
    errors.password = pwError;
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Vui lòng nhập lại mật khẩu để xác nhận.';
  } else if (password !== confirmPassword) {
    errors.confirmPassword = 'Mật khẩu xác nhận không khớp.';
  }

  return errors;
}

export function validateChangePasswordInput(
  currentPassword: string,
  newPassword: string,
  confirmNewPassword: string
): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!currentPassword) {
    errors.currentPassword = 'Vui lòng nhập mật khẩu hiện tại.';
  }
  const pwError = validatePasswordStrength(newPassword);
  if (pwError) {
    errors.newPassword = pwError;
  } else if (newPassword === currentPassword) {
    errors.newPassword = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  }
  if (!confirmNewPassword) {
    errors.confirmNewPassword = 'Vui lòng xác nhận mật khẩu mới.';
  } else if (newPassword !== confirmNewPassword) {
    errors.confirmNewPassword = 'Xác nhận mật khẩu mới không khớp.';
  }
  return errors;
}

export interface OnboardingFormInput {
  fullName: string;
  avatar: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  purposes: string[];
  bio: string;
}

export function validateOnboardingInput(
  input: OnboardingFormInput,
  verifiedFields?: Partial<VerifiedAuthFields>
): ValidationErrors {
  const errors: ValidationErrors = {};

  if (!verifiedFields?.fullName) {
    const trimmedName = input.fullName.trim();
    if (!trimmedName) {
      errors.fullName = 'Vui lòng nhập họ và tên của bạn.';
    } else if (trimmedName.length < 2 || trimmedName.length > 80) {
      errors.fullName = 'Họ và tên cần từ 2 đến 80 ký tự.';
    }
  }

  if (!input.avatar || !input.avatar.trim()) {
    errors.avatar = 'Vui lòng chọn hoặc tải lên ảnh đại diện.';
  }

  if (!verifiedFields?.cohort) {
    if (!input.cohort || !HUST_COHORTS.includes(input.cohort)) {
      errors.cohort = 'Vui lòng chọn khóa học của bạn tại HUST.';
    }
  }

  if (!verifiedFields?.faculty) {
    if (!input.faculty || !HUST_SCHOOLS.includes(input.faculty)) {
      errors.faculty = 'Vui lòng chọn Trường / Khoa / Viện trực thuộc HUST.';
    }
  }

  const cleanedCourses = input.courses
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && c.length <= 60);

  if (cleanedCourses.length === 0) {
    errors.courses =
      'Vui lòng chọn hoặc thêm ít nhất 1 môn học / lớp học hiện tại.';
  } else if (cleanedCourses.length > MAX_ONBOARDING_COURSES) {
    errors.courses = `Bạn có thể chọn tối đa ${MAX_ONBOARDING_COURSES} môn học.`;
  }

  const trimmedBio = input.bio.trim();
  if (!trimmedBio) {
    errors.bio = 'Vui lòng nhập giới thiệu ngắn về bản thân.';
  } else if (trimmedBio.length < 10 || trimmedBio.length > 280) {
    errors.bio = 'Giới thiệu bản thân cần từ 10 đến 280 ký tự.';
  }

  const validPurposes = input.purposes.filter((p) =>
    CONNECTION_PURPOSES.includes(p)
  );
  if (validPurposes.length === 0) {
    errors.purposes = 'Vui lòng chọn ít nhất 1 mục đích kết bạn.';
  }

  const validInterests = input.interests.filter((tag) =>
    ALL_INTEREST_TAGS.includes(tag)
  );
  if (validInterests.length < MIN_ONBOARDING_INTERESTS) {
    errors.interests = `Vui lòng chọn ít nhất ${MIN_ONBOARDING_INTERESTS} sở thích để gợi ý bạn phù hợp.`;
  }

  return errors;
}

export function toggleCourseSelection(
  current: string[],
  rawCourse: string,
  maxAllowed = MAX_ONBOARDING_COURSES
): string[] {
  const course = rawCourse.trim();
  if (!course || course.length > 60) return current;
  const exists = current.some(
    (item) => item.toLowerCase() === course.toLowerCase()
  );
  if (exists) {
    return current.filter(
      (item) => item.toLowerCase() !== course.toLowerCase()
    );
  }
  if (current.length >= maxAllowed) {
    return current;
  }
  return [...current, course];
}

export function isWelcomePath(pathname: string): boolean {
  return pathname === '/';
}

export function isPublicAuthPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/forgot-password' ||
    pathname === '/reset-password' ||
    pathname === '/verify-email'
  );
}

export function isOnboardingPath(pathname: string): boolean {
  return pathname === '/onboarding';
}

export function isKnownAuthenticatedPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return (
    clean === '/home' ||
    clean === '/feed' ||
    clean === '/friend-requests' ||
    clean === '/challenge' ||
    clean.startsWith('/challenge/') ||
    clean === '/messages' ||
    clean === '/spaces' ||
    clean.startsWith('/spaces/') ||
    clean === '/profile' ||
    clean === '/settings' ||
    clean === '/verify-email'
  );
}

export function resolveRouteGuard(
  pathname: string,
  user: Pick<AuthUser, 'profileCompleted'> | null
): RouteGuardDecision {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  // Unauthenticated users can only access Welcome (/), /login, /register, /forgot-password, /reset-password, /verify-email
  if (!user) {
    if (isPublicAuthPath(cleanPath)) {
      return { allowed: true, redirectTo: null };
    }
    if (isOnboardingPath(cleanPath)) {
      return {
        allowed: false,
        redirectTo: '/login',
        notice:
          'Vui lòng đăng nhập trước khi hoàn thiện hồ sơ cá nhân UNION HUST.',
      };
    }
    return {
      allowed: false,
      redirectTo: '/login',
      notice:
        'Trang này yêu cầu đăng nhập. Vui lòng đăng nhập tài khoản UNION HUST để tiếp tục.',
    };
  }

  // Always allow email verification callback link even while signed in
  if (cleanPath === '/verify-email') {
    return { allowed: true, redirectTo: null };
  }

  // Authenticated users with incomplete profile must finish /onboarding first
  if (!user.profileCompleted) {
    if (isOnboardingPath(cleanPath)) {
      return { allowed: true, redirectTo: null };
    }
    return {
      allowed: false,
      redirectTo: '/onboarding',
      notice: 'Hãy hoàn thiện hồ sơ cá nhân trước khi vào trang chủ UNION HUST.',
    };
  }

  // Authenticated users with completed profile skip auth/welcome/onboarding straight to /home
  if (
    cleanPath === '/' ||
    cleanPath === '/login' ||
    cleanPath === '/register' ||
    cleanPath === '/forgot-password' ||
    cleanPath === '/reset-password' ||
    isOnboardingPath(cleanPath)
  ) {
    return { allowed: false, redirectTo: '/home' };
  }

  // Unknown URL for authenticated user -> gracefully redirect to /home with notice
  if (!isKnownAuthenticatedPath(cleanPath)) {
    return {
      allowed: false,
      redirectTo: '/home',
      notice: 'Đường dẫn bạn truy cập không tồn tại — đã đưa bạn về trang Khám phá.',
    };
  }

  return { allowed: true, redirectTo: null };
}

export function getOnboardingDraftStorageKey(userId: string): string {
  return `union_hust_onboarding_draft_${userId}`;
}

export function parseOnboardingDraft(
  raw: string | null
): OnboardingDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OnboardingDraft>;
    if (!parsed || typeof parsed !== 'object') return null;

    const fullName =
      typeof parsed.fullName === 'string' ? parsed.fullName.slice(0, 80) : '';
    const avatar =
      typeof parsed.avatar === 'string' && parsed.avatar.length <= 480_000
        ? parsed.avatar
        : '';
    const cohort =
      typeof parsed.cohort === 'string' && HUST_COHORTS.includes(parsed.cohort)
        ? parsed.cohort
        : '';
    const faculty =
      typeof parsed.faculty === 'string' &&
      HUST_SCHOOLS.includes(parsed.faculty)
        ? parsed.faculty
        : '';
    const courses = Array.isArray(parsed.courses)
      ? parsed.courses
          .filter(
            (c): c is string => typeof c === 'string' && c.trim().length > 0
          )
          .slice(0, MAX_ONBOARDING_COURSES)
      : [];
    const interests = Array.isArray(parsed.interests)
      ? parsed.interests.filter(
          (tag): tag is string =>
            typeof tag === 'string' && ALL_INTEREST_TAGS.includes(tag)
        )
      : [];
    const purposes = Array.isArray(parsed.purposes)
      ? parsed.purposes.filter(
          (p): p is string =>
            typeof p === 'string' && CONNECTION_PURPOSES.includes(p)
        )
      : [];
    const bio =
      typeof parsed.bio === 'string' ? parsed.bio.slice(0, 280) : '';
    const updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : Date.now();

    const hasAnyValue =
      fullName.trim().length > 0 ||
      avatar.length > 0 ||
      cohort.length > 0 ||
      faculty.length > 0 ||
      courses.length > 0 ||
      interests.length > 0 ||
      purposes.length > 0 ||
      bio.trim().length > 0;

    if (!hasAnyValue) return null;

    return {
      fullName,
      avatar,
      cohort,
      faculty,
      courses,
      interests,
      purposes,
      bio,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function mergeDraftWithAuthUser(
  user: AuthUser,
  draft: OnboardingDraft | null
): {
  fullName: string;
  avatar: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  purposes: string[];
  bio: string;
  restoredFromDraft: boolean;
} {
  const fullName = draft?.fullName || user.profile.fullName || '';
  const avatar = draft?.avatar || user.profile.avatar || ASSETS.minhAnh;
  const cohort = draft?.cohort || user.profile.cohort || '';
  const faculty = draft?.faculty || user.profile.faculty || '';
  const courses =
    draft && draft.courses.length > 0
      ? draft.courses
      : user.profile.courses || [];
  const interests =
    draft && draft.interests.length > 0
      ? draft.interests
      : user.profile.interests || [];
  const purposes =
    draft && draft.purposes.length > 0
      ? draft.purposes
      : user.profile.purposes || [];
  const bio = draft?.bio || user.profile.bio || '';

  return {
    fullName,
    avatar,
    cohort,
    faculty,
    courses,
    interests,
    purposes,
    bio,
    restoredFromDraft: Boolean(draft),
  };
}

export function authUserToStudentProfile(user: AuthUser): StudentProfile {
  return {
    // B1-T8: hồ sơ của tài khoản thật mang đúng id do Backend cấp (trước đây là id giả 'me').
    id: user.id,
    name: user.profile.fullName || 'Sinh viên HUST',
    email: user.email,
    year: user.profile.cohort || 'K69',
    university: HUST_UNIVERSITY_NAME,
    faculty: user.profile.faculty || HUST_SCHOOLS[0],
    courses: user.profile.courses || [],
    avatar: user.profile.avatar || ASSETS.minhAnh,
    bio:
      user.profile.bio ||
      `Sinh viên ${user.profile.cohort || 'HUST'} tại ${user.profile.faculty || 'Đại học Bách khoa Hà Nội'}. Rất vui được làm quen với các bạn cùng sở thích!`,
    interests: [...(user.profile.interests || [])],
    purposes:
      user.profile.purposes && user.profile.purposes.length > 0
        ? user.profile.purposes
        : ['Tìm bạn trò chuyện', 'Học nhóm cùng tiến bộ'],
    matchReason: 'Hồ sơ sinh viên HUST của bạn',
  };
}
