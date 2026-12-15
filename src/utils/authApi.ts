import {
  AccountPrivacySettings,
  AuthCapabilities,
  AuthUser,
} from '../types/union';

export class ApiError extends Error {
  status: number;
  field?: string;
  emailServiceConfigured?: boolean;
  /** Mã lỗi nghiệp vụ do Backend trả (ví dụ GALLERY_FULL), nếu có. */
  code?: string;

  constructor(
    message: string,
    status: number,
    field?: string,
    emailServiceConfigured?: boolean,
    code?: string
  ) {
    super(message);
    this.code = code;
    this.name = 'ApiError';
    this.status = status;
    this.field = field;
    this.emailServiceConfigured = emailServiceConfigured;
  }
}

export const SESSION_EXPIRED_EVENT = 'union:session-expired';

// B1-FINAL – nhiều tab: mọi request gửi kèm id tài khoản mà giao diện đang dùng; Backend từ chối thao tác ghi
// (409 ACCOUNT_MISMATCH) nếu phiên thực tế thuộc tài khoản khác (tab khác đã đăng nhập tài khoản khác).
export const ACCOUNT_HEADER = 'X-Union-Account-Id';
export const ACCOUNT_MISMATCH_EVENT = 'union:account-mismatch';
let expectedAccountId: string | null = null;

/** App gọi mỗi khi đổi tài khoản trên giao diện (authUser.id, hoặc null khi chưa đăng nhập). */
export function setExpectedAccountId(id: string | null): void {
  expectedAccountId = id;
}

export function getExpectedAccountId(): string | null {
  return expectedAccountId;
}

const PUBLIC_AUTH_ENDPOINTS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/me',
  '/api/auth/capabilities',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
];

// D2 (B1-T7): so khớp CHÍNH XÁC đường dẫn (bỏ query). Trước đây dùng startsWith nên
// '/api/auth/verify-email/resend' (cần đăng nhập) bị nhận nhầm là '/api/auth/verify-email' (công khai)
// và 401 của nó không phát sự kiện hết phiên.
export function isPublicAuthEndpoint(url: string): boolean {
  const path = url.split('?')[0].split('#')[0];
  return PUBLIC_AUTH_ENDPOINTS.includes(path);
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(expectedAccountId ? { [ACCOUNT_HEADER]: expectedAccountId } : {}),
  };

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      credentials: 'include',
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new ApiError(
      'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối Internet và thử lại.',
      0
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      typeof window !== 'undefined' &&
      !isPublicAuthEndpoint(url)
    ) {
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    }
    if (
      response.status === 409 &&
      data.code === 'ACCOUNT_MISMATCH' &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent(ACCOUNT_MISMATCH_EVENT));
    }
    const msg =
      typeof data.error === 'string'
        ? data.error
        : response.status === 401
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          : 'Đã xảy ra lỗi kết nối. Vui lòng thử lại.';
    const field = typeof data.field === 'string' ? data.field : undefined;
    const emailServiceConfigured =
      typeof data.emailServiceConfigured === 'boolean'
        ? data.emailServiceConfigured
        : undefined;
    const code = typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(msg, response.status, field, emailServiceConfigured, code);
  }

  return data as T;
}

export async function fetchAuthCapabilities(): Promise<AuthCapabilities> {
  return apiRequest<AuthCapabilities>('/api/auth/capabilities', {
    method: 'GET',
  });
}

export async function fetchAuthSession(): Promise<{
  authenticated: boolean;
  user: AuthUser | null;
  emailServiceConfigured?: boolean;
  databaseProvider?: 'postgresql' | 'sqlite';
}> {
  return apiRequest('/api/auth/me', { method: 'GET' });
}

export async function loginWithUnionCredentials(
  email: string,
  password: string
): Promise<AuthUser> {
  const res = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return res.user;
}

export async function registerUnionAccount(
  email: string,
  password: string,
  confirmPassword: string
): Promise<{
  user: AuthUser;
  verificationEmailSent: boolean;
  emailServiceConfigured: boolean;
}> {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, confirmPassword }),
  });
}

export async function logoutSession(): Promise<void> {
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

export async function changeAccountPassword(payload: {
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function requestPasswordReset(
  email: string
): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function submitResetPassword(payload: {
  token: string;
  newPassword: string;
  confirmNewPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyEmailToken(
  token: string
): Promise<{ ok: boolean; user: AuthUser | null }> {
  return apiRequest('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

// F1 (B1-T7.1): mỗi token xác minh chỉ được gửi lên Backend MỘT lần trong vòng đời trang.
// Màn hình /verify-email có thể chạy lại effect (re-render, React StrictMode mount → unmount → mount);
// mọi lần gọi với cùng token dùng chung một Promise nên request lặp (và lỗi 400 "đã được sử dụng"
// của nó) không thể ghi đè kết quả thành công. Chỉ giữ trong bộ nhớ (KHÔNG localStorage), tối đa vài
// token gần nhất; lỗi mạng (status 0) được bỏ khỏi bộ nhớ để lần mở lại trang có thể thử lại.
type VerifyEmailResult = { ok: boolean; user: AuthUser | null };
const MAX_TRACKED_VERIFY_TOKENS = 5;
const verifyEmailRequests = new Map<string, Promise<VerifyEmailResult>>();

export function verifyEmailTokenOnce(token: string): Promise<VerifyEmailResult> {
  const existing = verifyEmailRequests.get(token);
  if (existing) return existing;
  const request = verifyEmailToken(token);
  verifyEmailRequests.set(token, request);
  while (verifyEmailRequests.size > MAX_TRACKED_VERIFY_TOKENS) {
    const oldest = verifyEmailRequests.keys().next().value as string;
    verifyEmailRequests.delete(oldest);
  }
  request.catch((err: unknown) => {
    if (
      err instanceof ApiError &&
      err.status === 0 &&
      verifyEmailRequests.get(token) === request
    ) {
      verifyEmailRequests.delete(token);
    }
  });
  return request;
}

// F2 (B1-T7.1): xác minh email KHÔNG tạo/đổi trạng thái đăng nhập. Sau khi xác minh thành công,
// trạng thái đăng nhập chỉ được làm mới từ GET /api/auth/me (cookie phiên hiện tại), và chỉ khi
// phiên đó vẫn là ĐÚNG tài khoản đang đăng nhập trên giao diện. User trong phản hồi của
// /api/auth/verify-email không bao giờ được dùng để đặt authUser.
export function resolveAuthUserAfterEmailVerification(
  current: AuthUser | null,
  session: { authenticated: boolean; user: AuthUser | null }
): AuthUser | null {
  if (!current) return current;
  if (!session.authenticated || !session.user) return current;
  if (session.user.id !== current.id) return current;
  return session.user;
}

export async function resendVerificationEmail(): Promise<{
  ok: boolean;
  message: string;
}> {
  return apiRequest('/api/auth/verify-email/resend', { method: 'POST' });
}

export async function updatePrivacySettings(
  privacy: AccountPrivacySettings
): Promise<{ user: AuthUser; message: string }> {
  return apiRequest('/api/account/privacy', {
    method: 'PATCH',
    body: JSON.stringify(privacy),
  });
}

export async function submitCompleteProfile(payload: {
  fullName: string;
  avatar: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  purposes: string[];
  bio: string;
}): Promise<AuthUser> {
  const res = await apiRequest<{ user: AuthUser }>('/api/profile/complete', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function updateServerProfile(payload: {
  fullName: string;
  avatar?: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  bio: string;
  purposes: string[];
}): Promise<AuthUser> {
  const res = await apiRequest<{ user: AuthUser }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function sendChallengeInviteApi(targetUserId: string): Promise<{
  userId: string;
  status: 'pending';
  sentAt: number;
  expiresAt: number;
}> {
  const res = await apiRequest<{
    invite: {
      userId: string;
      status: 'pending';
      sentAt: number;
      expiresAt: number;
    };
  }>('/api/challenge/invite', {
    method: 'POST',
    body: JSON.stringify({ targetUserId }),
  });
  return res.invite;
}
