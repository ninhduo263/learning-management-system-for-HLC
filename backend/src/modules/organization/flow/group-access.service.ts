import { vnDateKey } from "@common/utils/vn-date.util";
import { LearningModuleModel } from "@module/learning/models/learning-module.model";
import { RECAP_MODULE_CODE } from "@module/learning/common/constant";
import { MemberModel } from "@module/member/models/member.model";
import { TimeService } from "@module/time/time.service";
import { SystemRole } from "@module/user/common/constant";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op } from "sequelize";
import { ApiError } from "@config/exception/api-error";
import { AdminPermissionModel } from "@module/permission/models/admin-permission.model";
import {
    AdminScope,
    SCOPE_IMPLIES,
    SCOPE_WRITE_IMPLIES,
} from "@module/permission/common/constant";
import {
    DEFAULT_FULL_MODULE_PERMISSIONS,
    DepartmentType,
    GLOBAL_PERMISSIONS,
    GROUP_PERMISSIONS,
    GroupKind,
    MODULE_PERMISSIONS,
    MODULE_PERMISSION_LABEL,
    ModuleDataScope,
    ModulePermission,
    ModuleRoleGrant,
    ROLE_PERMISSION_LABEL,
    RolePermission,
    formatDelegatedModulePerm,
    parseDelegatedModulePerm,
} from "../common/constant";
import { GroupDelegationModel } from "../models/group-delegation.model";
import { DepartmentModel } from "../models/department.model";
import { GroupMembershipModel } from "../models/group-membership.model";
import { MemberPositionModel } from "../models/member-position.model";
import { PositionModel } from "../models/position.model";

/** Mã vai trò Leader / Phó nhóm mặc định theo loại nhóm */
export const KIND_ROLE_CODES: Record<
    GroupKind,
    { leader: string; deputy: string }
> = {
    [GroupKind.MENTEE]: { leader: "LEADER", deputy: "PHO_LEADER" },
    [GroupKind.FUND]: { leader: "FUND_LEADER", deputy: "FUND_PHO_LEADER" },
};
const LEADER_CODES = Object.values(KIND_ROLE_CODES).map((item) => item.leader);
const DEPUTY_CODES = Object.values(KIND_ROLE_CODES).map((item) => item.deputy);

export type GroupRole = "LEADER" | "DEPUTY";

export interface DelegatablePermissionOption {
    value: string;
    label: string;
}

export interface LeaderGroup {
    _id: string;
    code: string;
    name: string;
    /** Vai trò chuẩn hóa để hiển thị (LEADER / DEPUTY / mã vai trò khác) */
    role: string;
    roleCode: string;
    roleName: string;
    groupKind: GroupKind;
    permissions: string[];
    /** Danh sách quyền (kèm nhãn hiển thị) mà người giữ vai trò tại nhóm này có thể ủy quyền lại */
    permissionOptions?: DelegatablePermissionOption[];
    /** Có quyền chấm/duyệt (SCORE_RECAP hoặc REVIEW_FUND) */
    canReview: boolean;
    /** Quyền chỉ có nhờ ủy quyền: quyền -> người ủy quyền (thao tác ghi "làm thay cho") */
    delegatedFrom?: Record<string, { memberId: string; name: string }>;
    /** Nguồn quyền: GROUP (vai trò trong nhóm), BAN (vai trò cấp ban theo loại nhóm), DELEGATION */
    source?: "GROUP" | "BAN" | "DELEGATION";
}

/** Quyền thực tế của người dùng trên 1 module học tập cụ thể */
export interface EffectiveModuleAccess {
    moduleId: string;
    permissions: ModulePermission[];
    /**
     * Phạm vi thành viên của TỪNG quyền trong `permissions` (không gộp chung cả module, nếu không quyền này sẽ mở rộng
     * phạm vi của quyền kia):
     * - null = toàn bộ thành viên thuộc đối tượng module (ALL_MEMBERS)
     * - string[] = chỉ thành viên thuộc các nhóm MTE này (OWN_MTE_GROUPS)
     * Dùng `moduleGroupScope` để đọc.
     */
    groupIdsByPermission: Partial<Record<ModulePermission, string[] | null>>;
    /** groupId -> người ủy quyền (nếu quyền duyệt ở nhóm đó có được nhờ ủy quyền tạm thời) */
    delegatedReviewByGroup?: Record<string, { memberId: string; name: string }>;
}

/** Phạm vi quản trị cấp ban (Trưởng ban HLC Fund, Mentoring, MTE, Học tập) */
const DEPARTMENT_HEAD_SCOPES: string[] = [
    AdminScope.FUND,
    AdminScope.MENTORING,
    AdminScope.MENTEE,
    AdminScope.LEARNING,
];

export interface Capabilities {
    superAdmin: boolean;
    memberId: string | null;
    /** Phạm vi quản trị để XEM (đã gồm phạm vi được bao hàm, kể cả phạm vi chỉ xem) */
    scopes: Set<string>;
    /** Phạm vi có quyền GHI (POST / PUT / PATCH / DELETE qua các API CRUD chung) */
    writeScopes: Set<string>;
    /** Hành động cấp hệ thống (GLOBAL_PERMISSIONS) */
    actions: Set<string>;
    /** Module học tập được quản lý: null = mọi module (Admin toàn cục, Trưởng ban Học tập); còn lại là danh sách _id */
    moduleIds: string[] | null;
    /** Bản đồ quyền chi tiết theo từng moduleId */
    moduleAccess: Record<string, EffectiveModuleAccess>;
    /** Có quyền quản trị Thư viện sách & tài liệu (thêm/sửa/xóa/nhập/xuất) */
    canManageLibrary: boolean;
    /** Có quyền tạo mới module và chỉ định Admin module */
    canCreateModule: boolean;
    /** Là Trưởng ban (HLC Fund, Mentoring, MTE, Học tập) */
    departmentHead: boolean;
}

/** Phạm vi người duyệt: isAdmin = toàn quyền */
export interface ReviewerScope {
    isAdmin: boolean;
    memberId: string | null;
    groupIds: string[];
    memberIds: Set<string>;
    /** Nhóm có quyền (kèm nguồn quyền, ủy quyền) */
    groups?: LeaderGroup[];
}

/** Thao tác dùng quyền được ủy quyền ở nhóm: trả người ủy quyền để ghi "làm thay cho" */
export function onBehalfOf(
    scope: ReviewerScope,
    groupId: string | null | undefined,
    permission: string,
) {
    if (!groupId) return null;
    return (
        scope.groups?.find((group) => group._id === groupId)?.delegatedFrom?.[
            permission
        ] ?? null
    );
}

/** Phạm vi của 1 quyền trên module: null = mọi thành viên; mảng = các nhóm MTE (rỗng = không được xem ai) */
export function moduleGroupScope(
    access: EffectiveModuleAccess | undefined,
    permission: ModulePermission,
): string[] | null {
    if (!access?.permissions.includes(permission)) return [];
    const scope = access.groupIdsByPermission[permission];
    return scope === undefined ? [] : scope;
}

/** Quyền con và phạm vi đang cấu hình của chức vụ gắn với 1 module (giữ phạm vi kể cả khi đã tắt hết quyền con) */
export function moduleRoleConfigOf(
    position: Pick<PositionModel, "moduleId" | "modulePermissions">,
    defaultScope: ModuleDataScope = "ALL_MEMBERS",
): { permissions: ModulePermission[]; scope: ModuleDataScope } {
    const grant = effectiveModuleGrantsOfPosition(position)[0];
    if (grant) return { permissions: grant.permissions, scope: grant.scope };
    return {
        permissions: [],
        scope: position.modulePermissions?.[0]?.scope ?? defaultScope,
    };
}

/** Chuẩn hóa cấu hình quyền module trên 1 chức vụ (tương thích ngược với chức vụ Admin module cũ chưa có modulePermissions) */
export function effectiveModuleGrantsOfPosition(
    position: Pick<PositionModel, "moduleId" | "modulePermissions">,
): ModuleRoleGrant[] {
    // Chỉ null / undefined mới là dữ liệu cũ; mảng rỗng nghĩa là đã chủ động tắt hết quyền
    if (Array.isArray(position.modulePermissions)) {
        return position.modulePermissions
            .filter(
                (item) =>
                    item?.moduleId &&
                    Array.isArray(item.permissions) &&
                    item.permissions.length > 0,
            )
            .map((item) => ({
                moduleId: item.moduleId,
                permissions: item.permissions.filter((p) =>
                    MODULE_PERMISSIONS.includes(p as ModulePermission),
                ) as ModulePermission[],
                scope: (item.scope === "OWN_MTE_GROUPS"
                    ? "OWN_MTE_GROUPS"
                    : "ALL_MEMBERS") as ModuleDataScope,
            }))
            .filter((item) => item.permissions.length > 0);
    }
    if (position.moduleId) {
        return [
            {
                moduleId: position.moduleId,
                permissions: [...DEFAULT_FULL_MODULE_PERMISSIONS],
                scope: "ALL_MEMBERS",
            },
        ];
    }
    return [];
}

/**
 * Tra cứu nhóm và vai trò. Quyền hạn của người giữ chức lấy từ cấu hình vai trò (Position.permissions & Position.modulePermissions);
 * chức vụ có thời gian hiệu lực (startDate .. endDate, tính cả 2 đầu).
 */
@Injectable()
export class GroupAccessService {
    constructor(
        private readonly timeService: TimeService,
        @InjectModel(DepartmentModel)
        private readonly departmentModel: typeof DepartmentModel,
        @InjectModel(PositionModel)
        private readonly positionModel: typeof PositionModel,
        @InjectModel(MemberPositionModel)
        private readonly memberPositionModel: typeof MemberPositionModel,
        @InjectModel(GroupMembershipModel)
        private readonly membershipModel: typeof GroupMembershipModel,
        @InjectModel(MemberModel)
        private readonly memberModel: typeof MemberModel,
        @InjectModel(AdminPermissionModel)
        private readonly permissionModel: typeof AdminPermissionModel,
        @InjectModel(GroupDelegationModel)
        private readonly delegationModel: typeof GroupDelegationModel,
        @InjectModel(LearningModuleModel)
        private readonly moduleModel: typeof LearningModuleModel,
    ) {}

    today() {
        return vnDateKey(this.timeService.now());
    }

    /** Danh sách các module học tập thường (không tính MENTORING_RECAP) */
    async nonRecapModules() {
        const rows = await this.moduleModel.findAll({
            order: [
                ["sortOrder", "ASC"],
                ["code", "ASC"],
            ],
            raw: true,
        });
        return rows.filter((row) => row.code !== RECAP_MODULE_CODE);
    }

    /** Giải mã nhãn tiếng Việt của mã quyền (gồm cả quyền nhóm cố định và quyền ủy quyền module động) */
    async permissionLabelMap(): Promise<Record<string, string>> {
        const labels: Record<string, string> = { ...ROLE_PERMISSION_LABEL };
        const modules = await this.nonRecapModules();
        for (const mod of modules) {
            for (const perm of [
                ModulePermission.VIEW_MODULE_PROGRESS,
                ModulePermission.REVIEW_SUBMISSIONS,
            ]) {
                const code = formatDelegatedModulePerm(perm, mod._id);
                labels[code] = `${MODULE_PERMISSION_LABEL[perm]} · ${mod.name}`;
            }
        }
        return labels;
    }

    /** Vai trò Leader / Phó mặc định của loại nhóm */
    async positionIds(kind: GroupKind | string = GroupKind.MENTEE) {
        const codes =
            KIND_ROLE_CODES[kind as GroupKind] ??
            KIND_ROLE_CODES[GroupKind.MENTEE];
        const positions = await this.positionModel.findAll({
            where: { code: [codes.leader, codes.deputy] },
            raw: true,
        });
        return {
            leader: positions.find((item) => item.code === codes.leader)?._id,
            deputy: positions.find((item) => item.code === codes.deputy)?._id,
        };
    }

    async groups(includeInactive = false, kind?: GroupKind) {
        return this.departmentModel.findAll({
            where: {
                type: DepartmentType.GROUP,
                ...(kind && { groupKind: kind }),
                ...(!includeInactive && { isActive: true }),
            },
            order: [["code", "ASC"]],
            raw: true,
        });
    }

    /**
     * Người đang giữ chức hôm nay. Mỗi (ban/nhóm, vai trò) chỉ 1 người: bản ghi bắt đầu muộn nhất (ngày bàn giao: người
     * mới giữ quyền). Riêng chức vụ gắn với module học tập (Position.moduleId) được nhiều người cùng giữ.
     */
    async activeHolders(
        where: { departmentId?: string[]; memberId?: string } = {},
    ) {
        const today = this.today();
        const rows = await this.memberPositionModel.findAll({
            where: {
                ...(where.departmentId && { departmentId: where.departmentId }),
                startDate: { [Op.lte]: today },
                [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
            },
            order: [
                ["startDate", "DESC"],
                ["createdAt", "DESC"],
            ],
            raw: true,
        });
        const positions = new Map(
            (rows.length
                ? await this.positionModel.findAll({
                      where: {
                          _id: [...new Set(rows.map((row) => row.positionId))],
                      },
                      raw: true,
                  })
                : []
            ).map((item) => [item._id, item]),
        );
        const seen = new Set<string>();
        const holders = rows.filter((row) => {
            // "Admin module ...", "Phụ trách nhóm MTE · ...": nhiều người cùng giữ
            if (positions.get(row.positionId)?.moduleId) return true;
            const key = `${row.departmentId}|${row.positionId}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        return holders
            .filter((row) => !where.memberId || row.memberId === where.memberId)
            .map((row) => ({ ...row, position: positions.get(row.positionId) }))
            .filter((row) => row.position && row.position.isActive !== false);
    }

    /** groupId -> Leader, Phó nhóm và mọi người giữ vai trò hôm nay */
    async leadersOf(groupIds: string[]) {
        const holders = groupIds.length
            ? await this.activeHolders({ departmentId: groupIds })
            : [];
        const result = new Map<
            string,
            {
                leaderId: string | null;
                deputyId: string | null;
                holders: {
                    memberId: string;
                    roleCode: string;
                    roleName: string;
                }[];
            }
        >();
        for (const groupId of groupIds) {
            const own = holders.filter((row) => row.departmentId === groupId);
            result.set(groupId, {
                leaderId:
                    own.find((row) => LEADER_CODES.includes(row.position.code))
                        ?.memberId ?? null,
                deputyId:
                    own.find((row) => DEPUTY_CODES.includes(row.position.code))
                        ?.memberId ?? null,
                holders: own.map((row) => ({
                    memberId: row.memberId,
                    roleCode: row.position.code,
                    roleName: row.position.name,
                })),
            });
        }
        return result;
    }

    /** Thành viên hiện tại của các nhóm */
    async currentMemberships(groupIds?: string[]) {
        if (groupIds && !groupIds.length) return [];
        return this.membershipModel.findAll({
            where: { endDate: null, ...(groupIds && { groupId: groupIds }) },
            raw: true,
        });
    }

    /** Nhóm hiện tại của thành viên (theo loại nhóm nếu truyền kind) */
    async groupOfMember(memberId: string, kind?: GroupKind) {
        const rows = await this.membershipModel.findAll({
            where: { memberId, endDate: null },
            raw: true,
        });
        if (!rows.length) return null;
        if (!kind) return rows[0].groupId;
        const group = await this.departmentModel.findOne({
            where: { _id: rows.map((row) => row.groupId), groupKind: kind },
            raw: true,
        });
        return group?._id ?? null;
    }

    /**
     * Nhóm mà thành viên có quyền, gộp từ 3 nguồn (mỗi nguồn chỉ tác động trong phạm vi của nó):
     * 1. Vai trò trong nhóm (Leader, Phó nhóm...) - đúng loại nhóm của vai trò;
     * 2. Vai trò cấp ban có scopeKinds (ví dụ Phó ban MTE: mọi nhóm MTE), Trưởng ban MTE (adminScope MENTEE:
     *    mọi nhóm MTE, đủ quyền nhóm);
     * 3. Ủy quyền tạm thời còn hiệu lực: tập con quyền của người ủy quyền trong nhóm đó (bao gồm cả quyền chấm bài module).
     */
    async leadershipOf(
        memberId: string,
        includeDelegations = true,
    ): Promise<LeaderGroup[]> {
        const [holders, allGroups, learningModules] = await Promise.all([
            this.activeHolders({ memberId }),
            this.departmentModel.findAll({
                where: { type: DepartmentType.GROUP, isActive: true },
                order: [["code", "ASC"]],
                raw: true,
            }),
            this.nonRecapModules(),
        ]);
        const result = new Map<string, LeaderGroup>();
        const groups = new Map(allGroups.map((group) => [group._id, group]));
        const moduleNameMap = new Map(
            learningModules.map((mod) => [mod._id, mod.name]),
        );

        const expandGrantsToDelegatable = (
            grants: ModuleRoleGrant[],
        ): string[] => {
            const codes: string[] = [];
            for (const grant of grants) {
                const targetIds =
                    grant.moduleId === "*"
                        ? learningModules.map((m) => m._id)
                        : moduleNameMap.has(grant.moduleId)
                          ? [grant.moduleId]
                          : [];
                for (const modId of targetIds) {
                    for (const perm of grant.permissions) {
                        if (
                            perm === ModulePermission.VIEW_MODULE_PROGRESS ||
                            perm === ModulePermission.REVIEW_SUBMISSIONS
                        ) {
                            codes.push(formatDelegatedModulePerm(perm, modId));
                        }
                    }
                }
            }
            return [...new Set(codes)];
        };

        // Các quyền module gắn ở cấp Ban (ví dụ Chỉ định Admin module theo nhóm MTE phụ trách) áp dụng cho mọi nhóm MTE mà người này đang làm quản lý
        const banLevelModuleDelegatables: string[] = [];
        for (const holder of holders) {
            if (!groups.has(holder.departmentId)) {
                const grants = effectiveModuleGrantsOfPosition(holder.position);
                banLevelModuleDelegatables.push(
                    ...expandGrantsToDelegatable(grants),
                );
                if (
                    holder.position.adminScope === AdminScope.MENTEE ||
                    holder.position.adminScope === AdminScope.LEARNING
                ) {
                    for (const mod of learningModules) {
                        banLevelModuleDelegatables.push(
                            formatDelegatedModulePerm(
                                ModulePermission.VIEW_MODULE_PROGRESS,
                                mod._id,
                            ),
                            formatDelegatedModulePerm(
                                ModulePermission.REVIEW_SUBMISSIONS,
                                mod._id,
                            ),
                        );
                    }
                }
            }
        }

        const merge = (
            group: DepartmentModel,
            role: { code: string; name: string },
            permissions: string[],
            source: "GROUP" | "BAN" | "DELEGATION",
            delegator?: { memberId: string; name: string },
        ) => {
            const kind = (group.groupKind ?? GroupKind.MENTEE) as GroupKind;
            const groupPerms = permissions.filter((item) => {
                if (GROUP_PERMISSIONS.includes(item)) {
                    return (
                        item !== RolePermission.SCORE_RECAP ||
                        kind === GroupKind.MENTEE
                    );
                }
                const parsedMod = parseDelegatedModulePerm(item);
                if (parsedMod) {
                    return (
                        kind === GroupKind.MENTEE &&
                        moduleNameMap.has(parsedMod.moduleId)
                    );
                }
                return false;
            });
            if (!groupPerms.length && source !== "GROUP") return;
            const existing = result.get(group._id);
            const roleKey = LEADER_CODES.includes(role.code)
                ? "LEADER"
                : DEPUTY_CODES.includes(role.code)
                  ? "DEPUTY"
                  : role.code;
            const delegatedFrom = { ...(existing?.delegatedFrom ?? {}) };
            for (const item of groupPerms) {
                if (source === "DELEGATION" && delegator) {
                    if (!existing?.permissions.includes(item))
                        delegatedFrom[item] = delegator;
                } else delete delegatedFrom[item];
            }
            const merged = [
                ...new Set([...(existing?.permissions ?? []), ...groupPerms]),
            ];
            result.set(group._id, {
                _id: group._id,
                code: group.code,
                name: group.name,
                role:
                    existing && existing.role === "LEADER"
                        ? "LEADER"
                        : (existing?.role ?? roleKey),
                roleCode: existing?.roleCode ?? role.code,
                roleName: existing
                    ? existing.roleName.includes(role.name)
                        ? existing.roleName
                        : `${existing.roleName}, ${role.name}`
                    : role.name,
                groupKind: kind,
                permissions: merged,
                canReview:
                    merged.includes(RolePermission.SCORE_RECAP) ||
                    merged.includes(RolePermission.REVIEW_FUND) ||
                    merged.some(
                        (p) =>
                            parseDelegatedModulePerm(p)?.permission ===
                            ModulePermission.REVIEW_SUBMISSIONS,
                    ),
                ...(Object.keys(delegatedFrom).length && { delegatedFrom }),
                source:
                    existing?.source === "GROUP" || source === "GROUP"
                        ? "GROUP"
                        : (existing?.source ?? source),
            });
        };

        for (const holder of holders) {
            const group = groups.get(holder.departmentId);
            const permissions = (holder.position.permissions ?? []) as string[];
            const roleModulePerms = expandGrantsToDelegatable(
                effectiveModuleGrantsOfPosition(holder.position),
            );
            if (group) {
                const kind = group.groupKind ?? GroupKind.MENTEE;
                if (
                    holder.position.groupKind &&
                    holder.position.groupKind !== kind
                )
                    continue;
                const combinedPerms =
                    kind === GroupKind.MENTEE
                        ? [
                              ...permissions,
                              ...roleModulePerms,
                              ...banLevelModuleDelegatables,
                          ]
                        : permissions;
                merge(group, holder.position, combinedPerms, "GROUP");
                continue;
            }
            // Vai trò cấp ban
            const kinds = new Set<string>(
                (holder.position.scopeKinds ?? []) as string[],
            );
            let perms = [...permissions, ...roleModulePerms];
            if (holder.position.adminScope === AdminScope.MENTEE) {
                kinds.add(GroupKind.MENTEE);
                perms = [
                    ...new Set([
                        ...perms,
                        ...GROUP_PERMISSIONS,
                        ...banLevelModuleDelegatables,
                    ]),
                ];
            }
            if (!kinds.size) continue;
            for (const grp of allGroups)
                if (kinds.has(grp.groupKind ?? GroupKind.MENTEE))
                    merge(grp, holder.position, perms, "BAN");
        }

        if (includeDelegations) {
            const today = this.today();
            const delegations = await this.delegationModel.findAll({
                where: {
                    toMemberId: memberId,
                    revokedAt: null,
                    startDate: { [Op.lte]: today },
                    endDate: { [Op.gte]: today },
                },
                raw: true,
            });
            for (const row of delegations) {
                const group = groups.get(row.groupId);
                if (!group) continue;
                const own = (
                    await this.leadershipOf(row.fromMemberId, false)
                ).find((item) => item._id === row.groupId);
                if (!own) continue;
                const from = await this.memberModel.findByPk(row.fromMemberId, {
                    raw: true,
                });
                merge(
                    group,
                    { code: "DELEGATE", name: "Được ủy quyền" },
                    (row.permissions ?? []).filter((item) =>
                        own.permissions.includes(item),
                    ),
                    "DELEGATION",
                    {
                        memberId: row.fromMemberId,
                        name: from?.fullName ?? row.fromMemberId,
                    },
                );
            }
        }

        const labelOf = (permCode: string): string => {
            if (ROLE_PERMISSION_LABEL[permCode])
                return ROLE_PERMISSION_LABEL[permCode];
            const parsed = parseDelegatedModulePerm(permCode);
            if (parsed) {
                const modName =
                    moduleNameMap.get(parsed.moduleId) ?? parsed.moduleId;
                return `${MODULE_PERMISSION_LABEL[parsed.permission]} · ${modName}`;
            }
            return permCode;
        };

        return [...result.values()].map((item) => ({
            ...item,
            permissionOptions: item.permissions.map((value) => ({
                value,
                label: labelOf(value),
            })),
        }));
    }

    /** Quyền quản trị hệ thống có được từ vai trò đang giữ (Position.adminScope) */
    async adminScopesOf(memberId: string) {
        return [
            ...new Set(
                (await this.activeHolders({ memberId }))
                    .map((row) => row.position.adminScope)
                    .filter(Boolean),
            ),
        ] as string[];
    }

    /**
     * Quyền tổng hợp của tài khoản, bao gồm cả bản đồ quyền động trên từng module học tập (`moduleAccess`)
     * và quyền quản lý thư viện (`canManageLibrary`).
     */
    async capabilities(user: Pick<User, "_id" | "systemRole">) {
        const all = Object.values(AdminScope) as string[];
        const allModules = await this.moduleModel.findAll({
            order: [
                ["sortOrder", "ASC"],
                ["code", "ASC"],
            ],
            raw: true,
        });
        const nonRecapIds = allModules
            .filter((m) => m.code !== RECAP_MODULE_CODE)
            .map((m) => m._id);

        if (user.systemRole === SystemRole.ADMIN) {
            const fullAccess: Record<string, EffectiveModuleAccess> = {};
            for (const mod of allModules) {
                fullAccess[mod._id] = {
                    moduleId: mod._id,
                    permissions: [...MODULE_PERMISSIONS],
                    groupIdsByPermission: Object.fromEntries(
                        MODULE_PERMISSIONS.map((perm) => [perm, null]),
                    ),
                };
            }
            return {
                superAdmin: true,
                memberId: null,
                scopes: new Set(all),
                writeScopes: new Set(all),
                actions: new Set(GLOBAL_PERMISSIONS),
                moduleIds: null,
                moduleAccess: fullAccess,
                canManageLibrary: true,
                canCreateModule: true,
                departmentHead: true,
            } as Capabilities;
        }

        const grants = await this.permissionModel.findAll({
            where: { userId: user._id },
            raw: true,
        });
        const member = await this.memberOfUser(user);
        const [holders, allGroups, leaderGroups] = await Promise.all([
            member ? this.activeHolders({ memberId: member._id }) : [],
            this.departmentModel.findAll({
                where: { type: DepartmentType.GROUP, isActive: true },
                raw: true,
            }),
            member ? this.leadershipOf(member._id, true) : [],
        ]);
        const groupMap = new Map(allGroups.map((g) => [g._id, g]));
        const ownManagedMteGroupIds = leaderGroups
            .filter(
                (g) =>
                    g.groupKind === GroupKind.MENTEE &&
                    (g.source === "GROUP" || g.source === "BAN"),
            )
            .map((g) => g._id);

        const directScopes = new Set<string>([
            ...grants.map((row) => row.scope as string),
            ...holders
                .map((row) => row.position.adminScope)
                .filter(
                    (s): s is string =>
                        Boolean(s) && s !== AdminScope.LEARNING_MODULE,
                ),
        ]);
        const scopes = new Set<string>(directScopes);
        for (const scope of [...scopes])
            for (const implied of SCOPE_IMPLIES[scope] ?? [])
                scopes.add(implied);

        const actions = new Set<string>(
            holders.flatMap((row) =>
                ((row.position.permissions ?? []) as string[]).filter((item) =>
                    GLOBAL_PERMISSIONS.includes(item),
                ),
            ),
        );
        if (
            directScopes.has(AdminScope.FUND) ||
            directScopes.has(AdminScope.POINT)
        ) {
            for (const item of [
                RolePermission.LOCK_PERIOD,
                RolePermission.EDIT_POINTS,
                RolePermission.VIEW_PAYOUT,
                RolePermission.CONFIRM_PAYOUT,
            ])
                actions.add(item);
        }
        if (scopes.has(AdminScope.MENTEE))
            actions.add(RolePermission.VIEW_PAYOUT);
        if (
            actions.has(RolePermission.CONFIRM_PAYOUT) ||
            actions.has(RolePermission.LOCK_PERIOD) ||
            actions.has(RolePermission.EDIT_POINTS) ||
            actions.has(RolePermission.VIEW_PAYOUT)
        )
            scopes.add(AdminScope.POINT);

        // ---- Tính toán quyền chi tiết trên từng module học tập ----
        const accMap = new Map<
            string,
            {
                /** Quyền -> null = mọi thành viên; Set = các nhóm MTE được phép */
                perms: Map<ModulePermission, Set<string> | null>;
                delegatedReviewByGroup: Record<
                    string,
                    { memberId: string; name: string }
                >;
            }
        >();
        const ensureEntry = (modId: string) => {
            let entry = accMap.get(modId);
            if (!entry) {
                entry = {
                    perms: new Map(),
                    delegatedReviewByGroup: {},
                };
                accMap.set(modId, entry);
            }
            return entry;
        };
        /** Cấp 1 quyền con kèm phạm vi của riêng quyền đó: null = mọi thành viên, mảng = các nhóm MTE (gộp dần) */
        const grantPerm = (
            modId: string,
            perm: ModulePermission,
            groupIds: string[] | null,
        ) => {
            const entry = ensureEntry(modId);
            const current = entry.perms.get(perm);
            if (groupIds === null || current === null)
                entry.perms.set(perm, null);
            else
                entry.perms.set(
                    perm,
                    new Set([...(current ?? []), ...groupIds]),
                );
        };

        let canManageLibrary = false;
        const isLearningHead = directScopes.has(AdminScope.LEARNING);
        const isMenteeHead = directScopes.has(AdminScope.MENTEE);

        // 1. Trưởng ban Học tập: toàn quyền trên mọi module + thư viện
        if (isLearningHead) {
            canManageLibrary = true;
            for (const mod of allModules)
                for (const p of MODULE_PERMISSIONS) grantPerm(mod._id, p, null);
        }

        // 2. Trưởng ban MTE: xem tiến độ & chấm bài trên mọi nhóm MTE (không sửa cấu hình / thư viện trừ khi cấp thêm)
        if (isMenteeHead) {
            for (const mod of allModules) {
                grantPerm(mod._id, ModulePermission.VIEW_MODULE_PROGRESS, null);
                grantPerm(mod._id, ModulePermission.REVIEW_SUBMISSIONS, null);
            }
        }

        // 3. Quyền cấp trực tiếp trong bảng AdminPermission (tương thích dữ liệu cũ)
        for (const grantRow of grants) {
            if (
                grantRow.scope === AdminScope.LEARNING_MODULE &&
                grantRow.moduleId
            ) {
                for (const p of DEFAULT_FULL_MODULE_PERMISSIONS)
                    grantPerm(grantRow.moduleId, p, null);
            }
        }

        // 4. Từ tất cả chức vụ đang giữ (Position.modulePermissions / Position.moduleId)
        for (const holder of holders) {
            const modGrants = effectiveModuleGrantsOfPosition(holder.position);
            if (!modGrants.length) continue;
            const holderGroup = groupMap.get(holder.departmentId);
            for (const mg of modGrants) {
                if (mg.permissions.includes(ModulePermission.MANAGE_LIBRARY)) {
                    canManageLibrary = true;
                }
                const targetModIds =
                    mg.moduleId === "*" ? nonRecapIds : [mg.moduleId];
                // Phạm vi nhóm MTE của mình:
                // - Nếu chức vụ gán trực tiếp ở 1 nhóm MTE cụ thể -> thêm đúng nhóm MTE đó (giữ nhiều nhóm sẽ tự gộp đủ)
                // - Nếu chức vụ gán ở cấp Ban (VD: Phụ trách module theo nhóm MTE) -> gộp tất cả các nhóm MTE người này phụ trách
                const ownGroupIds =
                    holderGroup &&
                    (holderGroup.groupKind ?? GroupKind.MENTEE) ===
                        GroupKind.MENTEE
                        ? [holderGroup._id]
                        : ownManagedMteGroupIds;
                const grantScope =
                    mg.scope === "ALL_MEMBERS" ? null : ownGroupIds;
                for (const modId of targetModIds)
                    for (const p of mg.permissions)
                        grantPerm(modId, p, grantScope);
            }
        }

        // 5. Từ ủy quyền tạm thời ở các nhóm MTE (GroupDelegation)
        for (const lg of leaderGroups) {
            if (lg.groupKind !== GroupKind.MENTEE) continue;
            for (const permCode of lg.permissions) {
                const parsed = parseDelegatedModulePerm(permCode);
                if (!parsed) continue;
                const entry = ensureEntry(parsed.moduleId);
                grantPerm(parsed.moduleId, parsed.permission, [lg._id]);
                if (
                    parsed.permission === ModulePermission.REVIEW_SUBMISSIONS &&
                    lg.delegatedFrom?.[permCode]
                ) {
                    entry.delegatedReviewByGroup[lg._id] =
                        lg.delegatedFrom[permCode];
                }
            }
        }

        // 6. Module MENTORING_RECAP: nếu người dùng có quyền xem/chấm recap ở ít nhất 1 nhóm MTE (hoặc MENTORING_VIEW)
        const recapMod = allModules.find((m) => m.code === RECAP_MODULE_CODE);
        const canScoreAnyRecap = leaderGroups.some((g) =>
            g.permissions.includes(RolePermission.SCORE_RECAP),
        );
        if (recapMod && (canScoreAnyRecap || isLearningHead || isMenteeHead)) {
            const recapGroupIds =
                isLearningHead || isMenteeHead
                    ? null
                    : leaderGroups
                          .filter((lg) =>
                              lg.permissions.includes(
                                  RolePermission.SCORE_RECAP,
                              ),
                          )
                          .map((lg) => lg._id);
            grantPerm(
                recapMod._id,
                ModulePermission.REVIEW_SUBMISSIONS,
                recapGroupIds,
            );
            grantPerm(
                recapMod._id,
                ModulePermission.VIEW_MODULE_PROGRESS,
                recapGroupIds,
            );
        }

        const moduleAccess: Record<string, EffectiveModuleAccess> = {};
        let hasAnyModuleRead = canManageLibrary;
        let hasAnyModuleWrite = canManageLibrary;
        for (const [modId, entry] of accMap.entries()) {
            // Quyền xem / duyệt trong phạm vi nhóm MTE mà không phụ trách nhóm nào -> không có quyền thực tế. Quyền cấu
            // hình cấp module (EDIT_MODULE_CONFIG / MANAGE_AUDIENCE / MANAGE_LIBRARY) không phụ thuộc nhóm.
            const granted = [...entry.perms].filter(
                ([perm, groupIds]) =>
                    groupIds === null ||
                    groupIds.size > 0 ||
                    [
                        ModulePermission.EDIT_MODULE_CONFIG,
                        ModulePermission.MANAGE_AUDIENCE,
                        ModulePermission.MANAGE_LIBRARY,
                    ].includes(perm),
            );
            if (!granted.length) continue;
            const permissions = granted.map(([perm]) => perm);
            hasAnyModuleRead = true;
            if (
                permissions.some((p) =>
                    [
                        ModulePermission.REVIEW_SUBMISSIONS,
                        ModulePermission.MANAGE_AUDIENCE,
                        ModulePermission.EDIT_MODULE_CONFIG,
                        ModulePermission.MANAGE_LIBRARY,
                    ].includes(p),
                )
            ) {
                hasAnyModuleWrite = true;
            }
            moduleAccess[modId] = {
                moduleId: modId,
                permissions,
                groupIdsByPermission: Object.fromEntries(
                    granted.map(([perm, groupIds]) => [
                        perm,
                        groupIds === null ? null : [...groupIds],
                    ]),
                ),
                ...(Object.keys(entry.delegatedReviewByGroup).length > 0 && {
                    delegatedReviewByGroup: entry.delegatedReviewByGroup,
                }),
            };
        }

        const moduleIds = isLearningHead ? null : Object.keys(moduleAccess);

        if (hasAnyModuleRead) scopes.add(AdminScope.LEARNING_MODULE);

        const writeScopes = new Set<string>(directScopes);
        for (const scope of [...directScopes])
            for (const implied of SCOPE_WRITE_IMPLIES[scope] ?? [])
                writeScopes.add(implied);
        if (
            actions.has(RolePermission.EDIT_POINTS) ||
            actions.has(RolePermission.LOCK_PERIOD) ||
            actions.has(RolePermission.CONFIRM_PAYOUT)
        )
            writeScopes.add(AdminScope.POINT);
        if (hasAnyModuleWrite) writeScopes.add(AdminScope.LEARNING_MODULE);

        return {
            superAdmin: false,
            memberId: member?._id ?? null,
            scopes,
            writeScopes,
            actions,
            moduleIds,
            moduleAccess,
            canManageLibrary,
            canCreateModule: isLearningHead,
            departmentHead: DEPARTMENT_HEAD_SCOPES.some((scope) =>
                directScopes.has(scope),
            ),
        } as Capabilities;
    }

    async can(user: User, action: RolePermission | string) {
        return (await this.capabilities(user)).actions.has(action);
    }

    async assertCan(user: User, action: RolePermission | string) {
        if (!(await this.can(user, action)))
            throw ApiError.Forbidden("error-action-forbidden");
    }

    /** Chỉ Admin toàn cục (xóa nhóm, xóa vai trò, mở khóa kỳ, nhập dữ liệu quý cũ) */
    assertSuperAdmin(user: Pick<User, "systemRole">) {
        if (user.systemRole !== SystemRole.ADMIN)
            throw ApiError.Forbidden("error-super-admin-only");
    }

    async memberOfUser(user: Pick<User, "_id">) {
        return this.memberModel.findOne({
            where: { userId: user._id },
            raw: true,
        });
    }

    /** Phạm vi theo nhóm: nhóm có quyền `permission` (nếu truyền). Admin: toàn quyền */
    async reviewerScope(
        user: User,
        options: {
            permission?: RolePermission;
            groupId?: string;
            kind?: GroupKind;
        } = {},
    ): Promise<ReviewerScope> {
        if (user.systemRole === SystemRole.ADMIN) {
            const memberIds = options.groupId
                ? new Set(
                      (await this.currentMemberships([options.groupId])).map(
                          (row) => row.memberId,
                      ),
                  )
                : new Set<string>();
            return {
                isAdmin: !options.groupId,
                memberId: null,
                groupIds: options.groupId ? [options.groupId] : [],
                memberIds,
            };
        }
        const member = await this.memberOfUser(user);
        if (!member)
            return {
                isAdmin: false,
                memberId: null,
                groupIds: [],
                memberIds: new Set(),
            };
        let groups = await this.leadershipOf(member._id);
        if (options.permission)
            groups = groups.filter((group) =>
                group.permissions.includes(options.permission),
            );
        if (options.groupId)
            groups = groups.filter((group) => group._id === options.groupId);
        if (options.kind)
            groups = groups.filter((group) => group.groupKind === options.kind);
        const groupIds = groups.map((group) => group._id);
        const memberIds = new Set(
            (groupIds.length
                ? await this.currentMemberships(groupIds)
                : []
            ).map((row) => row.memberId),
        );
        return {
            isAdmin: false,
            memberId: member._id,
            groupIds,
            memberIds,
            groups,
        };
    }
}
