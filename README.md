# UNION HUST

Website kết nối bạn bè sinh viên Đại học Bách khoa Hà Nội (HUST) qua sở thích chung, môn học chung và **Thử thách trò chuyện 3 phút** không áp lực. Dự án môn ITSS2.

## Trạng thái hiện tại (B4 – sẵn sàng triển khai, chưa deploy)

- **Frontend**: React 19 + Vite + Tailwind, giao diện đã đóng băng (Frontend Freeze, Đợt 1–10.1). Không thay đổi UI/UX khi nâng cấp backend.
- **Backend thật**: Express 4 + **PostgreSQL** (migration bằng `node-pg-migrate`).
  - Tài khoản: đăng ký, đăng nhập, đăng xuất, onboarding, hồ sơ, quyền riêng tư, đổi mật khẩu.
  - Email: xác minh email, quên/đặt lại mật khẩu (token băm, dùng một lần).
  - Bảo mật cơ bản: cookie `HttpOnly; Secure; SameSite=Lax`, CSRF header, rate limit, helmet.
  - Chống ghi nhầm tài khoản khi mở nhiều tab.
- **Định danh**: tài khoản thật dùng `authUser.id` (id do Backend cấp); state được tách riêng theo từng tài khoản.
- **Đã nối Backend (B2):** Khám phá và hồ sơ người dùng thật, Kết bạn, Chặn, Thông báo kết bạn, Online/Offline (PostgreSQL). Sau khi cập nhật mã, chạy `bun run db:migrate` để có các bảng xã hội.
- **Đã nối Backend (B3.1, B3.2):** Thử thách 3 phút, Tin nhắn, Bảng tin (đăng / sửa / xóa / bình luận / quan tâm + thông báo), ảnh đại diện và thư viện ảnh (PostgreSQL `bytea`), Ẩn gợi ý. Sau khi cập nhật mã, chạy `bun run db:migrate`.
- **Còn là state cục bộ trên trình duyệt:** chỉ dữ liệu Demo A ↔ B (development).
- **Demo A ↔ B** (mô phỏng hai tài khoản trên một trình duyệt):
  - chỉ có trong môi trường phát triển (`bun run dev`);
  - bản build production ẩn và vô hiệu hóa Demo (mã nguồn và dữ liệu Demo được giữ nguyên).
- **Email thật (Resend)**: chưa cấu hình. Máy phát triển dùng hộp thư giả lập `EMAIL_TRANSPORT="dev-outbox"`.

Tiến độ chi tiết, kết quả kiểm thử và hạn chế: [`docs/DEVELOPMENT_PROGRESS.md`](docs/DEVELOPMENT_PROGRESS.md).

## Yêu cầu môi trường

- **Bun** (dùng `bun.lock`; `npm run …` cũng chạy được các script).
- **Node.js** 22 trở lên.
- **Docker Desktop** để chạy PostgreSQL cục bộ.

## Cài đặt và chạy cục bộ

```powershell
bun install --frozen-lockfile
Copy-Item .env.example .env        # giá trị mặc định khớp PostgreSQL Docker cục bộ
bun run db:up                      # PostgreSQL (tạo sẵn union_hust_dev và union_hust_test)
bun run db:migrate                 # ứng dụng không tự migrate khi khởi động
bun run dev                        # http://localhost:3000 (Express + Vite)
```

Thử email trên máy:

1. Đặt `EMAIL_TRANSPORT="dev-outbox"` trong `.env`.
2. Đăng ký, gửi lại email xác minh, hoặc dùng "Quên mật khẩu".
3. Mở `http://localhost:3000/api/dev/mail` (chỉ truy cập được từ chính máy đó) để lấy liên kết.

Chạy bản build production trên máy:

```powershell
bun run build
$env:NODE_ENV="production"; $env:APP_URL="http://localhost:3000"; bun run start
```

## Triển khai (Vercel + PostgreSQL cloud + Resend)

Hướng dẫn đầy đủ, danh sách biến môi trường, migration production và giới hạn tài nguyên: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). Tóm tắt: đặt `APP_URL` (https), `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM` trong Vercel; chạy `db:migrate` thủ công với database production **trước** khi deploy. Chưa triển khai thật.

## Kiểm thử

| Lệnh | Nội dung |
|---|---|
| `bun run lint` | Kiểm tra kiểu TypeScript (`tsc --noEmit`) |
| `bun run test:unit` | Logic thuần ở Frontend, cấu hình môi trường, email, middleware – không cần database |
| `bun run test:db` | Migration, E2E xác thực, API contract, kiểm thử qua server thật. Cần `bun run db:up`; **xóa sạch database `union_hust_test`** (không động tới database dev) |
| `bun run build` | Build production |

Số lượng kiểm thử hiện tại: xem [`docs/DEVELOPMENT_PROGRESS.md`](docs/DEVELOPMENT_PROGRESS.md).

## Demo A ↔ B (chỉ môi trường phát triển)

Sau khi đăng nhập trong `bun run dev`, bấm **Bật Demo A ↔ B** để thử các luồng hai chiều giữa **Minh Anh (Demo A)** và **Quang Huy (Demo B)**:

- Kết bạn, Online/Offline, Thử thách 3 phút và quyết định kết nối;
- Thẻ mở lời Offline, Tin nhắn, Bảng tin, Thông báo.

Dữ liệu Demo chỉ nằm trong `localStorage` và IndexedDB của trình duyệt, không bao giờ ghi vào PostgreSQL. Demo tự tắt khi đăng nhập, đăng xuất hoặc đổi tài khoản; dữ liệu Demo vẫn được giữ lại.

## Kế hoạch

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| B1 | Nền tảng Backend | ✅ Hoàn thành (tag `b1-complete`) |
| B2 | Hồ sơ, Khám phá, Kết bạn, Thông báo, Online/Offline giữa các tài khoản thật | ✅ Hoàn thành (`b2-complete`, chờ nghiệm thu) |
| B3.1 | Thử thách 3 phút, Tin nhắn | ✅ Hoàn thành (`b3.1-complete`) |
| B3.2 | Bảng tin, lưu trữ hình ảnh thật, Ẩn gợi ý | ✅ Hoàn thành (`b3.2-complete`, chờ nghiệm thu) |
| B4 | Kiểm thử tổng thể, sửa lỗi, chuẩn bị triển khai | ✅ Hoàn thành (`b4-ready-for-deploy`, chờ nghiệm thu) |

## Tài liệu (`docs/`)

- [`DEVELOPMENT_PROGRESS.md`](docs/DEVELOPMENT_PROGRESS.md) – tiến độ, commit/tag, kết quả kiểm thử, hạn chế.
- [`API_CONTRACT.md`](docs/API_CONTRACT.md), [`API_CONVENTIONS.md`](docs/API_CONVENTIONS.md) – hợp đồng và quy ước API.
- [`DEPLOYMENT.md`](docs/DEPLOYMENT.md) – triển khai Vercel, PostgreSQL cloud, Resend.
- [`DATABASE.md`](docs/DATABASE.md) – PostgreSQL, migration, lệnh `db:*`.
- [`BACKEND_HANDOFF.md`](docs/BACKEND_HANDOFF.md) – API hiện có, API cần xây dựng, lưu trữ dữ liệu ở Frontend.
- [`PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md), [`USER_FLOWS.md`](docs/USER_FLOWS.md), [`TESTING_CHECKLIST.md`](docs/TESTING_CHECKLIST.md), [`FRONTEND_FREEZE.md`](docs/FRONTEND_FREEZE.md).


Quy tắc làm việc cho trợ lý lập trình: [`CLAUDE.md`](CLAUDE.md) (thư mục gốc).
