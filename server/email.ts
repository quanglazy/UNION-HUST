/**
 * Gửi email xác minh và đặt lại mật khẩu (B1-T7: tách thành EmailService có thể chọn cách gửi).
 *
 * Cách gửi (transport) – quyết định MỖI LẦN gửi từ biến môi trường hiện tại:
 *   'resend'     – Resend thật (RESEND_API_KEY). Giới hạn thời gian chờ nhà cung cấp (mặc định 10 giây).
 *   'dev-outbox' – CHỈ máy phát triển: email được lưu trong bộ nhớ của tiến trình (không gửi ra ngoài)
 *                  để developer mở liên kết qua GET /api/dev/mail (routes/devMail.ts). Chỉ bật khi ĐỦ cả:
 *                    1. EMAIL_TRANSPORT="dev-outbox" (bật tường minh);
 *                    2. điểm khởi chạy cho phép (createApp({ allowDevOutbox: true }) – chỉ server.ts khi
 *                       KHÔNG phải production; api/index.ts trên Vercel không bao giờ bật);
 *                    3. môi trường development/test, NODE_ENV khác production, không có VERCEL/VERCEL_ENV.
 *                  Thiếu một điều kiện ⇒ như chưa đặt EMAIL_TRANSPORT (Resend nếu có key, ngược lại 'none').
 *   'none'       – chưa cấu hình: API báo trung thực (503 / verificationEmailSent=false), không giả lập.
 *
 * Bảo mật: không ghi API key, địa chỉ người nhận, nội dung hay liên kết (chứa token) vào log;
 * log lỗi chỉ có mã trạng thái / loại lỗi.
 */
import crypto from 'node:crypto';
import { resolveAppEnvironment } from './config/env.ts';
import { type ApiLogger, consoleLogger } from './middleware/requestLog.ts';

export interface EmailDeliveryResult {
  sent: boolean;
  configured: boolean;
  error?: string;
}

export type EmailTransportKind = 'resend' | 'dev-outbox' | 'none';

interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface DevOutboxMessage {
  id: string;
  to: string;
  subject: string;
  text: string;
  /** Các liên kết trong email (để developer mở trực tiếp). */
  links: string[];
  createdAt: number;
}

/** Hộp thư giả lập trong bộ nhớ: tối đa DEV_OUTBOX_LIMIT thư, thư quá 24 giờ bị bỏ (bằng hạn token dài nhất). */
export const DEV_OUTBOX_LIMIT = 50;
const DEV_OUTBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RESEND_TIMEOUT_MS = 10_000;

export interface DevOutbox {
  list(filter?: { to?: string }): DevOutboxMessage[];
  clear(): void;
}

export interface EmailService {
  transport(): EmailTransportKind;
  /** true nếu email thật sự được chuyển đi (Resend) hoặc tới hộp thư giả lập đã bật tường minh. */
  isConfigured(): boolean;
  sendPasswordResetEmail(to: string, resetUrl: string): Promise<EmailDeliveryResult>;
  sendVerificationEmail(to: string, verifyUrl: string): Promise<EmailDeliveryResult>;
  /** Chỉ có khi điểm khởi chạy cho phép hộp thư giả lập (allowDevOutbox). */
  readonly devOutbox: DevOutbox | null;
}

export interface EmailServiceOptions {
  /** Cho phép transport 'dev-outbox' (chỉ server.ts ngoài production truyền true). Mặc định false. */
  allowDevOutbox?: boolean;
  log?: ApiLogger;
  /** Thời gian chờ tối đa khi gọi Resend (mặc định 10 giây). */
  resendTimeoutMs?: number;
}

/** Môi trường hiện tại có cho phép hộp thư giả lập không (điều kiện 3 ở trên). */
export function isDevOutboxEnvironment(raw: Record<string, string | undefined> = process.env): boolean {
  const appEnv = resolveAppEnvironment(raw);
  return (
    (appEnv === 'development' || appEnv === 'test') &&
    (raw.NODE_ENV ?? '').trim() !== 'production' &&
    !(raw.VERCEL ?? '').trim() &&
    !(raw.VERCEL_ENV ?? '').trim()
  );
}

function getEmailFromAddress(): string {
  return (
    process.env.EMAIL_FROM?.trim() || 'UNION HUST <onboarding@resend.dev>'
  );
}

function extractLinks(text: string): string[] {
  return Array.from(new Set(text.match(/https?:\/\/[^\s<>"]+/g) ?? []));
}

export function createEmailService(options: EmailServiceOptions = {}): EmailService {
  const allowDevOutbox = options.allowDevOutbox === true;
  const log = options.log ?? consoleLogger;
  const resendTimeoutMs = options.resendTimeoutMs ?? DEFAULT_RESEND_TIMEOUT_MS;
  const outboxMessages: DevOutboxMessage[] = [];

  function transport(): EmailTransportKind {
    if (
      allowDevOutbox &&
      (process.env.EMAIL_TRANSPORT ?? '').trim() === 'dev-outbox' &&
      isDevOutboxEnvironment()
    ) {
      return 'dev-outbox';
    }
    return process.env.RESEND_API_KEY?.trim() ? 'resend' : 'none';
  }

  function pruneOutbox(now: number) {
    while (
      outboxMessages.length > 0 &&
      (outboxMessages.length > DEV_OUTBOX_LIMIT || now - outboxMessages[0].createdAt > DEV_OUTBOX_MAX_AGE_MS)
    ) {
      outboxMessages.shift();
    }
  }

  async function sendViaResend(params: EmailMessage): Promise<EmailDeliveryResult> {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      return {
        sent: false,
        configured: false,
        error:
          'Dịch vụ gửi email (RESEND_API_KEY) chưa được cấu hình trên máy chủ.',
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: getEmailFromAddress(),
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
        signal: AbortSignal.timeout(resendTimeoutMs),
      });

      if (!response.ok) {
        log.error(`[email] Resend từ chối gửi email (mã ${response.status}).`);
        return {
          sent: false,
          configured: true,
          error: `Không thể gửi email từ nhà cung cấp (mã ${response.status}).`,
        };
      }

      return { sent: true, configured: true };
    } catch (err) {
      const kind = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
        ? 'quá thời gian chờ'
        : 'lỗi kết nối';
      log.error(`[email] Không gửi được email qua Resend (${kind}).`);
      return {
        sent: false,
        configured: true,
        error: 'Không thể kết nối tới dịch vụ gửi email lúc này.',
      };
    }
  }

  async function deliver(message: EmailMessage): Promise<EmailDeliveryResult> {
    const kind = transport();
    if (kind === 'dev-outbox') {
      const now = Date.now();
      outboxMessages.push({
        id: crypto.randomUUID(),
        to: message.to,
        subject: message.subject,
        text: message.text,
        links: extractLinks(message.text),
        createdAt: now,
      });
      pruneOutbox(now);
      log.info(`[email] dev-outbox: đã lưu một email "${message.subject}" (KHÔNG gửi ra ngoài) – xem tại /api/dev/mail.`);
      return { sent: true, configured: true };
    }
    return sendViaResend(message);
  }

  return {
    transport,
    isConfigured: () => transport() !== 'none',
    sendPasswordResetEmail: (to, resetUrl) => deliver(passwordResetMessage(to, resetUrl)),
    sendVerificationEmail: (to, verifyUrl) => deliver(verificationMessage(to, verifyUrl)),
    devOutbox: allowDevOutbox
      ? {
          list(filter) {
            pruneOutbox(Date.now());
            const to = filter?.to?.trim().toLowerCase();
            return outboxMessages
              .filter((m) => !to || m.to === to)
              .slice()
              .reverse()
              .map((m) => ({ ...m, links: [...m.links] }));
          },
          clear() {
            outboxMessages.length = 0;
          },
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Nội dung email (giữ nguyên từ trước B1-T7).
// ---------------------------------------------------------------------------

function passwordResetMessage(to: string, resetUrl: string): EmailMessage {
  return {
    to,
    subject: 'Đặt lại mật khẩu tài khoản UNION HUST',
    text: `Bạn đã yêu cầu đặt lại mật khẩu cho tài khoản UNION HUST.\n\nMở liên kết sau để tạo mật khẩu mới (có hiệu lực trong 30 phút và chỉ dùng một lần):\n${resetUrl}\n\nNếu bạn không yêu cầu thao tác này, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #20243A; max-width: 520px; margin: 0 auto; line-height: 1.6;">
        <h2 style="color: #6C63FF;">UNION HUST – Đặt lại mật khẩu</h2>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản UNION HUST của bạn.</p>
        <p>Liên kết dưới đây có hiệu lực trong <strong>30 phút</strong> và chỉ sử dụng <strong>một lần</strong>:</p>
        <p style="margin: 24px 0;">
          <a href="${resetUrl}" style="background: #6C63FF; color: #ffffff; padding: 12px 20px; border-radius: 10px; text-decoration: none; font-weight: 600;">
            Đặt lại mật khẩu UNION HUST
          </a>
        </p>
        <p style="font-size: 12px; color: #747B91;">Nếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này một cách an toàn.</p>
      </div>
    `,
  };
}

function verificationMessage(to: string, verifyUrl: string): EmailMessage {
  return {
    to,
    subject: 'Xác minh email tài khoản UNION HUST',
    text: `Chào mừng bạn đến với UNION HUST!\n\nMở liên kết sau để xác minh email tài khoản của bạn (có hiệu lực trong 24 giờ và chỉ dùng một lần):\n${verifyUrl}`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #20243A; max-width: 520px; margin: 0 auto; line-height: 1.6;">
        <h2 style="color: #6C63FF;">UNION HUST – Xác minh email</h2>
        <p>Cảm ơn bạn đã tạo tài khoản UNION HUST. Nhấn vào nút dưới đây để xác minh địa chỉ email của bạn:</p>
        <p style="margin: 24px 0;">
          <a href="${verifyUrl}" style="background: #6C63FF; color: #ffffff; padding: 12px 20px; border-radius: 10px; text-decoration: none; font-weight: 600;">
            Xác minh email UNION HUST
          </a>
        </p>
        <p style="font-size: 12px; color: #747B91;">Liên kết có hiệu lực trong 24 giờ và chỉ dùng một lần.</p>
      </div>
    `,
  };
}
