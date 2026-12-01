import {
    AllowSystemRoles,
    Authorization,
    ReqUser,
    SuperAdminOnly,
} from "@common/decorator/auth.decorator";
import { SystemRole } from "@module/user/common/constant";
import { User } from "@module/user/entities/user.entity";
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
    AdminReasonDto,
    CreateAdminDto,
    ResetAdminPasswordDto,
} from "./admin-account.dto";
import { AdminAccountService } from "./admin-account.service";

@Controller("admin-accounts")
@ApiTags("admin-accounts")
@Authorization()
@AllowSystemRoles(SystemRole.ADMIN)
export class AdminAccountController {
    constructor(private readonly service: AdminAccountService) {}

    @Get("security-log")
    securityLog() {
        return this.service.securityLog();
    }

    @Get()
    @SuperAdminOnly()
    list() {
        return this.service.list();
    }

    @Post()
    @SuperAdminOnly()
    create(@ReqUser() user: User, @Body() dto: CreateAdminDto) {
        return this.service.create(user, dto);
    }

    @Post(":id/reset-password")
    @SuperAdminOnly()
    resetPassword(
        @ReqUser() user: User,
        @Param("id") id: string,
        @Body() dto: ResetAdminPasswordDto,
    ) {
        return this.service.resetPassword(user, id, dto.reason);
    }

    @Post(":id/disable")
    @SuperAdminOnly()
    disable(
        @ReqUser() user: User,
        @Param("id") id: string,
        @Body() dto: AdminReasonDto,
    ) {
        return this.service.setDisabled(user, id, true, dto.reason);
    }

    @Post(":id/enable")
    @SuperAdminOnly()
    enable(
        @ReqUser() user: User,
        @Param("id") id: string,
        @Body() dto: AdminReasonDto,
    ) {
        return this.service.setDisabled(user, id, false, dto.reason);
    }
}
