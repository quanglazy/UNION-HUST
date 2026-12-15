/**
 * Chống CSRF cho mọi route thay đổi dữ liệu (POST/PATCH/DELETE). Xem docs/API_CONVENTIONS.md mục 3.
 *
 * Giữ nguyên cơ chế từ trước B1-T6:
 *   1. Bắt buộc header X-Requested-With: XMLHttpRequest (header tùy chỉnh ⇒ trình duyệt phải preflight
 *      CORS khi gửi khác nguồn; server không trả header CORS nào nên preflight luôn thất bại).
 *   2. Có Origin ⇒ host của Origin phải trùng host của request; Origin sai định dạng (kể cả "null") ⇒ 403.
 *   3. Không có Origin (công cụ dòng lệnh, client không phải trình duyệt) ⇒ cho qua như trước.
 *
 * Tăng cường ở B1-T6:
 *   - Host của request lấy theo mô hình tin cậy của K4 (lib/request.ts): local KHÔNG tin X-Forwarded-Host.
 *   - Có Origin nhưng không xác định được host của request ⇒ 403 (trước đây bỏ qua kiểm tra).
 *   - Trình duyệt báo Sec-Fetch-Site: cross-site ⇒ 403 (lớp bảo vệ bổ sung, không ảnh hưởng request cùng nguồn).
 * Không mở CORS. Thông báo lỗi giữ nguyên.
 */
import type { NextFunction, Request, Response } from 'express';
import { getRequestHost } from '../lib/request.ts';

const FOREIGN_ORIGIN_MESSAGE = 'Nguồn gửi yêu cầu không được phép.';

export function verifyMutationCsrf(req: Request, res: Response, next: NextFunction) {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'XMLHttpRequest') {
    res
      .status(403)
      .json({ error: 'Yêu cầu không hợp lệ (thiếu header xác thực).' });
    return;
  }

  if (req.headers['sec-fetch-site'] === 'cross-site') {
    res.status(403).json({ error: FOREIGN_ORIGIN_MESSAGE });
    return;
  }

  const origin = req.headers.origin;
  if (origin) {
    const requestHost = getRequestHost(req);
    try {
      const originHost = new URL(origin).host;
      if (!requestHost || originHost !== requestHost) {
        res.status(403).json({ error: FOREIGN_ORIGIN_MESSAGE });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' });
      return;
    }
  }

  next();
}
