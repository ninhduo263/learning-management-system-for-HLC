import { vnParts } from "@common/utils/vn-date.util";
import { ApiError } from "@config/exception/api-error";
import { ActivityLogModel } from "@module/activity-log/activity-log.model";
import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { MemberStatus, MemberType } from "@module/member/common/constant";
import { MemberModel } from "@module/member/models/member.model";
import { GroupAccessService } from "@module/organization/flow/group-access.service";
import { PeriodModel } from "@module/period/models/period.model";
import { UserModel } from "@module/repository/sequelize/model/user.model";
import { TimeService } from "@module/time/time.service";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Sequelize } from "sequelize-typescript";
import { MentoringPairStatus, MentoringRole } from "../common/constant";
import { MentoringPairModel } from "../models/mentoring-pair.model";
import { MentoringQuarterModel } from "../models/mentoring-quarter.model";
import { MentoringRecapModel } from "../models/mentoring-recap.model";
import { MentoringSessionModel } from "../models/mentoring-session.model";
import { MentoringWatchListModel } from "../models/mentoring-watch-list.model";
import { MentoringWatchDto } from "./dto/mentoring-watch.dto";
import {
    combineRecapStatuses,
    importedRoleStatus,
    pairRecapStatus,
    roleRecapStatus,
} from "./mentoring-rules";
import {
    WatchMonth,
    canViewWatchList,
    watchAttention,
    watchStatusOf,
} from "./mentoring-watch.rules";
import { RecapAccessService } from "./recap-access.service";

const dmy = (value: string) => value.split("-").reverse().join("/");
const TARGET_LABEL: Record<string, string> = {
    [MemberType.MENTEE]: "MTE",
    [MemberType.MENTOR]: "MTO",
};

/**
 * Theo dõi trạng thái các cặp mentoring được chỉ định.
 * - Quản lý: Admin toàn cục và Trưởng ban Mentoring.
 * - Người được chỉ định: chỉ xem, kiểm tra lại quyền ở MỌI lần gọi nên gỡ tên / kết thúc có hiệu lực ngay.
 * - Không trả nội dung recap, điểm, SĐT, email, địa điểm, link họp.
 */
@Injectable()
export class MentoringWatchService {
    constructor(
        private readonly sequelize: Sequelize,
        private readonly timeService: TimeService,
        private readonly groupAccess: GroupAccessService,
        private readonly recapAccess: RecapAccessService,
        private readonly activityLog: ActivityLogService,
        @InjectModel(MentoringWatchListModel)
        private readonly watchModel: typeof MentoringWatchListModel,
        @InjectModel(MentoringPairModel)
        private readonly pairModel: typeof MentoringPairModel,
        @InjectModel(MentoringQuarterModel)
        private readonly quarterModel: typeof MentoringQuarterModel,
        @InjectModel(MentoringSessionModel)
        private readonly sessionModel: typeof MentoringSessionModel,
        @InjectModel(MentoringRecapModel)
        private readonly recapModel: typeof MentoringRecapModel,
        @InjectModel(PeriodModel)
        private readonly periodModel: typeof PeriodModel,
        @InjectModel(MemberModel)
        private readonly memberModel: typeof MemberModel,
        @InjectModel(UserModel)
        private readonly userModel: typeof UserModel,
        @InjectModel(ActivityLogModel)
        private readonly logModel: typeof ActivityLogModel,
    ) {}

    private async assertManager(user: User) {
        if (!(await this.recapAccess.isMentoringHead(user)))
            throw ApiError.Forbidden("error-mentoring-watch-manage-forbidden");
    }

    private async activeMemberId(user: User) {
        const member = await this.groupAccess.memberOfUser(user);
        return member?.status === MemberStatus.ACTIVE ? member._id : null;
    }

    private async membersById(ids: string[]) {
        const rows = ids.length
            ? await this.memberModel.findAll({
                  where: { _id: [...new Set(ids)] },
                  attributes: ["_id", "memberCode", "fullName", "memberType"],
                  raw: true,
              })
            : [];
        return new Map(rows.map((row) => [row._id, row]));
    }

    // ---------------- Quản lý (Admin toàn cục, Trưởng ban Mentoring) ----------------

    async list(user: User) {
        await this.assertManager(user);
        return this.managerViews(
            await this.watchModel.findAll({
                order: [["createdAt", "DESC"]],
                raw: true,
            }),
        );
    }

    private async managerViews(rows: MentoringWatchListModel[]) {
        const pairs = new Map(
            (rows.length
                ? await this.pairModel.findAll({
                      where: {
                          _id: rows.flatMap((row) =>
                              row.pairs.map((item) => item._id),
                          ),
                      },
                      raw: true,
                  })
                : []
            ).map((pair) => [pair._id, pair]),
        );
        const members = await this.membersById([
            ...rows.flatMap((row) => row.viewerIds),
            ...[...pairs.values()].flatMap((pair) => [
                pair.mentorId,
                pair.menteeId,
            ]),
        ]);
        const userIds = rows
            .flatMap((row) => [row.createdBy, row.updatedBy, row.endedBy])
            .filter(Boolean);
        const users = new Map(
            (userIds.length
                ? await this.userModel.findAll({
                      where: { _id: [...new Set(userIds)] },
                      attributes: ["_id", "username", "fullname"],
                      raw: true,
                  })
                : []
            ).map((item) => [item._id, item.fullname || item.username]),
        );
        const today = this.groupAccess.today();
        return rows.map((row) => ({
            _id: row._id,
            name: row.name,
            targetType: row.targetType,
            startDate: row.startDate,
            endDate: row.endDate ?? null,
            status: watchStatusOf(row, today),
            pairs: row.pairs.map((item) => {
                const pair = pairs.get(item._id);
                return {
                    ...item,
                    status: pair?.status ?? null,
                    mentor: members.get(pair?.mentorId) ?? null,
                    mentee: members.get(pair?.menteeId) ?? null,
                };
            }),
            viewers: row.viewerIds.map((id) => members.get(id)).filter(Boolean),
            createdBy: users.get(row.createdBy) ?? null,
            updatedBy: users.get(row.updatedBy) ?? null,
            endedBy: users.get(row.endedBy) ?? null,
            endedAt: row.endedAt ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        }));
    }

    /** Cặp mới chọn phải đang hiệu lực, thuộc quý đã công bố và đúng loại thành viên; cặp đã có sẵn thì giữ được */
    private async validate(
        dto: MentoringWatchDto,
        current?: MentoringWatchListModel,
    ) {
        if (dto.endDate && dto.endDate < dto.startDate)
            throw ApiError.BadRequest("error-mentoring-watch-date-invalid");
        const existing = new Map(
            (current?.pairs ?? []).map((item) => [item._id, item]),
        );
        const found = new Map(
            (
                await this.pairModel.findAll({
                    where: { _id: dto.pairIds },
                    raw: true,
                })
            ).map((pair) => [pair._id, pair]),
        );
        const added = dto.pairIds.filter((id) => !existing.has(id));
        const quarters = new Map(
            (found.size
                ? await this.quarterModel.findAll({
                      where: {
                          _id: [...found.values()].map(
                              (pair) => pair.quarterId,
                          ),
                      },
                      raw: true,
                  })
                : []
            ).map((quarter) => [quarter._id, quarter]),
        );
        const members = await this.membersById(
            [...found.values()].flatMap((pair) => [
                pair.mentorId,
                pair.menteeId,
            ]),
        );
        const now = this.timeService.now();
        for (const id of added) {
            const pair = found.get(id);
            const quarter = pair && quarters.get(pair.quarterId);
            const target =
                dto.targetType === MemberType.MENTOR
                    ? pair?.mentorId
                    : pair?.menteeId;
            if (
                !pair ||
                pair.status !== MentoringPairStatus.ACTIVE ||
                !quarter ||
                now < new Date(quarter.visibleAt) ||
                members.get(target)?.memberType !== dto.targetType
            )
                throw ApiError.BadRequest("error-mentoring-watch-pair-invalid");
        }
        const viewers = await this.memberModel.findAll({
            where: { _id: dto.viewerIds },
            attributes: ["_id", "fullName", "status"],
            raw: true,
        });
        const oldViewers = current?.viewerIds ?? [];
        if (
            viewers.length !== dto.viewerIds.length ||
            viewers.some(
                (item) =>
                    item.status !== MemberStatus.ACTIVE &&
                    !oldViewers.includes(item._id),
            )
        )
            throw ApiError.BadRequest("error-mentoring-watch-viewer-invalid");
        return {
            name: dto.name.trim(),
            targetType: dto.targetType as string,
            pairs: dto.pairIds.map((id) => ({
                _id: id,
                code: found.get(id)?.code ?? existing.get(id).code,
            })),
            viewerIds: dto.viewerIds,
            startDate: dto.startDate,
            endDate: dto.endDate || null,
        };
    }

    private snapshot(row: {
        name: string;
        targetType: string;
        pairs: { _id: string; code: string }[];
        viewerIds: string[];
        startDate: string;
        endDate?: string | null;
    }) {
        return {
            name: row.name,
            targetType: row.targetType,
            pairs: row.pairs,
            viewerIds: row.viewerIds,
            startDate: row.startDate,
            endDate: row.endDate ?? null,
        };
    }

    private async describe(row: ReturnType<MentoringWatchService["snapshot"]>) {
        const members = await this.membersById(row.viewerIds);
        return `đối tượng ${TARGET_LABEL[row.targetType]}; cặp ${row.pairs.map((item) => item.code).join(", ")}; người xem (${row.viewerIds.length}): ${row.viewerIds.map((id) => members.get(id)?.fullName ?? id).join(", ")}; từ ${dmy(row.startDate)}${row.endDate ? ` đến ${dmy(row.endDate)}` : ""}`;
    }

    async create(user: User, dto: MentoringWatchDto) {
        await this.assertManager(user);
        const values = await this.validate(dto);
        const after = this.snapshot(values);
        const summary = `Tạo danh sách theo dõi mentoring "${values.name}": ${await this.describe(after)}`;
        const row = await this.sequelize.transaction(async (t) => {
            const created = await this.watchModel.create(
                { ...values, createdBy: user._id },
                { transaction: t },
            );
            await this.activityLog.log(
                user,
                {
                    module: "MENTORING",
                    action: "WATCH_LIST_CREATE",
                    targetId: created._id,
                    targetName: values.name,
                    summary,
                    detail: { after },
                },
                t,
            );
            return created.get({ plain: true });
        });
        return (await this.managerViews([row]))[0];
    }

    /** Khóa dòng trong transaction để 2 người sửa cùng lúc không ghi đè lịch sử của nhau */
    async update(user: User, id: string, dto: MentoringWatchDto) {
        await this.assertManager(user);
        const row = await this.sequelize.transaction(async (t) => {
            const current = await this.watchModel.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!current)
                throw ApiError.NotFound("error-mentoring-watch-not-found");
            if (current.endedAt)
                throw ApiError.Conflict("error-mentoring-watch-ended");
            const values = await this.validate(dto, current);
            const before = this.snapshot(current);
            const after = this.snapshot(values);
            if (JSON.stringify(before) === JSON.stringify(after))
                return current.get({ plain: true });
            await current.update(
                { ...values, updatedBy: user._id },
                { transaction: t },
            );
            await this.activityLog.log(
                user,
                {
                    module: "MENTORING",
                    action: "WATCH_LIST_UPDATE",
                    targetId: id,
                    targetName: values.name,
                    summary: `Sửa danh sách theo dõi mentoring "${values.name}": ${await this.describe(after)}`,
                    detail: { before, after },
                },
                t,
            );
            return current.get({ plain: true });
        });
        return (await this.managerViews([row]))[0];
    }

    /** Kết thúc: người xem mất quyền ngay; danh sách, lịch sử và dữ liệu mentoring gốc giữ nguyên */
    async end(user: User, id: string) {
        await this.assertManager(user);
        const row = await this.sequelize.transaction(async (t) => {
            const current = await this.watchModel.findByPk(id, {
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            if (!current)
                throw ApiError.NotFound("error-mentoring-watch-not-found");
            if (current.endedAt)
                throw ApiError.Conflict("error-mentoring-watch-ended");
            await current.update(
                { endedAt: this.timeService.now(), endedBy: user._id },
                { transaction: t },
            );
            await this.activityLog.log(
                user,
                {
                    module: "MENTORING",
                    action: "WATCH_LIST_END",
                    targetId: id,
                    targetName: current.name,
                    summary: `Kết thúc danh sách theo dõi mentoring "${current.name}"`,
                },
                t,
            );
            return current.get({ plain: true });
        });
        return (await this.managerViews([row]))[0];
    }

    async history(user: User, id: string) {
        await this.assertManager(user);
        return this.logModel.findAll({
            where: { module: "MENTORING", targetId: id },
            attributes: ["_id", "action", "summary", "actorName", "createdAt"],
            order: [["createdAt", "DESC"]],
            raw: true,
        });
    }

    // ---------------- Người được chỉ định ----------------

    /** Danh sách đang hiệu lực mà tôi được xem */
    async mine(user: User) {
        const memberId = await this.activeMemberId(user);
        if (!memberId) return [];
        const today = this.groupAccess.today();
        const rows = await this.watchModel.findAll({
            where: { endedAt: null },
            order: [["createdAt", "DESC"]],
            raw: true,
        });
        return rows
            .filter((row) => canViewWatchList(row, memberId, today))
            .map((row) => ({
                _id: row._id,
                name: row.name,
                targetType: row.targetType,
                startDate: row.startDate,
                endDate: row.endDate ?? null,
            }));
    }

    /**
     * Trạng thái các cặp của danh sách. Không có quyền và không tồn tại trả cùng một lỗi (không lộ danh sách nào có thật).
     */
    async board(user: User, id: string) {
        const row = await this.watchModel.findByPk(id, { raw: true });
        const allowed =
            (await this.recapAccess.isMentoringHead(user)) ||
            (row &&
                canViewWatchList(
                    row,
                    await this.activeMemberId(user),
                    this.groupAccess.today(),
                ));
        if (!row || !allowed)
            throw ApiError.Forbidden("error-mentoring-watch-forbidden");
        return {
            _id: row._id,
            name: row.name,
            targetType: row.targetType,
            startDate: row.startDate,
            endDate: row.endDate ?? null,
            status: watchStatusOf(row, this.groupAccess.today()),
            generatedAt: this.timeService.now(),
            pairs: await this.pairBoards(row),
        };
    }

    private async pairBoards(row: MentoringWatchListModel) {
        const ids = row.pairs.map((item) => item._id);
        const [pairs, sessions] = await Promise.all([
            this.pairModel.findAll({ where: { _id: ids }, raw: true }),
            this.sessionModel.findAll({ where: { pairId: ids }, raw: true }),
        ]);
        const [periods, recaps, members] = await Promise.all([
            this.periodModel.findAll({
                where: { _id: sessions.map((item) => item.periodId) },
                attributes: ["_id", "year", "month"],
                raw: true,
            }),
            // Chỉ lấy cột trạng thái: không đọc nội dung recap, điểm, nhận xét
            this.recapModel.findAll({
                where: { sessionId: sessions.map((item) => item._id) },
                attributes: [
                    "sessionId",
                    "role",
                    "firstSubmittedAt",
                    "isLate",
                    "reviewStatus",
                    "updatedAt",
                ],
                raw: true,
            }),
            this.membersById(
                pairs.flatMap((pair) => [pair.mentorId, pair.menteeId]),
            ),
        ]);
        const periodOf = new Map(periods.map((item) => [item._id, item]));
        const now = this.timeService.now();
        const today = vnParts(now);
        const brief = (memberId: string) => {
            const member = members.get(memberId);
            return member
                ? { memberCode: member.memberCode, fullName: member.fullName }
                : null;
        };
        return row.pairs.map((item) => {
            const pair = pairs.find((value) => value._id === item._id);
            const own = sessions
                .filter((session) => session.pairId === item._id)
                .map((session) => ({
                    session,
                    year: periodOf.get(session.periodId)?.year ?? 0,
                    month: periodOf.get(session.periodId)?.month ?? 0,
                }))
                .sort((a, b) => a.year - b.year || a.month - b.month);
            const months = own.map(({ session, year, month }) => {
                const recapOf = (role: MentoringRole) =>
                    recaps.find(
                        (recap) =>
                            recap.sessionId === session._id &&
                            recap.role === role,
                    );
                const imported =
                    !session.scheduledStartAt && session.importedStatus;
                const side = (role: MentoringRole) => {
                    const recap = recapOf(role);
                    return {
                        status: imported
                            ? (importedRoleStatus(session, role) ??
                              ("NO_SCHEDULE" as const))
                            : roleRecapStatus(session, recap, now),
                        reviewStatus: recap?.reviewStatus ?? null,
                    };
                };
                const mentor = side(MentoringRole.MENTOR);
                const mentee = side(MentoringRole.MENTEE);
                return {
                    year,
                    month,
                    pairStatus: imported
                        ? combineRecapStatuses(mentor.status, mentee.status)
                        : pairRecapStatus(
                              session,
                              mentor.status,
                              mentee.status,
                          ),
                    mentor,
                    mentee,
                    startAt: session.scheduledStartAt ?? null,
                    endAt: session.scheduledEndAt ?? null,
                };
            });
            const scheduled = own
                .filter(
                    ({ session }) =>
                        session.status !== "CANCELLED" &&
                        session.scheduledStartAt,
                )
                .map(({ session }) => ({
                    startAt: session.scheduledStartAt,
                    endAt: session.scheduledEndAt,
                }));
            const past = scheduled.filter(
                (slot) => new Date(slot.startAt) <= now,
            );
            const changes = [
                pair?.updatedAt,
                ...own.map(({ session }) => session.updatedAt),
                ...recaps
                    .filter((recap) =>
                        own.some(
                            ({ session }) => session._id === recap.sessionId,
                        ),
                    )
                    .map((recap) => recap.updatedAt),
            ]
                .filter(Boolean)
                .map((value) => new Date(value).getTime());
            return {
                _id: item._id,
                code: item.code,
                /** null: cặp đã bị xóa khỏi hệ thống */
                status: pair?.status ?? null,
                mentor: pair ? brief(pair.mentorId) : null,
                mentee: pair ? brief(pair.menteeId) : null,
                months,
                lastSchedule: past[past.length - 1] ?? null,
                nextSchedule:
                    scheduled.find((slot) => new Date(slot.startAt) > now) ??
                    null,
                attention:
                    pair?.status === MentoringPairStatus.ACTIVE
                        ? watchAttention(
                              months as WatchMonth[],
                              row.targetType,
                              today,
                          )
                        : [],
                lastUpdatedAt: changes.length
                    ? new Date(Math.max(...changes))
                    : null,
            };
        });
    }
}
