import { StrObjectId } from "@common/constant";
import { Entity } from "@module/repository";
import { Column, DataType, Model, Table } from "sequelize-typescript";

/**
 * Danh sách theo dõi trạng thái mentoring: Trưởng ban Mentoring chọn cặp và chỉ định người được XEM. Không lưu trạng
 * thái mentoring (luôn đọc từ buổi / recap gốc). Lịch sử tạo / sửa / kết thúc nằm ở ActivityLog (targetId = _id).
 */
@Table({ tableName: Entity.MENTORING_WATCH_LIST })
export class MentoringWatchListModel extends Model {
    @StrObjectId()
    _id: string;

    @Column({ type: DataType.STRING(255), allowNull: false })
    name: string;

    /** MENTEE (theo dõi phía MTE) hoặc MENTOR (theo dõi phía MTO) */
    @Column({ type: DataType.STRING(10), allowNull: false })
    targetType: string;

    /** Cặp được theo dõi; giữ mã để vẫn nhận diện được khi cặp đã bị xóa */
    @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
    pairs: { _id: string; code: string }[];

    /** Thành viên được xem */
    @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
    viewerIds: string[];

    @Column({ type: DataType.DATEONLY, allowNull: false })
    startDate: string;

    /** null = tới khi Trưởng ban kết thúc */
    @Column({ type: DataType.DATEONLY, allowNull: true })
    endDate?: string;

    @Column({ type: DataType.STRING(24), allowNull: false })
    createdBy: string;

    @Column({ type: DataType.STRING(24), allowNull: true })
    updatedBy?: string;

    /** Kết thúc sớm: mọi người xem mất quyền ngay */
    @Column({ type: DataType.DATE, allowNull: true })
    endedAt?: Date;

    @Column({ type: DataType.STRING(24), allowNull: true })
    endedBy?: string;
}
