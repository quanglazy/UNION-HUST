# UNION HUST – Biên bản Đóng băng Frontend (Frontend Freeze)

## 1. Tổng hợp kết quả Đợt 1 – Đợt 10.1 & Sửa lỗi ổn định

| Đợt | Trọng tâm hoàn thành | Trạng thái |
|---|---|---|
| **Đợt 1** | Tài khoản UNION HUST độc lập (email HUST, mật khẩu băm `scrypt`, session `HttpOnly`), Onboarding bắt buộc, bảo vệ route, đổi/quên mật khẩu, xác minh email, Cài đặt cơ bản. | Hoàn tất (Backend thật SQLite/PG) |
| **Đợt 2** | Trang Khám phá bạn bè HUST, bộ lọc khoa/sở thích, ẩn/khôi phục gợi ý, hệ thống lời mời kết bạn 2 chiều, chế độ Demo A ↔ B. | Hoàn tất (Frontend + Demo A ↔ B) |
| **Đợt 3** | Trạng thái Online/Sẵn sàng/Bận/Offline trung thực và luồng lời mời trò chuyện 3 phút 2 chiều, cooldown 5 phút, tự hết hạn 03:00. | Hoàn tất (Frontend + Demo A ↔ B) |
| **Đợt 4** | Phòng trò chuyện 3 phút hoàn chỉnh: đồng hồ đếm ngược, thẻ câu hỏi không lặp, gửi tin nhắn 2 chiều, báo cáo an toàn, kết thúc sớm/hết giờ. | Hoàn tất (Frontend + Demo A ↔ B) |
| **Đợt 5** | Hệ thống Tin nhắn riêng: gửi/nhận, ghim/bỏ ghim hội thoại, xóa hội thoại một phía, chặn & bỏ chặn người dùng có kiểm tra xuyên suốt. | Hoàn tất (Frontend + Demo A ↔ B) |
| **Đợt 6** | Hồ sơ cá nhân & Thư viện tối đa 8 ảnh phụ (IndexedDB cục bộ), đổi ảnh đại diện, sắp xếp/phóng to/xóa ảnh, xem trước hồ sơ, cảnh báo chưa lưu. | Hoàn tất (Frontend + Profile API thật) |
| **Đợt 7** | Tái thiết kế luồng làm quen 3 phút: mời trực tiếp không cần kết bạn trước, vào thẳng phòng 03:00 (bỏ phòng chờ 60s), Thẻ câu hỏi mở lời khi Offline, quyết định kết nối riêng tư 2 chiều. | Hoàn tất (Frontend + Demo A ↔ B) |
| **Đợt 8** | Bảng tin sinh viên HUST CRUD đầy đủ, Trung tâm Thông báo hợp nhất, hoàn thiện Cài đặt quyền riêng tư & chặn, tạm ẩn Không gian chung bằng feature flag. | Hoàn tất (Frontend + Privacy API thật) |
| **Đợt 9** | Tinh chỉnh UX người dùng mới (Welcome 3 bước, thẻ bắt đầu nhanh), ghép đôi ngẫu nhiên ưu tiên điểm chung + giới hạn tối đa 3 chủ đề nhanh, hiển thị môn học chung, thu gọn thanh Demo khi tắt, xử lý hết phiên `401` / lỗi kết nối / ảnh lỗi, tối ưu tablet `768px`. | Hoàn tất |
| **Đợt 10** | Tách biệt tuyệt đối tài khoản thật khỏi dữ liệu mô phỏng (0 bạn mẫu, 0 lời mời mẫu, 0 tin nhắn/bài viết/thông báo giả), xử lý URL không tồn tại cho người dùng đã đăng nhập, kiểm thử toàn diện & lập bộ tài liệu bàn giao `docs/`. | Hoàn tất |
| **Đợt 10.1** | Hoàn thiện phản hồi kết quả sau Thử thách 3 phút: cửa sổ chờ quyết định `03:00` (`DECISION_WAIT_DURATION_MS`), trạng thái chờ riêng tư không lộ lựa chọn (`waiting_privately`), kết quả đồng thuận (`mutual_connected`), thông báo rõ ràng khi không đồng thuận (`closed_politely`) hoặc hết hạn (`timed_out`), chống trùng lặp thông báo theo `dedupeKey`, giữ quyết định + banner quay lại khi rời màn hình kết quả. | Hoàn tất & đã xác nhận thủ công |
| **Hậu Đợt 10.1 (Ổn định)** | (1) Khôi phục đầy đủ tệp `src/data/mockData.ts` khớp 100% với `server/createApp.ts` và 18 file import; (2) Khắc phục triệt để lỗi `Maximum update depth exceeded` trong `src/App.tsx` (ổn định `EMPTY_OWNER_MEDIA`, thêm reference-equality bailout trong 5 Demo state updater và dùng `useRef` + khóa nguyên thủy cho idempotent notification effect). | Hoàn tất & đã kiểm chứng (`69/69` unit test, `1/1` backend test, `0` lỗi console) |

## 2. Danh sách chức năng đã chốt (Frozen Scope)
- Nhận diện giao diện màu tím UNION HUST (`#6C63FF`), phông chữ, thẻ, nút, badge, modal và bố cục 5 kích thước (`1920×1080`, `1440×900`, `1366×768`, `768×1024`, `390×844`).
- Cấu trúc điều hướng 5 khu vực chính (**Bảng tin**, **Khám phá**, **Lời mời**, **Tin nhắn**, **Cá nhân**) + nút **Trò chuyện 3 phút**, **Thông báo**, **Cài đặt**, **Đăng xuất**.
- Toàn bộ quy tắc nghiệp vụ (bao gồm đầy đủ luồng quyết định 3 phút Đợt 10.1 và chống trùng lặp thông báo) đã được mã hóa thành mô-đun thuần + 69 unit test trong `src/utils/*.ts` và `src/utils/*.test.ts`.
- Chế độ **Demo A ↔ B** (`Minh Anh (Demo A)` ↔ `Quang Huy (Demo B)`) tách biệt hoàn toàn khỏi tài khoản thật và có nút Reset / Thoát an toàn.
- Tính năng **Không gian chung (Shared Spaces)** tạm ẩn qua `FEATURE_FLAGS.SHARED_SPACES_ENABLED = false`.

## 3. Những hạn chế hiện tại (Đã xác định rõ để bàn giao)
1. **Dữ liệu xã hội & realtime chưa đồng bộ đa người dùng thật**: Kết bạn, Presence Online/Offline, Thử thách 3 phút (và cửa sổ quyết định 3 phút), Thẻ mở lời Offline, Tin nhắn, Bảng tin và Thông báo đang chạy trên state cục bộ / Demo `localStorage`.
2. **Thư viện ảnh phụ lưu cục bộ trên trình duyệt (`IndexedDB`)**: Ảnh không đồng bộ giữa các thiết bị cho tới khi tích hợp Object Storage.
3. **Gửi email xác minh & quên mật khẩu**: Đã có API thật và tích hợp Resend trong `server/email.ts`, nhưng chỉ gửi email thật khi cấu hình `RESEND_API_KEY` và `EMAIL_FROM`.
4. **Hồ sơ mẫu trên trang Khám phá**: Khi chưa có danh sách sinh viên thật từ DB, trang Khám phá hiển thị 3 hồ sơ mẫu gắn nhãn rõ `Hồ sơ sinh viên HUST mô phỏng` (trạng thái `Offline`, không tạo bạn bè hay tin nhắn giả).

## 4. Phạm vi bàn giao cho Claude Code (Giai đoạn Backend)
- Chuyển lưu trữ từ SQLite cục bộ sang PostgreSQL production (theo schema đề xuất trong `docs/BACKEND_HANDOFF.md`, bao gồm các cột `decision_expires_at`, `decision_finalized_at`, `decision_final_outcome` trên `challenge_rooms` và ràng buộc `UNIQUE (recipient_id, dedupe_key)` trên `notifications`).
- Triển khai đầy đủ API REST cho Khám phá, Kết bạn, Chặn/Báo cáo, Thử thách 3 phút & Quyết định sau thử thách 3 phút, Thẻ mở lời Offline, Tin nhắn, Bảng tin, Thông báo và Thư viện ảnh.
- Triển khai WebSocket / Realtime cho Presence thật, lời mời 3 phút, phòng 03:00, chốt kết quả quyết định 3 phút, tin nhắn mới và thông báo tức thời.
- Tích hợp Object Storage (S3/R2/Supabase Storage) cho ảnh đại diện và thư viện 8 ảnh.
- Nối Frontend (khi `isDemoMode === false`) vào API thật trong khi giữ nguyên chế độ Demo A ↔ B phục vụ QA nếu cần.

## 5. Những thay đổi KHÔNG được tự ý thực hiện trong giai đoạn Backend
- Không thiết kế lại giao diện, đổi bảng màu tím chủ đạo hoặc đổi bố cục điều hướng đã chốt.
- Không thêm lại phòng chuẩn bị 60 giây trước Thử thách 3 phút.
- Không chặn người chưa kết bạn gửi lời mời trò chuyện 3 phút.
- Không bỏ cửa sổ chờ quyết định 3 phút, không bỏ thông báo trung tính khi không đồng thuận/hết hạn, và không tiết lộ lựa chọn từ chối kết nối sau Thử thách 3 phút.
- Không giới hạn số sở thích tối đa trên Hồ sơ cá nhân / Onboarding (chỉ giới hạn tối đa 3 chủ đề nhanh cho phiên 3 phút).
- Không tự bật lại Không gian chung khi chưa có yêu cầu sản phẩm mới.
- Không xóa hoặc làm hỏng bộ Unit Test (`src/utils/*.test.ts` — 69 ca) và Backend Test (`server/auth.test.ts`).
