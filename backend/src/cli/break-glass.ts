/* eslint-disable no-console */
import { hash } from "bcryptjs";
import { randomBytes } from "crypto";
import { Client } from "pg";
import { parseArgs } from "util";
import {
    securityAlertEmails,
    securityText,
    sendMail,
} from "../modules/mail/mail.util";

/**
 * Quy trình khẩn cấp ngoài giao diện (xem docs/BREAK_GLASS.md), chạy trên máy chủ bởi người phụ trách hạ tầng:
 *   node dist/cli/break-glass.js create|reset|disable --username x --operator "Họ tên" --reason "..." [--email e]
 * Chỉ tác động tài khoản Super Admin; mật khẩu tạm in ra một lần, không ghi vào nhật ký.
 */
async function main() {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            username: { type: "string" },
            operator: { type: "string" },
            reason: { type: "string" },
            email: { type: "string" },
        },
    });
    const action = positionals[0];
    const username = values.username?.trim().toLowerCase();
    const operator = values.operator?.trim();
    const reason = values.reason?.trim();
    if (
        !["create", "reset", "disable"].includes(action) ||
        !/^[a-z0-9._-]{3,50}$/.test(username ?? "") ||
        !operator ||
        !reason ||
        (action === "create" && !values.email)
    )
        throw new Error(
            "Cú pháp: create|reset|disable --username --operator --reason (create cần thêm --email)",
        );
    const db = new Client({
        host: process.env.SQL_HOST,
        port: Number(process.env.SQL_PORT) || 5432,
        database: process.env.SQL_DB,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
    });
    await db.connect();
    const id = () => randomBytes(12).toString("hex");
    const password = `${randomBytes(18).toString("base64url")}a1`;
    try {
        await db.query("BEGIN");
        let userId: string;
        if (action === "create") {
            userId = id();
            await db.query(
                `INSERT INTO "User" (_id, username, email, fullname, password, "systemRole", "isSuperAdmin", "mustChangePassword", "createdAt", "updatedAt")
                 VALUES ($1, $2, $3, 'Super Admin', $4, 'Admin', true, true, now(), now())`,
                [userId, username, values.email, await hash(password, 10)],
            );
        } else {
            const found = await db.query(
                `SELECT _id FROM "User" WHERE username = $1 AND "isSuperAdmin" FOR UPDATE`,
                [username],
            );
            if (!found.rows.length)
                throw new Error("Không có Super Admin với tên đăng nhập này");
            userId = found.rows[0]._id;
            if (action === "reset")
                await db.query(
                    `UPDATE "User" SET password = $2, "mustChangePassword" = true, "passwordResetAt" = now(), "disabledAt" = null, "updatedAt" = now() WHERE _id = $1`,
                    [userId, await hash(password, 10)],
                );
            else
                await db.query(
                    `UPDATE "User" SET "disabledAt" = now(), "updatedAt" = now() WHERE _id = $1`,
                    [userId],
                );
            await db.query(`DELETE FROM "Auth" WHERE "user" = $1`, [userId]);
        }
        await db.query(
            `INSERT INTO "ActivityLog" (_id, module, action, "targetId", "targetName", summary, "actorName", "createdAt")
             VALUES ($1, 'SECURITY', $2, $3, $4, $5, $6, now())`,
            [
                id(),
                `BREAK_GLASS_${action.toUpperCase()}`,
                userId,
                username,
                `Break-glass (${action}) Super Admin ${username}. Lý do: ${reason}`,
                `Hạ tầng: ${operator}`.slice(0, 255),
            ],
        );
        await db.query("COMMIT");
    } catch (error) {
        await db.query("ROLLBACK");
        throw error;
    } finally {
        await db.end();
    }
    console.log(`Đã ${action} Super Admin ${username}`);
    // Báo người phụ trách an ninh; lỗi gửi thư không hoàn tác thao tác đã lưu
    const recipients = securityAlertEmails();
    await sendMail({
        to: recipients,
        subject: `[HLC] Break-glass (${action}) Super Admin ${username}`,
        text: securityText([
            `Quy trình khẩn cấp "${action}" vừa được chạy cho tài khoản Super Admin "${username}".`,
            `Người chạy (hạ tầng): ${operator}`,
            `Lý do: ${reason}`,
        ]),
    })
        .then((count) =>
            console.log(
                count
                    ? `Đã gửi cảnh báo tới ${count} người phụ trách`
                    : "Chưa cấu hình SMTP_HOST / SECURITY_ALERT_EMAILS: không gửi email",
            ),
        )
        .catch((error: Error) =>
            console.error(`Không gửi được email cảnh báo: ${error.message}`),
        );
    if (action !== "disable")
        console.log(`Mật khẩu tạm (chỉ hiện một lần): ${password}`);
}

main().catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
});
