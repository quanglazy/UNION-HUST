# Hợp đồng API hiện tại – UNION HUST

> Phạm vi: B1-T4, cập nhật B1-T5, B1-T6 (Backend Security Hardening), B1-T7 (Email Verification Foundation), B1-T7.1 (Email Verification Fix) và B1-FINAL (chống ghi nhầm tài khoản khi nhiều tab). Mô tả **đúng hành vi hiện có** của Backend (lắp ráp ở `server/createApp.ts`, route trong `server/routes/`) mà Frontend (`src/utils/authApi.ts`) đang dùng.
> Được kiểm chứng tự động bởi `server/api.contract.test.ts` (qua `createApp`) và `server/server.integration.test.ts` (qua `server.ts` dev/production và `api/index.ts` của Vercel), chạy trong `bun run test:db`.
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
| 16 | `GET /api/health` *(mới, B1-T5)* | Không | Không | (dành cho giám sát/vận hành, Frontend không gọi) | – |

**Phân loại theo yêu cầu truy cập:**

| Nhóm | Route | Cookie phiên | Header chống CSRF |
|---|---|---|---|
| Công khai, chỉ đọc | `GET /api/auth/capabilities`, `GET /api/auth/me`, `GET /api/health` | Không cần (`/me` đọc cookie nếu có) | Không |
| Công khai, thay đổi dữ liệu | `POST /api/auth/register`, `login`, `logout`, `forgot-password`, `reset-password`, `verify-email` | **Không** cần | **Bắt buộc** |
| Cần đăng nhập, chỉ đọc | `GET /api/account/:userId` | Bắt buộc (`401` nếu thiếu) | Không |
| Cần đăng nhập, thay đổi dữ liệu | `POST /api/auth/change-password`, `POST /api/auth/verify-email/resend`, `PATCH /api/account[/:userId]/privacy`, `POST /api/profile/complete`, `PATCH /api/profile[/:userId]`, `POST /api/challenge/invite` | Bắt buộc (`401` nếu thiếu) | **Bắt buộc** |

Header chống CSRF được kiểm tra **trước** cookie: request thay đổi dữ liệu thiếu header luôn nhận `403`, dù có đăng nhập hay không.

`:userId` chấp nhận `me` hoặc đúng id của tài khoản đang đăng nhập; id khác (kể cả id không tồn tại) → `403` với cùng thông báo, nên không thể dò id nào tồn tại.

Ở B1 không có endpoint nào trả dữ liệu của **người dùng khác** (từ B2: xem mục 8). Các tính năng xã hội (Khám phá, Kết bạn, Tin nhắn, Thử thách 3 phút, Bảng tin) hiện chạy hoàn toàn ở Frontend (dữ liệu mẫu và localStorage) – API của chúng thuộc B2–B9.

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

Áp dụng cho **mọi** route (không nhắc lại ở từng mục):
- Route có "Chống CSRF" có thể trả `403` (xem `API_CONVENTIONS.md`).
- Body không phải JSON hợp lệ (khi `Content-Type: application/json`) → `400 { "error": "Dữ liệu gửi lên không đúng định dạng JSON." }` *(B1-T5, trước đây 500)*.
- Body lớn hơn **700kb** (716.800 byte, giới hạn không đổi) → `413 { "error": "Dữ liệu gửi lên vượt quá dung lượng cho phép." }` *(B1-T5, trước đây 500)*.
- Body dùng bảng mã ký tự không hỗ trợ (ví dụ `Content-Type: application/json; charset=latin1`) → `415 { "error": "Bảng mã ký tự của dữ liệu gửi lên không được hỗ trợ. Vui lòng dùng UTF-8." }`; kiểu nén không hỗ trợ (`Content-Encoding` khác gzip/deflate/identity) → `415 { "error": "Kiểu nén của dữ liệu gửi lên không được hỗ trợ." }` *(B1-T6, D7, trước đây 500)*.
- Body không đọc được (dữ liệu nén hỏng, client ngắt giữa chừng, độ dài sai) → `400 { "error": "Không đọc được dữ liệu gửi lên. Vui lòng thử lại." }`; tham số đường dẫn mã hóa `%` sai (ví dụ `/api/account/%E0%A4%A`) → `400 { "error": "Yêu cầu không hợp lệ." }` *(B1-T6, D7, trước đây 500)*.
- Lỗi database → `503`; lỗi khác → `500` (thông báo chung).
- Mọi phản hồi `/api` có header `X-Request-Id` (UUID) để đối chiếu với log máy chủ *(B1-T5)*.
- Mọi phản hồi `/api` (kể cả lỗi) có security header chặt *(B1-T6)*: `Content-Security-Policy: default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`/`Cross-Origin-Resource-Policy: same-origin`, không có `X-Powered-By`; `Strict-Transport-Security: max-age=31536000; includeSubDomains` chỉ ở production (`server.ts` với `NODE_ENV=production`) và Vercel. Không có header CORS nào (`Access-Control-Allow-*`).
- Mọi phản hồi `429` có header `Retry-After` = số giây chờ **thực tế còn lại** (thường `900` ngay khi bị khóa) *(B1-T6, D5)*; câu thông báo giữ nguyên.
- Rate limit theo IP dùng **IP tin cậy** *(B1-T6, K4)*: `server.ts` (local/tự host) dùng địa chỉ socket TCP, bỏ qua mọi header `X-Forwarded-For`/`X-Real-IP`/`X-Vercel-Forwarded-For`/`Forwarded`; `api/index.ts` (Vercel) dùng `x-vercel-forwarded-for` (dự phòng `x-real-ip`) do Vercel ghi đè. Chi tiết: `API_CONVENTIONS.md` mục 8.

**Route không tồn tại:** mọi method tới `/api` hoặc `/api/...` không khớp route nào (kể cả sai method trên đường dẫn có thật, ví dụ `GET /api/auth/login`; riêng `OPTIONS` trên đường dẫn có thật vẫn được Express tự trả `200` kèm header `Allow` như trước) → `404 { "error": "Không tìm thấy API được yêu cầu." }` JSON *(B1-T5)*. Áp dụng như nhau ở `createApp`, server cục bộ (`bun run dev`), `server.ts` production và Vercel; không bao giờ trả trang giao diện. Không cần header chống CSRF.

### 3.1. `GET /api/auth/capabilities`
- `200 { emailServiceConfigured: boolean, databaseProvider: "postgresql" }`. `emailServiceConfigured` = có `RESEND_API_KEY`, **hoặc** *(B1-T7)* hộp thư giả lập cho developer đang bật (`EMAIL_TRANSPORT=dev-outbox`, chỉ `server.ts` trên máy phát triển – xem `docs/API_CONVENTIONS.md` mục 9). Trên production/staging/Vercel giá trị này **chỉ** phản ánh `RESEND_API_KEY` như trước.

### 3.2. `GET /api/auth/me`
- Không có/sai/hết hạn cookie → `200 { authenticated: false, user: null, emailServiceConfigured, databaseProvider }` (**không** trả 401).
- Phiên hợp lệ → `200 { authenticated: true, user: PublicAccount, emailServiceConfigured, databaseProvider }`.
- Phiên hết hạn bị xóa khỏi database khi phát hiện. Không gia hạn phiên, không đặt lại cookie.
- Nếu request gửi nhiều giá trị `union_session` (trình duyệt còn cookie kiểu cũ trước B1-T6), giá trị hợp lệ đầu tiên được dùng *(B1-T6)*.

### 3.3. `POST /api/auth/register`
- Body: `{ email, password, confirmPassword }`.
- Thứ tự kiểm tra: rate limit → email → độ mạnh mật khẩu → xác nhận → email trùng.
- `201 { user: PublicAccount, verificationEmailSent: boolean, emailServiceConfigured: boolean }` + cookie phiên (đăng nhập luôn).
- Email: bỏ khoảng trắng, chữ thường; phải khớp `^[a-z0-9._%+-]+@([a-z0-9-]+\.)?hust\.edu\.vn$` (không phân biệt hoa thường).
- Mật khẩu: 8–128 ký tự, có chữ hoa, chữ thường, chữ số.
- Lỗi: `400 field=email` · `400 field=password` · `400 field=confirmPassword` · `409 field=email` (đã đăng ký, kể cả khi đăng ký đồng thời) · `429`.
- Có `RESEND_API_KEY`: tạo token xác minh (24 giờ) và gửi email; gửi lỗi vẫn `201` với `verificationEmailSent: false`. Không có: không gửi, `verificationEmailSent: false`. **Không** chặn tính năng nào khi chưa xác minh.
- *(B1-T7)* Token: 32 byte ngẫu nhiên (64 ký tự hex) chỉ nằm trong liên kết email; database chỉ lưu SHA-256 (`auth_tokens.token_hash`). Liên kết: `<URL gốc tin cậy>/verify-email?token=…` – URL gốc lấy từ `APP_URL` (bắt buộc ở production), không bao giờ từ `Host`/`X-Forwarded-Host` tùy ý do client gửi (`docs/API_CONVENTIONS.md` mục 9).

### 3.4. `POST /api/auth/login`
- Body: `{ email, password }`.
- Thứ tự: email → mật khẩu rỗng → rate limit → xác thực. Lỗi định dạng (400) **không** bị tính vào rate limit.
- `200 { user: PublicAccount }` + cookie phiên **mới** (các phiên khác vẫn giữ).
- Lỗi: `400 field=email` · `400 field=password` · `401` (sai mật khẩu **hoặc** email chưa đăng ký – cùng thông báo) · `429` (kể cả khi lần đó đúng mật khẩu).
- Email chưa đăng ký vẫn chạy một lần scrypt với hash giả cùng tham số, nên thời gian xử lý tương đương sai mật khẩu *(B1-T6, K5)*.

### 3.5. `POST /api/auth/logout`
- `200 { ok: true }` + cookie xóa (`Max-Age=0`). Phiên trong database bị xóa; phiên khác của cùng tài khoản giữ nguyên. Không có phiên vẫn `200`.
- Từ B1-T6: hủy phiên của **mọi** giá trị `union_session` mà request gửi lên (kể cả cookie kiểu cũ), và xóa cả cookie kiểu cũ (xem mục 5).

### 3.6. `POST /api/auth/change-password`
- Body: `{ currentPassword, newPassword, confirmNewPassword }`.
- Thứ tự: đăng nhập → `currentPassword` rỗng → rate limit → đúng mật khẩu hiện tại → độ mạnh → khác mật khẩu cũ → xác nhận.
- `200 { ok: true, message }`; giữ phiên hiện tại (không đổi cookie), **xóa mọi phiên khác**.
- Lỗi: `401` · `400 field=currentPassword` (rỗng hoặc **sai** – cố ý 400, không phải 401, để Frontend không tự đăng xuất) · `400 field=newPassword` (yếu hoặc trùng mật khẩu cũ) · `400 field=confirmNewPassword` · `429`.
- *(B1-T6, K6)* Đổi mật khẩu + xóa bộ đếm sai mật khẩu + hủy các phiên khác nằm trong **một transaction**; lỗi ở bất kỳ bước nào ⇒ `500` và không thay đổi gì. Trong transaction kiểm tra lại: phiên hiện tại còn hiệu lực (nếu bị hủy đồng thời ⇒ `401`) và mật khẩu chưa bị đổi kể từ lúc xác minh (nếu đã bị đổi đồng thời ⇒ `400 field=currentPassword`) – đúng như phản hồi khi các yêu cầu đến tuần tự. Nhiều yêu cầu đổi mật khẩu đồng thời: đúng một yêu cầu thành công.

### 3.7. `POST /api/auth/forgot-password`
- Body: `{ email }`. Thứ tự: rate limit → email → dịch vụ email.
- `200 { ok: true, message }` – **giống hệt nhau** dù email có đăng ký hay không; chỉ email đã đăng ký nhận thư (token 30 phút, dùng 1 lần; yêu cầu mới vô hiệu hóa token cũ chưa dùng). Email chưa đăng ký: không tạo token, không gửi thư.
- Lỗi: `400 field=email` · `503 { error, emailServiceConfigured: false }` (chưa cấu hình email – không giả lập thành công) · `429`.
- *(B1-T7, R1)* Phản hồi `200` **không sớm hơn 1000ms** kể từ khi nhận request, dù email đã đăng ký (tạo token + gửi thư) hay chưa – che chênh lệch thời gian khi nhà cung cấp email phản hồi trong 1 giây. Thư được gửi **xong** rồi mới phản hồi (không gửi nền). Lỗi 400/429/503 không chờ (không phụ thuộc email có tồn tại).
- *(B1-T7)* Ngoài giới hạn 5 yêu cầu / IP / 15 phút: tối đa **3 email đặt lại mật khẩu / tài khoản / 15 phút**. Vượt giới hạn: phản hồi **vẫn giống hệt** `200` (không `429`, không `Retry-After` – không để lộ tài khoản tồn tại), không tạo token mới, không gửi thư; liên kết đã gửi trước đó vẫn dùng được.

### 3.8. `POST /api/auth/reset-password`
- Body: `{ token, newPassword, confirmNewPassword }`. Thứ tự: token (≥ 32 ký tự) → độ mạnh → xác nhận → dùng token.
- `200 { ok: true, message }`; **xóa mọi phiên** của tài khoản; không tự đăng nhập.
- Lỗi: `400` (token thiếu/sai/hết hạn/đã dùng/sai mục đích) · `400 field=newPassword` · `400 field=confirmNewPassword`. Lỗi mật khẩu **không** làm mất token.
- *(B1-T6, K6)* Kiểm tra lại token, đánh dấu đã dùng, đổi mật khẩu, hủy mọi phiên trong **một transaction**: lỗi ở bất kỳ bước nào ⇒ `500`, token **vẫn dùng được**, mật khẩu và phiên không đổi. Nhiều yêu cầu đồng thời cùng token: đúng một thành công, còn lại `400`.

### 3.9. `POST /api/auth/verify-email`
- Body: `{ token }`. Không cần đăng nhập.
- `200 { ok: true }` *(B4: không còn trả `user` – người gọi có thể chưa đăng nhập; Frontend vốn không dùng `user` này, tự đọc lại qua `GET /api/auth/me`)*. Sau khi xác minh `emailVerified = true`.
- Lỗi: `400` (token thiếu/sai/hết hạn/đã dùng/sai mục đích).
- *(B1-T6, K6)* Dùng token + đánh dấu đã xác minh trong **một transaction** (lỗi ⇒ token không bị mất).
- *(B1-T7.1)* **Không tạo, không đổi phiên**: không có `Set-Cookie`; cookie gửi kèm (nếu có) giữ nguyên. Người đang đăng nhập A mở liên kết của B ⇒ B được xác minh, `/api/auth/me` vẫn là A. Frontend **không** dùng thông tin tài khoản trong phản hồi để đặt trạng thái đăng nhập – sau khi xác minh, Frontend làm mới từ `GET /api/auth/me` và chỉ cập nhật khi phiên đó đúng là tài khoản đang đăng nhập (F2). Frontend gửi mỗi token **một lần** trong vòng đời trang (F1). Mở lại / F5 liên kết đã dùng ⇒ `400` như mọi token đã dùng.

### 3.10. `POST /api/auth/verify-email/resend`
- Thứ tự: đăng nhập → đã xác minh → dịch vụ email → rate limit → gửi.
- `200 { ok: true, message }` (gửi liên kết mới, liên kết cũ hết hiệu lực) · đã xác minh → `200 { ok: true, message }` không gửi thư.
- Lỗi: `401` · `503 { error, emailServiceConfigured: false }` · `429` · `502` (nhà cung cấp email lỗi, quá thời gian chờ 10 giây, hoặc lỗi kết nối).
- *(B1-T7)* Hủy token cũ + tạo token mới trong **một transaction** (khóa dòng `users`): lỗi database ⇒ `500`, token cũ **vẫn dùng được**, không gửi thư. Nhiều yêu cầu đồng thời: luôn còn đúng **một** token chưa dùng (token của yêu cầu ghi sau cùng). Lưu ý: `502` xảy ra **sau** khi token mới đã thay token cũ (hành vi có từ trước, giữ nguyên) – liên kết cũ không còn dùng được.
- *(B1-T7)* Frontend xử lý `401` của endpoint này như mọi endpoint cần đăng nhập: phát sự kiện hết phiên và đưa về `/login` (sửa D2).

### 3.10a. `GET /api/dev/mail` *(B1-T7 – CHỈ cho developer, KHÔNG phải API của sản phẩm)*
- Hộp thư giả lập: trả các email mà server **không gửi ra ngoài** khi `EMAIL_TRANSPORT=dev-outbox`. Frontend không dùng.
- Chỉ hoạt động khi **đủ** cả: `server.ts` không ở production (`createApp({ allowDevOutbox: true })`), `EMAIL_TRANSPORT=dev-outbox`, môi trường development/test, không có `NODE_ENV=production`/`VERCEL`/`VERCEL_ENV`, kết nối TCP từ chính máy (127.0.0.0/8, `::1`) **và** header `Host` là `localhost`/`127.0.0.1`/`[::1]`. Thiếu một điều kiện ⇒ `404 { error }` giống route không tồn tại. `api/index.ts` (Vercel) không bao giờ có route này.
- `200 { transport: "dev-outbox", messages: [{ id, to, subject, text, links: string[], createdAt }] }` (mới nhất trước; tối đa 50 thư, giữ trong bộ nhớ tối đa 24 giờ hoặc tới khi tắt server). Query `?to=<email>` để lọc. Trình duyệt (`Accept: text/html`) nhận trang HTML có liên kết bấm được. `Cache-Control: no-store`.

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

### 3.16. `GET /api/health` *(B1-T5)*
- Không cần đăng nhập, không cần header chống CSRF. Có `Cache-Control: no-store`. `HEAD` cũng được.
- Sẵn sàng → `200 { "status": "ok", "checks": { "database": "ok" } }`.
- Không khả dụng → `503 { "status": "unavailable", "checks": { "database": "unavailable" }, "error": "Hệ thống dữ liệu UNION HUST tạm thời không khả dụng. Vui lòng thử lại sau." }`. Trường hợp: không kết nối/truy vấn được PostgreSQL, khởi tạo database thất bại (thiếu cấu hình, chưa migrate, schema lệch), hoặc quá **3 giây**. Trên Vercel, khi ứng dụng chưa khởi tạo được, `/api/health` vẫn trả đúng dạng `503` này.
- Mỗi lần gọi chỉ chạy `SELECT 1`; kiểm tra migration/schema chỉ chạy **một lần** khi khởi tạo.
- Không chứa thông tin kết nối, máy chủ, phiên bản, schema hay dữ liệu người dùng. Chi tiết lỗi chỉ ghi log máy chủ (kèm request ID).

## 4. Lỗi đã biết và sai lệch (KHÔNG phải hợp đồng)

**Đã xử lý ở B1-T5** (nay là hợp đồng, xem đầu mục 3):

| # | Trước T5 | Sau T5 | Kiểm thử |
|---|---|---|---|
| K1 | JSON sai định dạng → `500` | `400 { error }` | test thường (trước là `todo`) |
| K2 | Body > 700kb → `500` | `413 { error }`, giới hạn giữ nguyên 700kb | test thường (trước là `todo`) |
| K3 | `/api` không tồn tại: `createApp`/Vercel trả HTML 404; server cục bộ và `server.ts` production với GET trả **trang SPA `200`** | `404 { error }` JSON ở mọi điểm khởi chạy, mọi method | test thường (trước là `todo`) + kiểm thử qua server thật |

**Đã xử lý ở B1-T6** (nay là hợp đồng):

| # | Trước T6 | Sau T6 | Kiểm thử |
|---|---|---|---|
| K4 | IP lấy từ `X-Forwarded-For` do client tự đặt ⇒ đổi header là vượt được rate limit theo IP | Local/tự host: địa chỉ socket, bỏ qua mọi header IP. Vercel: `x-vercel-forwarded-for`/`x-real-ip` do Vercel ghi đè; header thiếu/không hợp lệ ⇒ chung một nhóm | test thường (trước là `todo`) + giả mạo 4 loại header, 15 request đồng thời, chế độ Vercel, qua `server.ts` và `api/index.ts` |
| K5 | Email chưa đăng ký: ~3ms; email có thật sai mật khẩu: ~31ms (đo 60 lần) | Cả hai ~31ms (chênh trung vị 0,15ms, tỉ lệ 1,005) – scrypt với hash giả | test so sánh trung vị + đo lặp lại 60 lần |
| K6 | Đổi/đặt lại mật khẩu, xác minh email gồm nhiều câu lệnh rời: lỗi giữa chừng để lại trạng thái dở dang (đã đo: mật khẩu đã đổi + token đã dùng nhưng phiên chưa hủy); 4 yêu cầu đổi mật khẩu đồng thời đều `200` | Một transaction cho mỗi nghiệp vụ, kiểm tra lại token/phiên/mật khẩu bên trong; rollback toàn bộ khi lỗi; đồng thời: đúng 1 thành công | test rollback (trigger gây lỗi trong database kiểm thử) + test đồng thời |
| D5 | `429` không có `Retry-After` | `Retry-After` = giây chờ thực tế | test thường |
| D7 | Lỗi đọc body khác K1/K2 → `500` | `415` (bảng mã/kiểu nén không hỗ trợ), `400` (body không đọc được, tham số `%` sai) | test thường |
| S1 *(phát hiện ở T6)* | Không có `APP_URL`: liên kết trong email dựng từ `X-Forwarded-Host`/`X-Forwarded-Proto` do client gửi ⇒ kẻ tấn công yêu cầu đặt lại mật khẩu cho nạn nhân với `X-Forwarded-Host: evil.example.com` thì email chứa liên kết (kèm token thật) tới máy chủ của kẻ tấn công | Local/tự host chỉ dùng `Host`; Vercel dùng header do Vercel đặt | test thường |
| S2 *(phát hiện ở T6)* | Kiểm tra Origin so với `X-Forwarded-Host` do client gửi ⇒ client gửi kèm header đó thì Origin lạ được chấp nhận | Local chỉ so với `Host`; có Origin mà không xác định được host ⇒ `403`; `Sec-Fetch-Site: cross-site` ⇒ `403` | test thường |
| S3 *(phát hiện ở T6)* | Đoạn đường dẫn chứa token/email (client gọi sai) được ghi nguyên văn vào log | Đoạn ≥ 32 ký tự hoặc có `@`/`%40` ⇒ `[redacted]` | test thường |

**Đã xử lý ở B1-T7.1** (Frontend, không đổi hợp đồng API):

| # | Trước T7.1 | Sau T7.1 | Kiểm thử |
|---|---|---|---|
| F1 | Trang `/verify-email?token=…` gửi cùng token **nhiều lần**: effect phụ thuộc `onEmailVerified` – `App` truyền hàm inline (đổi tham chiếu mỗi lần render) ⇒ mỗi lần `App` render lại, cleanup bỏ qua kết quả đang chờ (kể cả `200`) và gửi lại ⇒ `400` "đã được sử dụng" hiển thị dù database đã xác minh. Đo dưới StrictMode + render lại mỗi 40ms: 63 request/2,5s, không hiện thành công | Effect chỉ phụ thuộc `[mode, tokenFromUrl]`, callback giữ trong `ref`; `verifyEmailTokenOnce` (`src/utils/authApi.ts`): cùng token ⇒ cùng một Promise (chỉ trong bộ nhớ, tối đa 5 token, lỗi mạng không ghi nhớ); lỗi đến sau không ghi đè thành công; phản hồi của token cũ bị bỏ qua khi token đổi. Cùng điều kiện đo: **1 request**, hiện "Xác minh địa chỉ email thành công!", callback gọi đúng 1 lần | `src/utils/authApi.test.ts` + trình duyệt (dev có StrictMode, bản build production) |
| F2 | `App` gọi `setAuthUser(user trong phản hồi xác minh)` ⇒ khách chưa đăng nhập có thể nhận trạng thái đăng nhập giả trên giao diện; người đang đăng nhập A mở liên kết của B ⇒ giao diện chuyển thành B (cookie vẫn là A) | Bỏ dùng `user` của phản hồi xác minh. Sau khi xác minh: `GET /api/auth/me`, chỉ cập nhật khi đang đăng nhập **và** phiên trả về cùng `id` (`resolveAuthUserAfterEmailVerification`); chưa đăng nhập ⇒ vẫn chưa đăng nhập | `src/utils/authApi.test.ts`, `server/api.contract.test.ts` (không `Set-Cookie`, `/me` vẫn là A) + trình duyệt |

**Đã xử lý ở B1-T7:**

| # | Trước T7 | Sau T7 | Kiểm thử |
|---|---|---|---|
| D2 | Frontend so khớp tiền tố: `/api/auth/verify-email/resend` (cần đăng nhập) bị coi là route công khai `/api/auth/verify-email` ⇒ `401` của "gửi lại email xác minh" không phát sự kiện hết phiên | So khớp **chính xác** đường dẫn (`isPublicAuthEndpoint` trong `src/utils/authApi.ts`) ⇒ hết phiên khi bấm "Gửi lại email xác minh" đưa về `/login` với thông báo hết phiên như các chức năng khác | `src/utils/authApi.test.ts` + kiểm thử trình duyệt |
| R1 | Quên mật khẩu: email đã đăng ký chậm hơn đúng bằng thời gian tạo token + gửi thư (đo với nhà cung cấp mô phỏng trễ 150ms / 400ms: chênh trung vị 162,5ms / 410,5ms) | Phản hồi không sớm hơn 1000ms cho cả hai trường hợp (chênh trung vị 1,0ms / 1,7ms) | test so sánh trung vị + đối chứng không có mốc + đo lặp lại 20 lần mỗi mức trễ |
| S4 *(phát hiện ở T7)* | Không có `APP_URL` (local/tự host): liên kết email dựng từ header `Host` do client gửi ⇒ `Host: evil.example.com` vẫn đầu độc được liên kết (S1 chỉ chặn `X-Forwarded-Host`) | Liên kết chỉ từ `APP_URL`; local không có `APP_URL`: chỉ nhận `Host` loopback, ngược lại `http://localhost:<cổng>`; production **bắt buộc** `APP_URL` (server từ chối khởi động nếu thiếu, hoặc là `http://` không phải localhost) | test thường + kiểm thử qua `server.ts` |
| S5 *(phát hiện ở T7)* | Quên mật khẩu chỉ giới hạn theo IP ⇒ đổi IP (ví dụ dải IPv6) là gửi được không giới hạn email tới hộp thư một sinh viên | Tối đa 3 email / tài khoản / 15 phút (phản hồi giữ nguyên) | test thường |

**Còn tồn tại:**

| # | Hiện tượng | Ảnh hưởng | Xử lý |
|---|---|---|---|
| D1 | `PATCH /api/profile` kiểm tra khác onboarding (mục 3.14), lỗi không có `field` | Không nhất quán; Frontend đã tự kiểm tra trước khi gửi nên chưa gây lỗi | **Giữ nguyên** (quyết định ở T5) |
| D3 | `databaseProvider` trong `/me` và `/capabilities` là thông tin nội bộ, giao diện không dùng; Frontend vẫn khai báo `'sqlite'` và mặc định `'sqlite'` | Không ảnh hưởng hiển thị | **Giữ nguyên** trong hợp đồng (quyết định ở T5) |
| D4 | `GET /api/auth/capabilities`, `GET /api/account/:userId`, `POST /api/challenge/invite`, các biến thể `/:userId` – Frontend không dùng | Bề mặt API thừa | **Giữ nguyên**, không xóa endpoint (quyết định ở T5) |
| D6 | Cookie luôn `Secure` | Truy cập bằng HTTP qua địa chỉ không phải `localhost` (ví dụ IP mạng LAN) thì trình duyệt không lưu cookie ⇒ không đăng nhập được | **Giữ nguyên** (quyết định ở T6: không nới lỏng bảo mật cookie) |
| R1′ *(còn lại sau T7)* | `POST /api/auth/forgot-password`: nhà cung cấp email phản hồi **chậm hơn 1 giây** (đo mô phỏng 1500ms: đã đăng ký ~1523ms, chưa đăng ký ~1013ms) | Vẫn có thể đoán email đã đăng ký khi Resend chậm bất thường | Ghi nhận. Phương án trước production: hàng đợi email bền vững (bảng `email_outbox` + cron/worker) – ngoài phạm vi B1 (không dùng gửi nền không bảo đảm hoàn thành trên Vercel). `register` trả `409` cho email đã đăng ký là hành vi có chủ đích |
| R2 | CSP của **trang giao diện** đang ở chế độ **report-only** | Chưa chặn tài nguyên ngoài danh sách (chỉ báo trên console) | Chờ quyết định bật bắt buộc (đã kiểm thử: 0 vi phạm trên bản build thật) |
| R3 | Trên Vercel, trang giao diện do CDN của Vercel phục vụ (không qua Express) | Security header/CSP của trang giao diện chưa áp dụng trên Vercel (API thì có) | Cần thêm `headers` trong `vercel.json` – chưa làm (chưa thay đổi production) |
| R4 | Rate limit theo từng địa chỉ IPv6 đầy đủ | Kẻ tấn công có cả dải IPv6 (/64) có thể xoay địa chỉ | Ghi nhận (đổi chính sách rate limit – ngoài phạm vi T6) |
| R5 | `OPTIONS` trên đường dẫn có thật trả `200` kèm `Allow` (Express tự xử lý) | Không lộ dữ liệu; không có header CORS | Ghi nhận |

## 5. Thay đổi hợp đồng ở B1-T6 (đã được duyệt)

| Thay đổi | Trước | Sau | Ảnh hưởng Frontend |
|---|---|---|---|
| Cookie phiên | `union_session=<token>; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800` | `union_session=<token>; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` | Không (cookie HttpOnly, Frontend không đọc). Trang chạy trong iframe khác site (ví dụ khung xem trước của AI Studio) sẽ không còn giữ được đăng nhập – đúng kiến trúc website độc lập |
| Set-Cookie khi đăng ký/đăng nhập/đăng xuất | 1 header | 2 header, theo thứ tự: (1) `union_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0` – xóa cookie kiểu cũ; (2) cookie phiên (hoặc cookie xóa `SameSite=Lax; Max-Age=0`) | Không. Phần chuyển tiếp này có thể bỏ sau 7 ngày kể từ khi triển khai |
| `429` | chỉ body | thêm `Retry-After` | Không |
| D7 | `500` | `415`/`400` | Không (Frontend luôn gửi JSON UTF-8 không nén) |
| Security header trên `/api` | không có | như đầu mục 3 | Không |
| CSRF | – | thêm `403` cho `Sec-Fetch-Site: cross-site` và cho Origin khi không xác định được host; local không tin `X-Forwarded-Host` | Không (Frontend gửi cùng nguồn) |
| Đổi mật khẩu đồng thời | mọi yêu cầu `200`, mật khẩu cuối là của yêu cầu ghi sau cùng | đúng một `200`; còn lại `400 field=currentPassword` hoặc `401` như khi gửi tuần tự | Không |
| Đăng xuất | hủy phiên của cookie hợp lệ | hủy phiên của mọi cookie `union_session` gửi lên | Không |

## 6. Thay đổi hợp đồng ở B1-T7

| Thay đổi | Trước | Sau | Ảnh hưởng Frontend |
|---|---|---|---|
| Thời gian phản hồi `POST /api/auth/forgot-password` (`200`) | ngay sau khi gửi thư (hoặc ngay lập tức nếu email chưa đăng ký) | không sớm hơn 1000ms | Không (nút đã có trạng thái đang gửi) |
| Quên mật khẩu nhiều lần cho cùng tài khoản | mỗi yêu cầu (trong giới hạn IP) gửi một thư, hủy liên kết trước | tối đa 3 thư / tài khoản / 15 phút; yêu cầu thứ 4+ vẫn `200` giống hệt nhưng không gửi thư, liên kết thứ 3 vẫn dùng được | Không |
| Liên kết trong email (local, không có `APP_URL`) | `http://<Host của request>` | `Host` loopback giữ nguyên; `Host` khác ⇒ `http://localhost:<cổng>` | Không |
| *(B1-T7.1)* `APP_URL` `http://` loopback trên production | được phép | chỉ được phép khi chạy bản build trên chính máy (không có `VERCEL`/`VERCEL_ENV`); trên Vercel production luôn bắt buộc `https://` | Không |
| Khởi động production | thiếu `APP_URL` chỉ cảnh báo | thiếu `APP_URL`, hoặc `APP_URL` `http://` không phải localhost ⇒ `server.ts` thoát; `api/index.ts` trả `503` (chi tiết chỉ ở log). `APP_URL` ở **mọi** môi trường phải là URL gốc (không đường dẫn con/query/fragment/thông tin đăng nhập) | Không |
| `502` của "gửi lại email xác minh" | chỉ khi Resend trả lỗi hoặc lỗi kết nối | thêm khi Resend không phản hồi trong 10 giây (trước đây có thể treo tới khi nền tảng ngắt) | Không |
| `emailServiceConfigured` / `GET /api/dev/mail` | – | chỉ trên máy phát triển khi bật `EMAIL_TRANSPORT=dev-outbox` (mục 3.1, 3.10a); production/Vercel không đổi | Không |
| Frontend D2 | `401` từ `/api/auth/verify-email/resend` không phát sự kiện hết phiên | phát sự kiện hết phiên như mọi route cần đăng nhập | Đã sửa logic (không đổi giao diện) |

Không đổi: đường dẫn, method, body request/response, thông báo lỗi, mã trạng thái của mọi endpoint sản phẩm; thời hạn token (xác minh 24 giờ, đặt lại 30 phút) và phiên (7 ngày); regex email HUST; người dùng chưa xác minh email vẫn dùng mọi chức năng (`requireVerifiedEmail` đã có nhưng **chưa gắn** vào route nào – `docs/API_CONVENTIONS.md` mục 9).

## 7. Thay đổi hợp đồng ở B1-FINAL

| Thay đổi | Trước | Sau | Ảnh hưởng Frontend |
|---|---|---|---|
| Header `X-Union-Account-Id` (tùy chọn) trên request | – | Frontend gửi id tài khoản mà giao diện đang dùng (`authUser.id`) ở mọi request khi đã đăng nhập | `src/utils/authApi.ts` tự gửi |
| Thao tác ghi (`POST/PUT/PATCH/DELETE`) khi header khác tài khoản của phiên thực tế (ví dụ tab khác đã đăng nhập tài khoản khác) | thực hiện trên tài khoản của **phiên** (ghi nhầm tài khoản) | `409 { error, code: "ACCOUNT_MISMATCH" }`, không thực hiện, không đổi cookie | Hiện thông báo và đồng bộ lại theo `GET /api/auth/me` |

- Không áp dụng cho:
  - `/api/auth/login`, `/api/auth/register`, `/api/auth/logout`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/verify-email` (tạo hoặc kết thúc phiên, hoặc không dựa vào phiên);
  - request không kèm header (client khác – hành vi như trước);
  - request không có phiên hợp lệ (route trả `401` như trước);
  - `GET`.
- Thứ tự giữ nguyên: JSON lỗi ⇒ `400`, body quá lớn ⇒ `413` được trả trước khi so khớp tài khoản.
- Kiểm thử: `server/api.contract.test.ts` (describe "B1-FINAL – nhiều tab"), `src/utils/authApi.test.ts`.
- Không đổi: đường dẫn, method, body và mã trạng thái của mọi endpoint khi header khớp hoặc không có header.

## 8. Thay đổi hợp đồng ở B2 – kết nối người dùng thật

Mọi route dưới đây: **cần phiên** (cookie; thiếu ⇒ `401`). Route GHI còn cần header chống CSRF `X-Requested-With` và header **bắt buộc** `X-Union-Account-Id` (thiếu ⇒ `400 ACCOUNT_HEADER_REQUIRED`; khác tài khoản của phiên ⇒ `409 ACCOUNT_MISMATCH`). Header chỉ chống ghi nhầm tài khoản, **không thay thế** xác thực: chủ sở hữu luôn là `auth.user.id`, Backend không đọc `userId` từ body. Chỉ có khi store là PostgreSQL.

| Method & đường dẫn | Mô tả |
|---|---|
| `GET /api/discover?faculty=&interest=&limit=` | Người dùng thật đang hiện trong Khám phá (mặc định 30, tối đa 50). Loại bản thân, hồ sơ chưa hoàn thiện, người `showInDiscover=false`, người bị chặn (hai chiều). Trả `{ profiles[] (có presence), total }`; `total` = số chưa lọc. `"Tất cả"` = không lọc. |
| `GET /api/users/:userId` | Hồ sơ công khai. `404` nếu không tồn tại / chưa hoàn thiện / bị chặn hai chiều / đang ẩn mà không phải bạn hay đang có lời mời chờ. Email chỉ có khi chủ bật `showEmailOnProfile`. |
| `POST /api/users/lookup` `{ ids }` | Hồ sơ theo danh sách (≤ 50), cùng quy tắc riêng tư; riêng người **mình đã chặn** vẫn trả (để bỏ chặn trong Cài đặt). |
| `GET /api/social/sync?presenceIds=` | Ảnh chụp trạng thái cho polling: `requests`, `friendPairs`, `blocks` (chỉ khối do chính mình tạo), `notifications`, `friendNotices`, `unreadCount`, `presence`, `profileIds`. |
| `POST /api/friends/requests` `{ receiverId }` | Gửi lời mời (`201`). Lỗi: `400` tự gửi, `403 BLOCKED_BY_ME`, `404` (không tồn tại / ẩn / **người đã chặn mình** – cùng một phản hồi), `409 ALREADY_FRIENDS / REQUEST_ALREADY_SENT / REQUEST_RECEIVED`. |
| `POST /api/friends/requests/:id/accept\|decline\|cancel` | Chỉ người nhận (accept/decline) hoặc người gửi (cancel); người ngoài cuộc ⇒ `404`; không còn chờ ⇒ `409 NOT_PENDING`. |
| `DELETE /api/friends/:userId` | Hủy kết bạn (`404 NOT_FRIENDS` nếu chưa là bạn). *Từ B3.1 có mục “Hủy kết bạn” trong menu hội thoại.* |
| `PUT /api/blocks/:userId`, `DELETE /api/blocks/:userId` | Chặn (xóa quan hệ bạn bè, hủy lời mời đang chờ; lặp lại không lỗi) / bỏ chặn (không tự khôi phục bạn bè). |
| `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` `{ scope: bell\|friend_notices\|all }` | Đánh dấu đã đọc (chỉ thông báo của chính mình). |
| `PUT /api/presence` `{ status: offline\|online\|ready_for_chat\|busy }`, `POST /api/presence/heartbeat` | Đặt trạng thái / báo còn hoạt động. |

Các route ghi trả `{ message, snapshot }` (snapshot cùng dạng `/api/social/sync`) để giao diện cập nhật ngay.

**Presence:** lưu `status` người dùng chọn + `last_seen_at`. Hiển thị **Offline** nếu `offline` hoặc heartbeat quá 90 giây; Frontend gửi heartbeat mỗi 30 giây và polling `/api/social/sync` mỗi 15 giây khi tab đang hiện (không WebSocket, tương thích Vercel). Heartbeat sau khi quá hạn (phiên mới) bắt đầu lại ở `online` (đúng quy tắc: tài khoản thật bắt đầu Online, Sẵn sàng tắt); còn mới thì giữ lựa chọn của người dùng. Đăng xuất ⇒ Offline ngay. Chỉ thấy presence của chính mình, bạn bè và người đang hiện trong Khám phá, không bị chặn. `in_challenge` thuộc B3.

**Thông báo do Backend sở hữu:** `friend_request_received`, `friend_request_accepted` (chuông thông báo) và thông điệp kết bạn `friend_notice` (accepted/declined, hiện ở màn Lời mời, không vào chuông). Mỗi sự kiện đúng một thông báo (`UNIQUE(recipient_id, dedupe_key)`). Thông báo của người đang bị chặn (hai chiều) bị ẩn.

Kiểm thử: `server/social.test.ts`. Không đổi: các endpoint B1.

## 9. Thay đổi hợp đồng ở B3.1 – tương tác trực tiếp

Cùng quy tắc B2: cần phiên; route GHI cần `X-Requested-With` và `X-Union-Account-Id` (thiếu ⇒ `400 ACCOUNT_HEADER_REQUIRED`, lệch ⇒ `409 ACCOUNT_MISMATCH`). Chủ sở hữu luôn lấy từ phiên. Backend dùng đồng hồ máy chủ cho hạn lời mời/phòng; người đã chặn mình không thấy lời mời/phòng/thẻ (không lộ).

| Method & đường dẫn | Mô tả |
|---|---|
| `GET /api/interactions/sync?since=` | Snapshot cho polling: `serverTime`, `realtime` (`invites`, `cooldowns`, `activeRoom`, `icebreakerCards`), `messaging` (`messages` từ `since`, `preferences`, `icebreakerByPair`), `unread` (theo người), `profileIds`. Quyết định của đối phương bị ẩn tới khi cả hai kết nối. |
| `POST /api/challenges/invites` | Gửi lời mời 3 phút (người lạ được phép; mời chéo ⇒ dùng lại lời mời). |
| `POST /api/challenges/invites/:id/accept\|decline\|cancel` | Người nhận chấp nhận/từ chối (kèm chủ đề nhanh), người gửi hủy. Chấp nhận ⇒ vào thẳng phòng 3 phút (không có phòng chờ 60 giây). |
| `POST /api/challenges/rooms/:id/messages`, `/prompt`, `/end`, `/decision` | Chat phòng (≤ 500 ký tự), đổi gợi ý, kết thúc sớm, chọn kết nối/không. Cả hai kết nối ⇒ tạo bạn bè. |
| `POST /api/challenges/icebreakers`, `/:id/reply`, `/:id/dismiss` | Thẻ câu hỏi mở lời cho người Offline: gửi, trả lời, ẩn. |
| `POST /api/safety-reports` | Báo cáo an toàn. |
| `POST /api/messages/:partnerId` | Gửi tin nhắn riêng (≤ 2000 ký tự); chỉ bạn bè, không bị chặn (`403`). |
| `POST /api/messages/:partnerId/read` | Đánh dấu đã đọc (kèm thông báo tin nhắn của người đó). |
| `PUT /api/messages/:partnerId/pin`, `DELETE /api/messages/:partnerId` | Ghim / xóa hội thoại **một phía**. |

Presence thêm `inChallenge?: true` (suy ra từ phòng đang hoạt động). Thông báo do Backend sở hữu thêm: `challenge_invite_received`, `challenge_invite_result`, `icebreaker_received`, `icebreaker_replied`, `challenge_mutual_connected`, `challenge_decision_closed`, `direct_message_received`. `POST /api/challenge/invite` (B1, bản tạm) không còn được Frontend dùng. Kiểm thử: `server/interaction.test.ts`.

## 10. Thay đổi hợp đồng ở B3.2 – Bảng tin, ảnh, Ẩn gợi ý

Cùng quy tắc B2: cần phiên; route GHI cần `X-Requested-With` và `X-Union-Account-Id` (thiếu ⇒ `400 ACCOUNT_HEADER_REQUIRED`, lệch ⇒ `409 ACCOUNT_MISMATCH`). Chủ sở hữu luôn lấy từ phiên (`authorId` / `userId` trong thân yêu cầu bị bỏ qua). Lỗi nghiệp vụ: `{ error, code? }` (`VALIDATION` 400, `FORBIDDEN` 403, `NOT_FOUND` 404, `DUPLICATE_POST` 409…).

| Method & đường dẫn | Mô tả |
|---|---|
| `GET /api/feed/sync` | `{ serverTime, posts[], hiddenSuggestionIds[] }` (≤ 100 bài mới nhất, kèm bình luận). Bài/bình luận/lượt quan tâm của người chặn hai chiều không có mặt. `interestedByUserIds` chỉ chứa id người xem. |
| `POST /api/feed/posts` | `{ content, tag }` (8–500 ký tự, chống đăng trùng 60 giây ⇒ 409). Trả `201 { message, post }`. |
| `PATCH /api/feed/posts/:postId` | `{ content, tag }`; chỉ tác giả (`403`), bài không có ⇒ `404`. |
| `DELETE /api/feed/posts/:postId` | Chỉ tác giả. Xóa luôn bình luận, quan tâm và thông báo trỏ tới bài. |
| `PUT /api/feed/posts/:postId/interest` | Bật / tắt "Quan tâm" ⇒ `{ isNowInterested, post }`. Tác giả (khác người quan tâm) nhận thông báo `feed_interest` (dedupe theo bài + người). |
| `POST /api/feed/posts/:postId/comments` | `{ text }` (1–280 ký tự). Tác giả nhận thông báo `feed_comment`. Bài của người đã chặn mình ⇒ `404` chung. |
| `DELETE /api/feed/posts/:postId/comments/:commentId` | Chỉ người bình luận; xóa luôn thông báo của bình luận. |
| `PUT /api/hidden-suggestions/:userId` | "Ẩn gợi ý này" (idempotent; không tự ẩn mình). Đọc lại qua `/api/feed/sync`. |
| `GET /api/photos/mine` | `{ gallery[], showGalleryPublic, avatarPhotoId }` của chính mình. |
| `GET /api/photos/:photoId` | Nội dung ảnh (`Content-Type` đúng định dạng, ETag, `Cache-Control: private, no-cache`, `nosniff`). Ảnh đại diện: chủ ảnh hoặc người không bị chặn hai chiều. Thư viện: chủ ảnh, hoặc người xem được hồ sơ khi chủ đang bật công khai. Không đủ quyền ⇒ `404` chung. |
| `GET /api/avatars/:userId` | Ảnh đại diện của một người: ảnh cũ dạng data URL được trả như tệp ảnh; ảnh preset / ảnh server ⇒ `302`. Bị chặn hai chiều ⇒ `404`. |
| `PUT /api/photos/avatar` | Thân = bytes ảnh (`image/jpeg|png|webp`, ≤ 400KB); header `X-File-Name` (mã hóa URI). Trả `201 { id, url }`; dùng `url` làm `avatar` trong `PATCH /api/profile` (chỉ chấp nhận ảnh đại diện của chính mình hoặc ảnh đang dùng). |
| `POST /api/photos/gallery` | Thân = bytes ảnh (≤ 900KB); `X-File-Name`, `X-Client-Key` (tùy chọn, chống nhân đôi khi chuyển ảnh cũ ⇒ `200 { created:false }`). Tối đa 8 ảnh (`400 GALLERY_FULL`). |
| `PUT /api/photos/gallery/order` | `{ ids }` – phải đúng bộ ảnh hiện có (`400` nếu lệch). |
| `DELETE /api/photos/gallery/:photoId` | Xóa ảnh của mình, đánh số lại thứ tự. |
| `PUT /api/photos/settings` | `{ showGalleryPublic: boolean }`. |

Lỗi ảnh: `400 INVALID_IMAGE` (rỗng / không phải thân ảnh), `413 IMAGE_TOO_LARGE`, `415 INVALID_IMAGE` (chữ ký tệp không phải JPEG / PNG / WebP – bất kể `Content-Type`). Thân yêu cầu ảnh > 1MB bị từ chối ngay (`413`).

Thay đổi dữ liệu công khai: `avatar` của hồ sơ (Khám phá, `/api/users/*`, Bảng tin) là địa chỉ API ảnh thay vì data URL Base64; hồ sơ có thêm `galleryPhotos[]` (id, url, …) khi chủ bật hiển thị công khai. Thông báo do Backend sở hữu thêm: `feed_interest`, `feed_comment` (`target.kind = "feed_post"`, `target.targetId` = id bài). Kiểm thử: `server/feed.test.ts`.

## 11. Thay đổi hợp đồng ở B4

- `POST /api/auth/verify-email`: trả `200 { "ok": true }`, **không còn trả `user`** (Frontend không dùng; lấy trạng thái qua `GET /api/auth/me`).
- `DELETE /api/photos/gallery/:photoId`: ngoài việc xóa ảnh, ghi nhận "mốc xóa" (`deleted_photo_keys`) theo `X-Client-Key` của ảnh.
- `POST /api/photos/gallery` với `X-Client-Key` đã bị xóa trước đó: trả `200 { "photo": null, "created": false }` (không tạo lại ảnh). Mục đích: ảnh đã xóa trên server không bị khôi phục từ IndexedDB cũ khi đăng nhập lại / F5. Người dùng khác dùng cùng khóa vẫn tạo bình thường (`201`).
- Không đổi endpoint nào khác. Favicon `/favicon.svg` và header bảo mật Vercel là cấu hình tĩnh, không thuộc hợp đồng API.
