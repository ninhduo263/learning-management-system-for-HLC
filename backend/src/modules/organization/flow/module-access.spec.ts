import {
    DEFAULT_FULL_MODULE_PERMISSIONS,
    DEFAULT_GROUP_MODULE_PERMISSIONS,
    GroupKind,
    ModulePermission,
    RolePermission,
    formatDelegatedModulePerm,
    parseDelegatedModulePerm,
} from "../common/constant";
import {
    GroupAccessService,
    effectiveModuleGrantsOfPosition,
    moduleGroupScope,
    moduleRoleConfigOf,
} from "./group-access.service";
import { RoleService } from "./role.service";
import { SystemRole } from "@module/user/common/constant";
import { AdminScope } from "@module/permission/common/constant";

describe("Dynamic Module Permissions & MTE Group Scope", () => {
    it("parses and formats delegated module permissions accurately", () => {
        const encoded = formatDelegatedModulePerm(
            ModulePermission.REVIEW_SUBMISSIONS,
            "mod-reading",
        );
        expect(encoded).toBe("MODULE_PERM:REVIEW_SUBMISSIONS:mod-reading");
        expect(parseDelegatedModulePerm(encoded)).toEqual({
            permission: ModulePermission.REVIEW_SUBMISSIONS,
            moduleId: "mod-reading",
        });
        // Rejects non-delegatable config/library permissions
        expect(
            parseDelegatedModulePerm("MODULE_PERM:MANAGE_LIBRARY:mod-reading"),
        ).toBeNull();
    });

    it("falls back to DEFAULT_FULL_MODULE_PERMISSIONS for legacy Admin module positions", () => {
        const legacy = effectiveModuleGrantsOfPosition({
            moduleId: "mod-1",
            modulePermissions: null,
        } as never);
        expect(legacy).toEqual([
            {
                moduleId: "mod-1",
                permissions: DEFAULT_FULL_MODULE_PERMISSIONS,
                scope: "ALL_MEMBERS",
            },
        ]);
    });

    it("unions multiple MTE groups when a Leader manages multiple groups and hides config/library permissions", async () => {
        const mockModules = [
            { _id: "mod-read", code: "READING", name: "Đọc sách" },
            { _id: "mod-new", code: "LM-0005", name: "Module mới tạo" },
        ];
        const mockGroups = [
            {
                _id: "grp-1",
                code: "NHOM_01",
                name: "Nhom 01",
                type: "GROUP",
                groupKind: GroupKind.MENTEE,
                isActive: true,
            },
            {
                _id: "grp-4",
                code: "NHOM_04",
                name: "Nhom 04",
                type: "GROUP",
                groupKind: GroupKind.MENTEE,
                isActive: true,
            },
        ];
        const leaderPos = {
            _id: "pos-leader",
            code: "LEADER",
            name: "Leader nhóm MTE",
            isActive: true,
            groupKind: GroupKind.MENTEE,
            permissions: [
                RolePermission.VIEW_PROGRESS,
                RolePermission.SCORE_RECAP,
            ],
            // Configured dynamically for all modules (*) with only progress & review
            modulePermissions: [
                {
                    moduleId: "*",
                    permissions: DEFAULT_GROUP_MODULE_PERMISSIONS,
                    scope: "OWN_MTE_GROUPS",
                },
            ],
        };

        const service = new GroupAccessService(
            { now: () => new Date("2026-12-01T10:00:00Z") } as never,
            {
                findAll: jest.fn().mockResolvedValue(mockGroups),
            } as never,
            {
                findAll: jest.fn().mockResolvedValue([leaderPos]),
            } as never,
            {
                // Member holds LEADER in BOTH Nhom 01 and Nhom 04
                findAll: jest.fn().mockResolvedValue([
                    {
                        _id: "mp-1",
                        memberId: "mem-leader",
                        departmentId: "grp-1",
                        positionId: "pos-leader",
                        startDate: "2026-10-01",
                        endDate: null,
                    },
                    {
                        _id: "mp-2",
                        memberId: "mem-leader",
                        departmentId: "grp-4",
                        positionId: "pos-leader",
                        startDate: "2026-10-01",
                        endDate: null,
                    },
                ]),
            } as never,
            { findAll: jest.fn().mockResolvedValue([]) } as never,
            {
                findOne: jest
                    .fn()
                    .mockResolvedValue({ _id: "mem-leader", userId: "usr-1" }),
                findByPk: jest.fn(),
            } as never,
            { findAll: jest.fn().mockResolvedValue([]) } as never,
            { findAll: jest.fn().mockResolvedValue([]) } as never,
            { findAll: jest.fn().mockResolvedValue(mockModules) } as never,
        );

        const caps = await service.capabilities({
            _id: "usr-1",
            systemRole: SystemRole.MENTEE,
        });

        expect(caps.canManageLibrary).toBe(false);
        expect(caps.canCreateModule).toBe(false);
        expect(caps.scopes.has(AdminScope.LEARNING_MODULE)).toBe(true);
        expect(caps.writeScopes.has(AdminScope.LEARNING_MODULE)).toBe(true);

        // Applies automatically to both existing module AND newly created module
        for (const modId of ["mod-read", "mod-new"]) {
            expect(caps.moduleAccess[modId]).toBeDefined();
            expect(caps.moduleAccess[modId].permissions).toEqual(
                expect.arrayContaining([
                    ModulePermission.VIEW_MODULE_PROGRESS,
                    ModulePermission.REVIEW_SUBMISSIONS,
                ]),
            );
            expect(caps.moduleAccess[modId].permissions).not.toContain(
                ModulePermission.EDIT_MODULE_CONFIG,
            );
            expect(caps.moduleAccess[modId].permissions).not.toContain(
                ModulePermission.MANAGE_LIBRARY,
            );
            // Multi-group union: sees both grp-1 and grp-4
            const scope = moduleGroupScope(
                caps.moduleAccess[modId],
                ModulePermission.REVIEW_SUBMISSIONS,
            );
            expect([...scope].sort()).toEqual(["grp-1", "grp-4"]);
        }
    });

    it("grants temporary delegated module review permission with onBehalfOf tracking", async () => {
        const mockModules = [
            { _id: "mod-read", code: "READING", name: "Đọc sách" },
        ];
        const mockGroups = [
            {
                _id: "grp-1",
                code: "NHOM_01",
                name: "Nhom 01",
                type: "GROUP",
                groupKind: GroupKind.MENTEE,
                isActive: true,
            },
        ];
        const leaderPos = {
            _id: "pos-leader",
            code: "LEADER",
            name: "Leader nhóm MTE",
            isActive: true,
            groupKind: GroupKind.MENTEE,
            permissions: [RolePermission.VIEW_PROGRESS],
            modulePermissions: [
                {
                    moduleId: "mod-read",
                    permissions: [ModulePermission.REVIEW_SUBMISSIONS],
                    scope: "OWN_MTE_GROUPS",
                },
            ],
        };

        const mpRows = [
            {
                _id: "mp-1",
                memberId: "mem-leader",
                departmentId: "grp-1",
                positionId: "pos-leader",
                startDate: "2026-10-01",
                endDate: null,
            },
        ];

        const service = new GroupAccessService(
            { now: () => new Date("2026-12-01T10:00:00Z") } as never,
            { findAll: jest.fn().mockResolvedValue(mockGroups) } as never,
            { findAll: jest.fn().mockResolvedValue([leaderPos]) } as never,
            { findAll: jest.fn().mockResolvedValue(mpRows) } as never,
            { findAll: jest.fn().mockResolvedValue([]) } as never,
            {
                findOne: jest.fn().mockResolvedValue({
                    _id: "mem-deputy",
                    userId: "usr-deputy",
                }),
                findByPk: jest.fn().mockResolvedValue({
                    _id: "mem-leader",
                    fullName: "Vũ Ngọc Diệp",
                }),
            } as never,
            { findAll: jest.fn().mockResolvedValue([]) } as never,
            {
                findAll: jest.fn().mockImplementation(({ where }) => {
                    if (where?.toMemberId === "mem-deputy") {
                        return Promise.resolve([
                            {
                                _id: "del-1",
                                groupId: "grp-1",
                                fromMemberId: "mem-leader",
                                toMemberId: "mem-deputy",
                                permissions: [
                                    formatDelegatedModulePerm(
                                        ModulePermission.REVIEW_SUBMISSIONS,
                                        "mod-read",
                                    ),
                                ],
                                startDate: "2026-12-01",
                                endDate: "2026-12-07",
                                revokedAt: null,
                            },
                        ]);
                    }
                    return Promise.resolve([]);
                }),
            } as never,
            { findAll: jest.fn().mockResolvedValue(mockModules) } as never,
        );

        const caps = await service.capabilities({
            _id: "usr-deputy",
            systemRole: SystemRole.MENTEE,
        });

        expect(caps.moduleAccess["mod-read"]).toEqual({
            moduleId: "mod-read",
            permissions: [ModulePermission.REVIEW_SUBMISSIONS],
            groupIdsByPermission: {
                [ModulePermission.REVIEW_SUBMISSIONS]: ["grp-1"],
            },
            delegatedReviewByGroup: {
                "grp-1": { memberId: "mem-leader", name: "Vũ Ngọc Diệp" },
            },
        });
    });

    it("treats an empty permission list as 'all turned off', not as legacy data", () => {
        expect(
            effectiveModuleGrantsOfPosition({
                moduleId: "mod-1",
                modulePermissions: [],
            } as never),
        ).toEqual([]);
        const disabled = {
            moduleId: "mod-1",
            modulePermissions: [
                { moduleId: "mod-1", permissions: [], scope: "OWN_MTE_GROUPS" },
            ],
        } as never;
        expect(effectiveModuleGrantsOfPosition(disabled)).toEqual([]);
        expect(moduleRoleConfigOf(disabled)).toEqual({
            permissions: [],
            scope: "OWN_MTE_GROUPS",
        });
    });

    it("saves a module role with every permission unticked as no permission, keeping its scope", async () => {
        const row: Record<string, any> = {
            _id: "pos-admin",
            code: "ADMIN_MODULE_READING",
            moduleId: "mod-1",
            modulePermissions: null,
            update: jest.fn(async (values) => Object.assign(row, values)),
            get: () => row,
        };
        const service = new RoleService(
            { findByPk: jest.fn().mockResolvedValue(row) } as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        await service.save(
            {
                name: "Admin module Đọc sách",
                appliesTo: "BAN",
                modulePermissions: [
                    {
                        moduleId: "mod-1",
                        permissions: [],
                        scope: "OWN_MTE_GROUPS",
                    },
                ],
            },
            "pos-admin",
        );
        expect(row.modulePermissions).toEqual([
            { moduleId: "mod-1", permissions: [], scope: "OWN_MTE_GROUPS" },
        ]);
        expect(effectiveModuleGrantsOfPosition(row as never)).toEqual([]);
    });

    /** Dựng service với danh mục tối thiểu: 2 nhóm MTE, 1 ban, 1 module */
    const build = (options: {
        positions: Record<string, unknown>[];
        assignments: Record<string, unknown>[];
        memberId: string;
        delegations?: Record<string, unknown>[];
    }) => {
        const departments = [
            ...["grp-1", "grp-3"].map((id) => ({
                _id: id,
                code: id,
                name: id,
                type: "GROUP",
                groupKind: GroupKind.MENTEE,
                isActive: true,
            })),
            { _id: "ban-1", code: "BAN", name: "Ban", type: "ACADEMIC" },
        ];
        return new GroupAccessService(
            { now: () => new Date("2026-12-01T10:00:00Z") } as never,
            {
                findAll: jest.fn(async ({ where }) =>
                    departments.filter(
                        (d) => !where?.type || d.type === where.type,
                    ),
                ),
            } as never,
            {
                findAll: jest.fn(async ({ where }) =>
                    options.positions.filter((p) =>
                        (where._id as string[]).includes(p._id as string),
                    ),
                ),
            } as never,
            // Bản ghi truyền vào theo đúng thứ tự truy vấn thật: startDate giảm dần
            { findAll: jest.fn(async () => options.assignments) } as never,
            { findAll: jest.fn(async () => []) } as never,
            {
                findOne: jest.fn(async () => ({ _id: options.memberId })),
                findByPk: jest.fn(async (id: string) => ({
                    _id: id,
                    fullName: id,
                })),
            } as never,
            { findAll: jest.fn(async () => []) } as never,
            {
                findAll: jest.fn(async ({ where }) =>
                    (options.delegations ?? []).filter(
                        (d) => d.toMemberId === where.toMemberId,
                    ),
                ),
            } as never,
            {
                findAll: jest.fn(async () => [
                    { _id: "mod-1", code: "READING", name: "Đọc sách" },
                ]),
            } as never,
        );
    };
    const position = (id: string, extra: Record<string, unknown>) => ({
        _id: id,
        code: id,
        name: id,
        isActive: true,
        permissions: [],
        ...extra,
    });
    const assign = (
        memberId: string,
        departmentId: string,
        positionId: string,
        startDate = "2026-10-01",
    ) => ({ memberId, departmentId, positionId, startDate, endDate: null });
    const user = { _id: "usr", systemRole: SystemRole.MENTEE };
    const leader = (perms: ModulePermission[]) =>
        position("LEADER", {
            groupKind: GroupKind.MENTEE,
            modulePermissions: [
                {
                    moduleId: "mod-1",
                    permissions: perms,
                    scope: "OWN_MTE_GROUPS",
                },
            ],
        });

    it("does not widen REVIEW to the whole module because VIEW is ALL_MEMBERS", async () => {
        const service = build({
            memberId: "m",
            positions: [
                leader([ModulePermission.REVIEW_SUBMISSIONS]),
                position("VIEWER", {
                    modulePermissions: [
                        {
                            moduleId: "mod-1",
                            permissions: [
                                ModulePermission.VIEW_MODULE_PROGRESS,
                            ],
                            scope: "ALL_MEMBERS",
                        },
                    ],
                }),
            ],
            assignments: [
                assign("m", "grp-1", "LEADER"),
                assign("m", "ban-1", "VIEWER"),
            ],
        });
        const access = (await service.capabilities(user)).moduleAccess["mod-1"];
        expect(
            moduleGroupScope(access, ModulePermission.VIEW_MODULE_PROGRESS),
        ).toBeNull();
        expect(
            moduleGroupScope(access, ModulePermission.REVIEW_SUBMISSIONS),
        ).toEqual(["grp-1"]);
        expect(
            moduleGroupScope(access, ModulePermission.EDIT_MODULE_CONFIG),
        ).toEqual([]);
    });

    it("does not let a VIEW-only delegation of another group extend REVIEW to that group", async () => {
        const service = build({
            memberId: "m",
            positions: [
                leader([
                    ModulePermission.VIEW_MODULE_PROGRESS,
                    ModulePermission.REVIEW_SUBMISSIONS,
                ]),
            ],
            assignments: [
                assign("m", "grp-1", "LEADER"),
                assign("other", "grp-3", "LEADER"),
            ],
            delegations: [
                {
                    groupId: "grp-3",
                    fromMemberId: "other",
                    toMemberId: "m",
                    permissions: [
                        formatDelegatedModulePerm(
                            ModulePermission.VIEW_MODULE_PROGRESS,
                            "mod-1",
                        ),
                    ],
                },
            ],
        });
        const access = (await service.capabilities(user)).moduleAccess["mod-1"];
        expect(
            [
                ...moduleGroupScope(
                    access,
                    ModulePermission.VIEW_MODULE_PROGRESS,
                ),
            ].sort(),
        ).toEqual(["grp-1", "grp-3"]);
        expect(
            moduleGroupScope(access, ModulePermission.REVIEW_SUBMISSIONS),
        ).toEqual(["grp-1"]);
    });

    it("moves a ban head's rights to the newest holder but lets several people share a module role", async () => {
        const options = {
            positions: [
                position("TRUONG_BAN_FUND", { adminScope: AdminScope.FUND }),
                position("ADMIN_MODULE_READING", {
                    adminScope: AdminScope.LEARNING_MODULE,
                    moduleId: "mod-1",
                    modulePermissions: null,
                }),
            ],
            assignments: [
                assign("new", "ban-1", "TRUONG_BAN_FUND", "2026-11-20"),
                assign("old", "ban-1", "TRUONG_BAN_FUND", "2026-10-01"),
                assign("new", "ban-1", "ADMIN_MODULE_READING", "2026-10-01"),
                assign("old", "ban-1", "ADMIN_MODULE_READING", "2026-09-01"),
            ],
        };
        const newHead = await build({
            ...options,
            memberId: "new",
        }).capabilities(user);
        const oldHead = await build({
            ...options,
            memberId: "old",
        }).capabilities(user);
        expect(newHead.scopes.has(AdminScope.FUND)).toBe(true);
        expect(oldHead.scopes.has(AdminScope.FUND)).toBe(false);
        for (const caps of [newHead, oldHead])
            expect(
                moduleGroupScope(
                    caps.moduleAccess["mod-1"],
                    ModulePermission.REVIEW_SUBMISSIONS,
                ),
            ).toBeNull();
    });
});
