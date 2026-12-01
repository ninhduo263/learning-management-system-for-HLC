import { RequestAuthData } from "@common/constant/class/request-auth-data";
import { ApiRecordResponse } from "@common/decorator/api.decorator";
import { ReqPayload, ReqUser } from "@common/decorator/auth.decorator";
import { BaseControllerFactory } from "@config/controller/base-controller-factory";
import { Body, Controller, Get, Put, Req } from "@nestjs/common";

import { ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import { ChangePasswordDto } from "../dto/change-password.dto";
import { User } from "../entities/user.entity";
import { UserService } from "../service/user.service";

@Controller("user")
@ApiTags("user")
export class UserController extends BaseControllerFactory<User>(
    User,
    null,
    null,
    null,
    {
        import: {
            enable: false,
        },
        routes: {
            // Không ghi tài khoản qua CRUD chung (tự nâng quyền, đặt mật khẩu người khác) và không xuất mã băm mật khẩu
            create: { enable: false },
            updateById: { enable: false },
            updateByIds: { enable: false },
            deleteById: { enable: false },
            deleteByIds: { enable: false },
            exportDefinition: { enable: false },
            exportXlsx: { enable: false },
            upsert: { enable: false },
            getOneOrUpsert: { enable: false },
        },
        dataPartition: {
            enable: true,
        },
    },
) {
    constructor(private readonly userService: UserService) {
        super(userService);
    }

    @Get("me")
    @ApiRecordResponse(User)
    // @UseAuditLog({
    //     action: "getMe",
    //     sourceId: "response.data._id",
    //     description:
    //         "{{uName}} lấy thông tin user của mình (_id: {{response.data._id}})",
    //     logResponse: true,
    // })
    async getMe(@Req() req: Request) {
        const authData = req.user as RequestAuthData;
        return this.userService.getMe(authData);
    }

    @Put("me/password")
    @ApiRecordResponse(User)
    async changePasswordMe(
        @ReqUser() user: User,
        @ReqPayload("auth") sessionId: string,
        @Body() dto: ChangePasswordDto,
    ) {
        return this.userService.changePasswordMe(user, dto, sessionId);
    }

    // @Get("test")
    // async test() {
    //     return this.userService.testUser();
    // }
}
