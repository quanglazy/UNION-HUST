# Hợp đồng API hiện tại – UNION HUST

> Phạm vi: B1-T4. Mô tả **đúng hành vi hiện có** của `server/createApp.ts` mà Frontend (`src/utils/authApi.ts`) đang dùng.
> Được kiểm chứng tự động bởi `server/api.contract.test.ts` (chạy trong `bun run test:db`).
> Quy ước chung (CSRF, định dạng lỗi, cookie, mã trạng thái): xem `docs/API_CONVENTIONS.md`.
> Mục 4 liệt kê **lỗi đã biết** – đó là hành vi hiện tại nhưng **không phải hợp đồng** cần duy trì.

## 1. Tổng quan endpoint

| # | Method & đường dẫn | Cần đăng nhập | Chống CSRF | Frontend gọi từ | Rate limit |
|---|---|---|---|---|---|
| 1 | `GET /api/auth/capabilities` | Không | Không | `fetchAuthCapabilities` (**không có màn hình nào gọi**) | – |
| 2 | `GET /api/auth/me` | Không (trả trạng thái) | Không | `fetchAuthSession` – App khởi động / F5 / Thử lại | – |
| 3 | `POST /api/auth/register` | Không | Có | `AuthScreen` (Đăng ký) | 10 / IP / 15 phút, khóa 15 phút |
| 4 | `POST /api/auth/login` | Không | Có | `AuthScreen` (Đăng nhập) | 5 / (IP, email) / 15 phút, khóa 15 phút; thành công thì xóa bộ đếm |
| 5 | `POST /api/auth/logout` | Không (idempotent) | Có | `App` (Đăng xuất) | – |
| 6 | `POST /api/auth/change-password` | **Có** | Có | `SettingsScreen` | 5 / tài khoản / 15 phút; thành công thì xóa bộ đếm |
| 7 | `POST /api/auth/forgot-password` | Không | Có | `ForgotPasswordScreen` | 5 / IP / 15 phút |
| 8 | `POST /api/auth/reset-password` | Không | Có | `ForgotPasswordScreen` (`/reset-password?token=`) | – (token 256 bit) |
| 9 | `POST /api/auth/verify-email` | Không | Có | `ForgotPasswordScreen` (`/verify-email?token=`) | – (token 256 bit) |
| 10 | `POST /api/auth/verify-email/resend` | **Có** | Có | `SettingsScreen` | 3 / tài khoản / 15 phút |
| 11 | `GET /api/account/:userId` | **Có**, chỉ chính mình | Không | (**Frontend không gọi**) | – |
| 12 | `PATCH /api/account/privacy`, `PATCH /api/account/:userId/privacy` | **Có**, chỉ chính mình | Có | `SettingsScreen` (dạng không có `:userId`) | – |
| 13 | `POST /api/profile/complete` | **Có** | Có | `ProfileOnboardingScreen` | – |
| 14 | `PATCH /api/profile`, `PATCH /api/profile/:userId` | **Có**, chỉ chính mình | Có | `App` (sửa hồ sơ, đổi ảnh đại diện) – dạng không có `:userId` | – |
| 15 | `POST /api/challenge/invite` | **Có** | Có | `sendChallengeInviteApi` (**không có màn hình nào gọi**) | – |

`:userId` chấp nhận `me` hoặc đúng id của tài khoản đang đăng nhập; id khác (kể cả id không tồn tại) → `403` với cùng thông báo, nên không thể dò id nào tồn tại.

Không có endpoint nào trả dữ liệu của **người dùng khác**. Các tính năng xã hội (Khám phá, Kết bạn, Tin nhắn, Thử thách 3 phút, Bảng tin) hiện chạy hoàn toàn ở Frontend (dữ liệu mẫu và localStorage) – API của chúng thuộc B2–B9.

## 2. Đối tượng `PublicAccount` (`AuthUser` ở Frontend)

Là **dạng duy nhất** dữ liệu tài khoản rời khỏi máy chủ. Đúng các khóa sau, không hơn:

```jsonc
{
  "id": "u-<20 ký tự hex>",
  "email": "ten.2025xxxx@sis.hust.edu.vn",      // đã chuẩn hóa chữ thường
  "provider": "union_credentials",
  "emailVerified": false,
  "profileCompleted": false,
  "verifiedFields": { "email": false, "fullName": false, "cohort": false, "faculty": false }, // email = emailVerified
  "profile": {
    "fullName": "", "cohort": "", "faculty": "", "courses": [], "interests": [],
    "bio": "", "purposes": [], "avatar": "/src/assets/images/avatar_minh_anh_1794933122152.jpg" // luôn có giá trị
  },
  "privacy": { "showInDiscover": true, "showEmailOnProfile": false, "allowChallengeInvites": true }, // mặc định
  "createdAt": 1797284579290,   // mili-giây Unix
  "updatedAt": 1797284579290
}
```

**Không bao giờ** có: hash/salt mật khẩu, token phiên, token email (kể cả dạng hash). Bộ test quét mọi phản hồi để bảo đảm điều này.

## 3. Chi tiết từng endpoint

Ký hiệu lỗi: `400 field=x` nghĩa là body `{ "error": "<thông báo tiếng Việt>", "field": "x" }`. Không ghi `field` nghĩa là chỉ có `{ "error" }`.
Mọi route có "Chống CSRF" đều có thể trả `403` (xem `API_CONVENTIONS.md`); lỗi database → `503`, lỗi khác → `500` (thông báo chung).

### 3.1. `GET /api/auth/capabilities`
- `200 { emailServiceConfigured: boolean, databaseProvider: "postgresql" }`. `emailServiceConfigured` = có `RESEND_API_KEY`.

### 3.2. `GET /api/auth/me`
- Không có/sai/hết hạn cookie → `200 { authenticated: false, user: null, emailServiceConfigured, databaseProvider }` (**không** trả 401).
- Phiên hợp lệ → `200 { authenticated: true, user: PublicAccount, emailServiceConfigured, databaseProvider }`.
- Phiên hết hạn bị xóa khỏi database khi phát hiện. Không gia hạn phiên, không đặt lại cookie.

### 3.3. `POST /api/auth/register`
- Body: `{ email, password, confirmPassword }`.
- Thứ tự kiểm tra: rate limit → email → độ mạnh mật khẩu → xác nhận → email trùng.
- `201 { user: PublicAccount, verificationEmailSent: boolean, emailServiceConfigured: boolean }` + cookie phiên (đăng nhập luôn).
- Email: bỏ khoảng trắng, chữ thường; phải khớp `^[a-z0-9._%+-]+@([a-z0-9-]+\.)?hust\.edu\.vn$` (không phân biệt hoa thường).
- Mật khẩu: 8–128 ký tự, có chữ hoa, chữ thường, chữ số.
- Lỗi: `400 field=email` · `400 field=password` · `400 field=confirmPassword` · `409 field=email` (đã đăng ký, kể cả khi đăng ký đồng thời) · `429`.
- Có `RESEND_API_KEY`: tạo token xác minh (24 giờ) và gửi email; gửi lỗi vẫn `201` với `verificationEmailSent: false`. Không có: không gửi, `verificationEmailSent: false`. **Không** chặn tính năng nào khi chưa xác minh.

### 3.4. `POST /api/auth/login`
- Body: `{ email, password }`.
- Thứ tự: email → mật khẩu rỗng → rate limit → xác thực. Lỗi định dạng (400) **không** bị tính vào rate limit.
- `200 { user: PublicAccount }` + cookie phiên **mới** (các phiên khác vẫn giữ).
- Lỗi: `400 field=email` · `400 field=password` · `401` (sai mật khẩu **hoặc** email chưa đăng ký – cùng thông báo) · `429` (kể cả khi lần đó đúng mật khẩu).

### 3.5. `POST /api/auth/logout`
- `200 { ok: true }` + cookie xóa (`Max-Age=0`). Phiên trong database bị xóa; phiên khác của cùng tài khoản giữ nguyên. Không có phiên vẫn `200`.

### 3.6. `POST /api/auth/change-password`
- Body: `{ currentPassword, newPassword, confirmNewPassword }`.
- Thứ tự: đăng nhập → `currentPassword` rỗng → rate limit → đúng mật khẩu hiện tại → độ mạnh → khác mật khẩu cũ → xác nhận.
- `200 { ok: true, message }`; giữ phiên hiện tại (không đổi cookie), **xóa mọi phiên khác**.
- Lỗi: `401` · `400 field=currentPassword` (rỗng hoặc **sai** – cố ý 400, không phải 401, để Frontend không tự đăng xuất) · `400 field=newPassword` (yếu hoặc trùng mật khẩu cũ) · `400 field=confirmNewPassword` · `429`.

### 3.7. `POST /api/auth/forgot-password`
- Body: `{ email }`. Thứ tự: rate limit → email → dịch vụ email.
- `200 { ok: true, message }` – **giống hệt nhau** dù email có đăng ký hay không; chỉ email đã đăng ký nhận thư (token 30 phút, dùng 1 lần; yêu cầu mới vô hiệu hóa token cũ chưa dùng).
- Lỗi: `400 field=email` · `503 { error, emailServiceConfigured: false }` (chưa cấu hình email – không giả lập thành công) · `429`.

### 3.8. `POST /api/auth/reset-password`
- Body: `{ token, newPassword, confirmNewPassword }`. Thứ tự: token (≥ 32 ký tự) → độ mạnh → xác nhận → dùng token.
- `200 { ok: true, message }`; **xóa mọi phiên** của tài khoản; không tự đăng nhập.
- Lỗi: `400` (token thiếu/sai/hết hạn/đã dùng/sai mục đích) · `400 field=newPassword` · `400 field=confirmNewPassword`. Lỗi mật khẩu **không** làm mất token.

### 3.9. `POST /api/auth/verify-email`
- Body: `{ token }`. Không cần đăng nhập.
- `200 { ok: true, user: PublicAccount }` với `emailVerified: true`.
- Lỗi: `400` (token thiếu/sai/hết hạn/đã dùng/sai mục đích).

### 3.10. `POST /api/auth/verify-email/resend`
- Thứ tự: đăng nhập → đã xác minh → dịch vụ email → rate limit → gửi.
- `200 { ok: true, message }` (gửi liên kết mới, liên kết cũ hết hiệu lực) · đã xác minh → `200 { ok: true, message }` không gửi thư.
- Lỗi: `401` · `503 { error, emailServiceConfigured: false }` · `429` · `502` (nhà cung cấp email lỗi).

### 3.11. `GET /api/account/:userId`
- `200 { user: PublicAccount }` · `401` · `403`.

### 3.12. `PATCH /api/account/privacy` (và `/api/account/:userId/privacy`)
- Body: bất kỳ tập con của `{ showInDiscover, showEmailOnProfile, allowChallengeInvites }` (boolean). Trường không gửi hoặc không phải boolean giữ giá trị cũ.
- `200 { user: PublicAccount, message }` · `401` · `403`.

### 3.13. `POST /api/profile/complete` (onboarding)
- Body: `{ fullName, avatar, cohort, faculty, courses[], interests[], purposes[], bio }`.
- Thứ tự kiểm tra và `field` tương ứng: `fullName` (2–80 ký tự sau trim) → `avatar` → `cohort` (`K65`–`K71`) → `faculty` (8 Trường/Khoa/Viện) → `courses` (≥ 1) → `bio` (10–280) → `purposes` (≥ 1 hợp lệ) → `interests` (≥ 3 hợp lệ).
- `avatar`: 1 trong 4 ảnh mẫu `/src/assets/images/...`, hoặc `data:image/(png|jpeg|jpg|webp);base64,...` dài ≤ 480.000 ký tự. URL ngoài, SVG… bị từ chối.
- Chuẩn hóa: `courses` bỏ rỗng/không phải chuỗi/> 60 ký tự, bỏ trùng (không phân biệt hoa thường), tối đa 10; `interests`/`purposes` chỉ giữ giá trị trong danh sách, bỏ trùng.
- `200 { user: PublicAccount }` với `profileCompleted: true`. Không yêu cầu xác minh email.
- Lỗi: `401` · `400 field=<trường>`.

### 3.14. `PATCH /api/profile` (và `/api/profile/:userId`)
- Body: các trường như onboarding, **tất cả tùy chọn**; trường không gửi giữ nguyên. Frontend luôn gửi đủ (kèm `avatar` khi đổi ảnh).
- Bắt buộc sau khi gộp: `fullName` 2–80, `avatar` hợp lệ, `interests` ≥ 3, `bio` ≥ 10.
- `200 { user: PublicAccount }` · `401` · `403` · `400 { error }` (**không** có `field`).
- Khác biệt với onboarding (hành vi hiện tại, xem mục 4): `cohort`/`faculty` không hợp lệ bị bỏ qua (giữ giá trị cũ); `bio` > 280 bị cắt; `courses`/`purposes` rỗng giữ giá trị cũ.

### 3.15. `POST /api/challenge/invite`
- Route tối thiểu giữ từ bản gốc, **không lưu gì vào database**. Body: `{ targetUserId }`; chỉ nhận id mẫu `quang-huy`, `duc-minh`, `thao-linh`.
- `201 { invite: { userId, status: "pending", sentAt, expiresAt = sentAt + 24h } }`.
- Lỗi: `401` · `400` (thiếu, `me` hoặc chính mình) · `404` (id khác).
- Frontend hiện **không** gọi route này. Sẽ được thay bằng API lời mời thật ở các giai đoạn sau.

## 4. Lỗi đã biết và sai lệch (KHÔNG phải hợp đồng)

| # | Hiện tượng | Ảnh hưởng | Xử lý |
|---|---|---|---|
| K1 | JSON sai định dạng → `500` thay vì `400` | Thông báo lỗi sai bản chất | T5 (đã thống nhất). Test `todo` |
| K2 | Body > 700kb → `500` thay vì `413` | Như trên | Đề xuất cùng T5. Test `todo` |
| K3 | Route `/api/...` không tồn tại: `createApp`/Vercel trả trang HTML 404 của Express; server cục bộ (`server.ts`) với GET trả **trang SPA `200`** | Client API nhận HTML thay vì JSON | Chờ xác nhận. Test `todo` |
| K4 | IP lấy từ header `X-Forwarded-For` do client tự đặt ⇒ vượt được rate limit theo IP (đăng ký, quên mật khẩu, khóa đăng nhập theo IP+email) | Giảm hiệu quả chống spam/brute-force | Chờ xác nhận (phụ thuộc hạ tầng Vercel). Test `todo` |
| K5 | Đăng nhập với email chưa đăng ký bỏ qua bước băm mật khẩu (timing) | Có thể đoán email đã đăng ký qua thời gian phản hồi | T6 (đã thống nhất) |
| K6 | Đổi/đặt lại mật khẩu không nằm trong một transaction | Lỗi giữa chừng có thể để lại trạng thái dở dang | T6 (đã thống nhất) |
| D1 | `PATCH /api/profile` kiểm tra khác onboarding (mục 3.14), lỗi không có `field` | Không nhất quán; Frontend đã tự kiểm tra trước khi gửi nên chưa gây lỗi | Chờ quyết định |
| D2 | Frontend: tiền tố `/api/auth/verify-email` trong danh sách endpoint công khai cũng khớp `/api/auth/verify-email/resend` ⇒ 401 từ resend không phát sự kiện hết phiên | Hết phiên khi bấm "gửi lại" không tự đưa về `/login` (vẫn hiện thông báo lỗi) | Không sửa (Frontend đóng băng) – ghi nhận |
| D3 | `databaseProvider` trong `/me` và `/capabilities` là thông tin nội bộ, giao diện không dùng; Frontend vẫn khai báo `'sqlite'` và mặc định `'sqlite'` | Không ảnh hưởng hiển thị | Chờ quyết định |
| D4 | `GET /api/auth/capabilities`, `GET /api/account/:userId`, `POST /api/challenge/invite`, các biến thể `/:userId` – Frontend không dùng | Bề mặt API thừa | Giữ nguyên (không đổi hợp đồng) |
| D5 | `429` không có header `Retry-After`; thời gian chờ chỉ nằm trong câu thông báo | Client máy không đọc được thời gian chờ | Ghi nhận |
| D6 | Cookie luôn có `Secure; SameSite=None; Partitioned` | Truy cập bằng HTTP qua địa chỉ không phải `localhost` (ví dụ IP mạng LAN) thì trình duyệt không lưu cookie ⇒ không đăng nhập được | Ghi nhận |
