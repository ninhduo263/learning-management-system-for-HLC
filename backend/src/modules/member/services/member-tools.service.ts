import { createUserPassword } from "@common/constant";
import { ApiError } from "@config/exception/api-error";
import { ActivityLogService } from "@module/activity-log/activity-log.service";
import { matchBankCode } from "@module/catalog/bank-match";
import { CatalogService } from "@module/catalog/catalog.service";
import { UserModel } from "@module/repository/sequelize/model/user.model";
import { SystemRole } from "@module/user/common/constant";
import { User } from "@module/user/entities/user.entity";
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op } from "sequelize";
import * as XLSX from "xlsx";
import { Gender, MemberStatus, MemberType } from "../common/constant";
import { MemberModel } from "../models/member.model";
import { normalizePlace } from "./province-catalog";
import { MemberProfileService } from "./member-profile.service";
import { ProvinceService } from "./province.service";

const normalizeHeader = (value: unknown) =>
    String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

/** Bí danh tiêu đề cột (tương thích cả file xuất từ hệ thống lẫn file Excel cũ) */
const COLUMNS: Record<string, string[]> = {
    memberCode: [
        "Mã thành viên",
        "HLC ID (Nhập tay)",
        "HLC ID",
        "Mã định danh",
        "memberCode",
    ],
    fullName: [
        "Họ và tên",
        "HỌ VÀ TÊN (Nhập tay)",
        "HỌ VÀ TÊN",
        "Họ tên",
        "fullName",
    ],
    gender: ["Giới tính", "gender"],
    email: ["Email", "EMAIL (Nhập tay)", "EMAIL", "email"],
    phone: ["Số điện thoại", "SĐT (Nhập tay)", "SĐT", "Điện thoại", "phone"],
    bankAccount: [
        "Số tài khoản",
        "SỐ TÀI KHOẢN (Nhập tay)",
        "SỐ TÀI KHOẢN",
        "STK",
        "bankAccount",
    ],
    bankName: [
        "Ngân hàng",
        "NGÂN HÀNG (Chọn list)",
        "NGÂN HÀNG",
        "bankName",
        "bankCode",
    ],
    nationalId: ["Số CCCD", "CCCD", "CMND", "Số CMND/CCCD", "nationalId"],
    dateOfBirth: ["Ngày sinh", "NGÀY SINH", "dateOfBirth", "dob"],
    hometown: ["Quê quán", "hometown", "hometownCode"],
    addressProvince: [
        "Địa chỉ (tỉnh, thành phố)",
        "Tỉnh/Thành phố",
        "Tỉnh thành",
        "addressCode",
    ],
    address: ["Địa chỉ cũ (nhập tự do)", "Địa chỉ", "address"],
    major: ["Ngành học", "major", "majorCodes"],
    occupation: ["Ngành nghề", "occupation", "occupationCodes"],
    livingAllowanceType: [
        "Diện phụ cấp sinh hoạt",
        "DIỆN HỖ TRỢ SINH HOẠT PHÍ (Chọn list)",
        "DIỆN HỖ TRỢ SINH HOẠT PHÍ",
        "Diện hỗ trợ",
        "Diện phụ cấp",
        "livingAllowanceType",
    ],
    joinedAt: [
        "Ngày tham gia",
        "Ngày gia nhập",
        "THỜI GIAN GIA NHẬP HLC (Chọn ngày)",
        "Thời gian gia nhập HLC",
        "joinedAt",
    ],
    allowanceStartDate: [
        "Bắt đầu phụ cấp",
        "Ngày bắt đầu phụ cấp",
        "THỜI GIAN BẮT ĐẦU NHẬN TRỢ CẤP (Chọn ngày)",
        "Thời gian bắt đầu nhận trợ cấp",
        "allowanceStartDate",
    ],
    profileUrl: ["Link profile", "PROFILE", "profileUrl"],
    status: ["Trạng thái", "Đang hoạt động", "isActive", "status"],
    note: ["Ghi chú", "note"],
};

const pad2 = (value: number) => String(value).padStart(2, "0");

/** dd/mm/yyyy, yyyy-mm-dd hoặc số serial Excel -> YYYY-MM-DD; "" -> null; sai -> undefined */
function parseDate(raw: unknown): string | null | undefined {
    if (raw === null || raw === undefined || String(raw).trim() === "")
        return null;
    if (typeof raw === "number") {
        const parsed = XLSX.SSF.parse_date_code(raw);
        return parsed
            ? `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`
            : undefined;
    }
    const text = String(raw).trim();
    const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
    const [year, month, day] = dmy
        ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
        : ymd
          ? [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])]
          : [NaN, NaN, NaN];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
        Number.isNaN(date.getTime()) ||
        date.getUTCDate() !== day ||
        date.getUTCMonth() !== month - 1
    ) {
        return undefined;
    }
    return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Dòng ví dụ trong file mẫu (xem MemberExportService.template): không được tạo thành thành viên thật */
export const SAMPLE_ROW_MARK = "Xóa dòng ví dụ trước khi import";

const isMaskedValue = (raw: unknown) => {
    const s = String(raw ?? "")
        .trim()
        .toLowerCase();
    return s === "(đã ẩn)" || s === "(da an)" || /[•*]/.test(s);
};

function normalizePhone(raw: unknown) {
    let phone = String(raw ?? "")
        .trim()
        .replace(/[^\d+]/g, "");
    if (/^\d{9}$/.test(phone)) phone = `0${phone}`;
    if (/^\+84\d{9}$/.test(phone)) phone = `0${phone.slice(3)}`;
    if (/^84\d{9}$/.test(phone)) phone = `0${phone.slice(2)}`;
    return phone || null;
}

function parseGender(raw: unknown): Gender | null | undefined {
    const text = normalizeHeader(raw);
    if (!text) return null;
    if (["nam", "male", "m"].includes(text)) return Gender.MALE;
    if (["nu", "female", "f"].includes(text)) return Gender.FEMALE;
    if (["khac", "other", "o"].includes(text)) return Gender.OTHER;
    return undefined;
}

function parseStatus(raw: unknown): MemberStatus | null | undefined {
    const text = normalizeHeader(raw);
    if (!text) return null;
    if (
        [
            "yes",
            "co",
            "active",
            "true",
            "1",
            "danghoatdong",
            "hoatdong",
        ].includes(text)
    )
        return MemberStatus.ACTIVE;
    if (
        [
            "no",
            "khong",
            "inactive",
            "false",
            "0",
            "nghi",
            "ngunghoatdong",
        ].includes(text)
    )
        return MemberStatus.INACTIVE;
    return undefined;
}

function readSpreadsheet(buffer: Buffer, fileName?: string): XLSX.WorkBook {
    const isZip =
        buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    const isOle =
        buffer.length >= 4 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0;
    const lowerName = (fileName ?? "").toLowerCase();
    if (lowerName.endsWith(".csv") || (!isZip && !isOle)) {
        const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
        return XLSX.read(text, { type: "string", raw: true });
    }
    return XLSX.read(buffer, { type: "buffer", cellDates: false });
}

/** Ngày sinh YYYY-MM-DD -> mật khẩu ddmmyyyy (giống quy ước hệ thống cũ) */
const birthDatePassword = (dateOfBirth?: string | null) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateOfBirth ?? ""));
    return match ? `${match[3]}${match[2]}${match[1]}` : null;
};

@Injectable()
export class MemberToolsService {
    constructor(
        @InjectModel(MemberModel)
        private readonly memberModel: typeof MemberModel,
        @InjectModel(UserModel)
        private readonly userModel: typeof UserModel,
        private readonly provinces: ProvinceService,
        private readonly catalogs: CatalogService,
        private readonly activityLog: ActivityLogService,
        private readonly profiles: MemberProfileService,
    ) {}

    async getMemberOfUser(user: User) {
        const member = await this.memberModel.findOne({
            where: { userId: user._id },
            raw: true,
        });
        return member ?? null;
    }

    /**
     * Import/cập nhật thành viên từ file Excel/CSV (theo mã thành viên).
     * Tương thích file xuất từ "Xuất xlsx đầy đủ". Cột không có trong file hoặc ô để trống: giữ nguyên dữ liệu cũ
     * (muốn xóa một thông tin thì sửa trên màn hình thành viên). Cập nhật đi qua MemberProfileService.applyOfficial
     * như khi Admin sửa tay: có lịch sử từng trường và kỳ bắt đầu áp dụng khi đổi ngân hàng.
     */
    async importFile(
        buffer: Buffer,
        options?: { user?: User; originalName?: string },
    ) {
        let workbook: XLSX.WorkBook;
        try {
            workbook = readSpreadsheet(buffer, options?.originalName);
        } catch {
            throw ApiError.BadRequest("error-import-file-invalid");
        }
        const result = {
            created: 0,
            updated: 0,
            failed: 0,
            errors: [] as { sheet: string; row: number; message: string }[],
        };

        // Tải sẵn danh mục 1 lần để tra cứu nhanh (không gây N+1 query)
        const [provinceRows, bankRows, careerRows] = await Promise.all([
            this.provinces.list(true),
            this.catalogs.list("BANK", true),
            this.catalogs.list("CAREER", true),
        ]);

        const matchProvince = (raw: string): string | null => {
            if (!raw) return null;
            const upper = raw.trim().toUpperCase();
            const byCode = provinceRows.find(
                (p) => p.code.toUpperCase() === upper,
            );
            if (byCode) return byCode.mergedInto || byCode.code;
            const value = ` ${normalizePlace(raw)} `;
            if (!value.trim()) return null;
            let best: { code: string; index: number; length: number } | null =
                null;
            for (const province of provinceRows) {
                const target = province.mergedInto || province.code;
                for (const alias of [
                    province.name,
                    ...(province.aliases ?? []),
                ]) {
                    const key = normalizePlace(alias);
                    if (!key) continue;
                    const index = value.lastIndexOf(` ${key} `);
                    if (index < 0) continue;
                    if (
                        !best ||
                        index > best.index ||
                        (index === best.index && key.length > best.length)
                    )
                        best = { code: target, index, length: key.length };
                }
            }
            return best?.code ?? null;
        };

        const matchBank = (
            raw: string,
        ): { code: string | null; name: string | null } => {
            if (!raw) return { code: null, name: null };
            const code = matchBankCode(bankRows, raw);
            const target = bankRows.find((b) => b.code === code);
            if (target)
                return {
                    code: target.code,
                    name: target.shortName || target.name,
                };
            return { code: null, name: raw };
        };

        const matchCareers = (raw: string): string[] => {
            if (!raw) return [];
            const parts = raw
                .split(/[;\n]+/)
                .map((s) => s.trim())
                .filter(Boolean);
            const found: string[] = [];
            for (const part of parts) {
                const upper = part.toUpperCase();
                const byCode = careerRows.find(
                    (c) => c.code.toUpperCase() === upper,
                );
                if (byCode) {
                    const target = byCode.mergedInto || byCode.code;
                    if (!found.includes(target)) found.push(target);
                    continue;
                }
                const normPart = normalizePlace(part);
                const exact = careerRows.find(
                    (c) => normalizePlace(c.name) === normPart,
                );
                if (exact) {
                    const target = exact.mergedInto || exact.code;
                    if (!found.includes(target)) found.push(target);
                    continue;
                }
                const value = ` ${normPart} `;
                for (const row of careerRows) {
                    const keys = [
                        ...row.name.split("/"),
                        row.shortName ?? "",
                        ...(row.aliases ?? []),
                    ]
                        .map((item) => normalizePlace(item))
                        .filter((item) => item.length >= 2);
                    if (keys.some((key) => value.includes(` ${key} `))) {
                        const target = row.mergedInto || row.code;
                        if (!found.includes(target)) found.push(target);
                    }
                }
            }
            return found;
        };

        const seen = new Set<string>();
        const seenNationalIds = new Set<string>();
        let matchedSheets = 0;

        for (const sheetName of workbook.SheetNames) {
            const rows = XLSX.utils.sheet_to_json<unknown[]>(
                workbook.Sheets[sheetName],
                {
                    header: 1,
                    raw: true,
                    defval: "",
                },
            );
            const memberCodeAliases = COLUMNS.memberCode.map(normalizeHeader);
            const headerIndex = rows.findIndex((row) =>
                row.some((cell) =>
                    memberCodeAliases.includes(normalizeHeader(cell)),
                ),
            );
            if (headerIndex < 0) continue;
            matchedSheets += 1;

            const headers = rows[headerIndex].map(normalizeHeader);
            const columnOf = Object.fromEntries(
                Object.entries(COLUMNS).map(([field, aliases]) => [
                    field,
                    aliases
                        .map(normalizeHeader)
                        .map((alias) => headers.indexOf(alias))
                        .find((index) => index >= 0) ?? -1,
                ]),
            );
            const hasCol = (field: string) => columnOf[field] >= 0;

            for (let i = headerIndex + 1; i < rows.length; i += 1) {
                const row = rows[i];
                const cell = (field: string) =>
                    hasCol(field) ? row[columnOf[field]] : "";
                const text = (field: string) =>
                    String(cell(field) ?? "")
                        .trim()
                        .replace(/\s+/g, " ");
                /** Có cột và ô có dữ liệu */
                const has = (field: string) => text(field) !== "";
                /** Ô kiểu số đã bị Excel làm tròn (quá 15 chữ số hoặc dạng 1.2E+12): không còn đúng số gốc */
                const rounded = (field: string) => {
                    const value = cell(field);
                    return typeof value === "number"
                        ? !Number.isSafeInteger(value)
                        : /^\d+([.,]\d+)?e\+?\d+$/i.test(text(field));
                };
                const memberCode = text("memberCode")
                    .replace(/\s+/g, "")
                    .toUpperCase();
                const fullName = text("fullName");
                if (!memberCode && !fullName) continue;
                if (fullName.includes(SAMPLE_ROW_MARK)) continue;

                const fail = (message: string) => {
                    result.errors.push({
                        sheet: sheetName,
                        row: i + 1,
                        message: `${memberCode || "?"}: ${message}`,
                    });
                };

                const typeMatch = /^HLC-(MTE|MTO)-\d{5}$/.exec(memberCode);
                if (!typeMatch) {
                    fail(
                        "Mã thành viên phải có dạng HLC-MTE-xxxxx hoặc HLC-MTO-xxxxx",
                    );
                    continue;
                }
                if (!fullName) {
                    fail("Thiếu họ và tên");
                    continue;
                }
                if (seen.has(memberCode)) {
                    fail("Mã thành viên bị lặp trong file");
                    continue;
                }
                seen.add(memberCode);

                const roundedField = [
                    "phone",
                    "bankAccount",
                    "nationalId",
                ].find(rounded);
                if (roundedField) {
                    fail(
                        `Cột ${COLUMNS[roundedField][0]} bị Excel làm tròn, hãy định dạng cột là Text rồi nhập lại số`,
                    );
                    continue;
                }

                const existing = await this.memberModel.findOne({
                    where: { memberCode },
                    raw: true,
                });

                const values: Record<string, unknown> = {
                    memberCode,
                    memberType:
                        typeMatch[1] === "MTE"
                            ? MemberType.MENTEE
                            : MemberType.MENTOR,
                    fullName,
                };

                if (has("gender")) {
                    const gender = parseGender(cell("gender"));
                    if (gender === undefined) {
                        fail("Giới tính chỉ nhận Nam / Nữ / Khác");
                        continue;
                    }
                    values.gender = gender;
                }

                if (has("email")) {
                    const email = text("email")
                        .replace(/\s+/g, "")
                        .toLowerCase();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        fail("Email không hợp lệ");
                        continue;
                    }
                    values.email = email;
                }

                if (has("phone") && !isMaskedValue(cell("phone"))) {
                    values.phone = normalizePhone(cell("phone"));
                }

                if (has("bankAccount") && !isMaskedValue(cell("bankAccount"))) {
                    const account = text("bankAccount").replace(/\s+/g, "");
                    if (
                        account !== existing?.bankAccount &&
                        !/^\d{4,30}$/.test(account)
                    ) {
                        fail("Số tài khoản chỉ gồm chữ số (4–30 số)");
                        continue;
                    }
                    values.bankAccount = account;
                }

                if (has("bankName")) {
                    const bank = matchBank(text("bankName"));
                    if (!bank.code && existing?.bankCode) {
                        fail(`Không nhận ra ngân hàng "${bank.name}"`);
                        continue;
                    }
                    // Vẫn là ngân hàng cũ (chỉ khác cách viết) thì không ghi đè
                    if (!bank.code || bank.code !== existing?.bankCode) {
                        values.bankCode = bank.code;
                        values.bankName = bank.name;
                    }
                }

                if (has("nationalId") && !isMaskedValue(cell("nationalId"))) {
                    let rawId = text("nationalId").replace(/\s+/g, "");
                    // Ô kiểu số làm mất số 0 ở đầu (mã tỉnh 001–096): bù lại cho đủ 12 số
                    if (
                        typeof cell("nationalId") === "number" &&
                        /^\d{10,11}$/.test(rawId)
                    )
                        rawId = rawId.padStart(12, "0");
                    if (!/^\d{12}$/.test(rawId)) {
                        fail("Số CCCD gồm 12 chữ số");
                        continue;
                    }
                    if (seenNationalIds.has(rawId)) {
                        fail(`Số CCCD ${rawId} bị lặp trong file`);
                        continue;
                    }
                    const dupOwner = await this.memberModel.findOne({
                        where: {
                            nationalId: rawId,
                            ...(existing
                                ? { _id: { [Op.ne]: existing._id } }
                                : {}),
                        },
                        raw: true,
                    });
                    if (dupOwner) {
                        fail(
                            `Số CCCD ${rawId} đã thuộc thành viên ${dupOwner.memberCode}`,
                        );
                        continue;
                    }
                    seenNationalIds.add(rawId);
                    values.nationalId = rawId;
                }

                let badDate: string | null = null;
                for (const field of [
                    "dateOfBirth",
                    "joinedAt",
                    "allowanceStartDate",
                ]) {
                    if (!has(field)) continue;
                    const parsed = parseDate(cell(field));
                    if (parsed === undefined) badDate = field;
                    else values[field] = parsed;
                }
                if (badDate) {
                    fail(`Ngày không hợp lệ ở cột ${COLUMNS[badDate][0]}`);
                    continue;
                }

                const unknown: string[] = [];
                if (has("hometown")) {
                    const code = matchProvince(text("hometown"));
                    if (code) {
                        values.hometown = text("hometown");
                        values.hometownCode = code;
                    } else unknown.push(`quê quán "${text("hometown")}"`);
                }
                if (has("addressProvince")) {
                    const code = matchProvince(text("addressProvince"));
                    if (code) values.addressCode = code;
                    else
                        unknown.push(
                            `tỉnh, thành phố "${text("addressProvince")}"`,
                        );
                }
                if (has("address")) {
                    values.address = text("address");
                    if (!hasCol("addressProvince")) {
                        const matched = matchProvince(text("address"));
                        if (matched) values.addressCode = matched;
                    }
                }
                for (const [field, codesField, label] of [
                    ["major", "majorCodes", "ngành học"],
                    ["occupation", "occupationCodes", "ngành nghề"],
                ]) {
                    if (!has(field)) continue;
                    const codes = matchCareers(String(cell(field)));
                    if (codes.length) {
                        values[field] = text(field);
                        values[codesField] = codes;
                    } else unknown.push(`${label} "${text(field)}"`);
                }
                if (unknown.length) {
                    fail(`Không có trong danh mục: ${unknown.join(", ")}`);
                    continue;
                }

                for (const field of [
                    "livingAllowanceType",
                    "profileUrl",
                    "note",
                ])
                    if (has(field)) values[field] = text(field);

                if (hasCol("status")) {
                    const status = parseStatus(cell("status"));
                    if (status === undefined) {
                        fail(
                            "Trạng thái chỉ nhận Đang hoạt động / Ngừng hoạt động (hoặc Có / Không)",
                        );
                        continue;
                    }
                    if (status) values.status = status;
                }

                try {
                    if (existing) {
                        await this.profiles.applyOfficial(
                            existing,
                            values,
                            { _id: options?.user?._id ?? null },
                            "ADMIN",
                        );
                        result.updated += 1;
                    } else {
                        await this.memberModel.create(values);
                        result.created += 1;
                    }
                } catch (err) {
                    fail(
                        err instanceof Error
                            ? err.message
                            : "Không thể lưu bản ghi vào cơ sở dữ liệu",
                    );
                }
            }
        }

        if (matchedSheets === 0) {
            result.errors.push({
                sheet: workbook.SheetNames[0] ?? "File",
                row: 1,
                message:
                    "Không tìm thấy cột 'Mã thành viên' hoặc 'HLC ID' trong file tải lên. Vui lòng dùng file xuất từ hệ thống hoặc tải file mẫu.",
            });
        }

        result.failed = result.errors.length;
        if (options?.user && (result.created > 0 || result.updated > 0)) {
            await this.activityLog.log(options.user, {
                module: "MEMBER",
                action: "MEMBER_IMPORT",
                summary: `Import thành viên từ file ${options.originalName ?? "Excel"}: tạo mới ${result.created}, cập nhật ${result.updated}${result.failed ? `, lỗi ${result.failed} dòng` : ""}`,
                detail: {
                    fileName: options.originalName ?? null,
                    created: result.created,
                    updated: result.updated,
                    failed: result.failed,
                },
            });
        }
        return result;
    }

    /**
     * Tạo tài khoản cho thành viên chưa có: username = mã thành viên viết thường,
     * mật khẩu = ngày sinh ddmmyyyy (không có ngày sinh thì dùng defaultPassword).
     * Nếu đã có user trùng username thì chỉ liên kết, không đổi mật khẩu.
     */
    async generateAccounts(options: {
        memberCodes?: string[];
        defaultPassword?: string;
    }) {
        const where: Record<string, unknown> = {
            userId: null,
            status: MemberStatus.ACTIVE,
        };
        if (options.memberCodes?.length) {
            where.memberCode = {
                [Op.in]: options.memberCodes.map((code) => code.toUpperCase()),
            };
        }
        const members = await this.memberModel.findAll({
            where,
            order: [["memberCode", "ASC"]],
        });
        const result = {
            created: [] as {
                memberCode: string;
                username: string;
                passwordSource: "dateOfBirth" | "default";
            }[],
            linked: [] as { memberCode: string; username: string }[],
            skipped: [] as { memberCode: string; reason: string }[],
        };
        for (const member of members) {
            const username = member.memberCode.toLowerCase();
            const existingUser = await this.userModel.findOne({
                where: { username },
            });
            if (existingUser) {
                await member.update({ userId: existingUser._id });
                result.linked.push({ memberCode: member.memberCode, username });
                continue;
            }
            const fromBirth = birthDatePassword(member.dateOfBirth);
            const password = fromBirth ?? options.defaultPassword;
            if (!password) {
                result.skipped.push({
                    memberCode: member.memberCode,
                    reason: "Chưa có ngày sinh và chưa nhập mật khẩu mặc định",
                });
                continue;
            }
            const user = await this.userModel.create({
                username,
                password: await createUserPassword(password),
                email: member.email || `${username}@hlc.local`,
                fullname: member.fullName,
                systemRole:
                    member.memberType === MemberType.MENTOR
                        ? SystemRole.MENTOR
                        : SystemRole.MENTEE,
            });
            await member.update({ userId: user._id });
            result.created.push({
                memberCode: member.memberCode,
                username,
                passwordSource: fromBirth ? "dateOfBirth" : "default",
            });
        }
        return result;
    }
}
