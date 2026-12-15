# UNION HUST – Tài liệu bàn giao tích hợp Backend (Backend Handoff)

Tài liệu này dành cho giai đoạn triển khai Backend production (bằng Claude Code trên VS Code) mà **không làm phá vỡ UI/UX và quy tắc nghiệp vụ đã chốt ở Frontend (Đợt 1–10.1)**.

## 1. Danh sách API đang hoạt động thật (`server/createApp.ts` lắp ráp, route trong `server/routes/`)
Mọi route thay đổi dữ liệu (POST/PATCH) đều yêu cầu header `X-Requested-With: XMLHttpRequest` (CSRF guard). **Không phải** route nào cũng cần cookie phiên: `register`, `login`, `logout`, `forgot-password`, `reset-password`, `verify-email` là route công khai; các route còn lại (đổi mật khẩu, gửi lại email xác minh, tài khoản, quyền riêng tư, hồ sơ, lời mời 3 phút) cần cookie phiên `HttpOnly` và trả `401` khi thiếu. Phân loại đầy đủ và hợp đồng chi tiết: `docs/API_CONTRACT.md`; quy ước: `docs/API_CONVENTIONS.md`.

Bảo mật Backend (B1-T6): cookie `union_session` là `HttpOnly; Secure; SameSite=Lax`; rate limit theo IP tin cậy (local: địa chỉ socket; Vercel: header do Vercel ghi đè – không tin `X-Forwarded-For` do client gửi); `429` có `Retry-After`; đổi/đặt lại mật khẩu và xác minh email chạy trong transaction; security header bằng `helmet` (CSP bắt buộc cho `/api`, report-only cho trang giao diện). API mới ở B2–B9 phải theo các quy ước này (`docs/API_CONVENTIONS.md` mục 3, 4, 8, 12).

B1-FINAL (tag `b1-complete`): thao tác ghi kèm `X-Union-Account-Id` khác tài khoản của phiên ⇒ `409 ACCOUNT_MISMATCH` (nhiều tab, `server/middleware/accountMatch.ts`); Demo A ↔ B chỉ bật ở môi trường phát triển (`FEATURE_FLAGS.DEMO_MODE_ENABLED` = Vite `DEV`), bản build production ẩn và vô hiệu hóa Demo (giữ mã và dữ liệu). Tiến độ và hạn chế: `docs/DEVELOPMENT_PROGRESS.md`.

Định danh người dùng (B1-T8): tài khoản thật dùng **`authUser.id`** (id do Backend cấp, lấy từ phiên qua `GET /api/auth/me` / phản hồi đăng nhập) làm định danh chính ở Frontend (`activeViewerId`, hồ sơ, presence, chủ bài viết/bình luận, người gửi/nhận) – không dùng email, tên hiển thị hay id giả `'me'`. Demo giữ `'demo-a'`/`'demo-b'`, hồ sơ mẫu giữ id cố định. Quy ước & helper: `src/utils/identity.ts`. Mọi lần đổi tài khoản (đăng nhập, đăng xuất, hết phiên, F5) đi qua `switchAccountContext` trong `src/App.tsx`: đặt lại toàn bộ state mô phỏng theo tài khoản (RAM) cùng lượt với `setAuthUser`, giải phóng ảnh của tài khoản trước khỏi bộ nhớ, thoát chế độ Demo khi đăng nhập/đăng xuất/đổi tài khoản (dữ liệu Demo giữ nguyên; F5 cùng phiên vẫn giữ Demo). Phản hồi API/IndexedDB đến muộn của tài khoản khác bị bỏ qua (`applyServerUserUpdate`). Không xóa localStorage/IndexedDB khi đăng xuất (ngoại lệ có từ trước: bản nháp onboarding của chính tài khoản). Backend không tin `userId` do client gửi: mọi thao tác ghi dùng `auth.user.id` của phiên; `/:userId` khác của mình ⇒ `403` (alias `me` thuộc hợp đồng API).

Xác minh email (B1-T7): token xác minh / đặt lại mật khẩu lưu dạng SHA-256, dùng một lần, hạn giữ nguyên (24 giờ / 30 phút); gửi email qua `EmailService` (`server/email.ts`: Resend thật, hoặc hộp thư giả lập `EMAIL_TRANSPORT=dev-outbox` chỉ trên máy phát triển – xem `/api/dev/mail`); liên kết email chỉ từ `APP_URL` (bắt buộc ở production); quên mật khẩu phản hồi không sớm hơn 1 giây và tối đa 3 email / tài khoản / 15 phút. Middleware `requireVerifiedEmail` đã có nhưng **chưa gắn** vào chức năng nào (quyết định B1: không khóa tính năng khi chưa xác minh). Hướng dẫn kiểm thử email trên localhost: `docs/API_CONVENTIONS.md` mục 9. B1-T7.1: trang `/verify-email` gửi mỗi token một lần (F1) và không bao giờ tạo/đổi trạng thái đăng nhập từ phản hồi xác minh – chỉ làm mới từ `GET /api/auth/me` (F2); `APP_URL` `http://` chỉ được phép ở development/test và bản build production chạy trên chính máy (loopback), Vercel production bắt buộc `https://`.

| Method & Endpoint | Chức năng | Trạng thái |
|---|---|---|
| `GET /api/auth/capabilities` | Trả về trạng thái cấu hình email & DB provider (`postgresql`) | Hoạt động thật |
| `GET /api/auth/me` | Kiểm tra phiên đăng nhập hiện tại và trả về `AuthUser` | Hoạt động thật |
| `POST /api/auth/register` | Đăng ký bằng email HUST + băm mật khẩu `scrypt` + rate limit | Hoạt động thật |
| `POST /api/auth/login` | Đăng nhập, cấp session cookie `HttpOnly` + rate limit | Hoạt động thật |
| `POST /api/auth/logout` | Hủy phiên đăng nhập phía server & xóa cookie | Hoạt động thật |
| `POST /api/auth/change-password` | Đổi mật khẩu (kiểm tra mật khẩu hiện tại, thu hồi phiên khác) | Hoạt động thật |
| `POST /api/auth/forgot-password` | Tạo token reset mật khẩu & gửi email nếu có `RESEND_API_KEY` | Hoạt động thật |
| `POST /api/auth/reset-password` | Xác thực token & đặt lại mật khẩu mới | Hoạt động thật |
| `POST /api/auth/verify-email` | Xác minh email từ token | Hoạt động thật |
| `POST /api/auth/verify-email/resend` | Gửi lại email xác minh (có rate limit) | Hoạt động thật |
| `GET /api/account/:userId` | Lấy thông tin tài khoản (kiểm tra đúng chủ sở hữu) | Hoạt động thật |
| `PATCH /api/account/privacy` & `PATCH /api/account/:userId/privacy` | Lưu 3 công tắc quyền riêng tư (`showInDiscover`, `showEmailOnProfile`, `allowChallengeInvites`) | Hoạt động thật |
| `POST /api/profile/complete` | Hoàn tất Onboarding hồ sơ lần đầu | Hoạt động thật |
| `PATCH /api/profile` & `PATCH /api/profile/:userId` | Cập nhật hồ sơ cá nhân (tên, khóa, khoa, môn học, sở thích, mục đích, bio, avatar) | Hoạt động thật |
| `POST /api/challenge/invite` | Stub tối thiểu tạo trạng thái pending ban đầu | Cần thay bằng hệ thống Invite realtime đầy đủ |
| `GET /api/health` | Kiểm tra Backend và kết nối database (200 / 503), dùng cho giám sát | Hoạt động thật (B1-T5) |

## 2. Phân loại lưu trữ dữ liệu hiện tại ở Frontend

| Lớp lưu trữ | Dữ liệu đang lưu | Hành động khi lên Production |
|---|---|---|
| **Backend thật (`PostgreSQL`)** | `users`, `sessions`, `auth_tokens` (token xác minh email và token đặt lại mật khẩu, phân biệt bằng cột `purpose`), `auth_rate_limits` | Giữ nguyên & mở rộng sang PostgreSQL production |
| **`localStorage`** | `union_hust_demo_friendship_v1` (toàn bộ snapshot Demo A ↔ B gồm cả quyết định kết nối 3 phút và thông báo Demo), `union_hust_onboarding_draft_<userId>`, `union-hust:quickstart-dismissed:<userId>`, `union_hust_real_gallery_public_v1_<userId>` (mọi key của tài khoản thật đều gắn `authUser.id`; snapshot Demo dùng chung một key cho trình duyệt) | Giữ Demo snapshot riêng cho môi trường QA/Demo; chuyển `showGalleryOnPublicProfile` lên DB `users.privacy` |
| **`IndexedDB`** (`src/utils/profileGalleryStorage.ts`) | Ảnh đại diện tải lên cục bộ & thư viện tối đa 8 ảnh phụ, phân tách theo chủ sở hữu `real:<authUser.id>` / `demo:demo-a` / `demo:demo-b` | Thay bằng Object Storage (S3/R2/Supabase Storage) + metadata lưu trong DB |
| **RAM (React state trong `src/App.tsx`)** | Tài khoản thật: `standardFriendshipState`, `standardRealtimeState`, `standardMessagingState`, `standardFeedPosts`, `standardAppNotifications`, `hiddenSuggestionIds` – thuộc về MỘT tài khoản, đặt lại khi đổi tài khoản (B1-T8), chưa lưu bền (mất khi F5/đăng xuất như trước) | Thay toàn bộ bằng API REST + WebSocket/Realtime sync |

## 3. Danh sách API cần xây dựng thêm

### A. Khám phá & Hồ sơ công khai
- `GET /api/discover?faculty=&interest=&cursor=&limit=` → Trả danh sách `StudentProfile[]` (đã lọc chính mình, người ẩn, người chặn 2 chiều, người có `showInDiscover = false`), kèm trạng thái quan hệ & presence thật.
- `GET /api/users/:userId/profile` → Xem chi tiết hồ sơ công khai (ẩn email nếu `showEmailOnProfile = false`, ẩn thư viện ảnh nếu `showGalleryOnPublicProfile = false`, trả trạng thái chặn nếu có).
- `POST /api/discover/hide/:targetUserId` & `DELETE /api/discover/hide` → Ẩn / khôi phục gợi ý.

### B. Kết bạn & Chặn / Báo cáo
- `GET /api/friends` → `{ friends: StudentProfile[], received: FriendRequestRecord[], sent: FriendRequestRecord[], blocks: FriendBlockRecord[] }`.
- `POST /api/friend-requests` (`{ receiverId }`) → Tạo lời mời kết bạn.
- `POST /api/friend-requests/:requestId/accept` → Chấp nhận (tạo `friendships`, gửi thông báo).
- `POST /api/friend-requests/:requestId/decline` → Từ chối (gửi thông báo trung tính).
- `DELETE /api/friend-requests/:requestId` → Hủy lời mời đã gửi.
- `POST /api/blocks` (`{ blockedId }`) & `DELETE /api/blocks/:blockedId` → Chặn (hủy kết bạn, hủy lời mời, đóng phòng 3 phút, hủy thẻ mở lời) / Bỏ chặn.
- `POST /api/reports` (`{ targetId, reason, details?, context, alsoBlock? }`) → Ghi nhận báo cáo an toàn.

### C. Presence, Ghép đôi 3 phút, Quyết định sau thử thách (Đợt 10.1) & Thẻ mở lời Offline
- `PATCH /api/presence` (`{ status: 'online' | 'ready_for_chat' | 'busy' | 'offline' }`).
- `POST /api/challenge/random-match` (`{ quickTopics: string[], excludePartnerId?: string }`) → Thực thi thuật toán tương đương `selectRandomChallengeMatch` phía server (giới hạn tối đa 3 `quickTopics`).
- `POST /api/challenge/invites` (`{ receiverId, quickTopics?: string[] }`) → Tạo lời mời 3 phút có `expiresAt = now + 180_000`.
- `POST /api/challenge/invites/:inviteId/respond` (`{ action: 'accept' | 'decline' }`) → Nếu `accept`: tạo ngay `challenge_rooms` (`endsAt = now + 180_000`, bỏ qua phòng chờ 60s); nếu `decline`: ghi cooldown 5 phút.
- `DELETE /api/challenge/invites/:inviteId` → Người gửi hủy lời mời.
- `POST /api/challenge/rooms/:roomId/messages` (`{ text }`) & `POST /api/challenge/rooms/:roomId/prompt` (đổi câu hỏi không lặp, không reset `endsAt`).
- `POST /api/challenge/rooms/:roomId/end` → Chốt phòng `status = 'ended'`, thiết lập cửa sổ chờ quyết định `decisionExpiresAt = endedAt + 180_000` (nếu hai người chưa phải bạn bè và không kết thúc do chặn).
- `GET /api/challenge/rooms/current` → Trả phòng đang hoạt động hoặc phòng vừa kết thúc đang trong cửa sổ chờ quyết định (giúp người dùng rời màn hình kết quả hoặc tải lại trang vẫn giữ nguyên quyết định đã gửi và hiển thị banner quay lại). **Chỉ trả về góc nhìn riêng tư (`PrivateDecisionView`) cho viewer, không bao giờ trả `partnerChoice`.**
- `POST /api/challenge/rooms/:roomId/decision` (`{ choice: 'connect' | 'pass' }`) → Tính toán kín phía server:
  - Idempotent nếu user đã gửi lựa chọn trước đó.
  - Từ chối (`409` / `ok: false`) nếu `now >= decisionExpiresAt` và chốt `decisionFinalOutcome = 'timed_out'`.
  - Nếu mới chỉ 1 bên chọn (kể cả `connect` hay `pass`) → giữ trạng thái `waiting_privately` cho người đã chọn, giữ `undecided` cho đối phương.
  - Nếu cả hai đã chọn:
    - Cả hai chọn `connect` → chốt `decisionFinalOutcome = 'mutual_connected'`, tạo `friendships`, mở khóa Nhắn tin và phát thông báo `challenge_mutual_connected` cho cả hai.
    - Không đồng thuận (`connect` + `pass`, `pass` + `connect`, `pass` + `pass`) → chốt `decisionFinalOutcome = 'closed_politely'`, không tạo `friendships`, phát thông báo trung tính `challenge_decision_closed` cho cả hai.
  - Background job / lazy reconciliation khi `now >= decisionExpiresAt` mà chưa đủ 2 lựa chọn → chốt `decisionFinalOutcome = 'timed_out'` và phát thông báo trung tính `challenge_decision_closed` cho cả hai.
- `GET /api/icebreakers`, `POST /api/icebreakers` (`{ receiverId, question, category, senderAnswer }`), `POST /api/icebreakers/:id/reply` (`{ reply }`), `POST /api/icebreakers/:id/dismiss`.

### D. Tin nhắn riêng
- `GET /api/conversations` → Danh sách hội thoại đã sắp xếp ghim trước rồi mới nhất giảm dần, tôn trọng `deletedBeforeAt` của riêng viewer.
- `GET /api/conversations/:partnerId/messages?cursor=` → Tin nhắn sau `deletedBeforeAt`.
- `POST /api/conversations/:partnerId/messages` (`{ text }`) → Kiểm tra bắt buộc hai bên là bạn bè và không bị chặn.
- `PATCH /api/conversations/:partnerId/pin` (`{ pinned: boolean }`).
- `DELETE /api/conversations/:partnerId` → Cập nhật `deletedBeforeAt = now` chỉ cho phía `viewerId`.

### E. Bảng tin HUST & Trung tâm Thông báo
- `GET /api/feed?tag=&q=&cursor=`, `POST /api/feed` (`{ content, tag }`), `PATCH /api/feed/:postId` (chỉ chủ bài viết), `DELETE /api/feed/:postId` (chỉ chủ bài viết).
- `POST /api/feed/:postId/interest` (toggle quan tâm).
- `POST /api/feed/:postId/comments` (`{ text }`), `DELETE /api/feed/:postId/comments/:commentId` (chỉ chủ bình luận).
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all` (hỗ trợ đầy đủ loại thông báo `challenge_mutual_connected`, `challenge_decision_closed` và target `challenge_result`; ràng buộc duy nhất theo `(recipient_id, dedupe_key)`).

### F. Ảnh đại diện & Thư viện ảnh
- `POST /api/media/presign` hoặc `POST /api/profile/gallery` (multipart upload PNG/JPG/WebP ≤ 5MB, tối đa 8 ảnh/tài khoản).
- `PATCH /api/profile/gallery/reorder` (`{ orderedIds: string[] }`), `POST /api/profile/gallery/:photoId/set-avatar`, `DELETE /api/profile/gallery/:photoId`.

## 4. Các bảng Cơ sở dữ liệu đề xuất (PostgreSQL)
1. `users` *(đã có)* — bổ sung `show_gallery_public BOOLEAN DEFAULT true`.
2. `sessions`, `auth_tokens` (một bảng cho cả token xác minh email và đặt lại mật khẩu, phân biệt bằng cột `purpose`: `email_verification` / `password_reset`), `auth_rate_limits` *(đã có)*.
3. `user_photos` (`id`, `user_id FK`, `storage_key`, `url`, `mime_type`, `size_bytes`, `caption`, `sort_order`, `created_at`).
4. `hidden_suggestions` (`viewer_id FK`, `hidden_user_id FK`, `created_at`, PK `(viewer_id, hidden_user_id)`).
5. `friend_requests` (`id`, `sender_id FK`, `receiver_id FK`, `status`, `created_at`, `updated_at`).
6. `friendships` (`pair_key PK`, `user_a_id FK`, `user_b_id FK`, `source`, `created_at`).
7. `user_blocks` (`blocker_id FK`, `blocked_id FK`, `created_at`, PK `(blocker_id, blocked_id)`).
8. `safety_reports` (`id`, `reporter_id FK`, `target_id FK`, `reason`, `details`, `context`, `created_at`).
9. `challenge_invites` (`id`, `sender_id FK`, `receiver_id FK`, `status`, `quick_topics JSONB`, `created_at`, `expires_at`, `responded_at`, `room_id`).
10. `challenge_cooldowns` (`sender_id`, `receiver_id`, `until_at`, `reason`, PK `(sender_id, receiver_id)`).
11. `challenge_rooms` (`id`, `invite_id FK`, `user_a_id`, `user_b_id`, `status`, `started_at`, `ends_at`, `ended_at`, `ended_reason`, `was_already_friends`, `prompt_index`, `used_prompt_indices JSONB`, `decision_a`, `decision_b`, `decision_expires_at`, `decision_finalized_at`, `decision_final_outcome`, `mutual_connected_at`).
12. `challenge_room_messages` (`id`, `room_id FK`, `sender_id FK`, `text`, `created_at`).
13. `offline_icebreakers` (`id`, `sender_id`, `receiver_id`, `question`, `category`, `sender_answer`, `receiver_reply`, `status`, `created_at`, `replied_at`).
14. `direct_messages` (`id`, `pair_key`, `sender_id`, `receiver_id`, `text`, `created_at`).
15. `conversation_preferences` (`user_id`, `partner_id`, `pinned`, `pinned_at`, `deleted_before_at`, PK `(user_id, partner_id)`).
16. `feed_posts` (`id`, `author_id FK`, `content`, `tag`, `created_at`, `updated_at`), `feed_post_interests` (`post_id`, `user_id`), `feed_comments` (`id`, `post_id FK`, `author_id FK`, `text`, `created_at`).
17. `notifications` (`id`, `recipient_id FK`, `actor_id`, `type`, `title`, `body`, `tone`, `target_kind`, `target_id`, `partner_id`, `dedupe_key`, `read`, `created_at`, `UNIQUE (recipient_id, dedupe_key)`).

## 5. Các sự kiện Realtime cần thiết (WebSocket / SSE)
- `presence:update` — cập nhật trạng thái online/ready/busy/in_challenge/offline thật dựa trên kết nối socket hoạt động + heartbeat (tuyệt đối không giả trạng thái online).
- `challenge:invite:received`, `challenge:invite:updated` (`accepted` / `declined` / `cancelled` / `expired`).
- `challenge:room:started`, `challenge:room:message`, `challenge:room:prompt_changed`, `challenge:room:ended`.
- `challenge:room:decision_finalized` (`outcome: 'mutual_connected' | 'closed_politely' | 'timed_out'`, **không gửi lựa chọn riêng tư của đối phương**).
- `dm:message:new` — đẩy tin nhắn mới ngay lập tức cho hai bên bạn bè.
- `notification:new` — cập nhật badge chuông thông báo theo thời gian thực.

## 6. Quy tắc nghiệp vụ bắt buộc thực thi phía Server
1. Không bao giờ tin cậy `userId` từ body/URL mà phải lấy từ session đã xác thực.
2. Mọi thao tác tương tác (mời kết bạn, mời 3 phút, gửi thẻ mở lời, nhắn tin, bình luận) phải kiểm tra bảng `user_blocks` 2 chiều.
3. Nhắn tin riêng chỉ cho phép khi tồn tại bản ghi trong `friendships`.
4. Quyết định sau Thử thách 3 phút phải tính toán kín phía server với cửa sổ chờ 03:00 (`decision_expires_at`):
   - **Không bao giờ trả trường `partnerChoice` (`connect` hay `pass`)** xuống client.
   - Khi mới 1 bên chọn (kể cả chọn `pass`), bên còn lại vẫn thấy `undecided` cho đến khi họ tự chọn hoặc hết hạn 03:00.
   - Chặn lựa chọn trễ sau `decision_expires_at` và tự động chốt `timed_out`.
   - Ràng buộc `UNIQUE (recipient_id, dedupe_key)` trên bảng `notifications` (khóa `challenge-decision-final:<roomId>:<recipientId>`) để tuyệt đối không sinh trùng thông báo kết quả.
5. Chủ đề nhanh 3 phút tối đa 3 thẻ; sở thích trên hồ sơ cá nhân tối thiểu 3 thẻ và không giới hạn tối đa.
6. Chỉ chủ sở hữu mới được sửa/xóa bài viết, xóa bình luận, đổi ảnh thư viện, chỉnh sửa hồ sơ.
7. Cooldown 5 phút sau khi từ chối/hết hạn lời mời 3 phút và giới hạn chống spam (rate limit) thực thi ở server.

## 7. Danh sách Mock Store & File cần thay thế / nối API
- `src/data/mockData.ts`: Đã được khôi phục đầy đủ và xác minh khớp với danh mục phía server (`server/lib/profileRules.ts`, trước B1-T5 nằm trong `server/createApp.ts`) + toàn bộ test. Giữ các hằng số danh mục HUST (`HUST_SCHOOLS`, `HUST_COHORTS`, `HUST_COURSES`, `ALL_INTEREST_TAGS`, `CONNECTION_PURPOSES`, `CHALLENGE_PROMPTS`); tách `DISCOVER_PROFILES` & `INITIAL_FEED_POSTS` chỉ dùng cho Demo A ↔ B.
- `src/utils/friendshipLogic.ts`, `src/utils/presenceInviteLogic.ts`, `src/utils/messagingLogic.ts`, `src/utils/feedLogic.ts`, `src/utils/notificationLogic.ts`, `src/utils/challengeMatchLogic.ts`: Giữ làm nguồn quy tắc nghiệp vụ/test chuẩn và chuyển nguồn dữ liệu chính trong `src/App.tsx` (khi `isDemoMode === false`) sang gọi các endpoint ở Mục 3.
- `src/utils/profileGalleryStorage.ts`: Thay IndexedDB cho tài khoản thật bằng API upload ảnh (vẫn giữ IndexedDB cho chế độ Demo A ↔ B nếu cần).
- `src/utils/identity.ts` (B1-T8): quy ước định danh (`authUser.id` / vai Demo / id giữ chỗ `me`), so sánh chủ sở hữu, phân loại chuyển tài khoản, chặn phản hồi đến muộn – dùng lại khi nối Khám phá, Kết bạn, Tin nhắn, Thông báo, Bảng tin, Thử thách với API thật (người xem luôn là `authUser.id`, Backend luôn lấy chủ sở hữu từ phiên).
- `src/utils/authApi.ts`: Mở rộng thêm module service (`src/services/*.ts`) tái sử dụng `apiRequest` (đã có sẵn CSRF header và xử lý `SESSION_EXPIRED_EVENT` trên `401`).

## 8. Phương án tích hợp Lưu trữ ảnh & Dịch vụ Email
- **Lưu trữ ảnh**: Dùng Object Storage (Cloudflare R2 / AWS S3 / Supabase Storage) với kiểm tra MIME (`image/png`, `image/jpeg`, `image/webp`) + magic bytes + giới hạn ≤ 5MB phía server; nén/resize tạo ảnh đại diện và thumbnail; trả URL CDN sạch (không lưu base64 lớn trong DB).
- **Dịch vụ Email**: `server/email.ts` (`EmailService`, B1-T7) gửi qua Resend API (`RESEND_API_KEY`, `EMAIL_FROM`, chờ tối đa 10 giây). Khi triển khai production: xác thực domain gửi trên Resend, đặt `RESEND_API_KEY`, `EMAIL_FROM` và `APP_URL` (bắt buộc, `https://`). Máy phát triển: `EMAIL_TRANSPORT="dev-outbox"` + `/api/dev/mail` (không gửi email thật). Gửi email trong request (không gửi nền); nếu cần chống triệt để đoán email qua thời gian phản hồi khi Resend chậm (R1′), dùng hàng đợi email bền vững ở giai đoạn sau.

## 9. Biến môi trường dự kiến (không chứa bí mật)
Tham chiếu `.env.example`:
- `APP_URL` — URL gốc public của website (dùng tạo link xác minh email & đặt lại mật khẩu). **Bắt buộc ở production** (`https://`) từ B1-T7.
- `DATABASE_URL` — Chuỗi kết nối PostgreSQL, **bắt buộc** (từ B1-T3 không còn SQLite; cục bộ dùng PostgreSQL Docker, xem `.env.example`).
- `RESEND_API_KEY` — API key gửi email xác minh & quên mật khẩu (tùy chọn).
- `EMAIL_FROM` — Địa chỉ người gửi đã xác minh trên Resend.
- `EMAIL_TRANSPORT` — để trống, hoặc `dev-outbox` (chỉ máy phát triển: hộp thư giả lập `/api/dev/mail`; production/Vercel luôn bỏ qua).
- `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_BASE_URL` — Dự kiến cho Object Storage lưu ảnh hồ sơ/thư viện.
- `REDIS_URL` *(tùy chọn)* — Dự kiến cho WebSocket presence & rate limit đa instance.

## 10. Những chức năng tuyệt đối KHÔNG được làm thay đổi khi tích hợp Backend
1. Không thay đổi phong cách giao diện màu tím chủ đạo, bố cục responsive và cấu trúc điều hướng hiện tại.
2. Không thêm lại phòng chờ 60 giây trước khi vào Thử thách trò chuyện 3 phút (đồng ý là vào thẳng 03:00).
3. Không đòi hỏi phải kết bạn trước khi gửi lời mời trò chuyện 3 phút.
4. Không phá vỡ luồng chờ quyết định 3 phút sau thử thách, không bỏ thông báo trung tính khi không đồng thuận/hết hạn, và không tiết lộ lựa chọn từ chối kết nối của đối phương.
5. Không giới hạn sở thích trên Hồ sơ cá nhân / Onboarding xuống 3 (chỉ giới hạn tối đa 3 cho chủ đề nhanh phiên 3 phút).
6. Không tự bật Không gian chung khi chưa có quyết định mở `FEATURE_FLAGS.SHARED_SPACES_ENABLED`.
7. Không tạo bạn bè/tin nhắn/thông báo/online giả cho tài khoản thật.
8. Giữ nguyên các lớp chống render loop trong `src/App.tsx` (tham chiếu `EMPTY_OWNER_MEDIA` ổn định, reference-equality bailout trong các state updater và idempotent guard dùng `useRef`).
