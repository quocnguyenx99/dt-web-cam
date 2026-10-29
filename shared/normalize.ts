/** Chuẩn hoá social_name để so khớp: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function normalizeName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Làm sạch tên hiển thị: gộp khoảng trắng, bỏ khoảng trắng 2 đầu. */
export function cleanDisplayName(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}
