/** Phụ thuộc dùng chung cho các nhóm route (truyền tường minh, không dùng biến toàn cục). */
import type { AccountStore } from '../db.ts';
import type { EmailService } from '../email.ts';
import type { SessionManager } from '../lib/session.ts';

export interface RouteDeps {
  store: AccountStore;
  sessions: SessionManager;
  /** B1-T7: dịch vụ gửi email (Resend / hộp thư giả lập cho developer / chưa cấu hình). */
  email: EmailService;
}
