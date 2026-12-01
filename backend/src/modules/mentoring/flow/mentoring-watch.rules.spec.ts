import {
    WatchMonth,
    canViewWatchList,
    watchAttention,
    watchStatusOf,
} from "./mentoring-watch.rules";

describe("Theo dõi cặp mentoring", () => {
    const today = "2026-12-01";
    const list = { startDate: "2026-11-01", viewerIds: ["m1"] };

    it("trạng thái danh sách theo thời hạn (tính cả 2 đầu) và kết thúc sớm", () => {
        expect(watchStatusOf(list, today)).toBe("ACTIVE");
        expect(watchStatusOf({ startDate: today, endDate: today }, today)).toBe(
            "ACTIVE",
        );
        expect(watchStatusOf({ startDate: "2026-12-02" }, today)).toBe(
            "UPCOMING",
        );
        expect(watchStatusOf({ ...list, endDate: "2026-11-30" }, today)).toBe(
            "EXPIRED",
        );
        expect(watchStatusOf({ ...list, endedAt: new Date() }, today)).toBe(
            "ENDED",
        );
    });

    it("chỉ người còn trong danh sách đang hiệu lực mới xem được", () => {
        expect(canViewWatchList(list, "m1", today)).toBe(true);
        expect(canViewWatchList(list, "m2", today)).toBe(false);
        expect(canViewWatchList(list, null, today)).toBe(false);
        expect(
            canViewWatchList({ ...list, endedAt: new Date() }, "m1", today),
        ).toBe(false);
        expect(
            canViewWatchList({ ...list, endDate: "2026-11-30" }, "m1", today),
        ).toBe(false);
        expect(
            canViewWatchList({ ...list, startDate: "2026-12-02" }, "m1", today),
        ).toBe(false);
    });

    it("nêu điều cần chú ý theo phía được theo dõi, bỏ qua tháng chưa tới và buổi đã hủy", () => {
        const month = (
            value: number,
            mentee: string,
            mentor: string,
            extra: Partial<WatchMonth> = {},
        ) =>
            ({
                year: 2026,
                month: value,
                pairStatus: "PENDING",
                mentee: { status: mentee, reviewStatus: null },
                mentor: { status: mentor, reviewStatus: null },
                ...extra,
            }) as WatchMonth;
        const months = [
            month(10, "MISSING", "LATE"),
            month(11, "SUBMITTED", "SUBMITTED", {
                mentee: { status: "PENDING", reviewStatus: "REJECTED" },
            }),
            month(12, "NO_SCHEDULE", "NO_SCHEDULE"),
            {
                ...month(1, "NO_SCHEDULE", "NO_SCHEDULE"),
                year: 2027,
            },
        ];
        const now = { year: 2026, month: 12 };
        expect(watchAttention(months, "MENTEE", now)).toEqual([
            "Tháng 10: MTE quá hạn chưa nộp recap",
            "Tháng 11: recap MTE bị trả lại",
            "Tháng 12: chưa có lịch mentoring",
        ]);
        expect(watchAttention(months, "MENTOR", now)).toEqual([
            "Tháng 10: MTO nộp recap muộn",
            "Tháng 12: chưa có lịch mentoring",
        ]);
        expect(
            watchAttention(
                [month(10, "MISSING", "MISSING", { pairStatus: "CANCELLED" })],
                "MENTEE",
                now,
            ),
        ).toEqual([]);
    });
});
