/* eslint-disable max-classes-per-file */
import { Equals, IsEmail, IsString, Matches, MaxLength } from "class-validator";

export class AdminReasonDto {
    @IsString()
    @Matches(/\S/, { message: "Nhập lý do" })
    @MaxLength(500)
    reason: string;
}

export class ResetAdminPasswordDto extends AdminReasonDto {
    @Equals(true, { message: "Cần xác nhận đã xác minh người yêu cầu" })
    verified: boolean;
}

export class CreateAdminDto extends AdminReasonDto {
    @Matches(/^[a-z0-9._-]{3,50}$/, {
        message: "Tên đăng nhập gồm chữ thường, số, dấu . _ - (3-50 ký tự)",
    })
    username: string;

    @IsEmail({}, { message: "Email không đúng định dạng" })
    email: string;

    @IsString()
    @Matches(/\S/, { message: "Nhập họ tên người sở hữu" })
    @MaxLength(255)
    fullname: string;
}
