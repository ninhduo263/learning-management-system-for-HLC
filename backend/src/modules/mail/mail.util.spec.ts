import { deliverableEmails, securityText } from "./mail.util";

describe("mail.util", () => {
    it("bỏ địa chỉ giữ chỗ, sai định dạng, trùng; chuẩn hóa chữ thường", () => {
        expect(
            deliverableEmails([
                "A@Gmail.com ",
                "a@gmail.com",
                "admin@administrator.com",
                "hlc-mte-00001@hlc.local",
                "x@corp.local",
                "user@example.com",
                "not-an-email",
                "",
                null,
                undefined,
                "b@huce.edu.vn",
            ]),
        ).toEqual(["a@gmail.com", "b@huce.edu.vn"]);
    });

    it("thân thư có thời điểm và lời nhắc, không chèn gì ngoài các dòng truyền vào", () => {
        const text = securityText(["Dòng 1"]);
        expect(text.startsWith("Dòng 1\n")).toBe(true);
        expect(text).toMatch(/Thời điểm: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    });
});
