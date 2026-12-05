import { Injectable, Logger } from "@nestjs/common";
import {
    MailMessage,
    mailEnabled,
    securityAlertEmails,
    securityText,
    sendMail,
} from "./mail.util";

/**
 * Gửi thông báo email ở nền: không chờ, không làm hỏng thao tác chính khi SMTP lỗi (chỉ ghi log). Gọi sau khi
 * giao dịch đã lưu xong để không báo điều chưa xảy ra.
 */
@Injectable()
export class MailService {
    private readonly logger = new Logger(MailService.name);

    send(message: MailMessage) {
        if (!mailEnabled()) return;
        void sendMail(message)
            .then((count) => {
                if (count)
                    this.logger.log(
                        `Đã gửi "${message.subject}" tới ${count} người`,
                    );
            })
            .catch((error: Error) =>
                this.logger.error(`"${message.subject}": ${error.message}`),
            );
    }

    /** Cảnh báo bảo mật: người phụ trách an ninh (SECURITY_ALERT_EMAILS) và người bị tác động (nếu có email thật) */
    security(
        subject: string,
        lines: string[],
        affected: (string | null | undefined)[] = [],
    ) {
        this.send({
            to: [...securityAlertEmails(), ...affected],
            subject: `[HLC] ${subject}`,
            text: securityText(lines),
        });
    }

    /** Thông báo cho riêng chủ tài khoản (không gửi người phụ trách) */
    owner(subject: string, lines: string[], to: (string | null | undefined)[]) {
        this.send({
            to,
            subject: `[HLC] ${subject}`,
            text: securityText(lines),
        });
    }
}
