/** Loại nhóm: nhóm MTE (mentoring, học tập, quỹ của mentee) hoặc nhóm HLC Fund của MTO */
export enum GroupKind {
    MENTEE = "MENTEE",
    FUND = "FUND",
}

export enum DepartmentType {
    ACADEMIC = "ACADEMIC",
    FUND = "FUND",
    MENTORING = "MENTORING",
    GROUP = "GROUP",
    OTHER = "OTHER",
}

/**
 * Hành động gắn với vai trò. Nhóm 1 (GROUP_PERMISSIONS) tác động trong phạm vi nhóm: nhóm của người giữ
 * vai trò, hoặc mọi nhóm của loại nhóm được chọn (vai trò cấp ban, Position.scopeKinds).
 * Nhóm 2 (GLOBAL_PERMISSIONS) là quyền tách riêng ở cấp hệ thống.
 */
export enum RolePermission {
    /** Xem tiến độ nhóm */
    VIEW_PROGRESS = "VIEW_PROGRESS",
    /** Chấm recap MTE (chỉ nhóm MTE) */
    SCORE_RECAP = "SCORE_RECAP",
    /** Duyệt minh chứng quỹ */
    REVIEW_FUND = "REVIEW_FUND",
    /** Nộp hộ minh chứng quỹ */
    PROXY_FUND = "PROXY_FUND",
    /** Chốt kỳ phụ cấp */
    LOCK_PERIOD = "LOCK_PERIOD",
    /** Xác nhận đã chi (ghi khoản chi vào sổ quỹ): Admin toàn cục, Trưởng ban HLC Fund */
    CONFIRM_PAYOUT = "CONFIRM_PAYOUT",
    /** Sửa đơn giá, cộng / trừ điểm thủ công, bù chênh lệch (bắt buộc lý do, có nhật ký) */
    EDIT_POINTS = "EDIT_POINTS",
    /** Kế toán: chỉ xem và xuất bảng phụ cấp đã chốt */
    VIEW_PAYOUT = "VIEW_PAYOUT",
    /** Xuất dữ liệu cá nhân (số tài khoản, ngày sinh, địa chỉ...) */
    EXPORT_PERSONAL = "EXPORT_PERSONAL",
    /** Xem nhật ký thao tác */
    VIEW_ACTIVITY_LOG = "VIEW_ACTIVITY_LOG",
}

/** 5 quyền con động bên trong mỗi Module học tập (áp dụng cho mọi module đã có và mới tạo) */
export enum ModulePermission {
    /** Xem tiến độ nộp bài của module */
    VIEW_MODULE_PROGRESS = "VIEW_MODULE_PROGRESS",
    /** Duyệt & chấm điểm bài nộp của module */
    REVIEW_SUBMISSIONS = "REVIEW_SUBMISSIONS",
    /** Gán đối tượng tham gia module */
    MANAGE_AUDIENCE = "MANAGE_AUDIENCE",
    /** Sửa cấu hình form, chu kỳ & tiêu chí chấm của module */
    EDIT_MODULE_CONFIG = "EDIT_MODULE_CONFIG",
    /** Quản lý thư viện sách & tài liệu, link sách */
    MANAGE_LIBRARY = "MANAGE_LIBRARY",
}

export type ModuleDataScope = "ALL_MEMBERS" | "OWN_MTE_GROUPS";

export interface ModuleRoleGrant {
    /** "*" = áp dụng cho mọi module học tập (kể cả module tạo mới sau này); hoặc _id của 1 module cụ thể */
    moduleId: string;
    /** Các quyền con được bật trên module */
    permissions: ModulePermission[];
    /** ALL_MEMBERS = toàn bộ module; OWN_MTE_GROUPS = chỉ các nhóm MTE mà người đó đang phụ trách */
    scope: ModuleDataScope;
}

export const MODULE_PERMISSIONS: ModulePermission[] = [
    ModulePermission.VIEW_MODULE_PROGRESS,
    ModulePermission.REVIEW_SUBMISSIONS,
    ModulePermission.MANAGE_AUDIENCE,
    ModulePermission.EDIT_MODULE_CONFIG,
    ModulePermission.MANAGE_LIBRARY,
];

/** Gợi ý khi chỉ định mới Admin module toàn cục: Sửa cấu hình và Quản lý thư viện phải chủ động tích thêm */
export const SUGGESTED_MODULE_ADMIN_PERMISSIONS: ModulePermission[] = [
    ModulePermission.VIEW_MODULE_PROGRESS,
    ModulePermission.REVIEW_SUBMISSIONS,
    ModulePermission.MANAGE_AUDIENCE,
];

/** Quyền của Admin module toàn cục migrate từ dữ liệu cũ (trước khi tách quyền con) */
export const DEFAULT_FULL_MODULE_PERMISSIONS: ModulePermission[] = [
    ModulePermission.VIEW_MODULE_PROGRESS,
    ModulePermission.REVIEW_SUBMISSIONS,
    ModulePermission.MANAGE_AUDIENCE,
    ModulePermission.EDIT_MODULE_CONFIG,
];

/** Quyền mặc định khi gán phụ trách theo nhóm MTE của mình (chỉ xem tiến độ + chấm bài, tắt cấu hình & thư viện) */
export const DEFAULT_GROUP_MODULE_PERMISSIONS: ModulePermission[] = [
    ModulePermission.VIEW_MODULE_PROGRESS,
    ModulePermission.REVIEW_SUBMISSIONS,
];

export const MODULE_PERMISSION_LABEL: Record<ModulePermission, string> = {
    [ModulePermission.VIEW_MODULE_PROGRESS]: "Xem tiến độ nộp bài",
    [ModulePermission.REVIEW_SUBMISSIONS]: "Duyệt & chấm bài nộp",
    [ModulePermission.MANAGE_AUDIENCE]: "Gán đối tượng tham gia module",
    [ModulePermission.EDIT_MODULE_CONFIG]: "Sửa cấu hình form & tiêu chí module",
    [ModulePermission.MANAGE_LIBRARY]: "Quản lý thư viện sách & tài liệu, link sách",
};

/** Mã quyền ủy quyền tạm thời đối với module học tập trong nhóm MTE: MODULE_PERM:<PERMISSION>:<moduleId|*> */
export const MODULE_DELEGATION_PREFIX = "MODULE_PERM:";

export function formatDelegatedModulePerm(
    perm: ModulePermission,
    moduleId: string,
): string {
    return `${MODULE_DELEGATION_PREFIX}${perm}:${moduleId}`;
}

export function parseDelegatedModulePerm(
    raw: string,
): { permission: ModulePermission; moduleId: string } | null {
    if (!raw?.startsWith(MODULE_DELEGATION_PREFIX)) return null;
    const rest = raw.slice(MODULE_DELEGATION_PREFIX.length);
    const sep = rest.indexOf(":");
    if (sep <= 0) return null;
    const perm = rest.slice(0, sep) as ModulePermission;
    const moduleId = rest.slice(sep + 1);
    if (
        ![
            ModulePermission.VIEW_MODULE_PROGRESS,
            ModulePermission.REVIEW_SUBMISSIONS,
        ].includes(perm) ||
        !moduleId
    )
        return null;
    return { permission: perm, moduleId };
}

export const GROUP_PERMISSIONS: string[] = [
    RolePermission.VIEW_PROGRESS,
    RolePermission.SCORE_RECAP,
    RolePermission.REVIEW_FUND,
    RolePermission.PROXY_FUND,
];
export const GLOBAL_PERMISSIONS: string[] = [
    RolePermission.LOCK_PERIOD,
    RolePermission.CONFIRM_PAYOUT,
    RolePermission.EDIT_POINTS,
    RolePermission.VIEW_PAYOUT,
    RolePermission.EXPORT_PERSONAL,
    RolePermission.VIEW_ACTIVITY_LOG,
];
export const ROLE_PERMISSION_LABEL: Record<string, string> = {
    VIEW_PROGRESS: "Xem tiến độ",
    SCORE_RECAP: "Chấm / duyệt recap MTE",
    REVIEW_FUND: "Duyệt minh chứng quỹ",
    PROXY_FUND: "Nộp hộ minh chứng quỹ",
    LOCK_PERIOD: "Chốt kỳ phụ cấp",
    CONFIRM_PAYOUT: "Xác nhận đã chi (ghi sổ quỹ)",
    EDIT_POINTS: "Sửa đơn giá, điểm thủ công",
    VIEW_PAYOUT: "Xem, xuất bảng phụ cấp đã chốt",
    EXPORT_PERSONAL: "Xuất dữ liệu cá nhân",
    VIEW_ACTIVITY_LOG: "Xem nhật ký thao tác",
};
