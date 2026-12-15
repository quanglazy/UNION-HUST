# UNION HUST — DANH SÁCH KIỂM THỬ (TESTING CHECKLIST)

Tài liệu này ghi nhận kết quả kiểm thử tổng thể cho **UNION HUST (Đợt 1–10.1 và đợt sửa lỗi ổn định sau Đợt 10.1)** trước thời điểm bàn giao sang VS Code / Claude Code để xây dựng Backend production.

> **Nguyên tắc ghi nhận trạng thái**:
> - **PASS**: Đã kiểm chứng thực tế trên trình duyệt (Playwright Chromium / kiểm thử thủ công của người dùng) hoặc chạy test tự động (`node:test`) sau lần chỉnh sửa code cuối cùng.
> - **PASS (Demo / Mô phỏng)**: Luồng hoạt động hoàn chỉnh ở chế độ **Demo A ↔ B** (trên `localStorage` độc lập với tài khoản thật); cần nối API/WebSocket ở giai đoạn Backend.
> - **PASS (Unit Test)**: Logic thuần và validation đã được kiểm chứng bằng unit test tự động (`src/utils/*.test.ts`).
> - **NOT TESTED**: Chưa thể kiểm chứng trực tiếp do phụ thuộc hạ tầng bên ngoài (SMTP/Resend email thật, WebSocket đa thiết bị giữa 2 tài khoản thật, Object Storage, PostgreSQL production).

---

## 1. Hướng dẫn sử dụng chế độ Demo A ↔ B

> *(B1-FINAL)* Demo A ↔ B chỉ có trong môi trường phát triển (`bun run dev`); bản build production ẩn và vô hiệu hóa Demo.

Chế độ **Demo A ↔ B** cho phép 1 người kiểm thử toàn bộ tương tác hai chiều ngay trên 1 trình duyệt mà **không ảnh hưởng đến dữ liệu tài khoản thật**:

1. Đăng nhập tài khoản thật (hoặc tạo tài khoản `@sis.hust.edu.vn` / `@hust.edu.vn` mới và hoàn tất Onboarding).
2. Nhấn nút **Bật Demo A ↔ B** trên thanh điều hướng / banner chế độ thử nghiệm để bật chế độ mô phỏng.
3. Sử dụng thanh công cụ Demo phía trên để:
   - **Chuyển vai A ↔ B**: Đóng vai **Minh Anh (Demo A)** hoặc **Quang Huy (Demo B)**.
   - **Đổi trạng thái Online / Sẵn sàng / Đang bận / Offline** độc lập cho từng bên để kiểm thử luồng mời trực tiếp 3 phút vs gửi Thẻ câu hỏi mở lời khi Offline/Bận.
   - **Tua thời gian thử thách & cửa sổ chờ quyết định** (trong phòng 3 phút hoặc màn hình kết quả 3 phút) để kiểm thử kết thúc phiên, trạng thái chờ quyết định 03:00 và kịch bản hết hạn 03:00.
   - **Đặt lại dữ liệu demo**: Xóa sạch state Demo (`localStorage` key `union_hust_demo_friendship_v1`) và khôi phục dữ liệu mẫu ban đầu.
4. Nhấn **Thoát Demo** để quay lại tài khoản thật. Toàn bộ lời mời, bạn bè, tin nhắn, bảng tin và thông báo của tài khoản thật vẫn nguyên vẹn.

---

## 2. Bảng kiểm thử chức năng toàn diện (Đợt 1–10.1)

### A. Hệ thống Tài khoản, Xác thực & Route Guard (Đợt 1–2, 9–10)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| AUTH-01 | Đăng ký bằng email `@sis.hust.edu.vn` / `@hust.edu.vn` | Tạo tài khoản thành công, tạo phiên đăng nhập, chuyển hướng `/onboarding` | Kiểm chứng qua UI `/register` + API `POST /api/auth/register` & `server/auth.test.ts` | **PASS** |
| AUTH-02 | Đăng ký email ngoài tên miền HUST / mật khẩu yếu | Chặn submit, hiện thông báo lỗi rõ ràng | Kiểm chứng trong `authLogic.test.ts` & `server/auth.test.ts` | **PASS** |
| AUTH-03 | Đăng nhập & Đăng xuất (`POST /api/auth/login`, `POST /api/auth/logout`) | Đăng nhập tạo session cookie `HttpOnly`; đăng xuất xóa session và chuyển `/login` | Kiểm chứng qua `server/auth.test.ts` & Playwright | **PASS** |
| AUTH-04 | Hoàn thiện hồ sơ Onboarding (`POST /api/profile/complete`) | Lưu tên hiển thị, viện/khoa, khóa (`K65`–`K71`), môn học, tối thiểu 3 sở thích, mục đích, bio, avatar; mở khóa `/home` | Kiểm chứng qua UI `/onboarding` (Playwright) & `server/auth.test.ts` | **PASS** |
| AUTH-05 | Bảo vệ route khi chưa đăng nhập | Truy cập `/home`, `/settings`, `/khong-ton-tai` khi là khách → chuyển về `/login` | Kiểm chứng qua `authLogic.test.ts` & Playwright | **PASS** |
| AUTH-06 | Đường dẫn không tồn tại khi đã đăng nhập (`/khong-ton-tai-dot10`) | Chuyển hướng sạch về `/home` + hiện toast thông báo đường dẫn không tồn tại | Kiểm chứng qua Playwright (Đợt 10) & `authLogic.test.ts` | **PASS** |
| AUTH-07 | Đường dẫn cũ `/spaces` (Không gian chung đã ẩn bằng feature flag) | Tự động redirect sạch sang `/messages` | Kiểm chứng qua Playwright (Đợt 10) & `authLogic.test.ts` | **PASS** |
| AUTH-08 | Điều hướng Back / Forward của trình duyệt | Chuyển qua lại giữa các trang giữ đúng state, không vỡ màn hình | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| AUTH-09 | Đổi mật khẩu (`POST /api/auth/change-password`) & Cập nhật quyền riêng tư (`PATCH /api/account/privacy`) | API thật xử lý, xác thực CSRF header và trả kết quả hợp lệ | Kiểm chứng trong `server/auth.test.ts` & Playwright (Đợt 10) | **PASS** |
| AUTH-10 | Gửi email xác thực & quên mật khẩu qua SMTP/Resend thật | Người dùng nhận được email chứa link/token thật | API trả về mã hợp lệ trong `server/auth.test.ts`; chưa gửi email thật do chưa cấu hình `RESEND_API_KEY` / `EMAIL_FROM` | **NOT TESTED** |
| AUTH-11 *(B1-T7)* | Xác minh email, gửi lại, quên & đặt lại mật khẩu trên localhost bằng hộp thư giả lập (`EMAIL_TRANSPORT=dev-outbox`, `/api/dev/mail`) | Liên kết dùng được một lần; liên kết cũ / sai / hết hạn bị từ chối; đặt lại mật khẩu hủy mọi phiên, đăng nhập lại bằng mật khẩu mới | `server/api.contract.test.ts`, `server/server.integration.test.ts` (server.ts dev thật) & trình duyệt (Chrome headless, database kiểm thử) | **PASS** (trang `/verify-email` hiển thị đúng từ B1-T7.1) |
| AUTH-12 *(B1-T7, D2)* | Phiên hết hạn khi bấm "Gửi lại email xác minh" | Về `/login` với thông báo "Phiên đăng nhập của bạn đã hết hạn…" | `src/utils/authApi.test.ts` & trình duyệt | **PASS** |
| AUTH-13 *(B1-T7, F1 – sửa ở B1-T7.1)* | Mở liên kết xác minh email hợp lệ (cả khi React StrictMode chạy effect hai lần và `App` render lại liên tục) | Đúng **1** yêu cầu `POST /api/auth/verify-email`; trang báo "Xác minh địa chỉ email thành công!"; token sai/hết hạn/đã dùng báo lỗi; mở cùng liên kết ở hai tab: một thành công, một "đã được sử dụng" | `src/utils/authApi.test.ts` + trình duyệt (dev + StrictMode: trước sửa 63 yêu cầu/2,5s, sau sửa 1; bản build production) | **PASS** |
| AUTH-14 *(B1-T7.1, F2)* | Xác minh email khi chưa đăng nhập / đang đăng nhập đúng tài khoản / đang đăng nhập A mở liên kết của B | Không tạo trạng thái đăng nhập; đúng tài khoản ⇒ Cài đặt hiện "Đã xác minh email" không cần tải lại (từ `/api/auth/me`); A mở liên kết B ⇒ vẫn là A (chưa xác minh), B được xác minh | `src/utils/authApi.test.ts`, `server/api.contract.test.ts` + trình duyệt (dev và bản build production) | **PASS** |

### B. Tách biệt Tài khoản Thật và Demo A ↔ B (Đợt 10)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| ISO-01 | Tài khoản thật mới đăng ký: Lời mời kết bạn & Thông báo | Badge lời mời = `0`, badge thông báo = `0`; không có dữ liệu mẫu giả | Kiểm chứng qua Playwright (Đợt 10) + `friendshipLogic.test.ts` | **PASS** |
| ISO-02 | Tài khoản thật mới đăng ký: Bảng tin (`/feed`) | Hiển thị Empty State (`feed-empty-state`), không trộn bài viết Demo | Kiểm chứng qua Playwright (Đợt 10) + `friendshipLogic.test.ts` | **PASS** |
| ISO-03 | Tài khoản thật mới đăng ký: Tin nhắn (`/messages`) & Lời mời (`/friend-requests`) | Hộp thư và lời mời rỗng hoàn toàn, không có hội thoại mẫu | Kiểm chứng qua Playwright (Đợt 10) + `friendshipLogic.test.ts` | **PASS** |
| ISO-05 *(B1-T8)* | Định danh tài khoản thật | `activeViewerId`, hồ sơ, presence, chủ bài viết dùng `authUser.id` (không còn `'me'`); key localStorage/IndexedDB gắn id | `src/utils/identity.test.ts` + trình duyệt (bài của chính mình có nút sửa; presence Online; key `…_<id>`, `real:<id>`) | **PASS** |
| ISO-06 *(B1-T8)* | Đăng xuất A → đăng nhập B → đăng nhập lại A (cùng trang, không tải lại) | B không thấy bài viết, lời mời, ảnh, quyền riêng tư, cài đặt thư viện, tên của A; A đăng nhập lại còn nguyên dữ liệu đã lưu (tên, quyền riêng tư, ảnh IndexedDB, cài đặt thư viện, banner hướng dẫn đã ẩn) | Trình duyệt (dev + bản build production) | **PASS** |
| ISO-07 *(B1-T8)* | Phiên A hết hạn → B đăng nhập (cùng trang) | B không thấy state của A | Trình duyệt (dev + production). Đối chứng mã b1-t7.1: B **thấy** bài viết và lời mời kết bạn của A | **PASS** (đã sửa) |
| ISO-08 *(B1-T8)* | Phản hồi `PATCH /api/profile` của B đến muộn sau khi B đăng xuất và A đăng nhập | Giao diện vẫn là A, không toast, không ảnh/tên của B | Trình duyệt (dev + production, phản hồi trễ 6s). Đối chứng mã b1-t7.1: giao diện chuyển thành **B** dù cookie là A | **PASS** (đã sửa) |
| ISO-09 *(B1-T8)* | Demo ↔ tài khoản thật | Hồ sơ/bài viết thật không xuất hiện trong Demo; thao tác Demo không gọi API ghi; PostgreSQL không có dữ liệu Demo; đăng xuất khi đang ở Demo ⇒ lần đăng nhập sau vào tài khoản thật, dữ liệu Demo giữ nguyên; F5 cùng phiên vẫn giữ Demo | Trình duyệt (dev + production) | **PASS** |
| ISO-10 *(B1-T8)* | F5 và khởi động lại trình duyệt | Giữ phiên và dữ liệu đã lưu của đúng tài khoản | Trình duyệt (đóng Chrome đúng cách) | **PASS** |
| ISO-11 *(B1-FINAL)* | Nhiều tab: tab 2 đăng xuất rồi đăng nhập B, tab 1 (đang hiển thị A) lưu quyền riêng tư | `409 ACCOUNT_MISMATCH`, thông báo, giao diện chuyển sang B; dữ liệu A và B không đổi. Tab 2 chỉ đăng xuất ⇒ tab 1 nhận `401`, luồng hết phiên | `server/api.contract.test.ts`, `src/utils/authApi.test.ts` + trình duyệt (dev + production) | **PASS** |
| ISO-12 *(B1-FINAL)* | Demo trên bản build production | Không có nút/thanh/chữ Demo trên mọi màn chính; snapshot Demo cũ có `enabled: true` không kích hoạt Demo; dữ liệu Demo giữ nguyên. Development vẫn dùng Demo bình thường | Trình duyệt (dev + production) | **PASS** |
| ISO-04 | Bật Demo A ↔ B → Đổi vai → Reset Demo → Thoát Demo | Dữ liệu mẫu chỉ xuất hiện trong Demo; Reset & Thoát Demo giữ nguyên phiên thật | Kiểm chứng qua Playwright | **PASS** |

### C. Khám phá, Kết bạn & Online/Offline (Đợt 2–3, 7)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| DISC-01 | Xem thẻ sinh viên, lọc theo Khoa/Viện & sở thích, ưu tiên điểm chung | Hiển thị danh sách thẻ gọn gàng, bộ lọc và nhãn môn học/sở thích chung chính xác | Kiểm chứng qua `discoverLogic.test.ts` & Playwright | **PASS** |
| DISC-02 | Gửi / Hủy / Chấp nhận / Từ chối lời mời kết bạn | Trạng thái nút và danh sách bạn bè cập nhật đồng bộ hai phía | Kiểm chứng bằng `friendshipLogic.test.ts` & Demo A ↔ B | **PASS (Demo / Mô phỏng)** |
| DISC-03 | Trạng thái Online / Offline & Gửi lời mời trò chuyện 3 phút trực tiếp từ Khám phá (không cần kết bạn trước) | Người Online nhận lời mời trực tiếp; người Offline/Bận hiển thị luồng gửi Thẻ câu hỏi mở lời | Kiểm chứng bằng `presenceInviteLogic.test.ts` & Demo A ↔ B | **PASS (Demo / Mô phỏng)** |
| DISC-04 | Hết hạn lời mời 3 phút khi người nhận không phản hồi & cooldown 5 phút | Tự động chuyển sang trạng thái hết hạn, chặn accept trễ, thông báo rõ và áp dụng cooldown | Kiểm chứng bằng `presenceInviteLogic.test.ts` | **PASS (Unit Test)** |

### D. Phòng Thử thách Trò chuyện 3 Phút & Quyết định Kết nối Sau Thử thách (Đợt 4, 7 & 10.1)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| CHAL-01 | Chấp nhận lời mời → vào thẳng phòng 03:00 (bỏ phòng chờ 60s) | Mở trực tiếp giao diện phòng trò chuyện 3 phút với đồng hồ đếm ngược `03:00` | Kiểm chứng bằng `presenceInviteLogic.test.ts` & Demo A ↔ B | **PASS (Demo / Mô phỏng)** |
| CHAL-02 | Ghép đôi ngẫu nhiên ưu tiên điểm chung (tối đa 3 chủ đề nhanh) | Lọc bỏ bản thân/bị chặn/tắt nhận lời mời/đang trong phòng, ưu tiên điểm chung | Kiểm chứng bằng `challengeMatchLogic.test.ts` | **PASS (Unit Test)** |
| CHAL-03 | Gửi tin nhắn 2 chiều, đổi câu hỏi không lặp không reset giờ, cảnh báo im lặng 30s, báo cáo an toàn | Hoạt động chính xác, bảo toàn `startedAt`/`endsAt` và đếm đúng thời lượng thực tế | Kiểm chứng trong `presenceInviteLogic.test.ts` & Demo A ↔ B | **PASS (Demo / Mô phỏng)** |
| CHAL-04 | **Đợt 10.1 — Trạng thái chờ quyết định 3 phút & không lộ lựa chọn** | Khi 1 bên chọn (`connect` hoặc `pass`) còn bên kia chưa chọn: người đã chọn thấy *"Đang chờ quyết định kết nối"* + đếm ngược `03:00`; đối phương vẫn thấy `undecided` | Xác nhận thủ công bởi người dùng trên Demo A ↔ B + kiểm chứng tự động trong `presenceInviteLogic.test.ts` | **PASS (Demo / Mô phỏng)** |
| CHAL-05 | **Đợt 10.1 — Đồng thuận hai chiều (`connect` + `connect`)** | Hiển thị kết nối thành công, tự động kết bạn hai chiều, mở khóa Nhắn tin 1-1 và gửi thông báo `challenge_mutual_connected` | Xác nhận thủ công bởi người dùng + `presenceInviteLogic.test.ts` + `friendshipLogic.test.ts` | **PASS (Demo / Mô phỏng)** |
| CHAL-06 | **Đợt 10.1 — Không đồng thuận (`connect` + `pass`, `pass` + `connect`, `pass` + `pass`)** | Hiển thị rõ *"Hai bạn chưa có sự đồng thuận để tiếp tục kết nối"*, không kết bạn, không tiết lộ ai từ chối, gửi thông báo trung tính `challenge_decision_closed` | Xác nhận thủ công bởi người dùng + Playwright (sau fix) + `presenceInviteLogic.test.ts` | **PASS (Demo / Mô phỏng)** |
| CHAL-07 | **Đợt 10.1 — Hết thời gian chờ 03:00 (`timed_out`)** | Hết `decisionExpiresAt` (hoặc bấm mô phỏng nhanh hết hạn trong Demo) → chốt `timed_out`, hiển thị phiên kết nối đã khép lại, chặn lựa chọn trễ, không kết bạn, gửi thông báo `challenge_decision_closed` | Xác nhận thủ công bởi người dùng + `presenceInviteLogic.test.ts` | **PASS (Demo / Mô phỏng)** |
| CHAL-08 | **Đợt 10.1 — Rời màn hình kết quả không mất quyết định & Chống trùng lặp thông báo** | Rời `ChallengeResultScreen` vẫn giữ quyết định đã gửi và hiện banner quay lại (`pending-decision-return-banner`); mỗi kết quả chỉ tạo đúng 1 thông báo/người theo `dedupeKey`, điều hướng `challenge_result` an toàn | Xác nhận thủ công bởi người dùng + Playwright (1 badge thông báo sau reload & đổi vai Demo A ↔ B) + `notificationLogic.test.ts` | **PASS (Demo / Mô phỏng)** |
| CHAL-09 | Đồng bộ & khôi phục phòng 3 phút + quyết định 3 phút giữa 2 tài khoản thật trên 2 máy khác nhau | Server realtime quản lý timer và đẩy kết quả qua WebSocket | Chưa có WebSocket/DB phòng thật; Demo A ↔ B có persist cục bộ qua `localStorage` | **NOT TESTED** |

### E. Hệ thống Tin nhắn (Đợt 5)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| MSG-01 | Gửi tin nhắn văn bản & xem danh sách hội thoại | Tin nhắn lưu vào hội thoại, cập nhật xem trước và thứ tự | Kiểm chứng trong `messagingLogic.test.ts` & Demo A ↔ B | **PASS (Demo / Mô phỏng)** |
| MSG-02 | Ghim / Bỏ ghim cuộc trò chuyện | Hội thoại được ghim luôn nổi lên đầu danh sách | Kiểm chứng trong `messagingLogic.test.ts` | **PASS (Unit Test)** |
| MSG-03 | Xóa cuộc trò chuyện (chỉ ẩn phía người xóa) | Hội thoại ẩn lịch sử cũ phía người xóa, không ảnh hưởng phía đối phương | Kiểm chứng trong `messagingLogic.test.ts` | **PASS (Unit Test)** |
| MSG-04 | Chặn / Bỏ chặn người dùng | Chặn khóa gửi tin nhắn, khóa lời mời 3 phút, hủy thẻ mở lời và ẩn khỏi Khám phá | Kiểm chứng trong `friendshipLogic.test.ts`, `messagingLogic.test.ts` & `presenceInviteLogic.test.ts` | **PASS (Unit Test)** |
| MSG-05 | Nhắn tin realtime giữa 2 tài khoản thật trên 2 trình duyệt | Tin nhắn truyền tức thời qua WebSocket/Server | Phụ thuộc Backend Phase (Claude Code) | **NOT TESTED** |

### F. Hồ sơ cá nhân & Thư viện ảnh (Đợt 6)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| PROF-01 | Xem & chỉnh sửa hồ sơ cá nhân, cảnh báo khi có thay đổi chưa lưu | Cập nhật thông tin mượt mà, cảnh báo thoát khi chưa lưu | Kiểm chứng trong `profileGalleryLogic.test.ts` & UI `/profile` | **PASS** |
| PROF-02 | Quản lý thư viện ảnh (tối đa 8 ảnh, kiểm tra PNG/JPG/WebP, ≤ 5MB, sắp xếp) | Chặn định dạng sai & file > 5MB, giới hạn 8 ảnh, cho đổi vị trí | Kiểm chứng 12 ca trong `profileGalleryLogic.test.ts` (lưu ý: chưa chạy lại thao tác chọn 8 file qua file-picker trình duyệt trong đợt kiểm thử cuối) | **PASS (Unit Test)** |
| PROF-03 | Fallback khi ảnh lỗi / mất đường dẫn (`SafeImage`) | Không hiện icon ảnh vỡ trình duyệt, hiển thị khung fallback `safe-image-fallback` | Kiểm chứng thực tế trên Playwright (Đợt 10) | **PASS** |

### G. Bảng tin, Thông báo & Cài đặt (Đợt 8–9)

| Mã | Hạng mục kiểm thử | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| FEED-01 | Tạo/Sửa/Xóa bài viết (đúng chủ sở hữu), lọc danh mục, Quan tâm, Bình luận | Hoạt động chính xác; tách riêng dữ liệu Demo và tài khoản thật | Kiểm chứng trong `feedLogic.test.ts` & Playwright (Đợt 10) | **PASS** |
| NOTIF-01 | Trung tâm Thông báo hợp nhất, chống trùng lặp theo `dedupeKey`, đánh dấu đã đọc, điều hướng an toàn | Cập nhật số lượng chưa đọc chính xác, xử lý bài xóa / lời mời hết hạn / phiên kết thúc / chặn | Kiểm chứng trong `notificationLogic.test.ts` & Playwright | **PASS** |
| SET-01 | Cài đặt quyền riêng tư, đổi mật khẩu, quản lý danh sách chặn | Lưu cài đặt gọi API thật (`PATCH /api/account/privacy`), hiển thị phản hồi rõ | Kiểm chứng trên Playwright (Đợt 10) & `server/auth.test.ts` | **PASS** |

---

## 3. Kiểm thử Hai Lỗi Khắc Phục Sau Đợt 10.1

| Mã | Lỗi đã phát hiện & khắc phục | Cách xác minh thực tế | Kết quả | Trạng thái |
|---|---|---|---|---|
| FIX-01 | **Thiếu tệp `src/data/mockData.ts`** làm gãy 18 file import danh mục HUST, ảnh mẫu, câu hỏi 3 phút và dữ liệu Demo | Khôi phục đầy đủ 14 exports khớp `server/createApp.ts` & `src/types/union.ts`; chạy toàn bộ `src/utils/*.test.ts` (69/69), `tsc --noEmit`, `vite build`, và kiểm tra trên Playwright toàn bộ ảnh Welcome / 4 ảnh mẫu Onboarding / ảnh đại diện Khám phá đều tải thành công (`allImgsOk: true`) | 0 lỗi thiếu module, 100% ảnh mẫu tải hợp lệ | **PASS** |
| FIX-02 | **Lỗi runtime `Maximum update depth exceeded`** khi phiên thử thách 3 phút đã có `decisionFinalOutcome` trong chế độ Demo A ↔ B | Ổn định `EMPTY_OWNER_MEDIA`, thêm reference-equality bailout trong 5 Demo state updater và ổn định dependency + `useRef` cho idempotent guard trong `src/App.tsx`; kiểm tra trên Playwright bằng cách nạp snapshot Demo với phòng `ended` + `decisionFinalOutcome = 'closed_politely'`, reload `/home`, chuyển vai `Demo B` ↔ `Demo A`, kiểm tra console & pageerror | 0 `console.error`, 0 `pageerror`, badge thông báo = `1` không trùng lặp | **PASS** |

---

## 4. Kiểm thử Xử lý Lỗi & Edge Cases (Đợt 10)

| Mã | Kịch bản Edge Case | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|
| EDGE-01 | Lỗi mạng khi tải phiên khởi động (`GET /api/auth/me` abort) + bấm Thử lại | Hiện màn hình `auth-load-error-screen`, bấm `retry-auth-session-btn` khôi phục sạch | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| EDGE-02 | API trả lỗi `500 Internal Server Error` (`PATCH /api/account/privacy`) | Hiển thị thông báo lỗi inline rõ ràng, không trắng trang / không crash | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| EDGE-03 | API trả lỗi `401 Unauthorized` (hết phiên đăng nhập) | Bắn `SESSION_EXPIRED_EVENT`, xóa trạng thái client, redirect `/login` với thông báo hết phiên | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| EDGE-04 | Mất kết nối mạng (Offline) và có mạng lại (Online) | Hiện banner *"Mất kết nối mạng"* khi offline và tự ẩn khi online lại | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| EDGE-05 | Ảnh avatar / ảnh bìa lỗi tải (`route.abort` ảnh `.jpg`) | `SafeImage` hiển thị fallback gọn gàng, không lộ broken-image icon | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |
| EDGE-06 | Không gian chung (`/spaces`) đang ẩn bằng feature flag | Không xuất hiện trên menu điều hướng; truy cập trực tiếp redirect `/messages` | Kiểm chứng trên Playwright (Đợt 10) | **PASS** |

---

## 5. Kiểm thử Responsive trên 5 Kích thước Màn hình (Đợt 10)

Kiểm tra qua Playwright (Đợt 10) trên **6 tuyến trang chính** (`/home`, `/challenge`, `/feed`, `/messages`, `/profile`, `/settings`) tại **5 viewport** (**30/30 tổ hợp**). Lưu ý: sau bản sửa lỗi `FIX-01` & `FIX-02` (không thay đổi CSS/layout), đã kiểm tra lại desktop `1440 × 900` trên Welcome, Register, Onboarding và Home/Demo.

| Viewport | Thiết bị đại diện | Số trang kiểm tra | Tràn ngang (`scrollWidth > innerWidth`) | Trạng thái |
|---|---|---|---|---|
| `1920 × 1080` | Desktop Full HD | 6/6 (Đợt 10) | `0/6` (Không tràn ngang) | **PASS** |
| `1440 × 900` | Laptop lớn / Desktop tiêu chuẩn | 6/6 (Đợt 10) + kiểm tra lại sau FIX-01/02 | `0/6` (Không tràn ngang) | **PASS** |
| `1366 × 768` | Laptop phổ thông | 6/6 (Đợt 10) | `0/6` (Không tràn ngang) | **PASS** |
| `768 × 1024` | Tablet | 6/6 (Đợt 10) | `0/6` (Không tràn ngang, header 1 dòng gọn) | **PASS** |
| `390 × 844` | Mobile | 6/6 (Đợt 10) | `0/6` (Không tràn ngang, bottom nav gọn) | **PASS** |

---

## 6. Kết quả Kiểm tra Kỹ thuật Mới Nhất (Sau Đợt 10.1 & FIX-01 / FIX-02)

| Hạng mục | Lệnh thực thi | Kết quả |
|---|---|---|
| Unit Test Frontend (10 file `src/utils/*.test.ts`) | `npx --yes tsx --test src/utils/*.test.ts` | **69/69 PASS** (6 suites, 0 lỗi) |
| Backend Auth Test | `npx --yes tsx --test server/auth.test.ts` | **1/1 PASS** (0 lỗi) |
| Kiểm tra TypeScript | `npm run lint` (`tsc --noEmit`) | **PASS** (0 lỗi) |
| Production Build | `npm run build` (`vite build`) | **PASS** |
| Kiểm thử trình duyệt sau FIX-01 & FIX-02 | Playwright Chromium (`1440 × 900`: Welcome, Register, Onboarding, Home Demo A ↔ B với phòng `closed_politely`, chuyển vai A ↔ B) | **PASS** (`0` console error, `0` pageerror, `allImgsOk: true`) |
| Kiểm thử thủ công Đợt 10.1 | Người dùng kiểm thử trực tiếp luồng quyết định 3 phút (chờ, đồng thuận, không đồng thuận, hết hạn) | **PASS** (đã xác nhận đạt yêu cầu) |

---

## 7. Danh mục hạng mục chưa thể kiểm chứng ở giai đoạn Frontend Freeze

Các hạng mục sau phụ thuộc vào hạ tầng Backend production và cần được **Claude Code** kiểm thử sau khi tích hợp Backend:
1. Gửi và xác nhận email thật (xác thực email HUST, đặt lại mật khẩu) qua Resend / SMTP.
2. Đồng bộ realtime hai chiều (Online/Offline presence, lời mời 3 phút, phòng chat 3 phút, cửa sổ chờ quyết định 3 phút, tin nhắn trực tiếp và thông báo tức thời) giữa 2 tài khoản thật trên 2 thiết bị/trình duyệt khác nhau.
3. Khôi phục phòng thử thách 3 phút và trạng thái chờ quyết định 3 phút sau khi F5 / mất kết nối từ server thật.
4. Lưu trữ ảnh hồ sơ và thư viện tối đa 8 ảnh lên Object Storage (S3/R2/Supabase Storage) thay vì IndexedDB cục bộ trên trình duyệt.
5. Phân trang dữ liệu lớn trên Khám phá, Bảng tin, Tin nhắn và Thông báo khi có hàng trăm bản ghi thật từ PostgreSQL.
