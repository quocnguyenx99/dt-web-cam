/** Ký tự ẩn (zero-width) và ký tự điều khiển không phải khoảng trắng (\t, \n, \r). */
const INVISIBLE_OR_CONTROL_RE = /[\u200B-\u200D\uFEFF\u2060\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

/**
 * Chuẩn hoá social_name để so khớp (chống bypass bằng @, hoa/thường, NFKC, ký tự ẩn/điều khiển):
 * NFKC → bỏ ký tự zero-width & điều khiển → bỏ dấu tiếng Việt → chữ thường → gộp khoảng trắng → bỏ tiền tố '@'.
 */
export function normalizeName(input: string): string {
  return input
    .normalize("NFKC")
    .replace(INVISIBLE_OR_CONTROL_RE, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:@\s*)+/, "")
    .trim();
}

/** Làm sạch tên hiển thị: bỏ ký tự ẩn/điều khiển, gộp khoảng trắng, bỏ khoảng trắng 2 đầu. */
export function cleanDisplayName(input: string): string {
  return input.replace(INVISIBLE_OR_CONTROL_RE, "").replace(/\s+/g, " ").trim();
}
