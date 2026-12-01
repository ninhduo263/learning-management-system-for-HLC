import { MemberType } from "@module/member/common/constant";
import { PairRecapStatus, RoleRecapStatus } from "./mentoring-rules";

/** Mỗi danh sách theo dõi đúng 3 cặp */
export const WATCH_PAIR_COUNT = 3;
/** Số người xem tối đa của một danh sách */
export const WATCH_MAX_VIEWERS = 12;

export type WatchStatus = "UPCOMING" | "ACTIVE" | "EXPIRED" | "ENDED";

export interface WatchPeriodLike {
    startDate: string;
    endDate?: string | null;
    endedAt?: Date | string | null;
}

/** Trạng thái danh sách vào ngày today (YYYY-MM-DD giờ VN), tính cả 2 đầu */
export function watchStatusOf(
    list: WatchPeriodLike,
    today: string,
): WatchStatus {
    if (list.endedAt) return "ENDED";
    if (list.endDate && list.endDate < today) return "EXPIRED";
    if (list.startDate > today) return "UPCOMING";
    return "ACTIVE";
}

/** Người xem chỉ có quyền khi danh sách đang hiệu lực và tên mình còn trong danh sách */
export const canViewWatchList = (
    list: WatchPeriodLike & { viewerIds: string[] },
    memberId: string | null | undefined,
    today: string,
) =>
    Boolean(memberId) &&
    (list.viewerIds ?? []).includes(memberId) &&
    watchStatusOf(list, today) === "ACTIVE";

export interface WatchMonth {
    year: number;
    month: number;
    pairStatus: PairRecapStatus;
    mentor: { status: RoleRecapStatus; reviewStatus: string | null };
    mentee: { status: RoleRecapStatus; reviewStatus: string | null };
}

/**
 * Điều cần chú ý của cặp, suy ra từ trạng thái sẵn có (không lưu riêng). Chỉ xét các tháng đã tới; recap xét theo phía
 * được theo dõi (MTE hoặc MTO).
 */
export function watchAttention(
    months: WatchMonth[],
    targetType: string,
    now: { year: number; month: number },
): string[] {
    const side = targetType === MemberType.MENTOR ? "mentor" : "mentee";
    const sideLabel = side === "mentor" ? "MTO" : "MTE";
    const result: string[] = [];
    for (const item of months) {
        if (item.year * 12 + item.month > now.year * 12 + now.month) continue;
        if (item.pairStatus === "CANCELLED") continue;
        const label = `Tháng ${item.month}`;
        const own = item[side];
        if (own.status === "NO_SCHEDULE")
            result.push(`${label}: chưa có lịch mentoring`);
        else if (own.reviewStatus === "REJECTED")
            result.push(`${label}: recap ${sideLabel} bị trả lại`);
        else if (own.status === "MISSING")
            result.push(`${label}: ${sideLabel} quá hạn chưa nộp recap`);
        else if (own.status === "LATE")
            result.push(`${label}: ${sideLabel} nộp recap muộn`);
    }
    return result;
}
