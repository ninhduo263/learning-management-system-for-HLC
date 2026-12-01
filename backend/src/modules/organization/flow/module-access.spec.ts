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
} from "./group-access.service";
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
            parseDelegatedModulePerm(
                "MODULE_PERM:MANAGE_LIBRARY:mod-reading",
            ),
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
            expect(caps.moduleAccess[modId].allowedMteGroupIds).toEqual(
                expect.arrayContaining(["grp-1", "grp-4"]),
            );
            expect(caps.moduleAccess[modId].allowedMteGroupIds).toHaveLength(2);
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
            allowedMteGroupIds: ["grp-1"],
            delegatedReviewByGroup: {
                "grp-1": { memberId: "mem-leader", name: "Vũ Ngọc Diệp" },
            },
        });
    });
});
