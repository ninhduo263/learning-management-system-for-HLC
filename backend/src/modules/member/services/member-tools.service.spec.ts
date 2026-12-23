import * as XLSX from "xlsx";
import { Gender, MemberStatus, MemberType } from "../common/constant";
import { MemberExportService } from "./member-export.service";
import { MemberToolsService } from "./member-tools.service";

function makeXlsx(rows: Record<string, unknown>[], sheetName = "Thanh vien") {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, sheet, sheetName);
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("MemberToolsService & MemberExportService (Xuất / Nhập thành viên)", () => {
    const provincesMock = {
        list: jest.fn().mockResolvedValue([
            {
                code: "HN",
                name: "Hà Nội",
                aliases: ["Ha Noi"],
                mergedInto: null,
            },
            {
                code: "HCM",
                name: "TP. Hồ Chí Minh",
                aliases: ["Sai Gon"],
                mergedInto: null,
            },
        ]),
    };
    const catalogsMock = {
        list: jest.fn().mockImplementation((type: string) => {
            if (type === "BANK") {
                return Promise.resolve([
                    {
                        code: "MB",
                        name: "Ngân hàng Quân đội",
                        shortName: "MB Bank",
                        aliases: ["MBBank", "Quân đội"],
                        mergedInto: null,
                    },
                    {
                        code: "VCB",
                        name: "Vietcombank",
                        shortName: "Vietcombank",
                        aliases: ["VCB"],
                        mergedInto: null,
                    },
                ]);
            }
            return Promise.resolve([
                {
                    code: "IT",
                    name: "Công nghệ thông tin",
                    shortName: "CNTT",
                    aliases: [],
                    mergedInto: null,
                },
                {
                    code: "FIN",
                    name: "Tài chính - Ngân hàng",
                    shortName: "Tài chính",
                    aliases: [],
                    mergedInto: null,
                },
            ]);
        }),
    };
    const activityLogMock = { log: jest.fn().mockResolvedValue(undefined) };

    function createTools(store: Record<string, Record<string, unknown>>) {
        const memberModel = {
            findOne: jest
                .fn()
                .mockImplementation(
                    ({ where }: { where: Record<string, unknown> }) => {
                        if (where.memberCode) {
                            const row = store[String(where.memberCode)];
                            if (!row) return Promise.resolve(null);
                            return Promise.resolve({
                                ...row,
                                update: jest
                                    .fn()
                                    .mockImplementation(
                                        (patch: Record<string, unknown>) => {
                                            Object.assign(row, patch);
                                            return Promise.resolve(row);
                                        },
                                    ),
                            });
                        }
                        if (where.nationalId) {
                            const excludeId =
                                where._id && typeof where._id === "object"
                                    ? Object.values(
                                          where._id as Record<string, unknown>,
                                      )[0]
                                    : undefined;
                            const match = Object.values(store).find(
                                (r) =>
                                    r.nationalId === where.nationalId &&
                                    r._id !== excludeId,
                            );
                            return Promise.resolve(match ?? null);
                        }
                        return Promise.resolve(null);
                    },
                ),
            create: jest
                .fn()
                .mockImplementation((values: Record<string, unknown>) => {
                    const created = {
                        _id: `id_${Object.keys(store).length + 1}`,
                        ...values,
                    };
                    store[String(values.memberCode)] = created;
                    return Promise.resolve(created);
                }),
        };
        const userModel = {};
        const profilesMock = {
            applyOfficial: jest.fn(
                async (
                    member: Record<string, unknown>,
                    update: Record<string, unknown>,
                ) => {
                    Object.assign(store[String(member.memberCode)], update);
                    return null;
                },
            ),
        };
        const service = new MemberToolsService(
            memberModel as never,
            userModel as never,
            provincesMock as never,
            catalogsMock as never,
            activityLogMock as never,
            profilesMock as never,
        );
        return { service, memberModel, profilesMock };
    }

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("không xóa trắng các cột không có trong file Excel khi cập nhật thành viên cũ", async () => {
        const store: Record<string, Record<string, unknown>> = {
            "HLC-MTE-00001": {
                _id: "m1",
                memberCode: "HLC-MTE-00001",
                memberType: MemberType.MENTEE,
                fullName: "Nguyễn Văn A",
                phone: "0912345678",
                bankAccount: "0123456789",
                bankName: "MB Bank",
                dateOfBirth: "2005-05-15",
                joinedAt: "2026-09-01",
                allowanceStartDate: "2026-10-01",
                livingAllowanceType: "Loại 1",
                nationalId: "001205000111",
            },
        };
        const { service } = createTools(store);

        // File chỉ có 3 cột: Mã thành viên, Họ và tên, Email
        const buf = makeXlsx([
            {
                "Mã thành viên": "HLC-MTE-00001",
                "Họ và tên": "Nguyễn Văn A Mới",
                Email: "a.moi@example.com",
            },
        ]);

        const res = await service.importFile(buf);
        expect(res).toEqual({ created: 0, updated: 1, failed: 0, errors: [] });
        expect(store["HLC-MTE-00001"].fullName).toBe("Nguyễn Văn A Mới");
        expect(store["HLC-MTE-00001"].email).toBe("a.moi@example.com");
        // Các cột không nằm trong file phải giữ nguyên 100%
        expect(store["HLC-MTE-00001"].phone).toBe("0912345678");
        expect(store["HLC-MTE-00001"].bankAccount).toBe("0123456789");
        expect(store["HLC-MTE-00001"].joinedAt).toBe("2026-09-01");
        expect(store["HLC-MTE-00001"].allowanceStartDate).toBe("2026-10-01");
        expect(store["HLC-MTE-00001"].livingAllowanceType).toBe("Loại 1");
        expect(store["HLC-MTE-00001"].nationalId).toBe("001205000111");
    });

    it("tương thích đầy đủ round-trip với tất cả cột xuất từ MemberExportService", async () => {
        const store: Record<string, Record<string, unknown>> = {};
        const { service } = createTools(store);

        const buf = makeXlsx([
            {
                STT: 1,
                "Mã thành viên": "HLC-MTE-00010",
                "Họ và tên": "Trần Thị B",
                "Trạng thái": "Đang hoạt động",
                "Giới tính": "Nữ",
                "Ngày sinh": "29/10/2007",
                "Số điện thoại": "84987654321",
                Email: "b@example.com",
                "Quê quán": "Hà Nội",
                "Địa chỉ (tỉnh, thành phố)": "TP. Hồ Chí Minh",
                "Địa chỉ cũ (nhập tự do)": "Quận 1",
                "Số tài khoản": "0099887766",
                "Số CCCD": "001207000222",
                "Ngân hàng": "MB Bank",
                "Ngành học": "Công nghệ thông tin; Tài chính - Ngân hàng",
                "Ngành nghề": "Công nghệ thông tin",
                "Link profile": "https://hlcvn.com.vn/p/b",
                "Ngày tham gia": "01/09/2026",
                "Bắt đầu phụ cấp": "01/10/2026",
                "Diện phụ cấp sinh hoạt": "Mức chuẩn",
                "Ghi chú": "Ghi chú test",
            },
        ]);

        const res = await service.importFile(buf);
        expect(res.created).toBe(1);
        expect(res.failed).toBe(0);
        const m = store["HLC-MTE-00010"];
        expect(m.gender).toBe(Gender.FEMALE);
        expect(m.dateOfBirth).toBe("2007-10-29");
        expect(m.phone).toBe("0987654321");
        expect(m.hometownCode).toBe("HN");
        expect(m.addressCode).toBe("HCM");
        expect(m.bankCode).toBe("MB");
        expect(m.bankName).toBe("MB Bank");
        expect(m.nationalId).toBe("001207000222");
        expect(m.majorCodes).toEqual(["IT", "FIN"]);
        expect(m.occupationCodes).toEqual(["IT"]);
        expect(m.joinedAt).toBe("2026-09-01");
        expect(m.allowanceStartDate).toBe("2026-10-01");
        expect(m.livingAllowanceType).toBe("Mức chuẩn");
        expect(m.status).toBe(MemberStatus.ACTIVE);
    });

    it("không xóa số điện thoại thật khi file chứa giá trị '(đã ẩn)' và đọc tốt file CSV tiếng Việt UTF-8", async () => {
        const store: Record<string, Record<string, unknown>> = {
            "HLC-MTO-00002": {
                _id: "m2",
                memberCode: "HLC-MTO-00002",
                memberType: MemberType.MENTOR,
                fullName: "Lê Văn C",
                phone: "0901234567",
            },
        };
        const { service } = createTools(store);

        const csv =
            "\uFEFFMã thành viên,Họ và tên,Số điện thoại\nHLC-MTO-00002,Lê Văn C,(đã ẩn)\n";
        const res = await service.importFile(Buffer.from(csv, "utf8"), {
            originalName: "members.csv",
        });
        expect(res.updated).toBe(1);
        expect(res.failed).toBe(0);
        expect(store["HLC-MTO-00002"].phone).toBe("0901234567");
    });

    it("báo lỗi rõ ràng khi thiếu cột Mã thành viên / HLC ID hoặc trùng số CCCD", async () => {
        const store: Record<string, Record<string, unknown>> = {
            "HLC-MTE-00001": {
                _id: "m1",
                memberCode: "HLC-MTE-00001",
                nationalId: "001205000111",
            },
        };
        const { service } = createTools(store);

        const noHeaderBuf = makeXlsx([{ "Cột sai": "abc", "Họ tên": "Test" }]);
        const resNoHeader = await service.importFile(noHeaderBuf);
        expect(resNoHeader.failed).toBe(1);
        expect(resNoHeader.errors[0].message).toContain("Không tìm thấy cột");

        const dupCccdBuf = makeXlsx([
            {
                "Mã thành viên": "HLC-MTE-00009",
                "Họ và tên": "Trùng CCCD",
                "Số CCCD": "001205000111",
            },
        ]);
        const resDup = await service.importFile(dupCccdBuf);
        expect(resDup.created).toBe(0);
        expect(resDup.failed).toBe(1);
        expect(resDup.errors[0].message).toContain("HLC-MTE-00001");
    });

    it("MemberExportService.template tạo file mẫu 2 sheet có định dạng Text cho SĐT/STK/CCCD", async () => {
        const exportService = new MemberExportService(
            {
                capabilities: jest.fn().mockResolvedValue({
                    superAdmin: true,
                    actions: new Set(),
                    scopes: new Set(),
                }),
            } as never,
            activityLogMock as never,
            { now: () => new Date("2026-12-05T10:00:00Z") } as never,
            catalogsMock as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );

        const { fileName, buffer } = await exportService.template({
            _id: "u1",
        } as never);
        expect(fileName).toBe("mau-import-thanh-vien-hlc.xlsx");
        const wb = XLSX.read(buffer, { type: "buffer", cellNF: true });
        expect(wb.SheetNames).toEqual(["Thanh vien", "Huong dan"]);
        const sheet = wb.Sheets["Thanh vien"];
        expect(sheet["E2"].t).toBe("s");
        expect(sheet["E2"].v).toBe("0912345678");
        expect(sheet["J2"].t).toBe("s");
        expect(sheet["J2"].v).toBe("0123456789012");
        expect(sheet["L2"].t).toBe("s");
        expect(sheet["L2"].v).toBe("001205000999");
    });

    const oldMember = () => ({
        "HLC-MTE-00001": {
            _id: "m1",
            memberCode: "HLC-MTE-00001",
            memberType: MemberType.MENTEE,
            fullName: "Nguyễn Văn A",
            phone: "0912345678",
            bankAccount: "0123456789",
            bankCode: "MB",
            bankName: "MB - Ngan hang TMCP Quan Doi",
            nationalId: "001205000111",
            addressCode: "HN",
            majorCodes: ["IT"],
            major: "CNTT",
        } as Record<string, unknown>,
    });
    const rowOf = (extra: Record<string, unknown>) => [
        {
            "Mã thành viên": "HLC-MTE-00001",
            "Họ và tên": "Nguyễn Văn A",
            ...extra,
        },
    ];

    it("ô để trống giữ nguyên dữ liệu cũ (dùng file mẫu đủ cột nhưng chỉ điền vài ô)", async () => {
        const store = oldMember();
        const before = { ...store["HLC-MTE-00001"] };
        const { service } = createTools(store);
        const res = await service.importFile(
            makeXlsx(
                rowOf({
                    "Số điện thoại": "",
                    "Số tài khoản": "",
                    "Ngân hàng": "",
                    "Số CCCD": "",
                    "Địa chỉ (tỉnh, thành phố)": "",
                    "Ngành học": "",
                    "Ghi chú": "mới",
                }),
            ),
        );
        expect(res).toMatchObject({ updated: 1, failed: 0 });
        expect(store["HLC-MTE-00001"]).toEqual({ ...before, note: "mới" });
    });

    it("cập nhật đi qua applyOfficial với người import (lịch sử + kỳ áp dụng ngân hàng); cùng ngân hàng thì không ghi đè", async () => {
        const store = oldMember();
        const { service, profilesMock } = createTools(store);
        await service.importFile(
            makeXlsx(
                rowOf({
                    "Ngân hàng": "MB - Ngan hang TMCP Quan Doi",
                    "Số tài khoản": "0999999999",
                }),
            ),
            { user: { _id: "u1" } as never },
        );
        const [member, update, user, role] = profilesMock.applyOfficial.mock
            .calls[0] as unknown[];
        expect(member).toMatchObject({ _id: "m1" });
        expect(update).toMatchObject({ bankAccount: "0999999999" });
        expect(update).not.toHaveProperty("bankCode");
        expect(update).not.toHaveProperty("bankName");
        expect([user, role]).toEqual([{ _id: "u1" }, "ADMIN"]);
    });

    it("bù số 0 của CCCD khi ô là kiểu số, từ chối số đã bị Excel làm tròn và CCCD sai độ dài", async () => {
        const store = oldMember();
        const { service } = createTools(store);
        await service.importFile(makeXlsx(rowOf({ "Số CCCD": 1205000999 })));
        expect(store["HLC-MTE-00001"].nationalId).toBe("001205000999");
        for (const extra of [
            { "Số tài khoản": 12345678901234567890 },
            { "Số tài khoản": "1.23457E+12" },
            { "Số tài khoản": "abc" },
            { "Số CCCD": "123456789" },
        ]) {
            const res = await service.importFile(makeXlsx(rowOf(extra)));
            expect(res).toMatchObject({ updated: 0, failed: 1 });
        }
        expect(store["HLC-MTE-00001"].bankAccount).toBe("0123456789");
    });

    it("tên không có trong danh mục thì báo lỗi dòng, không xóa mã đang có", async () => {
        for (const extra of [
            { "Địa chỉ (tỉnh, thành phố)": "Hà Nộii" },
            { "Quê quán": "Nơi nào đó" },
            { "Ngành học": "zzz" },
            { "Ngân hàng": "Ngân hàng lạ" },
        ]) {
            const store = oldMember();
            const before = { ...store["HLC-MTE-00001"] };
            const { service } = createTools(store);
            const res = await service.importFile(makeXlsx(rowOf(extra)));
            expect(res).toMatchObject({ updated: 0, failed: 1 });
            expect(store["HLC-MTE-00001"]).toEqual(before);
        }
    });

    it("import nguyên file mẫu không tạo thành viên giả", async () => {
        const store: Record<string, Record<string, unknown>> = {};
        const { service } = createTools(store);
        const exporter = new MemberExportService(
            {
                capabilities: jest.fn().mockResolvedValue({ superAdmin: true }),
            } as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
        const { buffer } = await exporter.template({ _id: "u1" } as never);
        expect(await service.importFile(buffer)).toEqual({
            created: 0,
            updated: 0,
            failed: 0,
            errors: [],
        });
        expect(store).toEqual({});
    });
});
