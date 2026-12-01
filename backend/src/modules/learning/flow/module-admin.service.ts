import { ApiError } from "@config/exception/api-error";
import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { MemberModel } from "@module/member/models/member.model";
import {
    DEFAULT_FULL_MODULE_PERMISSIONS,
    DEFAULT_GROUP_MODULE_PERMISSIONS,
    GroupKind,
    MODULE_PERMISSIONS,
    MODULE_PERMISSION_LABEL,
    ModuleDataScope,
    ModulePermission,
} from "@module/organization/common/constant";
import {
    GroupAccessService,
    effectiveModuleGrantsOfPosition,
} from "@module/organization/flow/group-access.service";
import { DepartmentModel } from "@module/organization/models/department.model";
import { MemberPositionModel } from "@module/organization/models/member-position.model";
import { PositionModel } from "@module/organization/models/position.model";
import { AdminScope } from "@module/permission/common/constant";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op } from "sequelize";
import { LearningModuleModel } from "../models/learning-module.model";
import { ModuleAdminsDto } from "./dto/module-admins.dto";

/** Ban chứa chức vụ "Admin module ..." (Ban học tập) */
const ACADEMIC_DEPARTMENT_CODE = "BAN_HOC_TAP";

export const moduleAdminPositionCode = (moduleCode: string) =>
    `ADMIN_MODULE_${moduleCode}`.slice(0, 50);

export const moduleGroupPositionCode = (moduleCode: string) =>
    `GROUP_MODULE_${moduleCode}`.slice(0, 50);

const previousDay = (dateKey: string) =>
    new Date(Date.parse(`${dateKey}T00:00:00Z`) - 24 * 3600_000)
        .toISOString()
        .slice(0, 10);

export interface ModuleAdminView {
    _id: string;
    memberCode: string;
    fullName: string;
    memberType: string;
    startDate: string;
    scope: ModuleDataScope;
    permissions: ModulePermission[];
    /** Danh sách tên nhóm MTE mà người này đang phụ trách (hiển thị cho phạm vi OWN_MTE_GROUPS) */
    mteGroups?: string[];
}

export interface ModuleAdminsConfig {
    moduleId: string;
    fullPositionId: string | null;
    members: ModuleAdminView[];
    permissions: ModulePermission[];
    scope: ModuleDataScope;
    groupPositionId: string | null;
    groupMembers: ModuleAdminView[];
    groupPermissions: ModulePermission[];
    inheritedRoles: {
        _id: string;
        code: string;
        name: string;
        appliesTo: string;
        scope: ModuleDataScope;
        permissions: ModulePermission[];
    }[];
}

/**
 * Quản lý chức vụ & quyền con động trên từng module học tập:
 * 1. Chức vụ "Admin module <tên>" (ADMIN_MODULE_<CODE>): mặc định phạm vi toàn module (ALL_MEMBERS), bộ quyền con tùy chỉnh động.
 * 2. Chức vụ "Phụ trách nhóm MTE · <tên>" (GROUP_MODULE_<CODE>): dành cho các Nhóm trưởng / Nhóm phó cụ thể chỉ quản lý
 *    trong phạm vi các nhóm MTE họ phụ trách (OWN_MTE_GROUPS), mặc định chỉ bật Xem tiến độ + Duyệt & chấm bài.
 * Cả 2 chức vụ đều nằm trong bảng Position và sửa được hai chiều tại tab "Chức vụ & quyền".
 */
@Injectable()
export class ModuleAdminService {
    constructor(
        private readonly groupAccess: GroupAccessService,
        private readonly activityLog: ActivityLogService,
        @InjectModel(PositionModel)
        private readonly positionModel: typeof PositionModel,
        @InjectModel(MemberPositionModel)
        private readonly memberPositionModel: typeof MemberPositionModel,
        @InjectModel(DepartmentModel)
        private readonly departmentModel: typeof DepartmentModel,
        @InjectModel(MemberModel)
        private readonly memberModel: typeof MemberModel,
        @InjectModel(LearningModuleModel)
        private readonly moduleModel: typeof LearningModuleModel,
    ) {}

    private async findPositions(moduleId: string, moduleCode?: string) {
        const rows = await this.positionModel.findAll({
            where: { moduleId },
        });
        const groupCode = moduleCode
            ? moduleGroupPositionCode(moduleCode)
            : null;
        const groupPos =
            rows.find(
                (r) =>
                    (groupCode && r.code === groupCode) ||
                    r.code.startsWith("GROUP_MODULE_"),
            ) ?? null;
        const fullPos =
            rows.find((r) => !groupPos || r._id !== groupPos._id) ?? null;
        return { fullPos, groupPos, all: rows };
    }

    private sanitizePerms(
        perms: ModulePermission[] | undefined,
        fallback: ModulePermission[],
    ): ModulePermission[] {
        const valid = [
            ...new Set(
                (perms ?? []).filter((p) =>
                    MODULE_PERMISSIONS.includes(p as ModulePermission),
                ),
            ),
        ] as ModulePermission[];
        return valid.length ? valid : [...fallback];
    }

    private async ensureFullPosition(
        module: { _id: string; code: string; name: string },
        permissions?: ModulePermission[],
    ) {
        const { fullPos } = await this.findPositions(module._id, module.code);
        const perms = this.sanitizePerms(
            permissions,
            fullPos
                ? (effectiveModuleGrantsOfPosition(fullPos)[0]?.permissions ??
                      DEFAULT_FULL_MODULE_PERMISSIONS)
                : DEFAULT_FULL_MODULE_PERMISSIONS,
        );
        const currentScope = fullPos
            ? (effectiveModuleGrantsOfPosition(fullPos)[0]?.scope ??
              "ALL_MEMBERS")
            : "ALL_MEMBERS";
        if (fullPos) {
            await fullPos.update({
                modulePermissions: [
                    {
                        moduleId: module._id,
                        permissions: perms,
                        scope: currentScope,
                    },
                ],
            });
            return fullPos;
        }
        return this.positionModel.create({
            code: moduleAdminPositionCode(module.code),
            name: `Admin module ${module.name}`,
            groupKind: null,
            permissions: [],
            scopeKinds: [],
            modulePermissions: [
                {
                    moduleId: module._id,
                    permissions: perms,
                    scope: "ALL_MEMBERS",
                },
            ],
            allowancePoints: 0,
            bonusPoints: 0,
            adminScope: AdminScope.LEARNING_MODULE,
            moduleId: module._id,
            sortOrder: 30,
            description: `Quản lý module ${module.name} (${module.code})`,
        });
    }

    private async ensureGroupPosition(
        module: { _id: string; code: string; name: string },
        permissions?: ModulePermission[],
    ) {
        const { groupPos } = await this.findPositions(module._id, module.code);
        const perms = this.sanitizePerms(
            permissions,
            groupPos
                ? (effectiveModuleGrantsOfPosition(groupPos)[0]?.permissions ??
                      DEFAULT_GROUP_MODULE_PERMISSIONS)
                : DEFAULT_GROUP_MODULE_PERMISSIONS,
        );
        if (groupPos) {
            await groupPos.update({
                modulePermissions: [
                    {
                        moduleId: module._id,
                        permissions: perms,
                        scope: "OWN_MTE_GROUPS",
                    },
                ],
            });
            return groupPos;
        }
        return this.positionModel.create({
            code: moduleGroupPositionCode(module.code),
            name: `Phụ trách nhóm MTE · ${module.name}`,
            groupKind: null,
            permissions: [],
            scopeKinds: [],
            modulePermissions: [
                {
                    moduleId: module._id,
                    permissions: perms,
                    scope: "OWN_MTE_GROUPS",
                },
            ],
            allowancePoints: 0,
            bonusPoints: 0,
            adminScope: AdminScope.LEARNING_MODULE,
            moduleId: module._id,
            sortOrder: 31,
            description: `Chấm & theo dõi module ${module.name} trong phạm vi nhóm MTE phụ trách`,
        });
    }

    /** Đổi tên module thì đồng bộ tên chức vụ gắn với module (nếu chưa đổi sang tên tùy chỉnh khác) */
    async syncName(module: { _id: string; code: string; name: string }) {
        const { fullPos, groupPos } = await this.findPositions(
            module._id,
            module.code,
        );
        if (
            fullPos &&
            fullPos.name.startsWith("Admin module ") &&
            fullPos.name !== `Admin module ${module.name}`
        ) {
            await fullPos.update({ name: `Admin module ${module.name}` });
        }
        if (
            groupPos &&
            groupPos.name.startsWith("Phụ trách nhóm MTE · ") &&
            groupPos.name !== `Phụ trách nhóm MTE · ${module.name}`
        ) {
            await groupPos.update({
                name: `Phụ trách nhóm MTE · ${module.name}`,
            });
        }
    }

    /** moduleId -> danh sách người đang giữ chức vụ quản lý trên module đó (cả toàn cục và theo nhóm MTE) */
    async holdersByModule(moduleIds: string[]) {
        const result = new Map<string, ModuleAdminView[]>();
        if (!moduleIds.length) return result;
        const positions = await this.positionModel.findAll({
            where: { moduleId: moduleIds, isActive: true },
            raw: true,
        });
        if (!positions.length) return result;
        const today = this.groupAccess.today();
        const rows = await this.memberPositionModel.findAll({
            where: {
                positionId: positions.map((item) => item._id),
                startDate: { [Op.lte]: today },
                [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
            },
            raw: true,
        });
        const members = new Map(
            (rows.length
                ? await this.memberModel.findAll({
                      where: {
                          _id: [...new Set(rows.map((row) => row.memberId))],
                      },
                      raw: true,
                  })
                : []
            ).map((item) => [item._id, item]),
        );
        for (const row of rows) {
            const pos = positions.find((item) => item._id === row.positionId);
            const moduleId = pos?.moduleId;
            const member = members.get(row.memberId);
            if (!pos || !moduleId || !member) continue;
            const grant = effectiveModuleGrantsOfPosition(pos)[0];
            const scope = grant?.scope ?? "ALL_MEMBERS";
            const permissions =
                grant?.permissions ?? DEFAULT_FULL_MODULE_PERMISSIONS;
            const list = result.get(moduleId) ?? [];
            const existing = list.find((item) => item._id === member._id);
            if (!existing) {
                list.push({
                    _id: member._id,
                    memberCode: member.memberCode,
                    fullName: member.fullName,
                    memberType: member.memberType,
                    startDate: row.startDate,
                    scope,
                    permissions,
                });
            } else {
                existing.permissions = [
                    ...new Set([...existing.permissions, ...permissions]),
                ];
                if (scope === "ALL_MEMBERS") existing.scope = "ALL_MEMBERS";
            }
            result.set(moduleId, list);
        }
        return result;
    }

    /** Lấy cấu hình chi tiết cho popup Chỉ định Admin module */
    async getConfig(moduleId: string): Promise<ModuleAdminsConfig> {
        const module = await this.moduleModel.findByPk(moduleId, { raw: true });
        if (!module) throw ApiError.NotFound("error-learning-module-not-found");
        const [{ fullPos, groupPos }, allRoles, mteGroups] = await Promise.all([
            this.findPositions(module._id, module.code),
            this.positionModel.findAll({
                where: { isActive: true },
                raw: true,
            }),
            this.groupAccess.groups(false, GroupKind.MENTEE),
        ]);
        const mteLeadersMap = await this.groupAccess.leadersOf(
            mteGroups.map((g) => g._id),
        );
        const managedGroupsOfMember = (memberId: string): string[] => {
            const names: string[] = [];
            for (const grp of mteGroups) {
                const info = mteLeadersMap.get(grp._id);
                if (info?.holders.some((h) => h.memberId === memberId)) {
                    names.push(grp.name);
                }
            }
            return names;
        };

        const today = this.groupAccess.today();
        const loadHolders = async (
            pos: PositionModel | null,
            fallbackPerms: ModulePermission[],
            fallbackScope: ModuleDataScope,
        ): Promise<{
            holders: ModuleAdminView[];
            perms: ModulePermission[];
            scope: ModuleDataScope;
        }> => {
            if (!pos)
                return {
                    holders: [],
                    perms: [...fallbackPerms],
                    scope: fallbackScope,
                };
            const grant = effectiveModuleGrantsOfPosition(pos)[0];
            const perms = grant?.permissions ?? [...fallbackPerms];
            const scope = grant?.scope ?? fallbackScope;
            const rows = await this.memberPositionModel.findAll({
                where: {
                    positionId: pos._id,
                    startDate: { [Op.lte]: today },
                    [Op.or]: [
                        { endDate: null },
                        { endDate: { [Op.gte]: today } },
                    ],
                },
                raw: true,
            });
            const members = rows.length
                ? await this.memberModel.findAll({
                      where: {
                          _id: [...new Set(rows.map((r) => r.memberId))],
                      },
                      raw: true,
                  })
                : [];
            const memMap = new Map(members.map((m) => [m._id, m]));
            const holders: ModuleAdminView[] = [];
            for (const r of rows) {
                const mem = memMap.get(r.memberId);
                if (!mem || holders.some((h) => h._id === mem._id)) continue;
                holders.push({
                    _id: mem._id,
                    memberCode: mem.memberCode,
                    fullName: mem.fullName,
                    memberType: mem.memberType,
                    startDate: r.startDate,
                    scope,
                    permissions: perms,
                    mteGroups: managedGroupsOfMember(mem._id),
                });
            }
            return { holders, perms, scope };
        };

        const [fullData, groupData] = await Promise.all([
            loadHolders(
                fullPos,
                DEFAULT_FULL_MODULE_PERMISSIONS,
                "ALL_MEMBERS",
            ),
            loadHolders(
                groupPos,
                DEFAULT_GROUP_MODULE_PERMISSIONS,
                "OWN_MTE_GROUPS",
            ),
        ]);

        // Các chức vụ chung (không phải chức vụ riêng của module này) đang cấp quyền trên module này
        const inheritedRoles = allRoles
            .filter((r) => r.moduleId !== module._id)
            .flatMap((r) => {
                const grants = effectiveModuleGrantsOfPosition(r).filter(
                    (g) => g.moduleId === "*" || g.moduleId === module._id,
                );
                if (!grants.length) return [];
                const mergedPerms = [
                    ...new Set(grants.flatMap((g) => g.permissions)),
                ];
                const scope: ModuleDataScope = grants.some(
                    (g) => g.scope === "ALL_MEMBERS",
                )
                    ? "ALL_MEMBERS"
                    : "OWN_MTE_GROUPS";
                return [
                    {
                        _id: r._id,
                        code: r.code,
                        name: r.name,
                        appliesTo: r.groupKind ?? "BAN",
                        scope,
                        permissions: mergedPerms,
                    },
                ];
            });

        return {
            moduleId: module._id,
            fullPositionId: fullPos?._id ?? null,
            members: fullData.holders,
            permissions: fullData.perms,
            scope: fullData.scope,
            groupPositionId: groupPos?._id ?? null,
            groupMembers: groupData.holders,
            groupPermissions: groupData.perms,
            inheritedRoles,
        };
    }

    private async syncHoldersOfPosition(
        positionId: string,
        departmentId: string,
        wantedIds: string[],
        note: string,
    ) {
        const today = this.groupAccess.today();
        const current = await this.memberPositionModel.findAll({
            where: {
                positionId,
                [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
            },
        });
        for (const row of current) {
            if (wantedIds.includes(row.memberId)) continue;
            if (row.startDate >= today) await row.destroy();
            else await row.update({ endDate: previousDay(today) });
        }
        for (const memberId of wantedIds) {
            if (current.some((row) => row.memberId === memberId)) continue;
            await this.memberPositionModel.create({
                memberId,
                departmentId,
                positionId,
                startDate: today,
                note,
            });
        }
    }

    /** Lưu cấu hình người giữ chức vụ & quyền con động cho module (hỗ trợ cả tham số mảng cũ lẫn DTO mới) */
    async save(
        user: User,
        moduleId: string,
        input: string[] | ModuleAdminsDto,
    ): Promise<ModuleAdminsConfig> {
        const dto: ModuleAdminsDto = Array.isArray(input)
            ? { memberIds: input }
            : input;
        const module = await this.moduleModel.findByPk(moduleId, { raw: true });
        if (!module) throw ApiError.NotFound("error-learning-module-not-found");

        const wantedFull = [...new Set(dto.memberIds ?? [])];
        const wantedGroup = [...new Set(dto.groupMemberIds ?? [])];
        const allWanted = [...new Set([...wantedFull, ...wantedGroup])];
        if (allWanted.length) {
            const found = await this.memberModel.findAll({
                where: { _id: allWanted },
                raw: true,
            });
            if (found.length !== allWanted.length)
                throw ApiError.NotFound("error-record-not-found");
        }

        const department = await this.departmentModel.findOne({
            where: { code: ACADEMIC_DEPARTMENT_CODE },
            raw: true,
        });
        if (!department) throw ApiError.NotFound("error-record-not-found");

        const before = await this.getConfig(moduleId);

        // 1. Cập nhật chức vụ Admin toàn module (nếu có truyền memberIds hoặc permissions, hoặc đã có sẵn)
        if (
            dto.memberIds !== undefined ||
            dto.permissions !== undefined ||
            before.fullPositionId
        ) {
            const fullPos = await this.ensureFullPosition(
                module,
                dto.permissions,
            );
            if (dto.memberIds !== undefined) {
                await this.syncHoldersOfPosition(
                    fullPos._id,
                    department._id,
                    wantedFull,
                    `Admin module ${module.name}`,
                );
            }
        }

        // 2. Cập nhật chức vụ Phụ trách theo nhóm MTE (chỉ tạo Position khi thực sự có gán người hoặc đã tồn tại)
        if (
            (dto.groupMemberIds !== undefined &&
                (wantedGroup.length > 0 || Boolean(before.groupPositionId))) ||
            (dto.groupPermissions !== undefined &&
                Boolean(before.groupPositionId))
        ) {
            const groupPos = await this.ensureGroupPosition(
                module,
                dto.groupPermissions,
            );
            if (dto.groupMemberIds !== undefined) {
                await this.syncHoldersOfPosition(
                    groupPos._id,
                    department._id,
                    wantedGroup,
                    `Phụ trách nhóm MTE · ${module.name}`,
                );
            }
        }

        const after = await this.getConfig(moduleId);
        const permNames = (perms: ModulePermission[]) =>
            perms.map((p) => MODULE_PERMISSION_LABEL[p] ?? p).join(", ");
        await this.activityLog.log(user, {
            module: "LEARNING",
            action: "MODULE_ADMIN",
            targetId: moduleId,
            targetName: module.name,
            summary: `Cập nhật phân quyền module "${module.name}": Toàn module (${after.members.map((m) => m.fullName).join(", ") || "—"} | quyền: ${permNames(after.permissions)}); Theo nhóm MTE (${after.groupMembers.map((m) => m.fullName).join(", ") || "—"} | quyền: ${permNames(after.groupPermissions)})`,
            detail: {
                fullMembers: after.members.map((m) => m._id),
                fullPermissions: after.permissions,
                groupMembers: after.groupMembers.map((m) => m._id),
                groupPermissions: after.groupPermissions,
            },
        });
        return after;
    }
}
