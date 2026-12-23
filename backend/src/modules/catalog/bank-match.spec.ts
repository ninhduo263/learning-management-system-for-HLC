import { matchBankCode } from "./bank-match";
import { BANKS } from "./catalog-data";

describe("matchBankCode", () => {
    it("mỗi ngân hàng trong danh mục nhận lại đúng chính nó (xuất rồi nhập lại không đổi ngân hàng)", () => {
        for (const bank of BANKS)
            for (const text of [
                bank.code,
                bank.name,
                bank.shortName ?? bank.name,
            ])
                expect([text, matchBankCode(BANKS, text)]).toEqual([
                    text,
                    bank.code,
                ]);
    });

    it("nhận các cách viết đang có trong hồ sơ cũ", () => {
        const legacy: Record<string, string> = {
            "MB - Ngan hang TMCP Quan Doi": "MB",
            "VCB - Ngan hang TMCP Ngoai Thuong Viet Nam": "VCB",
            "BIDV - Ngan hang TMCP Dau Tu va Phat trien Viet Nam": "BIDV",
            "VIETINBANK - Ngan hang TMCP Cong Thuong Viet Nam": "ICB",
            "VBA - Ngan hang Nong Nghiep va Phat Trien Nong Thon Viet Nam":
                "VBA",
            "TCB - Ngan hang TMCP Ky Thuong Viet Nam": "TCB",
            "VPB - Ngan hang TMCP Viet Nam Thinh Vuong": "VPB",
            "TPB - Ngan hang TMCP Tien Phong": "TPB",
            "SHB - Ngan hang TMCP Sai Gon - Ha Noi": "SHB",
            "EIB - Ngan hang TMCP Xuat Nhap Khau Viet Nam": "EIB",
            "TP Bank": "TPB",
        };
        for (const [text, code] of Object.entries(legacy))
            expect([text, matchBankCode(BANKS, text)]).toEqual([text, code]);
    });

    it("chuỗi chung chung hoặc lạ thì không đoán", () => {
        for (const text of ["", null, "Bank", "Ngân hàng", "Abc Bank"])
            expect(matchBankCode(BANKS, text)).toBeNull();
    });
});
