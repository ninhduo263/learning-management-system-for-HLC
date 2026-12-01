import { MemberType } from "@module/member/common/constant";
import {
    ArrayMaxSize,
    ArrayMinSize,
    ArrayNotEmpty,
    ArrayUnique,
    IsArray,
    IsIn,
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
    MaxLength,
} from "class-validator";
import { WATCH_MAX_VIEWERS, WATCH_PAIR_COUNT } from "../mentoring-watch.rules";

const PAIR_MESSAGE = `Chọn đúng ${WATCH_PAIR_COUNT} cặp mentoring khác nhau`;

export class MentoringWatchDto {
    @IsString()
    @Matches(/\S/, { message: "Nhập tên hoặc mục đích theo dõi" })
    @MaxLength(255)
    name: string;

    @IsIn(Object.values(MemberType), { message: "Chọn đối tượng MTE hoặc MTO" })
    targetType: MemberType;

    @IsArray()
    @IsString({ each: true })
    @ArrayMinSize(WATCH_PAIR_COUNT, { message: PAIR_MESSAGE })
    @ArrayMaxSize(WATCH_PAIR_COUNT, { message: PAIR_MESSAGE })
    @ArrayUnique({ message: PAIR_MESSAGE })
    pairIds: string[];

    @IsArray()
    @IsString({ each: true })
    @ArrayNotEmpty({ message: "Chọn ít nhất một người được xem" })
    @ArrayMaxSize(WATCH_MAX_VIEWERS, {
        message: `Tối đa ${WATCH_MAX_VIEWERS} người được xem`,
    })
    @ArrayUnique({ message: "Người xem bị trùng" })
    viewerIds: string[];

    @IsNotEmpty()
    @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Ngày bắt đầu dạng YYYY-MM-DD" })
    startDate: string;

    /** Bỏ trống: theo dõi tới khi Trưởng ban kết thúc */
    @Matches(/^\d{4}-\d{2}-\d{2}$/, {
        message: "Ngày kết thúc dạng YYYY-MM-DD",
    })
    @IsOptional()
    endDate?: string | null;
}
