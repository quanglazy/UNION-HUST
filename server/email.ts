export interface EmailDeliveryResult {
  sent: boolean;
  configured: boolean;
  error?: string;
}

export function isEmailServiceConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function getEmailFromAddress(): string {
  return (
    process.env.EMAIL_FROM?.trim() || 'UNION HUST <onboarding@resend.dev>'
  );
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailDeliveryResult> {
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
    });

    if (!response.ok) {
      return {
        sent: false,
        configured: true,
        error: `Không thể gửi email từ nhà cung cấp (mã ${response.status}).`,
      };
    }

    return { sent: true, configured: true };
  } catch {
    return {
      sent: false,
      configured: true,
      error: 'Không thể kết nối tới dịch vụ gửi email lúc này.',
    };
  }
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string
): Promise<EmailDeliveryResult> {
  return sendViaResend({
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
  });
}

export async function sendVerificationEmail(
  to: string,
  verifyUrl: string
): Promise<EmailDeliveryResult> {
  return sendViaResend({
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
  });
}
