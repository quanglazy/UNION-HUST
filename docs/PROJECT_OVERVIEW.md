# UNION HUST – Tổng quan dự án (Project Overview)

## 1. Mục tiêu của UNION HUST
UNION HUST là ứng dụng web kết nối bạn bè dành riêng cho sinh viên Đại học Bách khoa Hà Nội (HUST), giải quyết hai bài toán cốt lõi:
1. **Giảm áp lực bắt chuyện lần đầu**: Sinh viên thường ngại chủ động làm quen với người mới vì không biết mở lời thế nào hoặc sợ bị từ chối. UNION HUST ưu tiên hiển thị **sở thích chung**, **môn học HUST chung** và cung cấp **Thử thách trò chuyện 3 phút** trực tiếp (không cần kết bạn trước) kèm thẻ câu hỏi gợi mở, cùng **Thẻ câu hỏi mở lời khi Offline**.
2. **Xây dựng kết nối an toàn, tôn trọng riêng tư**: Không ép buộc tương tác, có cửa sổ chờ quyết định riêng tư 3 phút sau thử thách, không lộ lựa chọn cá nhân nếu chỉ một bên muốn kết nối hoặc hết thời gian chờ, phản hồi kết quả trung tính rõ ràng, chỉ mở nhắn tin riêng khi hai người đã đồng thuận trở thành bạn bè, hỗ trợ chặn, báo cáo và ẩn hồ sơ.

UNION HUST **không phải** ứng dụng hẹn hò và **không phải** cổng đăng nhập chính thức của HUST/Microsoft 365. Tài khoản UNION HUST sử dụng email sinh viên `@sis.hust.edu.vn` / `@hust.edu.vn` với mật khẩu riêng biệt.

## 2. Đối tượng người dùng
- Sinh viên đang theo học tại các Trường/Khoa thuộc Đại học Bách khoa Hà Nội (SoICT, SEEE, SME, SCLS, SMSE, SEM, FAMI, SOFL) các khóa K65–K71.
- Ưu tiên trải nghiệm trình duyệt web trên máy tính (`1920×1080`, `1440×900`, `1366×768`) và hỗ trợ responsive đầy đủ cho tablet (`768×1024`) và điện thoại (`390×844`).

## 3. Công nghệ hiện tại
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide React Icons.
- **Backend hiện có (xác thực & hồ sơ thật)**: Express 4 (`server.ts`, `server/createApp.ts`, route trong `server/routes/`), **chỉ PostgreSQL** (`pg`, bắt buộc `DATABASE_URL`, schema do migration quản lý – từ B1-T3 không còn SQLite), xác thực phiên qua cookie `HttpOnly; Secure; SameSite=Lax` + mật khẩu băm `scrypt` + bảo vệ CSRF header `X-Requested-With: XMLHttpRequest` + kiểm tra Origin; security header bằng `helmet`; rate limit theo IP tin cậy (B1-T6); xác minh email + quên mật khẩu với token một lần, liên kết từ `APP_URL`, hộp thư giả lập cho máy phát triển (B1-T7).
- **Lưu trữ cục bộ tạm thời ở Frontend**:
  - `localStorage`: Chế độ thử nghiệm Demo A ↔ B (`union_hust_demo_friendship_v1`, gồm trạng thái kết bạn, presence, phòng/quyết định 3 phút, tin nhắn, bảng tin và thông báo Demo), bản nháp Onboarding (`union_hust_onboarding_draft_<userId>`), trạng thái đóng banner hướng dẫn đầu tiên (`union-hust:quickstart-dismissed:<userId>`), tùy chọn hiển thị thư viện ảnh công khai (`union_hust_gallery_privacy_v1`).
  - `IndexedDB`: Thư viện tối đa 8 ảnh phụ & ảnh đại diện tải lên cục bộ (`src/utils/profileGalleryStorage.ts`).
- **Kiểm thử**: Node built-in test runner (`npx tsx --test`) với **69 ca Unit Test Frontend** (`src/utils/*.test.ts`) và **1 ca E2E Backend** (`server/auth.test.ts`), kiểm tra kiểu bằng `tsc --noEmit`, build bằng `vite build`, kiểm thử trình duyệt thực tế bằng Playwright Chromium.

## 4. Cấu trúc thư mục
```text
├── api/                         # Entry serverless adapter (nếu triển khai Vercel)
├── docs/                        # Tài liệu bàn giao Frontend Freeze & Backend Handoff
├── public/                      # Tài nguyên tĩnh công khai
├── server/
│   ├── createApp.ts             # Express app & toàn bộ API thật hiện có
│   ├── db.ts                    # Lớp lưu trữ SQLite / PostgreSQL
│   ├── email.ts                 # Tích hợp gửi email tùy chọn qua Resend
│   └── auth.test.ts             # Kiểm thử E2E backend tài khoản
├── src/
│   ├── assets/images/           # Hình minh họa và ảnh đại diện mẫu cục bộ
│   ├── components/
│   │   ├── auth/                # Welcome, Auth (Login/Register), Forgot/Reset/Verify, Onboarding, Settings
│   │   └── mobile/              # Khám phá, Bảng tin, Lời mời kết bạn, Thử thách 3 phút, Tin nhắn,
│   │                            # Hồ sơ, Thư viện ảnh, Thông báo, Thẻ mở lời Offline, DemoModeBar, SafeImage
│   ├── config/
│   │   └── featureFlags.ts      # Cờ tính năng (SHARED_SPACES_ENABLED = false)
│   ├── data/
│   │   └── mockData.ts          # Danh mục HUST (khoa/viện, khóa, môn học, sở thích, thẻ câu hỏi) & dữ liệu mẫu Demo (đã khôi phục & đồng bộ với backend)
│   ├── types/
│   │   └── union.ts             # Toàn bộ kiểu dữ liệu TypeScript dùng chung
│   ├── utils/                   # Mô-đun nghiệp vụ thuần + *.test.ts; identity.ts (B1-T8): định danh tài khoản thật = authUser.id
│   ├── App.tsx                  # Điều phối route, trạng thái tài khoản thật vs Demo A ↔ B (đã ổn định state updaters & guard chống render loop); B1-T8: cách ly state theo authUser.id (switchAccountContext)
│   ├── index.css                # Tailwind CSS & biến giao diện màu tím UNION HUST
│   └── main.tsx                 # Điểm khởi chạy React
├── server.ts                    # Dev/Prod server chạy Express + Vite middleware
├── .env.example                 # Biến môi trường mẫu (không chứa bí mật)
└── package.json
```

## 5. Danh sách chức năng & Trạng thái triển khai thực tế

| Nhóm chức năng | Trạng thái hiện tại | Ghi chú thực tế |
|---|---|---|
| Đăng ký / Đăng nhập / Đăng xuất / Đổi mật khẩu / Bảo vệ route | **Hoạt động thật (API + PostgreSQL)** | Đã kiểm thử E2E backend, băm mật khẩu `scrypt`, cookie `HttpOnly`, rate limit. |
| Onboarding & Cập nhật hồ sơ / Quyền riêng tư | **Hoạt động thật (API + PostgreSQL)** | Lưu tên, khóa, khoa/viện, môn học, sở thích, mục đích, bio, avatar, 3 công tắc riêng tư. |
| Quên mật khẩu & Xác minh email | **API thật, gửi mail phụ thuộc `RESEND_API_KEY`** | Không giả gửi mail khi chưa cấu hình; báo trung thực tình trạng dịch vụ email. |
| Khám phá bạn bè HUST & Bộ lọc | **UI/Logic hoàn chỉnh – Dữ liệu mô phỏng** | Hồ sơ mẫu từ `src/data/mockData.ts` gắn nhãn rõ `Hồ sơ sinh viên HUST mô phỏng`, trạng thái `Offline`, không tạo quan hệ giả cho tài khoản thật. |
| Kết bạn 2 chiều (Gửi/Hủy/Chấp nhận/Từ chối/Chặn) | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Tài khoản thật khởi tạo rỗng hoàn toàn; thử nghiệm 2 chiều đầy đủ trong chế độ Demo A ↔ B. |
| Ghép đôi ngẫu nhiên, Thử thách trò chuyện 3 phút & Quyết định sau thử thách (Đợt 7 & 10.1) | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Ưu tiên điểm chung, giới hạn tối đa 3 chủ đề nhanh, vào thẳng phòng `03:00`, cửa sổ chờ quyết định riêng tư `03:00` (không lộ lựa chọn), kết quả đồng thuận / không đồng thuận / hết hạn rõ ràng, lưu quyết định + banner quay lại khi rời màn hình, chống trùng lặp thông báo, cooldown 5 phút, báo cáo an toàn. |
| Thẻ câu hỏi mở lời khi Offline | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Cho phép gửi câu hỏi + câu trả lời ngắn khi đối phương Offline/Bận và phản hồi khi quay lại. |
| Tin nhắn riêng (Ghim, Xóa 1 phía, Chặn/Bỏ chặn) | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Tài khoản thật khởi tạo hộp thư rỗng; thử nghiệm đầy đủ 2 chiều trong Demo A ↔ B. |
| Bảng tin sinh viên HUST (CRUD, Quan tâm, Bình luận) | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Tài khoản thật khởi tạo rỗng; bài viết mẫu nằm trong Demo A ↔ B. |
| Thư viện tối đa 8 ảnh phụ & Đổi ảnh đại diện | **UI/Logic hoàn chỉnh – Lưu IndexedDB cục bộ** | Cần thay bằng Object Storage (S3/R2/Supabase Storage) ở giai đoạn Backend. |
| Trung tâm Thông báo hợp nhất | **UI/Logic hoàn chỉnh – Mô phỏng cục bộ** | Chống trùng lặp theo `(recipientId, dedupeKey)`, badge chưa đọc, đánh dấu đã đọc, hỗ trợ `challenge_mutual_connected`, `challenge_decision_closed` & điều hướng `challenge_result` an toàn. |
| Không gian chung (Shared Spaces) | **Tạm ẩn bằng feature flag** | `FEATURE_FLAGS.SHARED_SPACES_ENABLED = false`; truy cập `/spaces` tự chuyển về `/messages`. |
