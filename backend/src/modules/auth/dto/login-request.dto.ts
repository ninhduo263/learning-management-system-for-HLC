import { User } from "@module/user/entities/user.entity";
import { PickType } from "@nestjs/swagger";
import { IsEnum, IsOptional, IsString, MaxLength } from "class-validator";
import { ClientPlatform } from "../common/constant";

export class LoginRequestDto extends PickType(User, ["username", "password"]) {
    @IsEnum(ClientPlatform)
    platform: ClientPlatform;

    /** Bắt buộc với Super Admin khẩn cấp: lý do sử dụng (ghi nhật ký) */
    @IsString()
    @MaxLength(500)
    @IsOptional()
    reason?: string;
}
