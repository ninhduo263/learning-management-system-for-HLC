import { createUserPassword } from "@common/constant";
import { ApiError } from "@config/exception/api-error";
import { ActivityLogModel } from "@module/activity-log/activity-log.model";
import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { AuthModel } from "@module/repository/sequelize/model/auth.model";
import { UserModel } from "@module/repository/sequelize/model/user.model";
import { SystemRole } from "@module/user/common/constant";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { randomBytes } from "crypto";
import { Transaction } from "sequelize";
import { Sequelize } from "sequelize-typescript";
import { MailService } from "@module/mail/mail.service";
import { CreateAdminDto } from "./admin-account.dto";

/** Mật khẩu tạm ngẫu nhiên, luôn có cả chữ và số */
const temporaryPassword = () => `${randomBytes(12).toString("base64url")}a1`;

/** Super Admin khẩn cấp quản lý tài khoản Admin vận hành. Không có thao tác nào tạo hoặc tác động tới Super Admin */
@Injectable()
export class AdminAccountService {
    constructor(
        private readonly sequelize: Sequelize,
        private readonly activityLog: ActivityLogService,
        private readonly mail: MailService,
        @InjectModel(UserModel)
        private readonly userModel: typeof UserModel,
        @InjectModel(AuthModel)
        private readonly authModel: typeof AuthModel,
        @InjectModel(ActivityLogModel)
        private readonly logModel: typeof ActivityLogModel,
    ) {}

    list() {
        return this.userModel.findAll({
            where: { systemRole: SystemRole.ADMIN },
            attributes: [
                "_id",
                "username",
                "fullname",
                "email",
                "isSuperAdmin",
                "disabledAt",
                "mustChangePassword",
                "passwordChangedAt",
            ],
            order: [["username", "ASC"]],
            raw: true,
        });
    }

    /** Mọi Admin xem được hoạt động bảo mật của tài khoản quản trị để đối soát việc dùng quyền cao nhất */
    async securityLog() {
        const admins = (await this.list()).map((item) => item._id);
        return this.logModel.findAll({
            where: { module: "SECURITY", targetId: admins },
            attributes: ["_id", "action", "summary", "actorName", "createdAt"],
            order: [["createdAt", "DESC"]],
            limit: 100,
            raw: true,
        });
    }

    private async operatingAdmin(actor: User, id: string, t: Transaction) {
        const target = await this.userModel.findByPk(id, {
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (
            !target ||
            target.systemRole !== SystemRole.ADMIN ||
            target.isSuperAdmin ||
            target._id === actor._id
        )
            throw ApiError.BadRequest("error-admin-account-invalid");
        return target;
    }

    private log(
        actor: User,
        action: string,
        target: UserModel,
        text: string,
        reason: string,
        t: Transaction,
    ) {
        return this.activityLog.log(
            actor,
            {
                module: "SECURITY",
                action,
                targetId: target._id,
                targetName: target.username,
                summary: `${text} ${target.username}. Lý do: ${reason.trim()}`,
            },
            t,
        );
    }

    /** Báo người phụ trách an ninh và chủ tài khoản bị tác động (sau khi đã lưu) */
    private notify(
        actor: User,
        target: Pick<UserModel, "username" | "email">,
        what: string,
        reason: string,
        extra: string[] = [],
    ) {
        this.mail.security(
            `${what}: ${target.username}`,
            [
                `${what} cho tài khoản "${target.username}".`,
                `Người thực hiện: ${actor.fullname || actor.username} (${actor.username})`,
                `Lý do: ${reason.trim()}`,
                ...extra,
            ],
            [target.email],
        );
    }

    async create(actor: User, dto: CreateAdminDto) {
        const password = temporaryPassword();
        const result = await this.sequelize.transaction(async (t) => {
            if (
                await this.userModel.findOne({
                    where: { username: dto.username },
                    transaction: t,
                })
            )
                throw ApiError.Conflict("error-admin-account-exists");
            const target = await this.userModel.create(
                {
                    username: dto.username,
                    email: dto.email,
                    fullname: dto.fullname.trim(),
                    password: await createUserPassword(password),
                    systemRole: SystemRole.ADMIN,
                    mustChangePassword: true,
                },
                { transaction: t },
            );
            await this.log(
                actor,
                "ADMIN_CREATE",
                target,
                "Tạo tài khoản Admin vận hành",
                dto.reason,
                t,
            );
            return { username: target.username, password };
        });
        this.notify(actor, dto, "Tạo tài khoản Admin vận hành", dto.reason, [
            "Mật khẩu tạm được chuyển riêng qua kênh bí mật, không gửi trong email này.",
        ]);
        return result;
    }

    async resetPassword(actor: User, id: string, reason: string) {
        const password = temporaryPassword();
        let target: UserModel;
        const result = await this.sequelize.transaction(async (t) => {
            target = await this.operatingAdmin(actor, id, t);
            await target.update(
                {
                    password: await createUserPassword(password),
                    mustChangePassword: true,
                    passwordResetAt: new Date(),
                },
                { transaction: t },
            );
            await this.authModel.destroy({
                where: { user: id },
                transaction: t,
            });
            await this.log(
                actor,
                "ADMIN_PASSWORD_RESET",
                target,
                "Đặt lại mật khẩu Admin vận hành",
                reason,
                t,
            );
            return { username: target.username, password };
        });
        this.notify(actor, target, "Đặt lại mật khẩu Admin vận hành", reason, [
            "Mọi phiên đăng nhập cũ đã bị đăng xuất; phải đổi mật khẩu ở lần đăng nhập kế tiếp.",
        ]);
        return result;
    }

    async setDisabled(
        actor: User,
        id: string,
        disabled: boolean,
        reason: string,
    ) {
        let target: UserModel;
        const result = await this.sequelize.transaction(async (t) => {
            target = await this.operatingAdmin(actor, id, t);
            await target.update(
                { disabledAt: disabled ? new Date() : null },
                { transaction: t },
            );
            if (disabled)
                await this.authModel.destroy({
                    where: { user: id },
                    transaction: t,
                });
            await this.log(
                actor,
                disabled ? "ADMIN_DISABLE" : "ADMIN_ENABLE",
                target,
                `${disabled ? "Vô hiệu hóa" : "Mở lại"} tài khoản Admin vận hành`,
                reason,
                t,
            );
            return { disabled };
        });
        this.notify(
            actor,
            target,
            disabled ? "Vô hiệu hóa tài khoản Admin" : "Mở lại tài khoản Admin",
            reason,
        );
        return result;
    }
}
