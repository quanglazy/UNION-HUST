/** Phụ thuộc dùng chung cho các nhóm route (truyền tường minh, không dùng biến toàn cục). */
import type { AccountStore } from '../db.ts';
import type { SessionManager } from '../lib/session.ts';

export interface RouteDeps {
  store: AccountStore;
  sessions: SessionManager;
}
