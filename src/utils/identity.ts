/**
 * B1-T8 – Định danh người dùng (Real User Identity Foundation).
 *
 * Quy ước:
 * - Tài khoản thật: định danh chính DUY NHẤT là `authUser.id` (id do Backend cấp, lấy từ phiên qua
 *   `GET /api/auth/me` / phản hồi đăng nhập). Không dùng email, tên hiển thị hay id giả làm định danh.
 * - Demo A ↔ B: id cố định 'demo-a' / 'demo-b' (dữ liệu mô phỏng cục bộ, không bao giờ ghi vào PostgreSQL).
 * - Hồ sơ mẫu (Khám phá): id cố định như 'quang-huy', 'thao-linh', 'duc-minh' (dữ liệu mẫu, giữ nguyên).
 * - 'me' (LEGACY_SELF_PLACEHOLDER_ID) CHỈ còn dùng cho: hồ sơ giữ chỗ khi chưa đăng nhập (INITIAL_ME),
 *   dữ liệu mẫu cũ (feed seed, Không gian chung đang ẩn), giá trị mặc định của vài hàm thuần, và alias
 *   `/api/account/me` của hợp đồng API (Backend luôn quy về `auth.user.id` của phiên).
 */

export const LEGACY_SELF_PLACEHOLDER_ID = 'me';

export type DemoPersonaIdentity = 'demo-a' | 'demo-b';

export function isDemoPersonaId(id: string | null | undefined): id is DemoPersonaIdentity {
  return id === 'demo-a' || id === 'demo-b';
}

/** Định danh người xem thật: `authUser.id`; chưa đăng nhập ⇒ id giữ chỗ (không thuộc tài khoản nào). */
export function resolveRealViewerId(authUser: { id: string } | null | undefined): string {
  return authUser?.id || LEGACY_SELF_PLACEHOLDER_ID;
}

/** Người xem đang hoạt động: vai Demo khi bật Demo, ngược lại là tài khoản thật. */
export function resolveActiveViewerId(params: {
  isDemoMode: boolean;
  activePersona: DemoPersonaIdentity;
  authUser: { id: string } | null | undefined;
}): string {
  return params.isDemoMode ? params.activePersona : resolveRealViewerId(params.authUser);
}

/** `id` có phải tài khoản thật đang đăng nhập không (so sánh bằng id do Backend cấp, không qua email/tên). */
export function isOwnAccountId(
  id: string | null | undefined,
  authUser: { id: string } | null | undefined
): boolean {
  return Boolean(id && authUser?.id && id === authUser.id);
}

/**
 * Áp dụng dữ liệu tài khoản từ Backend vào state hiện tại CHỈ KHI đúng tài khoản đang đăng nhập.
 * Phản hồi đến muộn của tài khoản A (sau khi A đăng xuất / B đăng nhập) không được ghi đè state của B
 * và không được tạo lại trạng thái đăng nhập.
 */
export function applySameAccountUpdate<T extends { id: string }>(current: T | null, update: T): T | null {
  if (!current || current.id !== update.id) return current;
  return update;
}

export type AccountTransition = 'none' | 'initial' | 'login' | 'logout' | 'switch';

/**
 * Phân loại thay đổi tài khoản thật trên giao diện.
 * `previous === undefined`: chưa từng có kết quả kiểm tra phiên (lần tải trang đầu / F5).
 */
export function classifyAccountTransition(
  previous: string | null | undefined,
  next: string | null
): AccountTransition {
  if (previous === undefined) return 'initial';
  if (previous === next) return 'none';
  if (previous === null) return 'login';
  if (next === null) return 'logout';
  return 'switch';
}

/**
 * Chế độ Demo là trạng thái của phiên làm việc hiện tại: khi đăng nhập / đăng xuất / đổi tài khoản thì
 * quay về tài khoản thật (dữ liệu Demo được GIỮ NGUYÊN). Tải lại trang (F5) với cùng phiên thì giữ Demo.
 */
export function shouldLeaveDemoOnTransition(transition: AccountTransition): boolean {
  return transition === 'login' || transition === 'logout' || transition === 'switch';
}
