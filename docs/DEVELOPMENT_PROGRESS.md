# Tiến độ phát triển – UNION HUST

> Cập nhật lần cuối: B2 (2026-12-15). Không chứa thông tin bí mật.
> Quy tắc làm việc: [`../CLAUDE.md`](../CLAUDE.md).

## 1. Kế hoạch (rút gọn từ B1-FINAL)

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| B0 | Rà soát hiện trạng, chốt kiến trúc (PostgreSQL, Ably, Express trên Vercel) | ✅ |
| **B1** | Nền tảng Backend (T0–T8, T7.1, B1-FINAL) | ✅ **Hoàn thành** – tag `b1-complete` |
| **B2** | Hồ sơ, Khám phá, Kết bạn, Thông báo, Online/Offline giữa các tài khoản thật | ✅ **Hoàn thành** – tag `b2-complete` (chờ nghiệm thu) |
| **B3.1** | Thử thách 3 phút và Tin nhắn giữa người dùng thật | ✅ **Hoàn thành** – tag `b3.1-complete` (chờ nghiệm thu) |
| **B3.2** | Bảng tin, lưu trữ hình ảnh thật, ẩn gợi ý | ✅ **Hoàn thành** – tag `b3.2-complete` (chờ nghiệm thu) |
| **B4** | Kiểm thử tổng thể, sửa lỗi, chuẩn bị triển khai | ✅ **Hoàn thành** – tag `b4-ready-for-deploy` (chờ nghiệm thu; chưa deploy) |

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
| B2 | 131 | 217 | 348 | |
| B3.1 | 135 | 219 | 354 | 0 lỗi |
| B3.2 | 139 | 221 | 360 | 0 lỗi |
| **B4** | **141** | **221** | **362** | 0 lỗi (+2 kiểm tra header Vercel; thêm kiểm tra tombstone vào test hiện có) |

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
| L1 | ~~Khám phá, Kết bạn, Online/Offline, thông báo kết bạn~~ đã có Backend ở **B2**; ~~Thử thách 3 phút, Tin nhắn~~ ở **B3.1**; ~~Bảng tin, thông báo Bảng tin, Ẩn gợi ý~~ ở **B3.2**. Không còn dữ liệu xã hội của tài khoản thật nằm riêng ở trình duyệt | Đã xử lý |
| L2 | ~~Ảnh thư viện / ảnh đại diện lưu IndexedDB trên máy~~ đã lưu PostgreSQL (bytea) ở **B3.2**; bản IndexedDB cũ được giữ nguyên trên máy (không tự xóa) | Đã xử lý |
| L3 | Chưa cấu hình Resend thật. Quên mật khẩu: nếu nhà cung cấp email phản hồi chậm hơn 1 giây thì vẫn lộ chênh lệch thời gian (R1′) | Trước khi bật email thật (B4) |
| L4 | ~~verify-email trả thông tin tài khoản~~ đã sửa ở **B4** | Xong |
| L5 | ~~Chưa có security header trong vercel.json~~ đã thêm ở **B4**; CSP vẫn Report-Only | Cân nhắc chuyển enforce sau khi thử thật |
| L6 | Rate limit theo từng địa chỉ IPv6 (chưa gộp /64) | Ghi nhận, B4 nếu cần |
| L7 | Mã chuyển tiếp xóa cookie kiểu cũ (`SameSite=None; Partitioned`) vẫn còn | Bỏ sau khi triển khai ổn định |
| L8 | Đăng xuất xóa bản nháp onboarding của chính tài khoản (hành vi có từ trước, chưa thay đổi) | Chờ chủ dự án quyết định |
| L9 | Nhiều tab: chỉ thao tác **ghi** bị chặn. Tab cũ vẫn hiển thị dữ liệu đã tải của tài khoản trước cho tới thao tác ghi tiếp theo hoặc khi tải lại trang | Chấp nhận (đơn giản) |
| L10 | Snapshot Demo dùng chung cho mọi tài khoản trên cùng trình duyệt (chỉ còn ở development) | Chấp nhận |
| L11 | Middleware `requireVerifiedEmail` đã có nhưng chưa gắn – chưa bắt buộc xác minh email | Theo quyết định của chủ dự án |
| L12 | NOT TESTED: Safari, Firefox, thiết bị di động, Vercel, PostgreSQL cloud, Resend thật | B4 |

Các lỗi đã biết nhưng giữ nguyên theo quyết định (D1, D3, D4, D6, R5): xem `docs/API_CONTRACT.md` mục 4.

## 6. B2 – Kết nối người dùng thật (chờ nghiệm thu)

- **Backend:** migration `20261215090000000_social-foundation` (5 bảng, đã vào schema readiness); `server/social/socialStore.ts`, `server/routes/social.ts`; hợp đồng: `docs/API_CONTRACT.md` mục 8. Xác thực bằng phiên; API ghi bắt buộc `X-Union-Account-Id` khớp phiên.
- **Frontend (UI giữ nguyên):** `src/utils/socialApi.ts`, `socialLogic.ts`; `App.tsx` nối Khám phá, kết bạn, chặn, thông báo, presence cho tài khoản thật qua API, polling 15 giây + heartbeat 30 giây. Không còn hồ sơ mẫu trong luồng tài khoản thật. Demo A ↔ B (development) giữ nguyên, vẫn cục bộ.
- **Kiểm thử:** `test:unit` 131 (+5), `test:db` 217 (+2 bộ mới; cập nhật kỳ vọng số bảng / số migration trong `migrations.test.ts`, `runtime.test.ts`, thêm kiểm tra drift cho bảng xã hội); `lint`, `build` đạt. Trình duyệt (Chrome, 2 phiên độc lập, database test, dev và bản build production): 20/20 bước đạt, console không lỗi – Khám phá/lọc, gửi–chấp nhận–từ chối–hủy lời mời, thông báo + điều hướng, chặn/bỏ chặn, presence 4 trạng thái, F5, đăng xuất/đăng nhập lại.
- **Lỗi tìm thấy khi kiểm thử trình duyệt và đã sửa:** hồ sơ người đã chặn không tải lại được sau F5 ⇒ danh sách chặn rỗng, không bỏ chặn được.
- **Hạn chế B2:** (a) database dev chưa được migrate (theo quy tắc không đụng dev) – chủ dự án chạy `bun run db:migrate` trước khi dùng; (b) chưa có nút "Hủy kết bạn" trên giao diện (API đã có, UI chưa thuộc bản đã nghiệm thu); (c) polling 15 giây nên thông báo/presence có độ trễ tối đa ~15 giây (heartbeat hết hạn 90 giây); (d) ảnh đại diện tải lên là data URL tối đa ~480KB nằm trong hồ sơ ⇒ danh sách Khám phá giới hạn 30 (tối đa 50) hồ sơ mỗi lần, chờ lưu trữ ảnh thật ở B3; (e) tin nhắn, Thử thách 3 phút, Bảng tin và các thông báo của chúng vẫn là state cục bộ (B3); (f) "Ẩn gợi ý này" vẫn chỉ lưu trong bộ nhớ; (g) nhiều tab: heartbeat tự động làm tab cũ phát hiện lệch tài khoản sớm hơn (hiện thông báo 409 chuẩn).

## 7. B3.1 – Tương tác trực tiếp giữa người dùng thật (chờ nghiệm thu)

- **Backend:** migration `20261215150000000_interaction-foundation` (8 bảng: lời mời, thời gian chờ, phòng 3 phút, thẻ mở lời, báo cáo, tin nhắn, cài đặt hội thoại, thẻ mở lời của hội thoại; đã vào schema readiness); `server/interaction/interactionStore.ts`, `server/routes/interaction.ts`. Quy tắc nghiệp vụ **tái sử dụng đúng các hàm thuần đã nghiệm thu** (`presenceInviteLogic`, `messagingLogic`, `friendshipLogic`) chạy trên máy chủ với đồng hồ máy chủ; Backend quyết định hạn lời mời/phòng (hết hạn được xử lý ở mỗi lần gọi và mỗi lần đồng bộ), quyết định kết nối hai chiều (lựa chọn của bên kia bị ẩn cho tới khi cả hai cùng kết nối), chỉ bạn bè mới nhắn riêng, chặn được kiểm tra ở mọi thao tác (chặn trong phòng ⇒ phòng kết thúc). Mỗi thao tác chạy trong transaction, khóa dòng người dùng theo thứ tự id (chống đua: mời chéo ⇒ 1 lời mời, chấp nhận hai lần ⇒ 1 phòng). Hợp đồng: `docs/API_CONTRACT.md` mục 9.
- **Frontend (UI giữ nguyên):** `src/utils/interactionApi.ts`, `interactionLogic.ts`; `App.tsx` nối lời mời, phòng chat, quyết định kết nối, thẻ mở lời, báo cáo, tin nhắn (gửi/ghim/xóa một phía/đã đọc) qua API cho tài khoản thật. Polling: 2 giây khi có thử thách/lời mời, 2,5 giây khi mở chat, 10 giây lúc rảnh, 30 giây khi tab ẩn. Thêm mục **“Hủy kết bạn”** trong menu ⋯ của hội thoại bạn bè (có hộp xác nhận). Demo (dev) không đổi.
- **Thông báo:** lời mời/kết quả thử thách, thẻ mở lời, kết nối thành công/đóng quyết định, tin nhắn mới (do Backend sở hữu); huy hiệu Tin nhắn của tài khoản thật = số hội thoại có tin chưa đọc; bấm thông báo mở đúng hội thoại và đánh dấu đã đọc.
- **Kiểm thử:** `test:unit` 135 (+4), `test:db` 219 (+2: toàn bộ luồng + đồng thời; cập nhật kỳ vọng số bảng/migration), `lint`, `build` đạt. **Trình duyệt** (hai Chrome độc lập, hai tài khoản thật, chỉ database test): mời giữa người lạ, hủy, từ chối + chờ gửi lại, hết hạn do Backend, chấp nhận ⇒ vào phòng, chat phòng (~1,5–2 giây), F5 giữa phòng khôi phục phòng + tin nhắn, kết thúc sớm, quyết định bị ẩn tới khi cả hai kết nối, kết nối hai chiều ⇒ bạn bè, nhắn riêng + chưa đọc + lịch sử sau F5, Hủy kết bạn ⇒ chat chỉ đọc và API gửi bị 403, thẻ mở lời cho người Offline, chặn giữa phòng, mở chat từ thông báo. Console chỉ có 404 favicon.
- **Lỗi tìm thấy khi kiểm thử và đã sửa:** người nhận chỉ thấy tin sau ~10 giây vì chu kỳ polling chưa đổi sang nhanh ngay khi vào phòng ⇒ thêm poll tức thì khi chuyển sang chế độ nhanh.
- **Hạn chế B3.1:** (a) database dev cần `bun run db:migrate` (không đụng dev); (b) độ trễ ~2 giây (polling, chưa Ably); (c) hết hạn xử lý lười (khi có yêu cầu của một trong hai bên), không có tiến trình nền; (d) Bảng tin, ảnh thật, ẩn gợi ý vẫn thuộc B3.2; (e) tin nhắn tối đa 2000 ký tự, chat phòng 500; (f) trạng thái 'đang thử thách' của presence được suy ra từ phòng đang hoạt động.

## 8. B3.2 – Hoàn thiện dữ liệu xã hội (chờ nghiệm thu)

- **Backend:** migration `20261216090000000_feed-and-media` (6 bảng: `feed_posts`, `feed_comments`, `feed_interests`, `hidden_suggestions`, `user_photos` (bytea), `user_media_prefs`; đã vào schema readiness `schema/mediaSchema.ts`); `server/feed/feedStore.ts`, `server/media/mediaStore.ts`, `server/routes/feed.ts`, `server/routes/media.ts`, `server/routes/routeKit.ts`. Hợp đồng: `docs/API_CONTRACT.md` mục 10.
  - **Bảng tin:** đăng / sửa / xóa bài, bình luận, "Quan tâm" – quy tắc nội dung dùng lại `feedLogic`; chỉ tác giả sửa / xóa; chặn hai chiều ẩn bài, bình luận, lượt quan tâm; tài khoản thật bắt đầu với Bảng tin trống (không dữ liệu mẫu).
  - **Thông báo Bảng tin** (`feed_interest`, `feed_comment`) do Backend tạo trong cùng transaction với thao tác; xóa bình luận / bài ⇒ xóa thông báo tương ứng; badge và điều hướng đi qua cơ chế thông báo B2.
  - **Ảnh:** ảnh đại diện và thư viện ảnh (tối đa 8) lưu `bytea`, trình duyệt nén JPEG trước khi tải (đại diện ≤ 512px/~380KB, thư viện ≤ 1280px/~850KB), mỗi yêu cầu một ảnh (dưới giới hạn 4,5MB của Vercel, không dùng Base64). Server kiểm tra chữ ký tệp (JPEG/PNG/WebP, không tin Content-Type) và kích thước. API ảnh riêng `/api/photos/:id`, `/api/avatars/:userId` kiểm tra quyền xem (chủ ảnh; không bị chặn; thư viện còn cần chủ bật công khai và hồ sơ xem được), ETag + `Cache-Control: private, no-cache`, 404 chung khi không đủ quyền. JSON công khai (Khám phá, hồ sơ, Bảng tin) **không còn trả Base64**: ảnh đại diện cũ dạng data URL được trả qua `/api/avatars/:userId` (dữ liệu trong database không bị sửa).
  - **Ẩn gợi ý** lưu `hidden_suggestions` (riêng từng người), tải lại cùng `/api/feed/sync`.
- **Frontend (UI giữ nguyên; chỉ sửa một dòng chú thích trong thư viện ảnh vì không còn đúng):** `feedApi.ts`, `mediaApi.ts`, `mediaMigration.ts`; `App.tsx` nối Bảng tin (cập nhật giao diện ngay, ghi nền, lỗi ⇒ báo + đồng bộ lại; polling 8 giây ở Bảng tin / 20 giây nơi khác), ảnh và Ẩn gợi ý cho tài khoản thật. Demo A ↔ B (development) không đổi, vẫn cục bộ.
- **Bảo toàn dữ liệu cũ:** khi đăng nhập, ảnh thư viện cũ trong IndexedDB của **đúng tài khoản đang đăng nhập** (`real:<authUser.id>`) được nén và chuyển lên server; **không xóa / sửa bản ghi IndexedDB**; chạy lại không nhân đôi (khóa `X-Client-Key` = id bản ghi); ảnh lỗi được thử lại lần sau; mất kết nối ⇒ tạm hiển thị bản cục bộ. Cài đặt "công khai thư viện" cũ trong localStorage chỉ chuyển một lần và chỉ khi người dùng từng tắt (nghiêng về riêng tư). Ảnh đại diện cũ dạng data URL trong database được giữ nguyên.
- **Kiểm thử:** `test:unit` 139 (+4), `test:db` 221 (+2: `server/feed.test.ts`; cập nhật kỳ vọng số bảng / số migration), `lint`, `build` đạt. **Trình duyệt** (hai Chrome độc lập, hai tài khoản thật, chỉ database test, cả dev và bản build production cục bộ): đăng / sửa bài, F5, quan tâm, bình luận, xóa bình luận, thông báo + badge + điều hướng, chuyển ảnh cũ IndexedDB, thêm ảnh qua UI (nén 4MB ⇒ ~680KB), đổi thứ tự, xóa, đặt ảnh phụ làm ảnh đại diện, đổi ảnh đại diện, người khác xem ảnh từ trình duyệt khác, tắt công khai ⇒ 404, Ẩn gợi ý + F5 + đăng nhập lại. Console không lỗi (chỉ 404 cố ý khi kiểm tra quyền riêng tư và favicon).
- **Hạn chế B3.2:** (a) database dev cần `bun run db:migrate` (không đụng dev); (b) ảnh trong PostgreSQL làm tăng dung lượng database (tối đa ~8×0,9MB + ảnh đại diện mỗi người) – theo dõi khi triển khai; (c) Bảng tin tối đa 100 bài gần nhất, không phân trang / lọc phía server (lọc, tìm kiếm vẫn ở giao diện); (d) thông báo Bảng tin có độ trễ polling (≤ 15 giây); (e) ảnh cũ IndexedDB không còn dùng sau khi chuyển nhưng vẫn nằm trên máy (cố ý, không tự xóa); (f) bài viết chưa hỗ trợ ảnh (chức năng hiện tại không có); (g) chưa xóa ảnh đại diện đã thay thế ngay (ảnh chưa dùng được dọn ở lần tải ảnh đại diện kế tiếp).
- **File chưa commit ở thư mục gốc** (không do B3.2 tạo, **không commit, không xóa**): `a-*.png`, `b-*.png` (ảnh chụp kiểm thử trình duyệt B3.1), `accounts*.json` (tài khoản và cookie phiên của các lần kiểm thử B3.1, chỉ trên database test). Đã thêm quy tắc vào `.gitignore` để không bị commit nhầm; chủ dự án tự xóa khi không cần.

## 9. B4 – Kiểm thử tổng thể và chuẩn bị triển khai (chờ nghiệm thu)

- **Sửa lỗi:**
  - **Ảnh đã xóa bị khôi phục từ IndexedDB cũ:** migration `20261217090000000_photo-tombstones` (bảng `deleted_photo_keys`); xóa ảnh ghi nhận khóa client, tải lại cùng khóa trả `created:false, photo:null`. IndexedDB không bị xóa (đúng quy tắc bảo toàn dữ liệu).
  - **L4:** `POST /api/auth/verify-email` chỉ trả `{ok:true}`, không lộ thông tin tài khoản.
  - **Favicon:** thêm `public/favicon.svg` + thẻ `<link rel=icon>` (hết lỗi 404 trong console).
  - **L5:** `vercel.json` có header bảo mật cho trang tĩnh (CSP Report-Only khớp `spaCspDirectives`, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS) + `maxDuration` 30s + `buildCommand`; có test đồng bộ `vercelHeaders.test.ts`.
- **Rà soát:** ảnh trả `Cache-Control: private, no-cache` + ETag + nosniff, có kiểm tra quyền; API không đăng nhập ⇒ 401; `/api/dev/mail` ⇒ 404 ở production; không có `.env` trong lịch sử Git.
- **Kiểm thử trình duyệt** (Chrome headless, hai phiên độc lập, DB test; desktop 1280x800 và mobile 390x844; console không lỗi): đăng ký/đăng nhập/đăng xuất/F5, từ chối email ngoài HUST và sai mật khẩu, Khám phá, kết bạn + thông báo, tin nhắn, Online/Offline, chặn/bỏ chặn, thử thách 3 phút (B bấm Đồng ý, vào phòng, chat, khôi phục sau F5, kết thúc, quyết định), ảnh cũ IndexedDB chuyển lên server, ảnh đã xóa **không** quay lại sau F5 / đăng xuất-đăng nhập, chuyển A↔B cùng trình duyệt không lẫn dữ liệu. Bản **production build** cục bộ: chỉ kiểm tra nhanh (trang, favicon, header, 401, `/api/dev/mail` 404), **chưa** lặp lại toàn bộ luồng giao diện.
- **Triển khai:** hướng dẫn trong [`DEPLOYMENT.md`](DEPLOYMENT.md). **Chưa** push, deploy hay migrate production.
- **Hạn chế B4:** chưa thử Safari/Firefox/thiết bị thật, Vercel, PostgreSQL cloud, Resend thật (L12); polling tốn yêu cầu; ảnh bytea tốn dung lượng DB; CSP vẫn Report-Only. File tạm `a-*.png`, `b-*.png`, `accounts*.json` ở thư mục gốc đã nằm trong `.gitignore`, không commit, không xóa.

## 10. Tài khoản demo cho trình diễn (chờ nghiệm thu)

- **Script:** `bun run seed:demo` (`scripts/seed-demo-accounts.ts`, dữ liệu + logic ở `server/demo/demoAccounts.ts`). 10 tài khoản giả lập `@demo.hust.edu.vn` (khớp `HUST_EMAIL_REGEX`, **không sửa** đăng nhập/đăng ký/chính sách xác thực), hồ sơ hoàn chỉnh, hiện trong Khám phá, `email_verified = FALSE`, không gửi email, không bài viết/tin nhắn/bạn bè. Mật khẩu băm bằng `hashPassword`.
- **An toàn:** chỉ đọc `SEED_DATABASE_URL` (không đọc `DATABASE_URL`); bắt buộc host `*.neon.tech` và database `neondb` (kiểm tra cả `current_database()`); mặc định **dry-run** (transaction chỉ đọc), chỉ ghi khi có `--confirm-production`; một transaction; chỉ INSERT, email đã có ⇒ bỏ qua (idempotent, không sửa tài khoản thật); không in chuỗi kết nối.
- **Cách chạy:** `SEED_DATABASE_URL=... bun run seed:demo` (dry-run) rồi thêm `-- --confirm-production`. Thông tin đăng nhập ở `DEMO_ACCOUNTS.local.md` (đã trong `.gitignore`; script dùng lại mật khẩu trong file này).
- **Kiểm thử:** `server/demoSeed.test.ts` (trong `test:db`, chỉ database test): dữ liệu đúng danh mục, lớp bảo vệ database, dry-run không ghi, đủ 10, chạy lại không trùng, tài khoản thật không đổi, `verifyPassword`, đăng nhập API, Khám phá thấy đủ 10.
- **Hạn chế:** **chưa chạy trên Neon thật** (chưa có `SEED_DATABASE_URL`); chủ dự án tự chạy dry-run rồi `--confirm-production`. Tài khoản demo chưa xác minh email (chức năng xã hội hiện chưa bị khóa theo xác minh).

- **Ảnh đại diện demo:** `bun run seed:avatars` (`scripts/seed-demo-avatars.ts`, `server/demo/demoAvatars.ts`) gán 10 ảnh WebP trong `union-demo-avatars/union-demo-avatars` cho đúng 10 tài khoản demo theo tên file, bằng cơ chế sẵn có (`user_photos` role `avatar` + `users.avatar = /api/photos/<id>`, id cố định ⇒ idempotent). Cùng lớp bảo vệ `seed:demo` (SEED_DATABASE_URL, Neon + neondb, dry-run mặc định, `--confirm-production`, một transaction). Không tạo tài khoản, không xóa ảnh; tài khoản demo đã tự đổi ảnh thì bỏ qua. Kiểm thử: `server/demoAvatars.test.ts` (trong `test:db`). **Chưa ghi lên Neon thật.**

- **Tối ưu tải ảnh đại diện (chờ nghiệm thu):** đo thực tế production: `GET /api/photos/:id` 304 mất 1,52 s, gần như toàn bộ là chờ server (Vercel iad1 ↔ Neon Singapore, 4 truy vấn nối tiếp). Đã sửa: (a) `vercel.json` thêm `"regions": ["sin1"]` (giữ nguyên mọi cấu hình khác); (b) `MediaStore.servePhotoForSession` + route `/api/photos/:id`: xác thực phiên + kiểm tra quyền (chặn, riêng tư) + lấy dữ liệu ảnh trong **1 truy vấn** (trước: 4 cho 200, 3 cho 304); 304 không đọc bytea (ETag = id ảnh, giữ nguyên); 401 / 404 chung giữ nguyên; `Cache-Control: private, no-cache` giữ nguyên; (c) Khám phá tải trước ảnh 2 hồ sơ sau + 1 hồ sơ trước (`getAvatarPrefetchUrls`, chỉ ảnh qua API, mỗi địa chỉ một lần). Kiểm thử: `server/photoApi.test.ts`, `discoverLogic.test.ts`. Hạn chế: chưa đo lại trên production sau khi deploy; ETag = id nên thay dữ liệu ảnh dưới cùng id (chỉ xảy ra khi chạy lại seed ảnh demo với ảnh khác) cần xóa cache trình duyệt.

- **Dữ liệu xã hội demo (chờ nghiệm thu; CHƯA ghi Neon):** `bun run seed:demo-social` (`scripts/seed-demo-social.ts`, dữ liệu + logic ở `server/demo/demoSocial.ts`). Tạo cho 10 tài khoản `@demo.hust.edu.vn` đã có: 20 bài (2 bài/tài khoản, trong 3 ngày gần nhất, tag thuộc `FEED_FILTER_TAGS`), 50 lượt quan tâm, 32 bình luận, 13 bạn bè (kèm lời mời `accepted`), 3 lời mời `pending`, 119 thông báo theo đúng khuôn `feedStore`/`socialStore` (`feed_interest`, `feed_comment`, `friend_request_received`, `friend_request_accepted`, `friend_notice`). Không migration, không đổi UI/FeedStore; Bảng tin vẫn hiện cho mọi người dùng không bị chặn (theo quyết định của chủ dự án). An toàn: chỉ `SEED_DATABASE_URL` + Neon + `neondb`; mặc định dry-run (READ ONLY); ghi thật cần `--confirm-production` **và** gõ đúng `SEED-SOCIAL` tại terminal tương tác (không TTY ⇒ từ chối); một transaction, chỉ INSERT, ID/dedupe key ổn định (chạy lại không nhân đôi, không ghi đè); ID đã có nhưng thuộc người khác ⇒ dừng; cặp bị chặn được thay bằng cặp khác trong 10 tài khoản, không thay được ⇒ dừng. Kiểm thử: `server/demoSocialSeed.test.ts` (7 test, trong `test:db`, chỉ database test). Hạn chế: bài/quan hệ demo bị xóa rồi chạy lại sẽ được tạo lại; thời gian bài cố định theo lần chạy đầu (cũ dần).

## Quy tắc làm việc tiết kiệm token

Đã thêm mục "Tiết kiệm token" và định dạng báo cáo 5 mục vào `CLAUDE.md`. Chỉ thay đổi tài liệu, không đổi mã nguồn nên chưa chạy lại test.
