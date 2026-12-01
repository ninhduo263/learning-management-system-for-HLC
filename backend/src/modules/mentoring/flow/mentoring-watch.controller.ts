import { Authorization, ReqUser } from "@common/decorator/auth.decorator";
import { User } from "@module/user/entities/user.entity";
import { Body, Controller, Get, Param, Post, Put } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { MentoringWatchDto } from "./dto/mentoring-watch.dto";
import { MentoringWatchService } from "./mentoring-watch.service";

/**
 * Theo dõi trạng thái các cặp mentoring được chỉ định. Quyền kiểm tra trong service: quản lý chỉ Admin toàn cục và
 * Trưởng ban Mentoring; `mine` / `:id/board` cho người được chỉ định (chỉ đọc).
 */
@Controller("mentoring-watch")
@ApiTags("mentoring-watch")
@Authorization()
export class MentoringWatchController {
    constructor(private readonly watchService: MentoringWatchService) {}

    @Get("mine")
    mine(@ReqUser() user: User) {
        return this.watchService.mine(user);
    }

    @Get(":id/board")
    board(@ReqUser() user: User, @Param("id") id: string) {
        return this.watchService.board(user, id);
    }

    @Get()
    list(@ReqUser() user: User) {
        return this.watchService.list(user);
    }

    @Get(":id/history")
    history(@ReqUser() user: User, @Param("id") id: string) {
        return this.watchService.history(user, id);
    }

    @Post()
    create(@ReqUser() user: User, @Body() dto: MentoringWatchDto) {
        return this.watchService.create(user, dto);
    }

    @Put(":id")
    update(
        @ReqUser() user: User,
        @Param("id") id: string,
        @Body() dto: MentoringWatchDto,
    ) {
        return this.watchService.update(user, id, dto);
    }

    @Put(":id/end")
    end(@ReqUser() user: User, @Param("id") id: string) {
        return this.watchService.end(user, id);
    }
}
