import { Type } from "class-transformer";
import {
    IsArray,
    IsBoolean,
    IsIn,
    IsNotEmpty,
    IsNumber,
    IsOptional,
    IsString,
    Matches,
    Max,
    MaxLength,
    Min,
    ValidateNested,
} from "class-validator";
import {
    MODULE_PERMISSIONS,
    ModuleDataScope,
    ModulePermission,
} from "../../common/constant";

export class ModuleRoleGrantDto {
    /** "*" = mọi module học tập (kể cả module mới tạo); hoặc UUID / _id của 1 module cụ thể */
    @IsString()
    @IsNotEmpty({ message: "Cần chọn module áp dụng" })
    moduleId: string;

    @IsArray()
    @IsIn(MODULE_PERMISSIONS, {
        each: true,
        message: "Quyền module không hợp lệ",
    })
    permissions: ModulePermission[];

    @IsIn(["ALL_MEMBERS", "OWN_MTE_GROUPS"], {
        message: "Phạm vi dữ liệu module không hợp lệ",
    })
    @IsOptional()
    scope?: ModuleDataScope;
}

export class RoleDto {
    /** Mã vai trò (chữ in hoa, số, _); không đổi được sau khi tạo */
    @Matches(/^[A-Z0-9_]{2,50}$/, {
        message: "Mã vai trò chỉ gồm chữ in hoa, số và dấu _",
    })
    @IsOptional()
    code?: string;

    @IsString()
    @IsNotEmpty({ message: "Cần nhập tên vai trò" })
    @MaxLength(255)
    name: string;

    /** Bắt buộc chọn: MENTEE (nhóm MTE), FUND (nhóm HLC Fund của MTO & thầy cô), BAN (chức vụ ban, không gắn nhóm) */
    @IsIn(["MENTEE", "FUND", "BAN"], { message: "Cần chọn loại nhóm áp dụng" })
    appliesTo: "MENTEE" | "FUND" | "BAN";

    @IsArray()
    @IsIn(
        [
            "VIEW_PROGRESS",
            "SCORE_RECAP",
            "REVIEW_FUND",
            "PROXY_FUND",
            "LOCK_PERIOD",
            "CONFIRM_PAYOUT",
            "EDIT_POINTS",
            "VIEW_PAYOUT",
            "EXPORT_PERSONAL",
            "VIEW_ACTIVITY_LOG",
        ],
        { each: true, message: "Quyền không hợp lệ" },
    )
    @IsOptional()
    permissions?: string[];

    @Type(() => Number)
    @IsNumber({}, { message: "Điểm phụ cấp phải là số" })
    @Min(0, { message: "Điểm phụ cấp không được âm" })
    @Max(100)
    @IsOptional()
    allowancePoints?: number;

    @Type(() => Number)
    @IsNumber({}, { message: "Điểm thưởng phải là số" })
    @Min(0, { message: "Điểm thưởng không được âm" })
    @Max(100)
    @IsOptional()
    bonusPoints?: number;

    /** Vai trò quản trị hệ thống: FUND | MENTORING | POINT | LEARNING | MENTEE | LEARNING_MODULE */
    @IsIn([
        "FUND",
        "MENTORING",
        "POINT",
        "LEARNING",
        "MENTEE",
        "LEARNING_MODULE",
        null,
        "",
    ])
    @IsOptional()
    adminScope?: string | null;

    /** Vai trò cấp ban: quyền theo nhóm áp dụng cho mọi nhóm của các loại này */
    @IsArray()
    @IsIn(["MENTEE", "FUND"], { each: true })
    @IsOptional()
    scopeKinds?: string[];

    /** Quyền quản lý động trên các module học tập (áp dụng cho cả chức vụ nhóm MTE, chức vụ Ban và chức vụ Admin module) */
    @ValidateNested({ each: true })
    @Type(() => ModuleRoleGrantDto)
    @IsArray()
    @IsOptional()
    modulePermissions?: ModuleRoleGrantDto[];

    @IsString()
    @IsOptional()
    description?: string;

    @Type(() => Number)
    @IsNumber()
    @IsOptional()
    sortOrder?: number;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}
