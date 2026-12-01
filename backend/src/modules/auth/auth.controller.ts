import { BaseControllerFactory } from "@config/controller/base-controller-factory";
import { Controller } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { AuthConditionDto } from "./dto/auth-condition.dto";
import { Auth } from "./entities/auth.entity";

@Controller("auth")
@ApiTags("auth")
export class AuthController extends BaseControllerFactory(
    Auth,
    AuthConditionDto,
    Auth,
    Auth,
    {
        // Phiên đăng nhập do hệ thống quản lý: không sửa / xóa / xuất qua CRUD chung
        import: { enable: false },
        routes: {
            create: { enable: false },
            updateById: { enable: false },
            updateByIds: { enable: false },
            deleteById: { enable: false },
            deleteByIds: { enable: false },
            upsert: { enable: false },
            getOneOrUpsert: { enable: false },
            exportDefinition: { enable: false },
            exportXlsx: { enable: false },
        },
    },
) {
    constructor(private readonly authService: AuthService) {
        super(authService);
    }
}
