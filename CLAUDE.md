# CLAUDE.md – Quy tắc làm việc cho dự án UNION HUST

Dự án môn ITSS2. Mục tiêu: website chạy trơn tru, đủ chức năng, trình diễn được. Ưu tiên giải pháp **đơn giản, dễ hiểu, ổn định**; không xây dựng hệ thống quá phức tạp.

## Quy trình

- **Ngôn ngữ**:
  - báo cáo cho chủ dự án bằng **tiếng Việt**;
  - tài liệu trong `docs/` viết bằng tiếng Việt.
- **Thứ tự làm việc**: lập kế hoạch → được duyệt → triển khai → kiểm thử → báo cáo → **dừng lại chờ nghiệm thu**. Không tự chuyển sang giai đoạn tiếp theo.
- **Nâng cấp, không viết lại**:
  - giữ nguyên giao diện (UI/UX, bố cục, màu sắc, nội dung), chức năng và luồng nghiệp vụ đã nghiệm thu;
  - vấn đề nào cần đổi giao diện, nghiệp vụ hoặc có nguy cơ mất dữ liệu ⇒ **báo cáo, không tự ý sửa**.
- **Mỗi giai đoạn**: một commit riêng trên branch `b1-foundation` (hoặc branch được chỉ định), gắn tag theo yêu cầu.
  - Commit message kết thúc bằng dòng `Co-Authored-By` theo hướng dẫn hiện hành.
- **Không push GitHub, không thêm remote, không deploy Vercel** khi chưa được yêu cầu.
- Không refactor ngoài phạm vi, không thêm dependency nếu không cần. Dùng **Bun** và giữ `bun.lock`.

## Dữ liệu và môi trường

- **Database:**
  - **không bao giờ** kết nối hoặc migrate database production;
  - **không thay đổi database dev** (`union_hust_dev`);
  - kiểm thử có ghi/xóa dữ liệu chỉ chạy trên `union_hust_test`, tuần tự (`bun run test:db`).
- **Dữ liệu người dùng:** không xóa dữ liệu người dùng, bản nháp cục bộ, localStorage, IndexedDB hay dữ liệu Demo.
- **Bí mật:**
  - không đưa bí mật (API key, mật khẩu thật, token, chuỗi kết nối thật, email cá nhân) vào mã, Git, log hay tài liệu;
  - `.env` không được commit; mẫu ở `.env.example`.
- **Giữ nguyên các thứ sau:**
  - danh mục HUST (`src/data/mockData.ts`, `server/lib/profileRules.ts`);
  - regex email HUST;
  - thời hạn token và phiên;
  - `@google/genai` và `GEMINI_API_KEY`.

## Kiến trúc đã thống nhất

- **Backend:** Express (API), **PostgreSQL** duy nhất, migration bằng `node-pg-migrate` (`bun run db:migrate`; ứng dụng không tự migrate).
- **Realtime (sau này):** Ably. Không tự dựng WebSocket server.
- **Định danh:**
  - tài khoản thật dùng **`authUser.id`** (`src/utils/identity.ts`); không dùng email, tên hiển thị hay id giả `'me'`;
  - backend luôn lấy chủ sở hữu từ phiên (`auth.user.id`), không tin `userId` do client gửi.
- **Nhiều tab:**
  - frontend gửi header `X-Union-Account-Id`;
  - thao tác ghi với tài khoản lệch phiên ⇒ `409 ACCOUNT_MISMATCH` (`server/middleware/accountMatch.ts`).
- **Demo A ↔ B:**
  - chỉ bật ở development (`FEATURE_FLAGS.DEMO_MODE_ENABLED` = Vite `DEV`); production ẩn và vô hiệu hóa;
  - không xóa mã hoặc dữ liệu Demo; dữ liệu Demo không bao giờ ghi vào PostgreSQL.
- **Email:**
  - Resend **không bắt buộc**; máy phát triển dùng `EMAIL_TRANSPORT="dev-outbox"` + `/api/dev/mail`;
  - **chưa khóa** chức năng xã hội khi chưa xác minh email (`requireVerifiedEmail` có sẵn nhưng chưa gắn);
  - không có phòng chờ 60 giây: chấp nhận lời mời ⇒ vào thẳng phòng 3 phút.

## Lệnh thường dùng

```powershell
bun run db:up; bun run db:migrate; bun run dev   # http://localhost:3000
bun run lint                                      # TypeScript
bun run test:unit                                 # không cần database
bun run test:db                                   # cần Docker; xóa sạch union_hust_test
bun run build                                     # build production
```

## Kiểm thử khi thay đổi

- **Trước khi giao:**
  - chạy lại **toàn bộ** `lint`, `test:unit`, `test:db`, `build`;
  - không xóa, không đơn giản hóa bài kiểm thử cũ;
  - bổ sung kiểm thử cho phần vừa sửa.
- **Kiểm thử trình duyệt:**
  - chạy các luồng chính trên cả dev và bản build production cục bộ, chỉ dùng database test;
  - kiểm tra console không có lỗi và giao diện không đổi.

## Tài liệu cần cập nhật khi hoàn thành một giai đoạn

- [`docs/DEVELOPMENT_PROGRESS.md`](docs/DEVELOPMENT_PROGRESS.md): tiến độ, commit/tag, kết quả kiểm thử, hạn chế.
- [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) / [`docs/API_CONVENTIONS.md`](docs/API_CONVENTIONS.md): khi có thay đổi hợp đồng API.
- [`README.md`](README.md): khi đổi cách cài đặt, chạy hoặc trạng thái dự án.

## Tiết kiệm token (áp dụng từ các nhiệm vụ sau B1)

- Chỉ đọc file/đoạn code liên quan trực tiếp; tìm từ khóa (Grep) trước khi đọc file lớn; không đọc lại toàn bộ dự án.
- Nhiệm vụ đơn giản: không phân tích/lập kế hoạch dài. Tận dụng mã nguồn và helper hiện có; không refactor/tối ưu ngoài phạm vi.
- Khi phát triển: ưu tiên chạy test liên quan. Cuối mỗi giai đoạn: chạy toàn bộ test, `lint` (TypeScript) và `build`.
- Chỉ đọc kết quả tổng hợp và log lỗi, không đưa log dài vào context.
- Kiểm thử trình duyệt: chức năng liên quan trong lúc làm; kiểm thử tổng thể khi kết thúc giai đoạn.
- Một agent là đủ thì không dùng nhiều subagent/agent team.
- Không đánh đổi tính chính xác, an toàn dữ liệu, bảo mật thiết yếu hoặc UI/UX đã nghiệm thu để tiết kiệm token.
- Không push GitHub/deploy khi chưa được phép.
- Sau mỗi nhiệm vụ: cập nhật ngắn gọn `docs/DEVELOPMENT_PROGRESS.md`, không lặp lại nội dung tài liệu đã có.
- **Báo cáo gồm đúng 5 mục:** (1) công việc đã hoàn thành; (2) file thay đổi; (3) kết quả kiểm thử; (4) lỗi và hạn chế còn tồn tại; (5) git commit và nhiệm vụ tiếp theo.
