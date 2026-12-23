import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { ApiError } from "@config/exception/api-error";
import { vnDateKey } from "@common/utils/vn-date.util";
import { AdminScope } from "@module/permission/common/constant";
import { RolePermission } from "@module/organization/common/constant";
import { GroupAccessService } from "@module/organization/flow/group-access.service";
import { DepartmentModel } from "@module/organization/models/department.model";
import { MemberPositionModel } from "@module/organization/models/member-position.model";
import { PositionModel } from "@module/organization/models/position.model";
import { TimeService } from "@module/time/time.service";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op } from "sequelize";
import * as XLSX from "xlsx";
import { MemberStatus, MemberType } from "../common/constant";
import { MemberModel } from "../models/member.model";
import { ProvinceModel } from "../models/province.model";
import { SAMPLE_ROW_MARK } from "./member-tools.service";
import { ProvinceService } from "./province.service";
import { CatalogService } from "@module/catalog/catalog.service";

const TYPE_LABEL: Record<string, string> = {
    [MemberType.MENTEE]: "Mentee",
    [MemberType.MENTOR]: "Mentor",
};
const STATUS_LABEL: Record<string, string> = {
    ACTIVE: "Đang hoạt động",
    INACTIVE: "Ngừng hoạt động",
};
const dmy = (value?: string | null) =>
    value ? value.split("-").reverse().join("/") : "";

/**
 * Xuất xlsx danh sách thành viên bản đầy đủ: hồ sơ + nhóm + chức vụ + trạng thái. Thông tin cá nhân nhạy cảm
 * (số tài khoản, ngày sinh, SĐT, email, quê quán, địa chỉ) chỉ có khi người xuất có quyền
 * "Xuất dữ liệu cá nhân" (hoặc Admin toàn cục). Mỗi lần xuất được ghi nhật ký.
 */
@Injectable()
export class MemberExportService {
    constructor(
        private readonly groupAccess: GroupAccessService,
        private readonly activityLog: ActivityLogService,
        private readonly timeService: TimeService,
        private readonly catalogs: CatalogService,
        @InjectModel(MemberModel)
        private readonly memberModel: typeof MemberModel,
        @InjectModel(ProvinceModel)
        private readonly provinceModel: typeof ProvinceModel,
        @InjectModel(MemberPositionModel)
        private readonly memberPositionModel: typeof MemberPositionModel,
        @InjectModel(PositionModel)
        private readonly positionModel: typeof PositionModel,
        @InjectModel(DepartmentModel)
        private readonly departmentModel: typeof DepartmentModel,
    ) {}

    async export(user: User, memberType?: string) {
        const caps = await this.groupAccess.capabilities(user);
        const personal =
            caps.superAdmin || caps.actions.has(RolePermission.EXPORT_PERSONAL);
        if (!personal && !caps.scopes.has(AdminScope.MENTEE))
            throw ApiError.Forbidden("error-action-forbidden");
        const type = Object.values(MemberType).includes(
            memberType as MemberType,
        )
            ? memberType
            : undefined;
        const members = await this.memberModel.findAll({
            where: type ? { memberType: type } : {},
            order: [
                ["memberType", "ASC"],
                ["memberCode", "ASC"],
            ],
            raw: true,
        });
        const provinces = new Map(
            (await this.provinceModel.findAll({ raw: true })).map((item) => [
                item.code,
                item.name,
            ]),
        );
        const careers = new Map(
            (await this.catalogs.list("CAREER", true)).map((row) => [
                row.code,
                row.name,
            ]),
        );
        const groups = await this.groupAccess.groups(true);
        const groupMap = new Map(groups.map((item) => [item._id, item]));
        const memberships = await this.groupAccess.currentMemberships();
        const today = vnDateKey(this.timeService.now());
        const assignments = await this.memberPositionModel.findAll({
            where: {
                startDate: { [Op.lte]: today },
                [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
            },
            raw: true,
        });
        const positions = new Map(
            (await this.positionModel.findAll({ raw: true })).map((item) => [
                item._id,
                item,
            ]),
        );
        const departments = new Map(
            (await this.departmentModel.findAll({ raw: true })).map((item) => [
                item._id,
                item,
            ]),
        );
        const groupName = (memberId: string, kind: string) =>
            memberships
                .filter(
                    (row) =>
                        row.memberId === memberId &&
                        (groupMap.get(row.groupId)?.groupKind ?? "MENTEE") ===
                            kind,
                )
                .map((row) => groupMap.get(row.groupId)?.name)
                .filter(Boolean)
                .join(", ");
        const roles = (memberId: string) =>
            assignments
                .filter((row) => row.memberId === memberId)
                .map(
                    (row) =>
                        `${positions.get(row.positionId)?.name ?? ""} - ${departments.get(row.departmentId)?.name ?? ""}${row.endDate ? ` (đến ${dmy(row.endDate)})` : ""}`,
                )
                .join("; ");
        const rows = members.map((member, index) => ({
            STT: index + 1,
            "Mã thành viên": member.memberCode,
            "Họ và tên": member.fullName,
            "Đối tượng": TYPE_LABEL[member.memberType] ?? member.memberType,
            "Trạng thái":
                STATUS_LABEL[member.status ?? MemberStatus.ACTIVE] ??
                member.status,
            "Giới tính":
                { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác" }[
                    member.gender as string
                ] ?? "",
            ...(personal && {
                "Ngày sinh": dmy(member.dateOfBirth),
                // Thành viên đã chọn ẩn số: chỉ Admin toàn cục và Trưởng ban xuất được số
                "Số điện thoại":
                    member.hidePhone && !caps.superAdmin && !caps.departmentHead
                        ? member.phone
                            ? "(đã ẩn)"
                            : ""
                        : (member.phone ?? ""),
                Email: member.email ?? "",
                "Quê quán": member.hometownCode
                    ? (provinces.get(member.hometownCode) ??
                      member.hometownCode)
                    : "",
                "Địa chỉ (tỉnh, thành phố)": member.addressCode
                    ? (provinces.get(member.addressCode) ?? member.addressCode)
                    : "",
                "Địa chỉ cũ (nhập tự do)": member.address ?? "",
                "Số tài khoản": member.bankAccount ?? "",
                // CCCD: chỉ Admin toàn cục
                ...(caps.superAdmin && { "Số CCCD": member.nationalId ?? "" }),
                "Ngân hàng": member.bankName ?? "",
            }),
            "Ngành học": (member.majorCodes ?? [])
                .map((code) => careers.get(code) ?? code)
                .join("; "),
            "Ngành nghề": (member.occupationCodes ?? [])
                .map((code) => careers.get(code) ?? code)
                .join("; "),
            "Link profile": member.profileUrl ?? "",
            "Nhóm MTE": groupName(member._id, "MENTEE"),
            "Nhóm HLC Fund": groupName(member._id, "FUND"),
            "Chức vụ đang giữ": roles(member._id),
            "Ngày tham gia": dmy(member.joinedAt),
            "Bắt đầu phụ cấp": dmy(member.allowanceStartDate),
            "Diện phụ cấp sinh hoạt": member.livingAllowanceType ?? "",
            "Cần chọn lại tỉnh": ProvinceService.needsReview(member)
                ? "Có"
                : "",
            "Ghi chú": member.note ?? "",
        }));
        const header = [
            "STT",
            "Mã thành viên",
            "Họ và tên",
            "Đối tượng",
            "Trạng thái",
            "Giới tính",
            ...(personal
                ? [
                      "Ngày sinh",
                      "Số điện thoại",
                      "Email",
                      "Quê quán",
                      "Địa chỉ (tỉnh, thành phố)",
                      "Địa chỉ cũ (nhập tự do)",
                      "Số tài khoản",
                      ...(caps.superAdmin ? ["Số CCCD"] : []),
                      "Ngân hàng",
                  ]
                : []),
            "Ngành học",
            "Ngành nghề",
            "Link profile",
            "Nhóm MTE",
            "Nhóm HLC Fund",
            "Chức vụ đang giữ",
            "Ngày tham gia",
            "Bắt đầu phụ cấp",
            "Diện phụ cấp sinh hoạt",
            "Cần chọn lại tỉnh",
            "Ghi chú",
        ];
        const sheet = XLSX.utils.json_to_sheet(rows, { header });
        this.formatTextColumns(sheet, header, rows.length, [
            "Mã thành viên",
            "Số điện thoại",
            "Số tài khoản",
            "Số CCCD",
        ]);
        sheet["!cols"] = header.map((key) => ({
            wch: Math.min(Math.max(key.length + 4, 12), 40),
        }));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, sheet, "Thanh vien");
        const buffer = XLSX.write(workbook, {
            type: "buffer",
            bookType: "xlsx",
        }) as Buffer;
        const label = type ? TYPE_LABEL[type].toLowerCase() : "tat-ca";
        const fileName = `danh-sach-thanh-vien-${label}-${today}${personal ? "" : "-co-ban"}.xlsx`;
        await this.activityLog.log(user, {
            module: "MEMBER",
            action: personal ? "MEMBER_EXPORT_PERSONAL" : "MEMBER_EXPORT",
            summary: `Xuất danh sách ${rows.length} thành viên (${type ? TYPE_LABEL[type] : "MTE và MTO"}) ${personal ? "bản đầy đủ có thông tin cá nhân" : "bản cơ bản, không có thông tin cá nhân"}`,
            detail: { memberType: type ?? "ALL", count: rows.length, personal },
        });
        return { fileName, buffer };
    }

    /** Xuất file Excel mẫu dùng để import/cập nhật hàng loạt thành viên */
    async template(user: User) {
        const caps = await this.groupAccess.capabilities(user);
        if (!caps.superAdmin)
            throw ApiError.Forbidden("error-action-forbidden");
        const header = [
            "Mã thành viên",
            "Họ và tên",
            "Giới tính",
            "Ngày sinh",
            "Số điện thoại",
            "Email",
            "Quê quán",
            "Địa chỉ (tỉnh, thành phố)",
            "Địa chỉ cũ (nhập tự do)",
            "Số tài khoản",
            "Ngân hàng",
            "Số CCCD",
            "Ngành học",
            "Ngành nghề",
            "Link profile",
            "Ngày tham gia",
            "Bắt đầu phụ cấp",
            "Diện phụ cấp sinh hoạt",
            "Trạng thái",
            "Ghi chú",
        ];
        const sampleRows = [
            {
                "Mã thành viên": "HLC-MTE-00999",
                "Họ và tên": `Nguyễn Văn Mẫu (${SAMPLE_ROW_MARK})`,
                "Giới tính": "Nam",
                "Ngày sinh": "15/05/2005",
                "Số điện thoại": "0912345678",
                Email: "mte.mau@example.com",
                "Quê quán": "Hà Nội",
                "Địa chỉ (tỉnh, thành phố)": "Hà Nội",
                "Địa chỉ cũ (nhập tự do)": "",
                "Số tài khoản": "0123456789012",
                "Ngân hàng": "MB Bank",
                "Số CCCD": "001205000999",
                "Ngành học": "Công nghệ thông tin",
                "Ngành nghề": "Công nghệ thông tin",
                "Link profile": "",
                "Ngày tham gia": "01/09/2026",
                "Bắt đầu phụ cấp": "01/10/2026",
                "Diện phụ cấp sinh hoạt": "",
                "Trạng thái": "Đang hoạt động",
                "Ghi chú": "Dòng ví dụ Mentee",
            },
            {
                "Mã thành viên": "HLC-MTO-00999",
                "Họ và tên": `Trần Thị Mẫu (${SAMPLE_ROW_MARK})`,
                "Giới tính": "Nữ",
                "Ngày sinh": "20/08/1995",
                "Số điện thoại": "0987654321",
                Email: "mto.mau@example.com",
                "Quê quán": "TP. Hồ Chí Minh",
                "Địa chỉ (tỉnh, thành phố)": "TP. Hồ Chí Minh",
                "Địa chỉ cũ (nhập tự do)": "",
                "Số tài khoản": "9876543210987",
                "Ngân hàng": "Vietcombank",
                "Số CCCD": "079195000999",
                "Ngành học": "Kinh tế / Tài chính",
                "Ngành nghề": "Tài chính - Ngân hàng",
                "Link profile": "",
                "Ngày tham gia": "01/09/2026",
                "Bắt đầu phụ cấp": "",
                "Diện phụ cấp sinh hoạt": "",
                "Trạng thái": "Đang hoạt động",
                "Ghi chú": "Dòng ví dụ Mentor",
            },
        ];
        const sheet = XLSX.utils.json_to_sheet(sampleRows, { header });
        this.formatTextColumns(sheet, header, sampleRows.length, [
            "Mã thành viên",
            "Số điện thoại",
            "Số tài khoản",
            "Số CCCD",
        ]);
        sheet["!cols"] = header.map((key) => ({
            wch: Math.min(Math.max(key.length + 4, 14), 38),
        }));

        const guideRows = [
            {
                Cột: "Mã thành viên (Bắt buộc)",
                "Định dạng / Lưu ý":
                    "Đúng mẫu HLC-MTE-xxxxx (Mentee) hoặc HLC-MTO-xxxxx (Mentor). Hệ thống tạo mới nếu mã chưa tồn tại, cập nhật nếu mã đã có.",
            },
            {
                Cột: "Họ và tên (Bắt buộc)",
                "Định dạng / Lưu ý": "Họ và tên đầy đủ của thành viên.",
            },
            {
                Cột: "Giới tính",
                "Định dạng / Lưu ý": "Nam / Nữ / Khác (có thể để trống).",
            },
            {
                Cột: "Ngày sinh / Ngày tham gia / Bắt đầu phụ cấp",
                "Định dạng / Lưu ý":
                    "Định dạng dd/mm/yyyy (ví dụ 29/10/2007) hoặc yyyy-mm-dd.",
            },
            {
                Cột: "Số điện thoại / Số tài khoản / Số CCCD",
                "Định dạng / Lưu ý":
                    "Để định dạng Text để không mất số 0 ở đầu. Số CCCD gồm 12 chữ số và không trùng thành viên khác.",
            },
            {
                Cột: "Quê quán / Địa chỉ (tỉnh, thành phố) / Ngân hàng / Ngành học / Ngành nghề",
                "Định dạng / Lưu ý":
                    "Nhập tên tiếng Việt hoặc mã danh mục. Nhiều ngành cách nhau bằng dấu chấm phẩy (;).",
            },
            {
                Cột: "Trạng thái",
                "Định dạng / Lưu ý":
                    "Đang hoạt động (hoặc Có/Yes/Active) / Ngừng hoạt động (hoặc Không/No/Inactive).",
            },
            {
                Cột: "Lưu ý khi cập nhật hàng loạt",
                "Định dạng / Lưu ý":
                    "Bạn có thể xuất file từ nút 'Xuất xlsx đầy đủ', sửa trực tiếp rồi import lại. Cột không có trong file hoặc ô để trống sẽ giữ nguyên dữ liệu cũ; muốn xóa một thông tin thì sửa trên màn hình thành viên.",
            },
        ];
        const guideSheet = XLSX.utils.json_to_sheet(guideRows);
        guideSheet["!cols"] = [{ wch: 46 }, { wch: 88 }];

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, sheet, "Thanh vien");
        XLSX.utils.book_append_sheet(workbook, guideSheet, "Huong dan");
        const buffer = XLSX.write(workbook, {
            type: "buffer",
            bookType: "xlsx",
        }) as Buffer;
        return {
            fileName: "mau-import-thanh-vien-hlc.xlsx",
            buffer,
        };
    }

    /** Đánh dấu định dạng Text (@) cho các cột chứa mã/số có số 0 đầu để Excel không tự đổi thành số khoa học */
    private formatTextColumns(
        sheet: XLSX.WorkSheet,
        header: string[],
        rowCount: number,
        columnNames: string[],
    ) {
        const colIndices = columnNames
            .map((name) => header.indexOf(name))
            .filter((idx) => idx >= 0);
        for (const col of colIndices) {
            for (let r = 1; r <= rowCount; r += 1) {
                const addr = XLSX.utils.encode_cell({ r, c: col });
                const cell = sheet[addr];
                if (cell && cell.v !== undefined && cell.v !== null) {
                    cell.t = "s";
                    cell.v = String(cell.v);
                    cell.z = "@";
                }
            }
        }
    }
}
