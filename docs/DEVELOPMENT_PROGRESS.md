# Tiến độ phát triển – UNION HUST

> Cập nhật lần cuối: B1-FINAL (2026-12-15). Không chứa thông tin bí mật.
> Quy tắc làm việc: [`../CLAUDE.md`](../CLAUDE.md).

## 1. Kế hoạch (rút gọn từ B1-FINAL)

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| B0 | Rà soát hiện trạng, chốt kiến trúc (PostgreSQL, Ably, Express trên Vercel) | ✅ |
| **B1** | Nền tảng Backend (T0–T8, T7.1, B1-FINAL) | ✅ **Hoàn thành** – tag `b1-complete` |
| B2 | Hồ sơ, Khám phá, Kết bạn, Thông báo, Online/Offline giữa các tài khoản thật | Chưa bắt đầu |
| B3 | Thử thách 3 phút, Tin nhắn, Bảng tin, lưu trữ hình ảnh thật | Chưa bắt đầu |
| B4 | Kiểm thử tổng thể, sửa lỗi, triển khai website | Chưa bắt đầu |

Các nhiệm vụ T9–T12 của kế hoạch cũ đã được gộp vào **B1-FINAL**.

## 2. Lịch sử commit và tag (branch `b1-foundation`, chưa có remote)

| Tag | Commit | Nội dung |
|---|---|---|
| `b1-t0-baseline` | `17fcfa5` | Ảnh chụp mã nguồn trước B1 (Frontend Freeze, Đợt 1–10.1) |
| `b1-t1` | `4459485` | Cấu hình môi trường, nạp `.env`, PostgreSQL cục bộ bằng Docker |
| `b1-t2` | `b006828` | Nền tảng migration PostgreSQL (`node-pg-migrate`) |
| `b1-t3` | `c2b5a0e` | Backend chỉ dùng PostgreSQL (bỏ SQLite) |
| `b1-t4` | `9bf392d` | Kiểm thử hợp đồng API, tài liệu API |
| `b1-t5` | `4f9c11f` | Tách backend theo chức năng, chuẩn hóa lỗi API, log, health check |
| `b1-t6` | `1692a09` | Tăng cường bảo mật backend (IP tin cậy, timing đăng nhập, transaction, cookie Lax, helmet) |
| `b1-t7` | `9c96400` | Nền tảng xác minh email (EmailService, hộp thư giả lập, APP_URL, quên mật khẩu chống timing) |
| `b1-t7.1` | `a4adbab` | Sửa F1 (gọi xác minh nhiều lần), F2 (trạng thái đăng nhập sau xác minh), chính sách APP_URL |
| `b1-t8` | `1ea80e3` | Định danh tài khoản thật bằng `authUser.id`, cách ly state giữa các tài khoản |
| `b1-complete` | (commit B1-FINAL) | Chống ghi nhầm tài khoản khi nhiều tab; Demo chỉ ở development; README, CLAUDE.md, tài liệu tiến độ |

## 3. B1-FINAL – nội dung

1. **Nhiều tab, khác tài khoản:**
   - Frontend gửi header `X-Union-Account-Id: <authUser.id>` ở mọi request (`src/utils/authApi.ts`).
   - Backend (`server/middleware/accountMatch.ts`) từ chối **mọi thao tác ghi** khi phiên thực tế thuộc tài khoản khác: trả `409 { error, code: "ACCOUNT_MISMATCH" }` và không thực hiện thao tác.
   - Giao diện hiện thông báo rồi đồng bộ lại theo phiên thực tế (`GET /api/auth/me`).
   - Không áp dụng cho:
     - đăng nhập, đăng ký, đăng xuất, quên/đặt lại mật khẩu, xác minh email;
     - request không kèm header;
     - request không có phiên (vẫn trả `401` như trước).
2. **Demo A ↔ B:**
   - chỉ bật trong môi trường phát triển (Vite dev server);
   - bản build production ẩn thanh và nút Demo, và vô hiệu hóa chế độ Demo kể cả khi trình duyệt còn snapshot Demo cũ;
   - mã nguồn và dữ liệu Demo giữ nguyên;
   - thoát Demo khi đăng nhập, đăng xuất hoặc đổi tài khoản (đã duyệt).
3. **Không đổi:**
   - giao diện (ngoại lệ duy nhất: trên production, trạng thái rỗng của Bảng tin bỏ vế "hoặc bật chế độ Demo A ↔ B…");
   - danh mục HUST; quy tắc xác minh email (chưa bắt buộc); Resend (chưa cấu hình).
4. **Tài liệu:** README.md (viết lại theo hiện trạng), CLAUDE.md, tài liệu này, API_CONTRACT, API_CONVENTIONS, BACKEND_HANDOFF, TESTING_CHECKLIST.

## 4. Kết quả kiểm thử

| Mốc | `test:unit` | `test:db` | Tổng | Ghi chú |
|---|---|---|---|---|
| B1-T6 | 78 | 182 | 260 | |
| B1-T7 | 101 | 209 | 310 | |
| B1-T7.1 | 112 | 210 | 322 | |
| B1-T8 | 122 | 210 | 332 | |
| **B1-FINAL** | **126** | **215** | **341** | 0 lỗi, 0 bỏ qua, 0 todo |

- Ở mọi mốc, `bun run lint` và `bun run build` đều đạt. Bài kiểm thử cũ không bị xóa hay đơn giản hóa.
- **Kiểm thử trình duyệt B1-FINAL** (Chrome headless, chỉ database test, cả dev và bản build production cục bộ):
  - **Nhiều tab:** tab 2 đăng xuất rồi đăng nhập B, tab 1 (đang là A) lưu quyền riêng tư:
    - kết quả `409`, có thông báo, giao diện chuyển sang B;
    - dữ liệu của A và B trong PostgreSQL không đổi.
  - **Tab 2 chỉ đăng xuất:** tab 1 nhận `401` và đi theo luồng hết phiên có sẵn.
  - **Production:**
    - không còn nút, thanh hay chữ Demo trên mọi màn chính;
    - snapshot Demo cũ có `enabled: true` không kích hoạt Demo;
    - dữ liệu Demo vẫn còn (3 bài).
  - **Development:** Demo vẫn hoạt động (bật, đổi vai, thoát).
  - **Luồng chính:** Bảng tin, Khám phá, Lời mời, Tin nhắn, Thử thách, Hồ sơ, Cài đặt, gửi kết bạn, đăng bài, phiên hết hạn, F5, xác minh email, quên/đặt lại mật khẩu.
  - **Console và log:** chỉ có các lỗi 4xx cố ý; log server không chứa token, email hay mật khẩu.

## 5. Hạn chế còn tồn tại (chuyển sang B2–B4)

| # | Hạn chế | Xử lý dự kiến |
|---|---|---|
| L1 | Phần xã hội (Khám phá, Kết bạn, Online/Offline, Thử thách 3 phút, Tin nhắn, Bảng tin, Thông báo) của tài khoản thật vẫn là state trên trình duyệt; mất khi F5 hoặc đăng xuất | B2, B3 (API + Ably) |
| L2 | Ảnh thư viện / ảnh đại diện tải lên lưu IndexedDB trên máy (không mã hóa, không đồng bộ giữa thiết bị) | B3 (lưu trữ ảnh thật) |
| L3 | Chưa cấu hình Resend thật. Quên mật khẩu: nếu nhà cung cấp email phản hồi chậm hơn 1 giây thì vẫn lộ chênh lệch thời gian (R1′) | Trước khi bật email thật (B4) |
| L4 | `POST /api/auth/verify-email` trả về thông tin tài khoản cho cả người chưa đăng nhập – cần rà soát bớt dữ liệu không cần thiết | Trước production (B4) |
| L5 | CSP của trang giao diện đang report-only; chưa có security header trong `vercel.json` | B4 (triển khai) |
| L6 | Rate limit theo từng địa chỉ IPv6 (chưa gộp /64) | Ghi nhận, B4 nếu cần |
| L7 | Mã chuyển tiếp xóa cookie kiểu cũ (`SameSite=None; Partitioned`) vẫn còn | Bỏ sau khi triển khai ổn định |
| L8 | Đăng xuất xóa bản nháp onboarding của chính tài khoản (hành vi có từ trước, chưa thay đổi) | Chờ chủ dự án quyết định |
| L9 | Nhiều tab: chỉ thao tác **ghi** bị chặn. Tab cũ vẫn hiển thị dữ liệu đã tải của tài khoản trước cho tới thao tác ghi tiếp theo hoặc khi tải lại trang | Chấp nhận (đơn giản) |
| L10 | Snapshot Demo dùng chung cho mọi tài khoản trên cùng trình duyệt (chỉ còn ở development) | Chấp nhận |
| L11 | Middleware `requireVerifiedEmail` đã có nhưng chưa gắn – chưa bắt buộc xác minh email | Theo quyết định của chủ dự án |
| L12 | NOT TESTED: Safari, Firefox, thiết bị di động, Vercel, PostgreSQL cloud, Resend thật | B4 |

Các lỗi đã biết nhưng giữ nguyên theo quyết định (D1, D3, D4, D6, R5): xem `docs/API_CONTRACT.md` mục 4.

## Quy tắc làm việc tiết kiệm token

Đã thêm mục "Tiết kiệm token" và định dạng báo cáo 5 mục vào `CLAUDE.md`. Chỉ thay đổi tài liệu, không đổi mã nguồn nên chưa chạy lại test.
