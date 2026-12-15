# Tài liệu kỹ thuật Database – UNION HUST

> Phạm vi: B1-T2 (PostgreSQL Migration Foundation) + B1-T3 (PostgreSQL-only Backend). Cập nhật tài liệu này cùng commit với mỗi migration mới.

## 1. Trạng thái hiện tại

| Thành phần | Trạng thái |
|---|---|
| Ứng dụng web (API Express) | **Chỉ dùng PostgreSQL** (từ B1-T3). SQLite đã bị loại khỏi runtime. Thiếu `DATABASE_URL` ⇒ báo lỗi rõ ràng và không khởi động (không fallback). |
| Schema PostgreSQL | Quản lý bằng **migration** (`node-pg-migrate` 9.0.1) trong `server/database/migrations/`. |
| Cơ chế tự tạo bảng cũ | **Đã loại bỏ ở B1-T3.** Ứng dụng không bao giờ tạo/sửa schema khi chạy; chỉ **kiểm tra** trạng thái migration lúc khởi tạo (mục 9). |
| PostgreSQL cục bộ | Docker, `postgres:17-alpine`, chỉ mở cổng `127.0.0.1:5432`. |
| Production | **Chưa kết nối, chưa migrate.** Công cụ migration từ chối mọi lệnh khi môi trường là production. |

Chỉ 4 bảng tài khoản tồn tại. Bạn bè, tin nhắn, thông báo, thử thách, bảng tin… **chưa có bảng** (thuộc các task sau).

## 2. Các database

| Database | Mục đích | Cấu hình |
|---|---|---|
| `union_hust_dev` | Phát triển cục bộ | `DATABASE_URL`; nếu trống thì dựng từ `POSTGRES_USER/PASSWORD/DB/PORT` (Docker). |
| `union_hust_test` | Kiểm thử tự động, **được phép xóa sạch** | `TEST_DATABASE_URL`; nếu trống thì `union_hust_test` trên Docker. Bắt buộc tên kết thúc `_test`, khác database dev, cấm ở production. |
| Production | Chưa dùng (B1-T2, B1-T3) | Sẽ có quy trình riêng được phê duyệt. |

Database `union_hust_test` được tạo tự động lần đầu khởi tạo volume Docker (`docker/postgres/init/01-create-test-db.sql`).

## 3. Cấu trúc bảng

Quy ước chung (giữ nguyên từ mã hiện có):

- Thời gian lưu dạng **BIGINT, số mili-giây Unix** (`Date.now()`), không dùng `timestamptz`.
- Mảng chuỗi (môn học, sở thích, mục đích) lưu dạng **TEXT chứa JSON** (`'[]'` khi rỗng); ứng dụng tự parse.
- Token phiên và token email **không lưu bản gốc**, chỉ lưu **SHA-256 (hex)** của token.
- Mật khẩu: **scrypt** (khóa 64 byte), muối ngẫu nhiên 16 byte – lưu ở `password_salt` / `password_hash` (hex).
- Email được ứng dụng chuẩn hóa (cắt khoảng trắng, chữ thường) **trước khi** lưu; ràng buộc unique so sánh chính xác chuỗi đã chuẩn hóa.

### 3.1. `users` – tài khoản và hồ sơ

| Cột | Kiểu | NULL | Mặc định | Ghi chú |
|---|---|---|---|---|
| `id` | TEXT | không | – | **Khóa chính** `users_pkey`. Dạng `u-<20 ký tự hex>`. |
| `email` | TEXT | không | – | **Unique** `users_email_key`. Email HUST đã chuẩn hóa. |
| `password_salt` | TEXT | không | – | Muối scrypt (hex). |
| `password_hash` | TEXT | không | – | Kết quả scrypt (hex). |
| `email_verified` | BOOLEAN | không | `false` | Đã xác minh email. |
| `profile_completed` | BOOLEAN | không | `false` | Đã hoàn tất onboarding. |
| `full_name` | TEXT | không | `''` | |
| `cohort` | TEXT | không | `''` | Khóa (K67…). |
| `faculty` | TEXT | không | `''` | Trường/Khoa. |
| `courses_json` | TEXT | không | `'[]'` | JSON mảng chuỗi. |
| `interests_json` | TEXT | không | `'[]'` | JSON mảng chuỗi. |
| `bio` | TEXT | không | `''` | |
| `purposes_json` | TEXT | không | `'[]'` | JSON mảng chuỗi. |
| `avatar` | TEXT | không | `''` | Đường dẫn ảnh hoặc ảnh base64 (data URL). |
| `show_in_discover` | BOOLEAN | không | `true` | Quyền riêng tư. |
| `show_email_on_profile` | BOOLEAN | không | `false` | Quyền riêng tư. |
| `allow_challenge_invites` | BOOLEAN | không | `true` | Quyền riêng tư. |
| `created_at` | BIGINT | không | – | ms Unix. |
| `updated_at` | BIGINT | không | – | ms Unix. |

Index: `users_pkey (id)`, `users_email_key (email)` (cả hai là unique).

### 3.2. `sessions` – phiên đăng nhập

| Cột | Kiểu | NULL | Mặc định | Ghi chú |
|---|---|---|---|---|
| `token_hash` | TEXT | không | – | **Khóa chính** `sessions_pkey`. SHA-256 của token trong cookie. |
| `user_id` | TEXT | không | – | **Khóa ngoại** `sessions_user_id_fkey` → `users(id)` **ON DELETE CASCADE**. |
| `expires_at` | BIGINT | không | – | ms Unix. Hiện tại = lúc tạo + 7 ngày. |
| `created_at` | BIGINT | không | – | ms Unix. |

Index: `sessions_pkey (token_hash)`, `idx_sessions_user_id (user_id)`, `idx_sessions_expires_at (expires_at)` *(bổ sung ở T2)*.

### 3.3. `auth_tokens` – token xác minh email / đặt lại mật khẩu

| Cột | Kiểu | NULL | Mặc định | Ghi chú |
|---|---|---|---|---|
| `token_hash` | TEXT | không | – | **Khóa chính** `auth_tokens_pkey`. SHA-256 của token trong link email. |
| `user_id` | TEXT | không | – | **Khóa ngoại** `auth_tokens_user_id_fkey` → `users(id)` **ON DELETE CASCADE**. |
| `purpose` | TEXT | không | – | `email_verification` (hạn 24 giờ) hoặc `password_reset` (hạn 30 phút). |
| `expires_at` | BIGINT | không | – | ms Unix. |
| `used_at` | BIGINT | **có** | – | NULL = chưa dùng; token chỉ dùng được một lần. |
| `created_at` | BIGINT | không | – | ms Unix. |

Index: `auth_tokens_pkey (token_hash)`, `idx_auth_tokens_user_purpose (user_id, purpose)`.

### 3.4. `auth_rate_limits` – giới hạn tần suất

| Cột | Kiểu | NULL | Mặc định | Ghi chú |
|---|---|---|---|---|
| `limit_key` | TEXT | không | – | **Khóa chính** `auth_rate_limits_pkey`. Ví dụ: `register:<ip>`, `login:<ip>:<email>`, `forgot:<ip>`, `change-pw:<userId>`, `verify-resend:<userId>`. |
| `attempts` | INTEGER | không | – | Số lần trong cửa sổ hiện tại. |
| `window_start` | BIGINT | không | – | ms Unix. |
| `blocked_until` | BIGINT | không | `0` | ms Unix; `0` = không bị chặn. |

Không có khóa ngoại (khóa có thể là IP).

### 3.5. Quan hệ

```
users 1 ──< sessions      (xóa user ⇒ xóa mọi phiên)
users 1 ──< auth_tokens   (xóa user ⇒ xóa mọi token)
auth_rate_limits          (độc lập)
users 1 ──< friend_requests (sender_id, receiver_id) · friendships (user_a < user_b) · user_blocks · notifications (recipient_id) · user_presence
```
(Bảng xã hội: B2, xóa user ⇒ xóa toàn bộ dữ liệu xã hội liên quan.)

### 3.6. Đối chiếu SQLite ↔ PostgreSQL (phục vụ chuyển dữ liệu nếu cần)

Cùng tên bảng, tên cột và ý nghĩa. Khác biệt kiểu: cột cờ (`email_verified`, `profile_completed`, `show_*`, `allow_*`) là INTEGER 0/1 trong SQLite ↔ BOOLEAN trong PostgreSQL; cột thời gian là INTEGER trong SQLite ↔ BIGINT trong PostgreSQL. Tại thời điểm B1-T2 **không có file SQLite cũ nào** trong dự án hay thư mục tạm của hệ điều hành.

## 4. Hệ thống migration

- Công cụ: `node-pg-migrate` 9.0.1, chạy qua `scripts/db-migrate.ts` (không gọi CLI gốc trực tiếp, để luôn có lớp bảo vệ).
- Thư mục: `server/database/migrations/`. Tên file: `<YYYYMMDDHHmmssSSS theo UTC>_<ten-viet-thuong>.ts`, mỗi file xuất `up` và `down`.
- Bảng theo dõi: `pgmigrations` (`id`, `name`, `run_on` – giờ UTC, không múi giờ).
- Mỗi lần chạy: **một giao dịch duy nhất** cho mọi migration cần chạy (lỗi ở bất kỳ bước nào ⇒ rollback toàn bộ) và **advisory lock** (hai tiến trình không migrate cùng lúc).
- Thứ tự được kiểm tra: không cho chạy migration mới "chen" trước migration đã chạy.

### 4.1. Danh sách migration

| Migration | Nội dung | Down |
|---|---|---|
| `20261214180000000_auth-baseline` | 4 bảng tài khoản, đúng như schema cũ. | Xóa 4 bảng (**mất dữ liệu**). |
| `20261215090000000_social-foundation` | **B2:** 5 bảng xã hội `friend_requests`, `friendships`, `user_blocks`, `notifications`, `user_presence` (khóa ngoại `users(id)` ON DELETE CASCADE; chỉ mục duy nhất "pending" theo `pair_key`; `UNIQUE(recipient_id, dedupe_key)`). Schema mong đợi: `server/database/schema/socialSchema.ts`, đã đưa vào readiness. | Xóa 5 bảng (**mất dữ liệu**, chỉ database `_test`). |
| `20261216090000000_feed-and-media` | **B3.2:** 6 bảng `feed_posts`, `feed_comments`, `feed_interests`, `hidden_suggestions`, `user_photos` (ảnh nén `bytea`, ≤ 1MB, khóa `client_key` duy nhất theo người dùng), `user_media_prefs`; khóa ngoại `users(id)` ON DELETE CASCADE. Schema mong đợi: `server/database/schema/mediaSchema.ts`, đã đưa vào readiness. | Xóa 6 bảng (**mất dữ liệu**, chỉ database `_test`). |
| `20261217090000000_photo-tombstones` | **B4:** bảng `deleted_photo_keys` (`user_id`, `client_key`, `deleted_at`; khóa chính `(user_id, client_key)`, FK `users(id)` ON DELETE CASCADE): ghi nhận ảnh đã xóa để không bị khôi phục từ IndexedDB cũ. Đã vào `mediaSchema.ts` (7 bảng media). | Xóa bảng (**mất dữ liệu**, chỉ database `_test`). |
| `20261214180100000_sessions-expires-at-index` | Index `idx_sessions_expires_at` cho câu lệnh dọn phiên hết hạn chạy mỗi lần đăng nhập. | Xóa index (giữ dữ liệu). |

**Dọn dữ liệu xác thực hết hạn (B1-T6, không đổi schema):** mỗi lần tạo phiên (đăng ký/đăng nhập), `PostgresAccountStore` xóa: phiên có `expires_at` < hiện tại (như trước); `auth_tokens` có `expires_at` < hiện tại (không còn dùng được); `auth_rate_limits` có `blocked_until` ≤ hiện tại **và** `window_start` cũ hơn 24 giờ (tương đương "chưa có dòng" với mọi cửa sổ ≤ 24 giờ). Không xóa user, phiên/token còn hiệu lực hay bộ đếm đang có tác dụng. Không có worker hay lịch chạy riêng.

**Transaction (B1-T6, K6):** đổi mật khẩu, đặt lại mật khẩu, xác minh email chạy trong một transaction; khóa dòng `users` (`SELECT … FOR UPDATE`) trước rồi mới tới `auth_tokens`/`sessions` (cùng thứ tự với việc tạo token mới) để tránh deadlock.

**Token email (B1-T7, không đổi schema):** `auth_tokens` chỉ lưu `token_hash` = SHA-256 của token 32 byte; `purpose` = `email_verification` (hạn 24 giờ) hoặc `password_reset` (hạn 30 phút); `used_at` đánh dấu đã dùng. Tạo token mới xóa token **chưa dùng** cùng mục đích của tài khoản trong cùng transaction ⇒ mỗi tài khoản luôn có tối đa một token chưa dùng cho mỗi mục đích. Khóa rate limit mới trong `auth_rate_limits`: `forgot-account:<userId>` (3 email đặt lại mật khẩu / tài khoản / 15 phút).

### 4.2. Baseline và schema cũ

Migration baseline xử lý 3 trường hợp:

1. **Database chưa có bảng nào trong 4 bảng** → tạo mới.
2. **Đã có đủ 4 bảng** (do cơ chế tự tạo bảng cũ) **và khớp hoàn toàn** → *tiếp nhận*: không đổi cấu trúc, không đụng dữ liệu, chỉ ghi nhận migration.
3. **Thiếu bảng hoặc có bất kỳ sai lệch nào** → **dừng**, in từng khác biệt, rollback, **không ghi nhận** migration.

"Khớp hoàn toàn" được kiểm tra từ catalog của PostgreSQL: kiểu cột, NOT NULL, giá trị mặc định, identity/generated, khóa chính, khóa ngoại (kể cả `ON DELETE CASCADE`), unique, check, index, trigger. **Cột/ràng buộc/index/trigger thừa cũng bị coi là sai lệch.** Không dùng `IF NOT EXISTS` để bỏ qua sai lệch. Mô tả chuẩn nằm ở `server/database/schema/authBaseline.ts` (đã đóng băng).

Ví dụ thông báo khi từ chối:

```
✘ Schema auth hiện có (auth_rate_limits, auth_tokens, sessions, users) KHÔNG tương thích với baseline. ...
  - Bảng "users", cột "email_verified": kiểu dữ liệu là integer, cần boolean.
  - Bảng "users": thiếu cột "avatar" (cần text NOT NULL DEFAULT ''::text).
  - Bảng "sessions": thiếu ràng buộc khóa ngoại "sessions_user_id_fkey" (...).
Không có thay đổi nào được ghi vào database (giao dịch đã rollback).
```

Khi gặp lỗi này: **sao lưu trước**, đối chiếu khác biệt, rồi lập migration chuyển đổi riêng và xin phê duyệt. Không dùng chế độ "fake" của node-pg-migrate để đánh dấu đã chạy.

## 5. Lệnh

Chạy bằng `bun run <lệnh>` (hoặc `npm run <lệnh>`). Tham số thêm đặt sau `--`.

| Lệnh | Tác dụng |
|---|---|
| `db:up` / `db:down` | Bật / tắt PostgreSQL Docker (dữ liệu giữ trong volume `union_hust_pgdata`). |
| `db:check` | Kiểm tra kết nối database dev và test (chỉ đọc). |
| `db:migrate` | Chạy mọi migration còn thiếu trên database dev. |
| `db:migrate -- --target=test` | Như trên, trên database kiểm thử. |
| `db:migrate:status` | Liệt kê migration đã/chưa chạy, phát hiện bảng do cơ chế cũ tạo, so schema thực tế với schema mong đợi (`server/database/schema/expected.ts`). **Chỉ đọc.** Thoát mã 0 khi đã cập nhật và khớp. |
| `db:migrate:down -- --target=test` | Lùi 1 migration trên database kiểm thử. Thêm `--count=N` hoặc `--all`. |
| `db:migrate:create -- <ten-migration>` | Tạo file migration mới từ mẫu (không kết nối database). |
| `test` | Chạy `test:unit` rồi `test:db`. |
| `test:unit` | Kiểm thử đơn vị (không cần database): `src/utils/*.test.ts`, `server/config/*.test.ts`, `server/email.test.ts`, `server/middleware/*.test.ts`. |
| `test:db` | Kiểm thử migration, runtime PostgreSQL, E2E xác thực, API contract và kiểm thử qua server thật (`server.ts` dev/production, `api/index.ts`) (cần `db:up`). Chạy **tuần tự** (`--test-concurrency=1`). **Xóa sạch database kiểm thử.** Phần production với bản build thật chỉ chạy khi đã có `dist/` (`bun run build` trước), nếu không sẽ được bỏ qua (skip). |

Tùy chọn: `--target=dev|test`, `--count=N`, `--all`, `--allow-remote --confirm-database=<tên>`, `--allow-destructive`.

## 6. Lớp bảo vệ

Kiểm tra **trước khi mở kết nối** (`server/database/migrator.ts`):

1. Môi trường production (`APP_ENV=production`, hoặc `NODE_ENV=production` / `VERCEL_ENV=production`) hoặc đang ở Vercel (`VERCEL=1`) ⇒ **từ chối mọi lệnh**, kể cả `status`.
2. Máy chủ không phải `localhost`/`127.0.0.1`/`::1` ⇒ cần **cả** `--allow-remote` **và** `--confirm-database=<đúng tên database>`. Kết nối từ xa bắt buộc TLS có xác thực chứng chỉ.
3. Target `test` ⇒ tên phải kết thúc `_test` và khác database dev.
4. `down` ⇒ chỉ trên database `_test`; database khác cần `--allow-destructive` (không bao giờ ở production).

Sau khi kết nối: kiểm tra `current_database()` đúng tên đã duyệt. Bộ kiểm thử (`server/database/testing/testDatabase.ts`) còn kiểm tra lại trước **mỗi** lần xóa schema: tên thực tế kết thúc `_test`, khác database dev, địa chỉ máy chủ thực tế của socket là loopback; đồng thời giữ advisory lock để hai bộ kiểm thử không xóa dữ liệu của nhau.

## 7. Quy tắc khi viết migration mới

1. **Không sửa** migration đã chạy ở bất kỳ môi trường nào; muốn thay đổi thì tạo migration mới.
2. Luôn viết `down`; nếu `down` làm mất dữ liệu, ghi rõ trong chú thích đầu file.
3. Không dùng `IF NOT EXISTS` / `IF EXISTS` để che giấu trạng thái không mong đợi.
4. Cập nhật `server/database/schema/expected.ts`, **thêm tên migration vào `server/database/migrationManifest.ts`** (ứng dụng dùng danh sách này để kiểm tra lúc khởi động; kiểm thử sẽ báo lỗi nếu thiếu) và mục 3–4 của tài liệu này trong cùng commit.
5. Thêm kiểm thử vào `server/database/migrations.test.ts` (up, down, up lại, ràng buộc).
6. Thay đổi trên bảng lớn ở production (index lớn, đổi kiểu cột) cần kế hoạch riêng (ví dụ tạo index không khóa bảng) – sẽ quy định khi có quy trình production.
7. Từ B1-T3, Tailwind CSS chỉ quét `src/` và `index.html` (`src/index.css`), nên mã backend không còn ảnh hưởng tới CSS. Vẫn nên kiểm tra bản build CSS không đổi sau thay đổi lớn.

## 8. Sao lưu cục bộ

```bash
# Sao lưu database dev ra file (chạy ở thư mục dự án)
docker exec union-hust-postgres pg_dump -U union -d union_hust_dev --format=custom > backup-dev.dump
# Khôi phục vào một database trống
docker exec -i union-hust-postgres pg_restore -U union -d <database_trong> < backup-dev.dump
```

Sao lưu/khôi phục production sẽ được quy định cùng quy trình migrate production.

## 9. Ứng dụng kết nối PostgreSQL như thế nào (B1-T3)

- `server/db.ts` – `PostgresAccountStore`: một connection pool (`pg.Pool`, tối đa 5 kết nối mỗi tiến trình), giữ nguyên interface `AccountStore` và mọi hợp đồng API.
- **Kiểm tra khi khởi tạo** (`server/database/readiness.ts`), chạy **một lần mỗi tiến trình**, không lặp lại theo từng request. Ứng dụng từ chối hoạt động khi:
  - không có bảng `pgmigrations` (database chưa migrate);
  - còn migration chưa chạy;
  - database có migration mà mã nguồn không biết (mã nguồn cũ hơn database);
  - schema thực tế khác schema mong đợi (thiếu/thừa cột, index, ràng buộc…).
  Cách khắc phục: `bun run db:migrate`. Ứng dụng **không tự migrate** khi khởi động.
- Lỗi database trả về API dưới dạng thông báo chung (503 "Hệ thống dữ liệu UNION HUST tạm thời không khả dụng…" hoặc 500 như cũ). Chi tiết chỉ ghi log máy chủ, không kèm mật khẩu/chuỗi kết nối hay `detail` của PostgreSQL.
- Vercel (`api/index.ts`): khởi tạo thất bại không bị ghi nhớ – request sau sẽ thử lại.

### 9.1. TLS khi kết nối PostgreSQL ở xa (`server/database/connection.ts`)

- `localhost` / `127.0.0.1` / `::1`: không TLS (Docker cục bộ).
- Máy chủ khác: **luôn TLS và luôn xác thực chứng chỉ** (`rejectUnauthorized: true`). Không có cách tắt.
- Chuỗi kết nối có `sslmode=disable|allow|no-verify`, `ssl=false`, `sslmode` lạ, hoặc `sslcert`/`sslkey` ⇒ bị từ chối với thông báo rõ ràng. Mọi tham số `ssl*` trong URL được gỡ bỏ trước khi đưa vào `pg` (vì `pg` ưu tiên tham số trong URL hơn cấu hình).
- CA riêng khi nhà cung cấp yêu cầu (chọn một): `DATABASE_SSL_CA` (nội dung PEM), `DATABASE_SSL_CA_FILE` (đường dẫn file), hoặc `sslrootcert=<file>` trong URL. Không có ⇒ dùng kho CA hệ thống của Node.
- Cùng chính sách được dùng cho công cụ migration (`pgConfigFor` trong `server/database/targets.ts`).

### 9.2. Thay đổi hành vi nội bộ trong B1-T3 (không đổi nghiệp vụ)

- Băm mật khẩu: `scrypt` bất đồng bộ (không chặn tiến trình), **cùng tham số** (64 byte, N=16384, r=8, p=1) ⇒ mật khẩu cũ vẫn đăng nhập được.
- Giới hạn tần suất: một câu lệnh `INSERT … ON CONFLICT DO UPDATE` nguyên tử. Ngưỡng, cửa sổ thời gian và thời gian khóa giữ nguyên; cách cũ (đọc rồi ghi) cho phép vượt ngưỡng khi có nhiều request đồng thời.
- Đăng ký trùng email đồng thời: ràng buộc `users_email_key` quyết định; request thua nhận đúng phản hồi 409 như trước.
- Tạo token xác minh/đặt lại mật khẩu: khóa dòng người dùng trong giao dịch ⇒ luôn chỉ còn 1 token chưa dùng cho mỗi mục đích; dùng token là một câu `UPDATE … RETURNING` ⇒ mỗi token chỉ dùng được một lần.
