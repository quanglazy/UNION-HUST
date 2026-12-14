# UNION HUST – Luồng người dùng & Quy tắc nghiệp vụ (User Flows)

## 1. Danh sách Route và Màn hình

| Route | Trạng thái truy cập | Màn hình | Ghi chú |
|---|---|---|---|
| `/` | Công khai (Chưa đăng nhập) | `WelcomeScreen` | Nếu đã đăng nhập & xong Onboarding → chuyển `/home`. |
| `/login` | Công khai | `AuthScreen (login)` | Hỗ trợ báo lỗi hết phiên `401` hoặc chuyển hướng từ route bảo vệ. |
| `/register` | Công khai | `AuthScreen (register)` | Chỉ nhận email `@sis.hust.edu.vn` / `@hust.edu.vn`, mật khẩu mạnh. |
| `/forgot-password` | Công khai | `ForgotPasswordScreen (forgot)` | Gửi yêu cầu đặt lại mật khẩu (báo trung thực nếu chưa cấu hình SMTP/Resend). |
| `/reset-password` | Công khai | `ForgotPasswordScreen (reset)` | Xác nhận token đặt lại mật khẩu qua `?token=...`. |
| `/verify-email` | Công khai / Đã đăng nhập | `ForgotPasswordScreen (verify-email)` | Xác minh email qua `?token=...`. |
| `/onboarding` | Đã đăng nhập (Chưa xong hồ sơ) | `ProfileOnboardingScreen` | Bắt buộc hoàn tất trước khi vào app; lưu nháp theo `userId`. |
| `/home` | Đã đăng nhập + Xong hồ sơ | `DiscoverFriendsScreen` | Trang chính Khám phá sinh viên HUST. |
| `/feed` | Đã đăng nhập + Xong hồ sơ | `CommunityFeedScreen` | Bảng tin rủ học nhóm, thể thao, sở thích HUST. |
| `/friend-requests` | Đã đăng nhập + Xong hồ sơ | `FriendRequestsScreen` | Tab Lời mời đã nhận, Đã gửi và Danh sách bạn bè. |
| `/challenge` & `/challenge/:partnerId` | Đã đăng nhập + Xong hồ sơ | `ChallengeSetupScreen` / `ChallengeActiveScreen` / `ChallengeResultScreen` | Ghép đôi ngẫu nhiên hoặc mời trực tiếp 3 phút và màn hình kết quả sau thử thách. |
| `/messages` | Đã đăng nhập + Xong hồ sơ | `MessagesScreen` | Nhắn tin riêng với bạn bè đã kết nối. |
| `/spaces` & `/spaces/:id` | **Tạm ẩn** | Tự chuyển hướng về `/messages` | Kiểm soát bởi `FEATURE_FLAGS.SHARED_SPACES_ENABLED = false`. |
| `/profile` | Đã đăng nhập + Xong hồ sơ | `MyProfileScreen` | Quản lý hồ sơ cá nhân, môn học, sở thích, thư viện tối đa 8 ảnh. |
| `/settings` | Đã đăng nhập + Xong hồ sơ | `SettingsScreen` | Bảo mật tài khoản, quyền riêng tư, danh sách chặn, đăng xuất. |
| Route không tồn tại (VD `/abc`) | Tự điều hướng an toàn | Guest → `/login`; Đã đăng nhập → `/home` (kèm toast) | Xử lý trong `resolveRouteGuard`. |

## 2. Luồng Tài khoản & Xác thực
1. Người dùng mới vào `/` → đọc nhanh mục tiêu & 3 bước bắt đầu → chọn **Tạo tài khoản**.
2. Nhập email HUST hợp lệ + mật khẩu (tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, chữ số) + xác nhận mật khẩu → `POST /api/auth/register`.
3. Hệ thống tạo session `HttpOnly` cookie và điều hướng bắt buộc sang `/onboarding`.
4. Người dùng điền đủ họ tên, ảnh đại diện, khóa học (`K65`–`K71`), Trường/Khoa, ít nhất 1 môn học (tối đa 10), tối thiểu 3 sở thích (không giới hạn tối đa), mục đích kết nối, giới thiệu ngắn → `POST /api/profile/complete`.
5. Hoàn tất Onboarding → vào `/home`, hiển thị thẻ gợi ý bắt đầu nhanh (có thể đóng, không ép buộc).
6. Tải lại trang (`F5`): gọi `GET /api/auth/me` khôi phục phiên; nếu lỗi mạng hiển thị màn hình lỗi kết nối (`auth-load-error-screen`) kèm nút **Thử kết nối lại**; nếu API bảo vệ trả `401`, phát sự kiện `SESSION_EXPIRED_EVENT` đưa về `/login` kèm thông báo hết phiên.

## 3. Luồng Khám phá & Kết bạn
1. Trên `/home`, người dùng duyệt từng hồ sơ (**Trước** / **Tiếp**), lọc theo Khoa/Viện HUST và sở thích, xem rõ **sở thích chung** và **môn học chung**.
2. Có thể **Xem chi tiết hồ sơ**, **Ẩn gợi ý** (và **Khôi phục gợi ý đã ẩn**), **Gửi lời mời kết bạn**, **Mời trò chuyện 3 phút** (nếu Online/Sẵn sàng) hoặc **Gửi thẻ câu hỏi mở lời** (nếu Offline/Bận).
3. Người nhận xem lời mời tại `/friend-requests` (hoặc Trung tâm thông báo) → **Chấp nhận** (hai bên thành bạn bè, mở khóa Nhắn tin riêng) hoặc **Từ chối** (trở về chưa kết bạn, gửi thông báo trung tính). Người gửi có thể **Hủy lời mời** khi còn trạng thái chờ.
4. Ngăn trùng lặp lời mời, ngăn tự kết bạn, ngăn tương tác nếu hai bên đã chặn nhau.

## 4. Luồng Ghép đôi ngẫu nhiên & Thử thách trò chuyện 3 phút (Đợt 7 & Đợt 10.1)
1. Người dùng mở **Trò chuyện 3 phút** từ thanh điều hướng hoặc nút trên Khám phá.
2. Chọn 1–3 **chủ đề nhanh** cho phiên trò chuyện (giới hạn tối đa 3 chủ đề nhanh; không làm ảnh hưởng danh sách sở thích trên hồ sơ cá nhân).
3. Thuật toán `selectRandomChallengeMatch`:
   - Loại trừ bản thân, người bị chặn 2 chiều, người đã ẩn, người tắt `allowChallengeInvites`, người đang ở trong phòng 3 phút (`in_challenge`).
   - Ưu tiên người đang Online/Sẵn sàng; trong đó ưu tiên cao nhất người trùng chủ đề nhanh, môn học chung, sở thích chung hoặc cùng Khoa/Viện.
   - Nếu không có điểm chung → tự động chọn ngẫu nhiên một sinh viên hợp lệ khác và giải thích rõ lý do ghép đôi.
4. **Không yêu cầu kết bạn trước**: gửi lời mời trực tiếp từ Khám phá, Hồ sơ chi tiết hoặc Thiết lập 3 phút.
5. Người nhận phản hồi trong thời hạn `03:00` (`INVITE_DURATION_MS = 180_000`):
   - **Đồng ý** → cả hai vào **thẳng phòng trò chuyện 03:00** (không qua phòng chờ 60 giây).
   - **Từ chối** → thông báo trung tính + áp dụng cooldown 5 phút (`INVITE_COOLDOWN_MS = 300_000`) giữa cặp người dùng.
   - **Hết hạn 03:00 / Người nhận chuyển Offline** → lời mời tự hủy rõ ràng.
   - **Người gửi hủy** → đóng cả hai phía, không bị phạt cooldown.
6. Trong phòng `03:00` (`CHALLENGE_DURATION_MS = 180_000`): gửi tin nhắn hai chiều, đổi câu hỏi không lặp và không đặt lại đồng hồ (hỗ trợ cá nhân hóa `prompt-9` theo môn học chung HUST), gợi ý nếu im lặng >30 giây, hỗ trợ kết thúc sớm, chặn hoặc báo cáo an toàn.
7. **Quyết định kết nối riêng tư sau Thử thách 3 phút (Đợt 10.1)**:
   - Ngay khi phiên trò chuyện kết thúc (hết 03:00 hoặc kết thúc sớm; bỏ qua nếu hai người vốn đã là bạn bè hoặc kết thúc do chặn), hệ thống mở **cửa sổ chờ quyết định 03:00** (`DECISION_WAIT_DURATION_MS = 180_000`, tính từ `endedAt ?? endsAt`).
   - Mỗi người chọn riêng tư một trong hai nút: **Muốn tiếp tục kết nối** (`connect`) hoặc **Cảm ơn & hẹn dịp khác** (`pass`).
   - **Trạng thái chờ & bảo mật tuyệt đối (`waiting_privately`)**:
     - Khi 1 người đã gửi lựa chọn (kể cả chọn `connect` hay `pass`) còn đối phương chưa chọn: người đã chọn thấy trạng thái **"Đang chờ quyết định kết nối"** kèm đồng hồ đếm ngược `Còn MM:SS`; người chưa chọn vẫn chỉ thấy giao diện chọn bình thường (`undecided`), **tuyệt đối không tiết lộ** đối phương đã chọn gì hay đã chọn hay chưa.
   - **Rời màn hình kết quả không mất quyết định**:
     - Lựa chọn đã gửi được lưu ngay vào `activeRoom.connectionDecisions` (và persist qua `localStorage` trong Demo A ↔ B).
     - Khi rời màn hình kết quả (`screen08`) trong lúc cửa sổ 03:00 đang chờ, ứng dụng hiển thị banner `pending-decision-return-banner` kèm thời gian còn lại và nút quay lại (*"Xem trạng thái kết quả"* / *"Chọn quyết định"*).
   - **Kết quả cuối cùng**:
     - **Đồng thuận hai chiều (`mutual_connected`)**: Khi cả hai cùng chọn `connect` → hiển thị *"Kết nối thành công! Cả hai cùng muốn tiếp tục kết nối"*, tự động thiết lập quan hệ bạn bè (`establishMutualConnectionFromChallenge`), mở khóa Nhắn tin 1-1 và gửi thông báo `challenge_mutual_connected` cho cả hai.
     - **Không có sự đồng thuận (`closed_politely`)**: Khi cả hai đã chọn nhưng không cùng đồng ý (`connect` + `pass`, `pass` + `connect`, hoặc `pass` + `pass`) → hiển thị rõ màn hình *"Hai bạn chưa có sự đồng thuận để tiếp tục kết nối"*, không tự động kết bạn, không tiết lộ ai chọn gì, và gửi thông báo trung tính `challenge_decision_closed` cho cả hai.
     - **Hết thời gian chờ 03:00 (`timed_out`)**: Nếu quá `decisionExpiresAt` mà chưa có đủ lựa chọn từ hai phía → tự động chốt `timed_out` (trong Demo A ↔ B có thêm nút mô phỏng nhanh hết hạn `fastForwardDecisionTimeout`), hiển thị *"Đã hết thời gian chờ · Phiên kết nối đã khép lại"*, chặn mọi gửi lựa chọn trễ (`submitRoomConnectionDecision` trả `ok: false`), không kết bạn, và gửi thông báo trung tính `challenge_decision_closed` cho cả hai.
   - **Chống trùng lặp thông báo**: Mỗi kết quả cuối cùng chỉ phát **duy nhất 1 thông báo/người** theo khóa `dedupeKey = "challenge-decision-final:<roomId>:<recipientId>"`, an toàn khi tải lại trang (`F5`) hoặc chuyển vai Demo A ↔ B.

## 5. Luồng Thẻ câu hỏi mở lời (Offline Icebreaker)
- Khi đối phương đang **Offline** hoặc **Bận**, người dùng không bị chặn đường kết nối mà có thể gửi một **Thẻ câu hỏi mở lời** (kèm câu trả lời ngắn của bản thân, gợi ý dựa trên môn học/sở thích chung).
- Khi đối phương quay lại (hoặc chuyển sang Demo B), thẻ xuất hiện ở hộp thư Thẻ mở lời trên Khám phá để **Phản hồi** hoặc **Bỏ qua**. Nếu hai bên chặn nhau, mọi thẻ mở lời giữa hai người bị vô hiệu hóa.

## 6. Luồng Tin nhắn riêng
- Chỉ mở khóa khi hai người là bạn bè (qua chấp nhận lời mời kết bạn hoặc đồng thuận sau Thử thách 3 phút).
- Hỗ trợ gửi/nhận tin nhắn, gợi ý câu mở lời ban đầu, **Ghim / Bỏ ghim** hội thoại (hội thoại ghim luôn lên đầu), **Xóa hội thoại một phía** (chỉ ẩn lịch sử cũ phía người xóa; tin nhắn mới sau thời điểm xóa vẫn hiển thị bình thường).
- Khi **Chặn**: khóa gửi tin nhắn/lời mời mới, ngắt mọi lời mời/phòng 3 phút đang diễn ra, giữ lịch sử ở chế độ chỉ đọc hoặc ẩn theo quy tắc chặn; **Bỏ chặn** đưa quan hệ về chưa kết bạn để tránh tự động mở lại chat trái ý muốn.

## 7. Luồng Bảng tin sinh viên HUST
- Tạo bài viết mới (kiểm tra độ dài 8–500 ký tự, mẫu gợi ý nhanh, xem trước bài viết, chống gửi trùng trong 60 giây).
- Chỉ **chủ sở hữu bài viết** mới được Sửa hoặc Xóa bài viết; chỉ **chủ bình luận** mới được Xóa bình luận của mình.
- Tương tác **Quan tâm / Bỏ quan tâm**, bình luận (1–280 ký tự), tìm kiếm từ khóa và lọc theo chủ đề, bấm vào tác giả để xem hồ sơ.

## 8. Luồng Thông báo & Quyền riêng tư / An toàn
- **Trung tâm Thông báo hợp nhất** gom thông báo từ Kết bạn (`friend_request_received`, `friend_request_accepted`), Trò chuyện 3 phút (`challenge_invite_received`, `challenge_invite_result`, `challenge_mutual_connected`, `challenge_decision_closed`), Thẻ mở lời Offline (`icebreaker_received`, `icebreaker_replied`), Tin nhắn (`direct_message_received`) và Bảng tin (`feed_comment`, `feed_interest`):
  - Có badge chưa đọc, chống trùng lặp theo `(recipientId, dedupeKey)`, đánh dấu đã đọc từng mục hoặc tất cả.
  - Bấm vào thông báo điều hướng đúng đích (`friend_requests`, `challenge_invite`, `discover_icebreakers`, `messages`, `feed_post`, `challenge_result`) và xử lý fallback mềm nếu bài viết đã xóa, lời mời/phiên đã khép lại hoặc người gửi bị chặn.
- **Quyền riêng tư (Cài đặt)**:
  - `showInDiscover`: ẩn/hiện hồ sơ trên trang Khám phá.
  - `showEmailOnProfile`: ẩn/hiện email HUST trên hồ sơ công khai.
  - `allowChallengeInvites`: cho phép hoặc tắt nhận lời mời trò chuyện 3 phút (được kiểm tra ở cả nút mời trực tiếp lẫn ghép ngẫu nhiên).
  - `showGalleryOnPublicProfile`: ẩn/hiện thư viện ảnh phụ trên hồ sơ công khai.
- **An toàn**: Chặn 2 chiều ẩn mọi gợi ý, khóa nhắn tin/mời 3 phút/thẻ mở lời/bình luận và lọc khỏi thông báo; Báo cáo an toàn hỗ trợ kèm tùy chọn chặn ngay.
