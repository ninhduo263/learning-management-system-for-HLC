import { createTransport, Transporter } from "nodemailer";

/**
 * Gửi email qua SMTP (cấu hình bằng biến môi trường). Dùng chung cho backend và lệnh break-glass (không cần Nest).
 * Chưa cấu hình SMTP_HOST thì không gửi gì.
 */
export interface MailMessage {
    to: string[];
    subject: string;
    text: string;
}

/** Địa chỉ giữ chỗ không có hộp thư thật (một số tên miền có người khác sở hữu): không bao giờ gửi */
const PLACEHOLDER_DOMAINS = [
    "hlc.local",
    "administrator.com",
    "example.com",
    "example.org",
    "example.net",
];
const EMAIL = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/;

export function deliverableEmails(values: (string | null | undefined)[]) {
    const seen = new Set<string>();
    for (const raw of values) {
        const value = String(raw ?? "")
            .trim()
            .toLowerCase();
        const domain = EMAIL.exec(value)?.[1];
        if (
            !domain ||
            domain.endsWith(".local") ||
            PLACEHOLDER_DOMAINS.includes(domain)
        )
            continue;
        seen.add(value);
    }
    return [...seen];
}

/** Người nhận cảnh báo bảo mật (người phụ trách an ninh / kiểm toán), cách nhau bởi dấu phẩy */
export const securityAlertEmails = () =>
    deliverableEmails((process.env.SECURITY_ALERT_EMAILS ?? "").split(","));

let cached: { key: string; transport: Transporter | null } | null = null;

function transport(): Transporter | null {
    const host = process.env.SMTP_HOST?.trim();
    const key = [
        host,
        process.env.SMTP_PORT,
        process.env.SMTP_SECURE,
        process.env.SMTP_USER,
    ].join("|");
    if (cached?.key === key) return cached.transport;
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = process.env.SMTP_USER?.trim();
    cached = {
        key,
        transport: host
            ? createTransport({
                  host,
                  port,
                  secure:
                      (process.env.SMTP_SECURE ?? "") === "1" || port === 465,
                  ...(user && {
                      auth: { user, pass: process.env.SMTP_PASSWORD ?? "" },
                  }),
                  connectionTimeout: 10_000,
                  greetingTimeout: 10_000,
                  socketTimeout: 20_000,
              })
            : null,
    };
    return cached.transport;
}

export const mailEnabled = () => Boolean(process.env.SMTP_HOST?.trim());

/** Gửi từng người riêng (không lộ danh sách người nhận cho nhau). Trả số thư gửi được; lỗi thì ném ra cho nơi gọi ghi log */
export async function sendMail(message: MailMessage) {
    const mailer = transport();
    const to = deliverableEmails(message.to);
    if (!mailer || !to.length) return 0;
    const from =
        process.env.MAIL_FROM?.trim() ||
        process.env.SMTP_USER?.trim() ||
        "no-reply@localhost";
    const results = await Promise.allSettled(
        to.map((address) =>
            mailer.sendMail({
                from,
                to: address,
                subject: message.subject,
                text: message.text,
            }),
        ),
    );
    const failed = results.filter((item) => item.status === "rejected");
    if (failed.length)
        throw new Error(
            `Gửi email lỗi ${failed.length}/${to.length}: ${(failed[0] as PromiseRejectedResult).reason}`,
        );
    return to.length;
}

/** Giờ Việt Nam dạng dd/MM/yyyy HH:mm */
export function vnTime(value = new Date()) {
    const date = new Date(value.getTime() + 7 * 3600_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** Thân thư cảnh báo bảo mật: không bao giờ chứa mật khẩu, mật khẩu tạm hay mã xác thực */
export function securityText(lines: string[]) {
    const site = process.env.FRONTEND_URL?.replace(/\/+$/, "");
    return [
        ...lines,
        "",
        `Thời điểm: ${vnTime()} (giờ Việt Nam)`,
        ...(site ? [`Xem nhật ký: ${site}/account`] : []),
        "",
        "Nếu bạn không thực hiện hoặc không biết thao tác này, hãy báo ngay cho người phụ trách hệ thống.",
        "Email tự động từ HLC System, vui lòng không trả lời.",
    ].join("\n");
}
