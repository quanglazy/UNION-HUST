# Quy ước API – UNION HUST

> Phạm vi: B1-T4, cập nhật B1-T5, B1-T6 và B1-T7. Áp dụng cho API hiện có và là chuẩn cho API mới ở B2–B9.
> Danh sách endpoint và hợp đồng chi tiết: `docs/API_CONTRACT.md`. Kiểm thử: `server/api.contract.test.ts` (qua `createApp`), `server/server.integration.test.ts` (qua `server.ts` dev/production và `api/index.ts`).
> Mục đánh dấu **(hiện tại)** mô tả hành vi đang có; mục **(chuẩn cho API mới)** là quy ước đề xuất, chưa áp dụng lên API cũ để không đổi hợp đồng Frontend đang dùng.

## 0. Tổ chức mã nguồn Backend (B1-T5, bổ sung B1-T6, B1-T7)

```
server.ts                    điểm khởi chạy cục bộ/tự host: Vite (dev) hoặc dist/ (production) SAU các route /api;
                             security header cho trang giao diện; IP client = địa chỉ socket;
                             ngoài production cho phép hộp thư giả lập (allowDevOutbox, B1-T7)
api/index.ts                 điểm khởi chạy Vercel (vercel.json chuyển /api/* vào đây); IP client = header do Vercel ghi đè;
                             không bao giờ có hộp thư giả lập
server/
  createApp.ts               lắp ráp: security header /api → request log → express.json → các router → 404 /api → xử lý lỗi
  routes/                    một file mỗi nhóm chức năng, đường dẫn viết đầy đủ (/api/...)
    auth.ts  account.ts  profile.ts  challenge.ts  health.ts  deps.ts (phụ thuộc dùng chung)
    devMail.ts               GET /api/dev/mail – hộp thư giả lập cho developer (B1-T7, chỉ localhost)
  middleware/
    csrf.ts                  chống CSRF cho route thay đổi dữ liệu
    securityHeaders.ts       helmet: header chặt cho /api, CSP report-only cho trang giao diện (B1-T6)
    requestLog.ts            request ID + log truy cập (che đoạn đường dẫn giống token/email)
    errorHandler.ts          404 /api + xử lý lỗi thống nhất (400/413/415/503/500)
    requireVerifiedEmail.ts  chặn người chưa xác minh email (B1-T7) – CHƯA gắn vào route nào
  lib/                       hàm thuần dùng chung
    credentials.ts  session.ts  profileRules.ts  publicAccount.ts  request.ts (IP/host tin cậy – K4)
  db.ts                      AccountStore (PostgreSQL); B1-T6 thêm 3 thao tác nguyên tử (K6)
  database/                  kết nối, migration, kiểm tra schema, lỗi database
  email.ts                   EmailService: Resend / hộp thư giả lập (dev-outbox) / chưa cấu hình (B1-T7)
  config/env.ts              đọc + kiểm tra biến môi trường; assertAppStartupEnv (APP_URL bắt buộc ở production)
```

- Route mới: thêm vào file nhóm tương ứng trong `server/routes/` (hoặc tạo file nhóm mới và gắn vào `createApp.ts` **trước** dòng `app.use('/api', apiNotFound)`).
- Route nhận phụ thuộc qua tham số (`{ store, sessions, email }`), không dùng biến toàn cục.
- Không đặt logic nghiệp vụ trong `createApp.ts`.

## 1. Đường dẫn và method

- Mọi API nằm dưới `/api/`, nhóm theo miền: `/api/auth/*`, `/api/account/*`, `/api/profile/*`, `/api/challenge/*`.
- `GET` chỉ đọc, không thay đổi dữ liệu. `POST` tạo mới / hành động; `PATCH` cập nhật một phần; `DELETE` xóa.
- Tài nguyên của chính người dùng dùng `me` (`/api/account/me`); route có `:userId` chỉ chấp nhận `me` hoặc id của chính người đang đăng nhập **(hiện tại)**.
- Trên Vercel, `vercel.json` chuyển mọi `/api/(.*)` tới `api/index.ts` (cùng ứng dụng Express).

## 2. Request

- Body là JSON UTF-8 (`Content-Type: application/json`), tối đa **700kb** (đủ cho ảnh đại diện dạng data URL ≤ 480.000 ký tự). JSON hỏng → `400`; vượt giới hạn → `413` (B1-T5). Bảng mã/kiểu nén không hỗ trợ → `415`; body không đọc được → `400` (B1-T6).
- Trường sai kiểu được coi như không gửi (ví dụ email là số ⇒ "email không hợp lệ"; privacy không phải boolean ⇒ giữ giá trị cũ) **(hiện tại)**.
- Chuỗi được `trim()`; email được chuyển chữ thường.
- Frontend gửi qua một hàm duy nhất `apiRequest` (`src/utils/authApi.ts`): luôn kèm `credentials: 'include'` và header `X-Requested-With: XMLHttpRequest`.

## 3. Chống CSRF

Áp dụng cho **mọi** route `POST`/`PATCH`/`DELETE` (không áp dụng cho `GET`):

1. Bắt buộc header `X-Requested-With: XMLHttpRequest` (đúng giá trị). Thiếu/sai ⇒ `403 { error }`.
2. Trình duyệt báo `Sec-Fetch-Site: cross-site` ⇒ `403` (B1-T6).
3. Nếu có header `Origin`: host của Origin phải trùng **host của request** – `Host` khi chạy `server.ts`; `x-forwarded-host` do Vercel đặt (dự phòng `Host`) khi chạy `api/index.ts`. Khác, hoặc không xác định được host ⇒ `403`; Origin sai định dạng (kể cả `null`) ⇒ `403`. Không có Origin (công cụ không phải trình duyệt) ⇒ cho qua. Từ B1-T6, `server.ts` **không** tin `X-Forwarded-Host` do client gửi.

Header tùy chỉnh buộc trình duyệt gửi preflight khi khác nguồn, và máy chủ không bật CORS (không có header `Access-Control-Allow-*` nào), nên trang web khác không gửi được request có cookie. Thêm vào đó, cookie `SameSite=Lax` (B1-T6) không được trình duyệt gửi kèm request `POST/PATCH/DELETE` khác site.

## 4. Xác thực và phiên

- Phiên là token ngẫu nhiên 32 byte (64 ký tự hex) trong cookie `union_session`; database chỉ lưu **SHA-256** của token.
- Cookie (B1-T6): `Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` (7 ngày, cố định, không gia hạn). Xóa phiên: cùng thuộc tính với `Max-Age=0`. Trước B1-T6 là `SameSite=None; Partitioned` (cho trang chạy trong iframe khác site); website độc lập dùng `Lax`.
- `Secure` luôn bật, kể cả local (trình duyệt coi `http://localhost` là ngữ cảnh an toàn). Truy cập bằng HTTP qua IP mạng LAN sẽ không đăng nhập được – có chủ đích, không nới lỏng (D6).
- Chuyển tiếp từ cookie cũ (B1-T6): trình duyệt hỗ trợ CHIPS lưu cookie `Partitioned` tách biệt với cookie thường cùng tên (đã kiểm chứng trên Chrome). Vì vậy mỗi phản hồi đặt/xóa phiên gửi **trước** một `Set-Cookie` xóa cookie kiểu cũ; khi đọc phiên, thử mọi giá trị `union_session`; đăng xuất hủy phiên của mọi giá trị gửi lên. Có thể bỏ phần này 7 ngày sau khi triển khai B1-T6.
- Đăng ký và đăng nhập cấp phiên mới; đăng xuất xóa phiên hiện tại; đổi mật khẩu xóa các phiên **khác**; đặt lại mật khẩu xóa **mọi** phiên.
- Nghiệp vụ nhiều bước trên mật khẩu/token (đổi mật khẩu, đặt lại mật khẩu, xác minh email) chạy trong **một transaction** và kiểm tra lại điều kiện (token chưa dùng/chưa hết hạn, phiên còn hiệu lực, mật khẩu chưa bị đổi) **bên trong** transaction (B1-T6, K6). Thứ tự khóa thống nhất: dòng `users` (`FOR UPDATE`) trước, rồi `auth_tokens`/`sessions`. Băm mật khẩu (scrypt) chạy **trước** transaction để không giữ khóa lâu. API mới có nhiều bước ghi phải theo cùng quy ước.
- Không phải route nào cũng cần phiên. Route **công khai** thay đổi dữ liệu (`register`, `login`, `logout`, `forgot-password`, `reset-password`, `verify-email`) không cần cookie nhưng **vẫn bắt buộc** header chống CSRF. Bảng phân loại: `API_CONTRACT.md` mục 1.
- Route cần đăng nhập trả `401 { error }` khi không có phiên hợp lệ. Riêng `GET /api/auth/me` luôn trả `200` với `authenticated: true|false`.
- Frontend: `401` từ route **không** thuộc danh sách công khai (so khớp **chính xác** đường dẫn – `isPublicAuthEndpoint`, sửa D2 ở B1-T7) ⇒ phát sự kiện `union:session-expired` ⇒ về `/login` kèm thông báo hết phiên. Vì vậy **lỗi nghiệp vụ của người đã đăng nhập không được dùng `401`** (ví dụ sai mật khẩu hiện tại khi đổi mật khẩu trả `400`).

## 5. Phân quyền

- Người dùng chỉ đọc/sửa dữ liệu của chính mình. Truy cập tài khoản khác ⇒ `403` với **cùng** thông báo, dù id có tồn tại hay không (không cho dò id).
- Chưa có endpoint nào trả dữ liệu người dùng khác. Khi có (B2+), dữ liệu công khai phải tôn trọng `privacy` (ẩn email nếu `showEmailOnProfile = false`, ẩn khỏi Khám phá nếu `showInDiscover = false`…).
- **Nhiều tab (B1-FINAL, `server/middleware/accountMatch.ts`):**
  - Frontend gửi `X-Union-Account-Id: <authUser.id>`;
  - thao tác ghi mà phiên thực tế thuộc tài khoản khác ⇒ `409 { error, code: "ACCOUNT_MISMATCH" }` (chi tiết: `API_CONTRACT.md` mục 7);
  - API ghi mới **tự động** được bảo vệ (middleware chạy trước mọi route), không cần thêm gì;
  - endpoint mới tạo/kết thúc phiên phải được thêm vào `ACCOUNT_MATCH_EXEMPT_PATHS`.
- Tính năng xã hội **không** bị khóa khi chưa xác minh email (quyết định đã duyệt).
- `requireVerifiedEmail` (B1-T7, `server/middleware/requireVerifiedEmail.ts`) – **chuẩn cho API mới khi có quyết định khóa** (hiện **chưa** gắn vào route nào):
  - Đọc phiên từ cookie → bảng `sessions` → dòng `users` **từ PostgreSQL ở mỗi request**; không tin giá trị nào client gửi (body, header, trạng thái trình duyệt).
  - Chưa đăng nhập ⇒ `401 { error }`; chưa xác minh ⇒ `403 { error, emailVerificationRequired: true }` (không dùng `401` để Frontend không tự đăng xuất); đã xác minh ⇒ `res.locals.auth` (đọc bằng `verifiedAuthOf(res)`).
  - Đặt **sau** `verifyMutationCsrf`: `router.post('/api/...', verifyMutationCsrf, requireVerifiedEmail, handler)`.

## 6. Response thành công

- JSON UTF-8. Mã: `200` (đọc/cập nhật/hành động), `201` (tạo mới: đăng ký, lời mời).
- Tài khoản luôn trả dưới dạng `PublicAccount` (`docs/API_CONTRACT.md` mục 2) trong khóa `user`.
- Hành động không có dữ liệu trả `{ ok: true }` hoặc `{ ok: true, message }`; `message` là câu tiếng Việt có thể hiển thị cho người dùng.
- Thời gian là số mili-giây Unix (`createdAt`, `updatedAt`, `sentAt`, `expiresAt`).

## 7. Response lỗi

```json
{ "error": "Thông báo tiếng Việt hiển thị được cho người dùng", "field": "email" }
```

- `error` luôn có; `field` chỉ có khi lỗi gắn với một ô nhập (Frontend dùng để tô đỏ đúng ô). Một số lỗi có thêm `emailServiceConfigured: false`.
- Không bao giờ trả stack trace, câu SQL, mã lỗi PostgreSQL, chuỗi kết nối, dữ liệu người dùng khác trong lỗi. Chi tiết chỉ ghi log máy chủ (`[api] METHOD path thất bại: ...`, không có `detail` của PostgreSQL).

| Mã | Khi nào |
|---|---|
| `400` | Dữ liệu không hợp lệ; JSON sai định dạng (B1-T5); body không đọc được, tham số `%` sai (B1-T6); token xác minh/đặt lại không hợp lệ; sai mật khẩu hiện tại |
| `401` | Cần đăng nhập; sai email/mật khẩu khi đăng nhập |
| `403` | Thiếu/sai header chống CSRF; Origin không hợp lệ; `Sec-Fetch-Site: cross-site` (B1-T6); truy cập tài khoản khác |
| `404` | Route `/api` không tồn tại hoặc sai method (B1-T5, mọi điểm khởi chạy); không tìm thấy tài nguyên (`POST /api/challenge/invite`) |
| `409` | Xung đột: email đã đăng ký; *(B1-FINAL)* `code: "ACCOUNT_MISMATCH"` – giao diện đang dùng tài khoản khác với phiên thực tế (nhiều tab) |
| `413` | Body vượt 700kb (B1-T5) |
| `415` | Body dùng bảng mã ký tự hoặc kiểu nén không hỗ trợ (B1-T6) |
| `429` | Vượt giới hạn tần suất; thông báo nêu số phút cần chờ; header `Retry-After` = số giây chờ thực tế (B1-T6) |
| `500` | Lỗi không lường trước: `{ "error": "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau." }` |
| `502` | Nhà cung cấp email từ chối/lỗi khi gửi lại email xác minh |
| `503` | Database không khả dụng (`Hệ thống dữ liệu UNION HUST tạm thời không khả dụng…`); `GET /api/health` khi không sẵn sàng; hoặc chưa cấu hình dịch vụ email (kèm `emailServiceConfigured: false`) |

Từ B1-T5 (K1–K3 đã sửa): JSON sai định dạng ⇒ `400`; body quá lớn ⇒ `413`; route `/api` không tồn tại ⇒ `404 { error }` JSON – ở `createApp`, server cục bộ, `server.ts` production và Vercel. Thứ tự xử lý: security header → request log → đọc body (400/413/415) → route (CSRF 403 → đăng nhập 401 → dữ liệu 400 …) → 404 → xử lý lỗi (503/500).

## 8. Giới hạn tần suất

- Lưu trong bảng `auth_rate_limits`, cập nhật nguyên tử (an toàn khi nhiều request đồng thời).
- Mỗi request **được tính trước** khi xử lý; vượt ngưỡng ⇒ khóa 15 phút; trong thời gian khóa trả `429` kể cả khi dữ liệu đúng.
- Ngưỡng hiện tại: xem bảng trong `API_CONTRACT.md` mục 1. Không thay đổi ngưỡng khi chưa được phê duyệt.
- `429` kèm `Retry-After` (giây, làm tròn lên, tối thiểu 1) – cùng giá trị dùng trong câu thông báo (B1-T6).
- **IP client tin cậy (B1-T6, K4)** – `server/lib/request.ts`. Nguồn IP do **điểm khởi chạy** quyết định, không do biến môi trường (biến `VERCEL` chỉ có khi project bật "Enable access to System Environment Variables"):
  - `server.ts` (local, tự host) – mặc định của `createApp`: IP = địa chỉ socket TCP (chuẩn hóa `::ffff:a.b.c.d` → `a.b.c.d`). Bỏ qua `X-Forwarded-For`, `X-Real-IP`, `X-Vercel-Forwarded-For`, `Forwarded`. Express `trust proxy` tắt. Nếu sau này đặt `server.ts` sau reverse proxy, phải bổ sung cấu hình proxy tin cậy (hiện mọi người dùng sẽ chung IP của proxy).
  - `api/index.ts` (Vercel) – `createApp({ clientIpSource: 'vercel' })`: IP = `x-vercel-forwarded-for`, dự phòng `x-real-ip`. Theo tài liệu Vercel (https://vercel.com/docs/headers/request-headers), Vercel ghi đè `X-Forwarded-For` "to prevent IP spoofing"; hai header trên "identical to the x-forwarded-for header". Nhiều giá trị ⇒ chỉ lấy mục **cuối** (do proxy ghi). Thiếu hoặc không phải IP hợp lệ ⇒ dùng địa chỉ socket – mọi request như vậy chung **một** nhóm (chặt hơn, không bao giờ lỏng hơn). `trust proxy` = 1.
- Gửi email (B1-T7): xác minh – 3 lần / tài khoản / 15 phút (`verify-resend:<userId>`, trả `429`); đặt lại mật khẩu – 5 yêu cầu / IP / 15 phút (`forgot:<ip>`, trả `429`) **và** 3 email / tài khoản / 15 phút (`forgot-account:<userId>`, vượt giới hạn **không** trả `429` mà phản hồi `200` như thường, chỉ không gửi thư – để không lộ tài khoản tồn tại).
- Dọn dữ liệu hết hạn (B1-T6): khi tạo phiên (đăng ký/đăng nhập) xóa phiên hết hạn, token email hết hạn, và dòng `auth_rate_limits` không bị chặn có cửa sổ bắt đầu quá 24 giờ (`RATE_LIMIT_ROW_RETENTION_MS`, phải ≥ cửa sổ dài nhất). Không có worker/lịch chạy.

## 9. Không làm lộ thông tin

- Không phân biệt "email chưa đăng ký" và "sai mật khẩu" khi đăng nhập (cùng `401`, cùng thông báo, **cùng thời gian xử lý** – email chưa đăng ký vẫn chạy scrypt với hash giả, B1-T6/K5).
- Quên mật khẩu trả cùng phản hồi dù email có đăng ký hay không, và (B1-T7, R1) **không sớm hơn 1000ms** cho cả hai trường hợp (`DEFAULT_FORGOT_PASSWORD_MIN_RESPONSE_MS` trong `server/routes/auth.ts`; `createApp({ forgotPasswordMinResponseMs })` chỉ dùng cho kiểm thử). Đo với nhà cung cấp mô phỏng trễ 0/150/400ms: chênh trung vị ≤ 1,7ms. **Hạn chế còn lại (R1′):** Resend chậm hơn 1 giây thì chênh lệch lộ ra; xử lý triệt để cần hàng đợi email bền vững – không dùng gửi nền sau khi phản hồi (trên Vercel không bảo đảm hoàn thành).
- Email chưa đăng ký: không tạo token, không gửi thư (không gửi email "giả").
- **Liên kết trong email** (B1-T7, `getBaseAppUrl` trong `server/lib/request.ts`) – chỉ từ nguồn tin cậy:
  1. `APP_URL` hợp lệ: URL gốc `http(s)://tên-miền[:cổng]` (không đường dẫn con/query/fragment/thông tin đăng nhập; dấu `/` cuối được bỏ). Thiếu/sai ở production ⇒ `server.ts` từ chối khởi động, `api/index.ts` trả `503` (`assertAppStartupEnv`). Công cụ `db:*` không cần `APP_URL`. Chính sách theo môi trường (B1-T7.1, `server/config/env.test.ts`):

     | Môi trường | `APP_URL` | `http://` |
     |---|---|---|
     | development / test (máy phát triển, kiểm thử tự động) | tùy chọn | **được phép** (ví dụ `http://localhost:3000`) |
     | staging (Vercel preview) | tùy chọn (không đặt ⇒ host do Vercel đặt, luôn https) | không bị chặn |
     | production trên Vercel (`VERCEL`/`VERCEL_ENV`) | **bắt buộc** | **bị từ chối** – bắt buộc `https://` |
     | production chạy trên chính máy (`npm start`, không phải Vercel) | **bắt buộc** | chỉ `http://localhost` / `127.0.0.1` / `[::1]` (để thử bản build cục bộ; liên kết chỉ mở được trên máy đó); mọi host khác bắt buộc `https://` |
  2. Vercel không đặt `APP_URL` (preview/staging): host + proto do Vercel đặt.
  3. Local không đặt `APP_URL`: header `Host` chỉ được dùng khi là `localhost`/`127.0.0.1`/`[::1]`; ngược lại `http://localhost:<cổng server>`. Không bao giờ dùng `Host`/`X-Forwarded-Host` tùy ý do client gửi.
- Không trả hash/salt mật khẩu, token (kể cả dạng hash). Token email chỉ nằm trong liên kết gửi tới hộp thư (và hộp thư giả lập trên máy phát triển); token phiên chỉ nằm trong cookie `HttpOnly`. Database chỉ lưu SHA-256 của token.
- **Gửi email** (B1-T7, `server/email.ts`): Resend thật khi có `RESEND_API_KEY` (giới hạn chờ 10 giây). Chưa cấu hình ⇒ báo trung thực (`503` / `verificationEmailSent: false`), không giả lập thành công. Log chỉ ghi loại lỗi / mã trạng thái – không ghi API key, người nhận, nội dung, liên kết.
- **Kiểm thử email trên máy phát triển – hộp thư giả lập** (`EMAIL_TRANSPORT="dev-outbox"`):
  1. Trong `.env`: `EMAIL_TRANSPORT="dev-outbox"`, `APP_URL="http://localhost:3000"` (`RESEND_API_KEY` để trống hoặc giữ nguyên – dev-outbox bật tường minh được ưu tiên, **không** gửi email thật).
  2. `bun run dev`. Dòng log `[email] EMAIL_TRANSPORT=dev-outbox: …` xác nhận đã bật.
  3. Đăng ký / bấm "Gửi lại email xác minh" ở Cài đặt / "Quên mật khẩu".
  4. Mở `http://localhost:3000/api/dev/mail` **trên chính máy đó** (trang HTML, mới nhất ở trên) và bấm liên kết; hoặc `curl -H "Accept: application/json" "http://localhost:3000/api/dev/mail?to=<email>"`.
  5. Thư nằm trong bộ nhớ server (tối đa 50 thư, mất khi tắt server).
  - An toàn: chỉ bật khi đủ mọi điều kiện ở `API_CONTRACT.md` mục 3.10a; production/staging/Vercel bỏ qua `EMAIL_TRANSPORT=dev-outbox` (cảnh báo khi khởi động) và `/api/dev/mail` luôn `404`. Máy khác trong mạng LAN không đọc được (kiểm tra địa chỉ socket + `Host`, chống DNS rebinding).
  - Trang `/verify-email` hiển thị "Xác minh địa chỉ email thành công!" (F1 đã sửa ở B1-T7.1). Mở lại / F5 cùng liên kết ⇒ "… đã được sử dụng" (token dùng một lần) – trạng thái thật xem ở Cài đặt.

## 10. Request ID và log (B1-T5)

- Mỗi request `/api` nhận một UUID, trả về trong header `X-Request-Id` (cả khi lỗi). Khi người dùng báo lỗi, dùng ID này để tìm log. ID **không** nằm trong body (không đổi hợp đồng).
- Mỗi request ghi **một dòng**: `[http] METHOD /đường/dẫn STATUS 12ms rid=<uuid>` (5xx ghi ở mức lỗi). Lỗi ghi thêm dòng `[api] … rid=<uuid> thất bại: <tên lỗi> [mã]: <thông báo>`; health check lỗi ghi dòng `[health] …`.
- **Không bao giờ ghi**: body, query string, cookie, header `Authorization`, mật khẩu, token, email, `detail` của lỗi PostgreSQL. Với lỗi đọc body chỉ ghi loại lỗi (`entity.parse.failed`, `charset.unsupported`, `request.aborted`…) vì thông báo của trình phân tích JSON có thể trích nội dung body.
- Đoạn đường dẫn dài ≥ 32 ký tự (dạng token) hoặc chứa `@`/`%40` (email) được ghi thành `[redacted]` (B1-T6). Vì vậy **không thiết kế API đặt token/email trong đường dẫn**; dùng body.
- Request không thuộc `/api` (trang giao diện, file tĩnh) không ghi log.
- Không dùng thư viện logging; `createApp({ logger })` cho phép thay nơi ghi (kiểm thử dùng để thu và kiểm tra log).

## 11. Health check (B1-T5)

- `GET /api/health` (hợp đồng: `API_CONTRACT.md` mục 3.16): `200` khi truy vấn được database, `503` khi không (kể cả quá 3 giây). Chỉ chạy `SELECT 1`; không kiểm tra lại migration ở mỗi lần gọi.
- Dùng cho giám sát/vận hành; không trả thông tin kết nối, phiên bản hay dữ liệu.

## 12. Security header (B1-T6)

- Dùng `helmet` (`server/middleware/securityHeaders.ts`).
- **`/api`** (mọi điểm khởi chạy, mọi phản hồi kể cả lỗi): CSP **bắt buộc** `default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, COOP/CORP `same-origin`, `Origin-Agent-Cluster`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `X-XSS-Protection: 0`, không `X-Powered-By`. HSTS (`max-age=31536000; includeSubDomains`) khi `createApp({ hsts: true })`: `server.ts` production và `api/index.ts`.
- **Trang giao diện và file tĩnh** do `server.ts` phục vụ: CSP ở chế độ **report-only** (`Content-Security-Policy-Report-Only`, trình duyệt chỉ báo vi phạm ra console), các header còn lại áp dụng bình thường; `X-Frame-Options: SAMEORIGIN`; `Referrer-Policy: strict-origin-when-cross-origin`.
  - Production: `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; script-src-attr 'none'; manifest-src 'self'`.
  - Dev (Vite): thêm `'unsafe-inline'` cho script/style (React Refresh, CSS HMR) và `ws: wss:` cho WebSocket HMR.
  - Không dùng `upgrade-insecure-requests` (bị bỏ qua trong report-only và sẽ chặn `http://localhost` khi bật bắt buộc).
  - Thêm nguồn tài nguyên ngoài mới (CDN, API bên thứ ba, Ably ở B-sau) ⇒ cập nhật `spaCspDirectives` và kiểm thử lại.
- Trên Vercel, trang giao diện do CDN của Vercel phục vụ, **không** qua Express ⇒ header của trang giao diện chưa áp dụng ở đó (cần `headers` trong `vercel.json`, chưa làm).

## 13. Quy trình khi thêm hoặc sửa API

1. Cập nhật `docs/API_CONTRACT.md` (bảng mục 1 + chi tiết mục 3) trong cùng commit.
2. Thêm test vào `server/api.contract.test.ts`: thành công, dữ liệu không hợp lệ, chưa đăng nhập, không đủ quyền, CSRF và JSON hỏng (thêm vào danh sách `MUTATION_ROUTES`), rate limit nếu có.
3. Không đổi hình dạng phản hồi mà Frontend đang dùng khi chưa được phê duyệt.
4. Sửa một lỗi đã biết: chuyển test `todo` tương ứng thành test thường và cập nhật mục 4 của `API_CONTRACT.md`.
