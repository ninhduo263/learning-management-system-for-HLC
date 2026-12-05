import {
    DeleteByIdQuery,
    GetByIdQuery,
    GetManyQuery,
    GetOneQuery,
    GetPageQuery,
    UpdateByIdQuery,
    createUserPassword,
} from "@common/constant";
import { RequestAuthData } from "@common/constant/class/request-auth-data";
import { Configuration } from "@config/configuration";
import { ApiError } from "@config/exception/api-error";
import { BaseService } from "@config/service/base.service";
import { Entity } from "@module/repository";
import {
    BaseQueryOption,
    QueryCondition,
    UpdateDocument,
} from "@module/repository/common/base-repository.interface";
import { BaseTransaction } from "@module/repository/common/base-transaction.interface";
import { InjectRepository } from "@module/repository/common/repository";
import { InjectTransaction } from "@module/repository/common/transaction";
import { SettingKey } from "@module/setting/common/constant";
import { SettingService } from "@module/setting/setting.service";
import { CreateUserDto } from "@module/user/dto/create-user.dto";
import { UserRepository } from "@module/user/repository/user-repository.interface";
import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { AuthModel } from "@module/repository/sequelize/model/auth.model";
import { InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes } from "sequelize";
import { MailService } from "@module/mail/mail.service";
import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import bcrypt from "bcryptjs";
import { SystemRole } from "../common/constant";
import { ChangePasswordDto } from "../dto/change-password.dto";
import { User } from "../entities/user.entity";

@Injectable()
export class UserService
    extends BaseService<User, UserRepository>
    implements OnApplicationBootstrap
{
    constructor(
        @InjectRepository(Entity.USER)
        private readonly userRepository: UserRepository,
        private readonly settingService: SettingService,
        private readonly configService: ConfigService<Configuration>,
        @InjectTransaction()
        private readonly userTransaction: BaseTransaction,
        @InjectModel(AuthModel)
        private readonly authModel: typeof AuthModel,
        private readonly activityLog: ActivityLogService,
        private readonly mail: MailService,
    ) {
        super(userRepository, {
            notFoundCode: "error-user-not-found",
            transaction: userTransaction,
        });
    }

    async testUser() {
        await this.userRepository.distinct("", { asd: 1 });
        const user = await this.userRepository.updateOne(
            {
                username: "admin",
            },
            {
                $inc: { __v: -1 },
                fullname: 1,
            },
        );
        return user;
    }

    async onApplicationBootstrap() {
        const setting = await this.settingService.getSettingValue(
            SettingKey.INIT_DATA,
        );
        const update = setting || {};
        if (!update.isAdminCreated) {
            update.isAdminCreated = true;
            const { defaultAdminUsername, defaultAdminPassword } =
                this.configService.get("server", {
                    infer: true,
                });
            if (!defaultAdminPassword)
                throw new Error(
                    "Cần đặt SERVER_DEFAULT_ADMIN_PASSWORD trước lần khởi động đầu tiên",
                );
            await this.userRepository.create({
                mustChangePassword: true,
                username: defaultAdminUsername,
                email: "admin@administrator.com",
                password: await createUserPassword(defaultAdminPassword),
                systemRole: SystemRole.ADMIN,
                fullname: "Administrator",
            });
            Logger.verbose("Admin created");
            await this.settingService.setSettingValue(
                SettingKey.INIT_DATA,
                update,
            );
        }
    }

    async internalGetById(id: string) {
        return this.userRepository.getById(id, { enableDataPartition: false });
    }

    async getMe(authData: RequestAuthData) {
        const user = await authData.getUser();
        return this.omitPassword(user);
    }

    /** Không bao giờ trả mã băm mật khẩu ra API */
    private omitPassword<T extends Partial<User>>(user: T): T {
        if (!user) return user;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { password, ...rest } = user;
        return rest as T;
    }

    async getById(
        user: User,
        id: string,
        query?: GetByIdQuery<User> & BaseQueryOption<unknown>,
    ) {
        return this.omitPassword(await super.getById(user, id, query));
    }

    async getOne(
        user: User,
        conditions: QueryCondition<User>,
        query?: GetOneQuery<User> & BaseQueryOption<unknown>,
    ) {
        return this.omitPassword(await super.getOne(user, conditions, query));
    }

    async getMany(
        user: User,
        conditions: QueryCondition<User>,
        query?: GetManyQuery<User> & BaseQueryOption<unknown>,
    ) {
        const list = await super.getMany(user, conditions, query);
        return list.map((item) => this.omitPassword(item));
    }

    async getPage(
        user: User,
        conditions: QueryCondition<User>,
        query?: GetPageQuery<User> & BaseQueryOption<unknown>,
    ) {
        const page = await super.getPage(user, conditions, query);
        page.result = page.result.map((item) => this.omitPassword(item));
        return page;
    }

    async updateById(
        user: User,
        id: string,
        update: UpdateDocument<User>,
        query?: UpdateByIdQuery & BaseQueryOption<unknown>,
    ) {
        const doc = update as Partial<User>;
        if (doc.password) {
            doc.password = await createUserPassword(doc.password);
        }
        return this.omitPassword(await super.updateById(user, id, doc, query));
    }

    async deleteById(
        user: User,
        id: string,
        query?: DeleteByIdQuery<User> & BaseQueryOption<unknown>,
    ) {
        return this.omitPassword(await super.deleteById(user, id, query));
    }

    async create(user: User, dto: CreateUserDto): Promise<User> {
        if (dto.password) {
            dto.password = await createUserPassword(dto.password);
        }
        const t = await this.userTransaction.startTransaction();
        try {
            const res = await this.userRepository.create(dto, {
                transaction: t,
            });
            await this.userTransaction.commitTransaction(t);
            return this.omitPassword(res);
        } catch (err) {
            await this.userTransaction.abortTransaction(t);
            throw err;
        }
    }

    async changePasswordMe(
        user: User,
        dto: ChangePasswordDto,
        sessionId?: string,
    ) {
        const correctOldPassword = await this.comparePassword(
            user,
            dto.oldPass,
        );
        if (!correctOldPassword) {
            throw ApiError.BadRequest("error-old-password-wrong");
        }
        if (dto.newPass === dto.oldPass) {
            throw ApiError.BadRequest("error-duplicate-new-password");
        }
        if (dto.confirmPass !== undefined && dto.confirmPass !== dto.newPass)
            throw ApiError.BadRequest("error-password-confirm");
        // Độ mạnh tối thiểu: từ 8 ký tự, có cả chữ và số
        if (
            dto.newPass.length < 8 ||
            !/[A-Za-z]/.test(dto.newPass) ||
            !/\d/.test(dto.newPass)
        )
            throw ApiError.BadRequest("error-password-weak");
        const res = await this.userRepository.updateById(user._id, {
            password: await createUserPassword(dto.newPass),
            passwordChangedAt: new Date(),
            // Đã tự đổi sau khi bị Admin ghi đè: bỏ cờ bắt buộc đổi
            mustChangePassword: false,
        });
        // Thu hồi các phiên khác (giữ phiên đang dùng)
        await this.authModel.destroy({
            where: {
                user: user._id,
                ...(sessionId && { _id: { [Op.ne]: sessionId } }),
            },
        });
        await this.activityLog.log(user, {
            module: "SECURITY",
            action: "PASSWORD_CHANGE",
            targetId: user._id,
            targetName: user.username,
            summary: `${user.username} tự đổi mật khẩu`,
        });
        this.mail.owner(
            "Mật khẩu của bạn vừa được đổi",
            [
                `Mật khẩu tài khoản "${user.username}" vừa được đổi.`,
                "Các phiên đăng nhập khác đã bị đăng xuất.",
            ],
            [user.email, ...(await this.memberEmails(user._id))],
        );
        return this.omitPassword(res);
    }

    /** Email trên hồ sơ thành viên gắn với tài khoản (thường là địa chỉ thật, khác email tài khoản) */
    private async memberEmails(userId: string) {
        const rows = (await this.authModel.sequelize.query(
            'SELECT email FROM "Member" WHERE "userId" = :userId',
            { replacements: { userId }, type: QueryTypes.SELECT },
        )) as { email: string | null }[];
        return rows.map((row) => row.email);
    }

    async comparePassword(user: User, password: string) {
        return bcrypt.compare(password, user.password);
    }
}
