import {
    IsArray,
    IsIn,
    IsOptional,
    IsString,
} from "class-validator";
import {
    MODULE_PERMISSIONS,
    ModulePermission,
} from "@module/organization/common/constant";

export class ModuleAdminsDto {
    /** Danh sách thành viên giữ chức vụ "Admin module <tên>" (toàn bộ module) */
    @IsArray()
    @IsString({ each: true })
    @IsOptional()
    memberIds?: string[];

    /** Các quyền con được cấp cho chức vụ "Admin module <tên>" (toàn bộ module) */
    @IsArray()
    @IsIn(MODULE_PERMISSIONS, { each: true })
    @IsOptional()
    permissions?: ModulePermission[];

    /** Danh sách người (VD: một số Nhóm trưởng / Nhóm phó cụ thể) chỉ quản lý module này trong phạm vi nhóm MTE họ phụ trách */
    @IsArray()
    @IsString({ each: true })
    @IsOptional()
    groupMemberIds?: string[];

    /** Các quyền con được cấp cho nhóm người phụ trách theo nhóm MTE (mặc định: Xem tiến độ + Duyệt & chấm bài) */
    @IsArray()
    @IsIn(MODULE_PERMISSIONS, { each: true })
    @IsOptional()
    groupPermissions?: ModulePermission[];
}
