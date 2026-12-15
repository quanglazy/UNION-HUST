# Hướng dẫn triển khai – UNION HUST (Vercel + PostgreSQL cloud + Resend)

> Trạng thái B4: **đã chuẩn bị, chưa triển khai.** Chưa push GitHub, chưa deploy Vercel, chưa migrate database production.

## 1. Tài khoản dịch vụ cần có

| Dịch vụ | Dùng để | Ghi chú |
|---|---|---|
| GitHub | Chứa mã nguồn, Vercel build từ repo | Xem mục 6 (tích hợp với repo hiện có) |
| Vercel | Chạy web (static) + API (`api/index.ts`, serverless) | Gói Hobby đủ cho demo |
| PostgreSQL cloud (Neon hoặc Supabase) | Database duy nhất | Dùng chuỗi kết nối **pooled** (PgBouncer) |
| Resend | Gửi email xác minh / quên mật khẩu | Cần **tên miền riêng đã xác minh DNS** để gửi tới địa chỉ `@sis.hust.edu.vn` |

## 2. Biến môi trường (đặt trong Vercel → Settings → Environment Variables, môi trường Production)

| Biến | Bắt buộc | Giá trị |
|---|---|---|
| `APP_URL` | Có | URL công khai, bắt buộc `https://` (ví dụ `https://union-hust.vercel.app`), không có đường dẫn con. Thiếu hoặc không phải https ⇒ server từ chối khởi động |
| `DATABASE_URL` | Có | Chuỗi kết nối PostgreSQL cloud (pooled, có `sslmode=require`) |
| `DATABASE_SSL_CA` hoặc `DATABASE_SSL_CA_FILE` | Chỉ khi nhà cung cấp yêu cầu CA riêng | PEM; ứng dụng luôn bật TLS và xác thực chứng chỉ khi DB không ở localhost |
| `RESEND_API_KEY` | Nên có | API key Resend. Thiếu ⇒ xác minh email báo trung thực là chưa gửi được |
| `EMAIL_FROM` | Có nếu dùng Resend | Ví dụ `UNION HUST <no-reply@tenmien.com>` (địa chỉ đã xác minh) |
| `GEMINI_API_KEY` | Không | Giữ nguyên theo quyết định B1, hiện mã chưa dùng |

**Không đặt** trên production: `TEST_DATABASE_URL`, `EMAIL_TRANSPORT` (bị bỏ qua), `PORT`. `APP_ENV` có thể để trống (Vercel tự suy ra `production`). Không commit bí mật; `.env` đã nằm trong `.gitignore`.

## 3. Migration database production (làm thủ công, một lần, **chưa thực hiện**)

Ứng dụng không tự migrate. Công cụ `db:migrate` từ chối chạy khi `APP_ENV=production`, nên migrate theo cách sau từ máy của chủ dự án:

1. Tạo database trống trên Neon/Supabase, lấy chuỗi kết nối **trực tiếp** (không qua pooler) để chạy migration.
2. Đặt tạm trong PowerShell (không ghi vào file): `$env:DATABASE_URL="<chuỗi kết nối>"; $env:APP_ENV="staging"`.
3. Chạy `bun run db:migrate`, sau đó kiểm tra bảng `pgmigrations` có đủ 6 migration (mới nhất `20261217090000000_photo-tombstones`).
4. Đóng cửa sổ PowerShell (xóa biến). Không dùng DB production cho `test:db`.

Sau mỗi lần cập nhật mã có migration mới: chạy migrate **trước** khi deploy bản mới (ứng dụng kiểm tra schema khi khởi tạo và báo lỗi rõ ràng nếu thiếu).

## 4. Triển khai Vercel

1. Import repo GitHub vào Vercel; Framework Preset: Vite. `vercel.json` đã khai báo: `buildCommand` (`bun run build`), output `dist`, rewrites (`/api/*` → `api/index.ts`, còn lại → SPA), `maxDuration` 30 giây, header bảo mật cho trang tĩnh (CSP ở chế độ Report-Only, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS). Header API do Express (helmet) gửi.
2. Thêm biến môi trường (mục 2), Deploy.
3. Kiểm tra sau deploy: `https://<tên-miền>/api/health` trả OK; đăng ký tài khoản `@sis.hust.edu.vn`, nhận email xác minh; đăng nhập; Demo A ↔ B phải **ẩn**; `/api/dev/mail` trả 404.

## 5. Giới hạn tài nguyên cần biết

- Pool PostgreSQL: tối đa 5 kết nối **mỗi instance** serverless ⇒ phải dùng pooled connection, tránh vượt giới hạn kết nối của gói miễn phí.
- Thân yêu cầu API (JSON) ≤ 700KB; ảnh tải lên ≤ 1MB mỗi yêu cầu (Vercel giới hạn 4,5MB); trình duyệt nén JPEG trước khi tải.
- Ảnh lưu `bytea` trong PostgreSQL: tối đa 8 ảnh thư viện + ảnh đại diện mỗi người (~7–8MB/người). Gói miễn phí thường 0,5GB ⇒ theo dõi dung lượng; thư viện ảnh cần dọn nếu đông người dùng.
- Hàm serverless giới hạn 30 giây; cập nhật gần thời gian thực dùng **polling** (~2 giây), mỗi người đang mở trang tạo vài yêu cầu mỗi giây ⇒ cân nhắc hạn mức yêu cầu của gói Hobby cho buổi trình diễn đông người.
- Rate limit trong bộ nhớ từng instance (không chia sẻ giữa instance) – đủ cho demo.

## 6. Tích hợp với repo GitHub hiện có (không ghi đè lịch sử)

Máy này chưa có remote. Khi có URL repo:

1. `git remote add origin <URL>` rồi `git fetch origin` (chỉ tải về, chưa thay đổi gì).
2. So sánh: `git log --oneline origin/main..main` và `git diff --stat origin/main b1-foundation`.
3. Đẩy **nhánh mới**: `git push -u origin b1-foundation` và các tag cần thiết (`git push origin b4-ready-for-deploy`), rồi tạo Pull Request vào `main`. **Không** `--force`, không đẩy thẳng vào `main` của thành viên khác.
4. Nếu lịch sử hai bên khác nhau (không có tổ tiên chung), nhờ nhóm quyết định cách hợp nhất trước khi PR.

## 7. Bản build / chạy production trên máy để thử

```powershell
bun run build
$env:NODE_ENV="production"; $env:APP_URL="http://localhost:3000"; bun run start
```
(chỉ trỏ `DATABASE_URL` vào database cục bộ/test, không trỏ vào production).
