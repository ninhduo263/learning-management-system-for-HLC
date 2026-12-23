/** Mục danh mục ngân hàng (các cột cần để dò tên) */
export interface BankItem {
    code: string;
    name: string;
    shortName?: string | null;
    aliases?: string[] | null;
    mergedInto?: string | null;
}

/** Khác normalizePlace: KHÔNG bỏ "TP" (nếu bỏ, "TP Bank" chỉ còn "bank" và khớp với mọi ngân hàng "... Bank") */
const normalizeBank = (value: unknown) =>
    String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

/** Từ chung, không đủ để nhận ra một ngân hàng */
const GENERIC = new Set(["bank", "ngan hang", "ngan hang tmcp", "viet nam"]);

/** Tìm mã ngân hàng: đúng mã hoặc đúng tên trước, sau đó tới tên dài nhất nằm trong chuỗi. Mục đã gộp trả mục mới */
export function matchBankCode(rows: BankItem[], text?: string | null) {
    const value = normalizeBank(text);
    if (!value || GENERIC.has(value)) return null;
    let best: { code: string; length: number } | null = null;
    for (const row of rows) {
        const target = row.mergedInto || row.code;
        if (normalizeBank(row.code) === value) return target;
        const keys = [
            ...row.name.split("/"),
            row.shortName,
            ...(row.aliases ?? []),
        ]
            .map(normalizeBank)
            .filter((key) => key.length >= 2 && !GENERIC.has(key));
        for (const key of keys) {
            const length =
                key === value
                    ? Infinity
                    : ` ${value} `.includes(` ${key} `)
                      ? key.length
                      : 0;
            if (length > (best?.length ?? 0)) best = { code: target, length };
        }
    }
    return best?.code ?? null;
}
