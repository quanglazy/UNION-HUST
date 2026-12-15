# Quy ước API – UNION HUST

> Phạm vi: B1-T4, cập nhật B1-T5. Áp dụng cho API hiện có và là chuẩn cho API mới ở B2–B9.
> Danh sách endpoint và hợp đồng chi tiết: `docs/API_CONTRACT.md`. Kiểm thử: `server/api.contract.test.ts` (qua `createApp`), `server/server.integration.test.ts` (qua `server.ts` dev/production và `api/index.ts`).
> Mục đánh dấu **(hiện tại)** mô tả hành vi đang có; mục **(chuẩn cho API mới)** là quy ước đề xuất, chưa áp dụng lên API cũ để không đổi hợp đồng Frontend đang dùng.

## 0. Tổ chức mã nguồn Backend (B1-T5)

```
server.ts                    điểm khởi chạy cục bộ: Vite (dev) hoặc dist/ (production) SAU các route /api
api/index.ts                 điểm khởi chạy Vercel (vercel.json chuyển /api/* vào đây)
server/
  createApp.ts               lắp ráp: request log → express.json → các router → 404 /api → xử lý lỗi
  routes/                    một file mỗi nhóm chức năng, đường dẫn viết đầy đủ (/api/...)
    auth.ts  account.ts  profile.ts  challenge.ts  health.ts  deps.ts (phụ thuộc dùng chung)
  middleware/
    csrf.ts                  chống CSRF cho route thay đổi dữ liệu
    requestLog.ts            request ID + log truy cập
    errorHandler.ts          404 /api + xử lý lỗi thống nhất (400/413/503/500)
  lib/                       hàm thuần dùng chung
    credentials.ts  session.ts  profileRules.ts  publicAccount.ts  request.ts
  db.ts                      AccountStore (PostgreSQL) – interface không đổi
  database/                  kết nối, migration, kiểm tra schema, lỗi database
  email.ts  config/env.ts
```

- Route mới: thêm vào file nhóm tương ứng trong `server/routes/` (hoặc tạo file nhóm mới và gắn vào `createApp.ts` **trước** dòng `app.use('/api', apiNotFound)`).
- Route nhận phụ thuộc qua tham số (`{ store, sessions }`), không dùng biến toàn cục.
- Không đặt logic nghiệp vụ trong `createApp.ts`.

## 1. Đường dẫn và method

- Mọi API nằm dưới `/api/`, nhóm theo miền: `/api/auth/*`, `/api/account/*`, `/api/profile/*`, `/api/challenge/*`.
- `GET` chỉ đọc, không thay đổi dữ liệu. `POST` tạo mới / hành động; `PATCH` cập nhật một phần; `DELETE` xóa.
- Tài nguyên của chính người dùng dùng `me` (`/api/account/me`); route có `:userId` chỉ chấp nhận `me` hoặc id của chính người đang đăng nhập **(hiện tại)**.
- Trên Vercel, `vercel.json` chuyển mọi `/api/(.*)` tới `api/index.ts` (cùng ứng dụng Express).

## 2. Request

- Body là JSON (`Content-Type: application/json`), tối đa **700kb** (đủ cho ảnh đại diện dạng data URL ≤ 480.000 ký tự). JSON hỏng → `400`; vượt giới hạn → `413` (B1-T5).
- Trường sai kiểu được coi như không gửi (ví dụ email là số ⇒ "email không hợp lệ"; privacy không phải boolean ⇒ giữ giá trị cũ) **(hiện tại)**.
- Chuỗi được `trim()`; email được chuyển chữ thường.
- Frontend gửi qua một hàm duy nhất `apiRequest` (`src/utils/authApi.ts`): luôn kèm `credentials: 'include'` và header `X-Requested-With: XMLHttpRequest`.

## 3. Chống CSRF

Áp dụng cho **mọi** route `POST`/`PATCH`/`DELETE` (không áp dụng cho `GET`):

1. Bắt buộc header `X-Requested-With: XMLHttpRequest` (đúng giá trị). Thiếu/sai ⇒ `403 { error }`.
2. Nếu có header `Origin`: host của Origin phải trùng `X-Forwarded-Host` (nếu có) hoặc `Host`. Khác ⇒ `403`; Origin sai định dạng ⇒ `403`. Không có Origin ⇒ cho qua.

Header tùy chỉnh buộc trình duyệt gửi preflight khi khác nguồn, và máy chủ không bật CORS, nên trang web khác không gửi được request có cookie.

## 4. Xác thực và phiên

- Phiên là token ngẫu nhiên 32 byte (64 ký tự hex) trong cookie `union_session`; database chỉ lưu **SHA-256** của token.
- Cookie: `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800` (7 ngày, cố định, không gia hạn). Xóa phiên: cùng thuộc tính với `Max-Age=0`.
- Đăng ký và đăng nhập cấp phiên mới; đăng xuất xóa phiên hiện tại; đổi mật khẩu xóa các phiên **khác**; đặt lại mật khẩu xóa **mọi** phiên.
- Không phải route nào cũng cần phiên. Route **công khai** thay đổi dữ liệu (`register`, `login`, `logout`, `forgot-password`, `reset-password`, `verify-email`) không cần cookie nhưng **vẫn bắt buộc** header chống CSRF. Bảng phân loại: `API_CONTRACT.md` mục 1.
- Route cần đăng nhập trả `401 { error }` khi không có phiên hợp lệ. Riêng `GET /api/auth/me` luôn trả `200` với `authenticated: true|false`.
- Frontend: `401` từ route **không** thuộc danh sách công khai ⇒ phát sự kiện `union:session-expired` ⇒ về `/login` kèm thông báo hết phiên. Vì vậy **lỗi nghiệp vụ của người đã đăng nhập không được dùng `401`** (ví dụ sai mật khẩu hiện tại khi đổi mật khẩu trả `400`).

## 5. Phân quyền

- Người dùng chỉ đọc/sửa dữ liệu của chính mình. Truy cập tài khoản khác ⇒ `403` với **cùng** thông báo, dù id có tồn tại hay không (không cho dò id).
- Chưa có endpoint nào trả dữ liệu người dùng khác. Khi có (B2+), dữ liệu công khai phải tôn trọng `privacy` (ẩn email nếu `showEmailOnProfile = false`, ẩn khỏi Khám phá nếu `showInDiscover = false`…).
- Tính năng xã hội **không** bị khóa khi chưa xác minh email (quyết định đã duyệt).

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
| `400` | Dữ liệu không hợp lệ; JSON sai định dạng (B1-T5); token xác minh/đặt lại không hợp lệ; sai mật khẩu hiện tại |
| `401` | Cần đăng nhập; sai email/mật khẩu khi đăng nhập |
| `403` | Thiếu/sai header chống CSRF; Origin không hợp lệ; truy cập tài khoản khác |
| `404` | Route `/api` không tồn tại hoặc sai method (B1-T5, mọi điểm khởi chạy); không tìm thấy tài nguyên (`POST /api/challenge/invite`) |
| `409` | Xung đột: email đã đăng ký |
| `413` | Body vượt 700kb (B1-T5) |
| `429` | Vượt giới hạn tần suất; thông báo nêu số phút cần chờ |
| `500` | Lỗi không lường trước: `{ "error": "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau." }` |
| `502` | Nhà cung cấp email từ chối/lỗi khi gửi lại email xác minh |
| `503` | Database không khả dụng (`Hệ thống dữ liệu UNION HUST tạm thời không khả dụng…`); `GET /api/health` khi không sẵn sàng; hoặc chưa cấu hình dịch vụ email (kèm `emailServiceConfigured: false`) |

Từ B1-T5 (K1–K3 đã sửa): JSON sai định dạng ⇒ `400`; body quá lớn ⇒ `413`; route `/api` không tồn tại ⇒ `404 { error }` JSON – ở `createApp`, server cục bộ, `server.ts` production và Vercel. Thứ tự xử lý: request log → đọc body (400/413) → route (CSRF 403 → đăng nhập 401 → dữ liệu 400 …) → 404 → xử lý lỗi (503/500).

## 8. Giới hạn tần suất

- Lưu trong bảng `auth_rate_limits`, cập nhật nguyên tử (an toàn khi nhiều request đồng thời).
- Mỗi request **được tính trước** khi xử lý; vượt ngưỡng ⇒ khóa 15 phút; trong thời gian khóa trả `429` kể cả khi dữ liệu đúng.
- Ngưỡng hiện tại: xem bảng trong `API_CONTRACT.md` mục 1. Không thay đổi ngưỡng khi chưa được phê duyệt.

## 9. Không làm lộ thông tin

- Không phân biệt "email chưa đăng ký" và "sai mật khẩu" khi đăng nhập (cùng `401`, cùng thông báo).
- Quên mật khẩu trả cùng phản hồi dù email có đăng ký hay không.
- Không trả hash/salt mật khẩu, token (kể cả dạng hash). Token email chỉ nằm trong liên kết gửi tới hộp thư; token phiên chỉ nằm trong cookie `HttpOnly`.

## 10. Request ID và log (B1-T5)

- Mỗi request `/api` nhận một UUID, trả về trong header `X-Request-Id` (cả khi lỗi). Khi người dùng báo lỗi, dùng ID này để tìm log. ID **không** nằm trong body (không đổi hợp đồng).
- Mỗi request ghi **một dòng**: `[http] METHOD /đường/dẫn STATUS 12ms rid=<uuid>` (5xx ghi ở mức lỗi). Lỗi ghi thêm dòng `[api] … rid=<uuid> thất bại: <tên lỗi> [mã]: <thông báo>`; health check lỗi ghi dòng `[health] …`.
- **Không bao giờ ghi**: body, query string, cookie, header `Authorization`, mật khẩu, token, email, `detail` của lỗi PostgreSQL. Với JSON hỏng chỉ ghi loại lỗi (`entity.parse.failed`) vì thông báo của trình phân tích JSON có thể trích nội dung body.
- Request không thuộc `/api` (trang giao diện, file tĩnh) không ghi log.
- Không dùng thư viện logging; `createApp({ logger })` cho phép thay nơi ghi (kiểm thử dùng để thu và kiểm tra log).

## 11. Health check (B1-T5)

- `GET /api/health` (hợp đồng: `API_CONTRACT.md` mục 3.16): `200` khi truy vấn được database, `503` khi không (kể cả quá 3 giây). Chỉ chạy `SELECT 1`; không kiểm tra lại migration ở mỗi lần gọi.
- Dùng cho giám sát/vận hành; không trả thông tin kết nối, phiên bản hay dữ liệu.

## 12. Quy trình khi thêm hoặc sửa API

1. Cập nhật `docs/API_CONTRACT.md` (bảng mục 1 + chi tiết mục 3) trong cùng commit.
2. Thêm test vào `server/api.contract.test.ts`: thành công, dữ liệu không hợp lệ, chưa đăng nhập, không đủ quyền, CSRF và JSON hỏng (thêm vào danh sách `MUTATION_ROUTES`), rate limit nếu có.
3. Không đổi hình dạng phản hồi mà Frontend đang dùng khi chưa được phê duyệt.
4. Sửa một lỗi đã biết: chuyển test `todo` tương ứng thành test thường và cập nhật mục 4 của `API_CONTRACT.md`.
