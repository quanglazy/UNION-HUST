# UNION HUST

Ứng dụng web kết nối bạn bè sinh viên Đại học Bách khoa Hà Nội (HUST) thông qua sở thích chung, môn học chung và **Thử thách trò chuyện 3 phút** không áp lực.

## Trạng thái hiện tại (Đợt 1 – Đợt 10.1 & Sửa lỗi ổn định)
- **Frontend**: Đã hoàn thiện và **đóng băng (Frontend Freeze)** sau Đợt 10.1 (bao gồm luồng chờ quyết định kết nối 3 phút sau thử thách, kết quả đồng thuận / không đồng thuận / hết hạn trung tính, chống trùng lặp thông báo và giữ trạng thái khi rời màn hình kết quả).
- **Lỗi vừa khắc phục trước bàn giao**:
  1. Khôi phục đầy đủ tệp dữ liệu mẫu và danh mục HUST `src/data/mockData.ts`.
  2. Xử lý triệt để vòng lặp cập nhật trạng thái (`Maximum update depth exceeded`) khi phiên thử thách 3 phút đã chốt kết quả trong chế độ Demo A ↔ B.
- **Backend đang hoạt động thật**: Hệ thống tài khoản UNION HUST độc lập (đăng ký/đăng nhập/đăng xuất/đổi mật khẩu/quên mật khẩu/xác minh email/Onboarding/cập nhật hồ sơ & 3 công tắc quyền riêng tư) chạy trên Express + SQLite cục bộ (hoặc PostgreSQL qua `DATABASE_URL`).
- **Phần xã hội & realtime**: Khám phá, Kết bạn, Presence Online/Offline, Thử thách 3 phút, Thẻ câu hỏi mở lời Offline, Tin nhắn riêng, Bảng tin và Thông báo hiện chạy trên state cục bộ và chế độ mô phỏng **Demo A ↔ B** — sẵn sàng bàn giao cho giai đoạn tích hợp Backend production.

## Yêu cầu môi trường
- **Node.js**: phiên bản `22.x` trở lên (hỗ trợ `node:sqlite` cục bộ cho môi trường phát triển).
- **npm** hoặc **bun** để cài đặt thư viện.

## Cài đặt & Chạy dự án cục bộ (VS Code)

1. **Cài đặt dependencies**:
   ```bash
   npm install
   ```

2. **Tạo file môi trường cục bộ** (tùy chọn — không bắt buộc khi chạy SQLite cục bộ):
   ```bash
   cp .env.example .env
   ```
   - Để trống `DATABASE_URL` để tự động dùng SQLite cục bộ tại `data/union-hust.sqlite`.
   - Để trống `RESEND_API_KEY` và `EMAIL_FROM` nếu chưa cần gửi email thật (ứng dụng sẽ thông báo trung thực trạng thái dịch vụ email).

3. **Chạy chế độ phát triển (Frontend + Express API trên cổng `3000`)**:
   ```bash
   npm run dev
   ```
   Mở trình duyệt tại: `http://localhost:3000`

## Kiểm thử & Kiểm tra chất lượng

- **Chạy toàn bộ Unit Test Frontend (logic nghiệp vụ thuần — 10 file test, 69 ca kiểm thử)**:
  ```bash
  npx tsx --test src/utils/*.test.ts
  ```
- **Chạy kiểm thử Backend tài khoản & bảo mật (1 ca E2E đầy đủ)**:
  ```bash
  npx tsx --test server/auth.test.ts
  ```
- **Kiểm tra kiểu TypeScript**:
  ```bash
  npm run lint
  ```
- **Build Production**:
  ```bash
  npm run build
  ```

## Trải nghiệm thử nghiệm 2 chiều (Demo A ↔ B)
- Sau khi đăng nhập tài khoản UNION HUST, bấm **Bật Demo A ↔ B** trên dải **Chế độ thử nghiệm cục bộ** để thử đầy đủ các luồng 2 chiều giữa **Minh Anh (Demo A)** và **Quang Huy (Demo B)**: Kết bạn, Trạng thái Online/Offline, Thử thách 3 phút, Luồng chờ quyết định kết nối 3 phút (đồng thuận / không đồng thuận / hết hạn), Thẻ câu hỏi mở lời Offline, Tin nhắn, Bảng tin và Trung tâm Thông báo.
- Dữ liệu Demo được cô lập hoàn toàn trong `localStorage` (`union_hust_demo_friendship_v1`) và không ảnh hưởng tới tài khoản thật.

## Tài liệu bàn giao (`docs/`)
- [`docs/PROJECT_OVERVIEW.md`](docs/PROJECT_OVERVIEW.md) — Mục tiêu, công nghệ, cấu trúc thư mục và trạng thái chức năng thực tế.
- [`docs/USER_FLOWS.md`](docs/USER_FLOWS.md) — Danh sách route, luồng người dùng (gồm đầy đủ logic quyết định 3 phút Đợt 10.1) và quy tắc an toàn/riêng tư.
- [`docs/BACKEND_HANDOFF.md`](docs/BACKEND_HANDOFF.md) — API hiện có, API cần xây dựng, schema DB, sự kiện realtime và lộ trình tích hợp Backend.
- [`docs/TESTING_CHECKLIST.md`](docs/TESTING_CHECKLIST.md) — Bảng kiểm thử Đợt 1–10.1, hai lỗi vừa khắc phục, kết quả thực tế và hướng dẫn Demo A ↔ B.
- [`docs/FRONTEND_FREEZE.md`](docs/FRONTEND_FREEZE.md) — Biên bản đóng băng Frontend (Đợt 1–10.1) và nguyên tắc bàn giao cho Claude Code.
