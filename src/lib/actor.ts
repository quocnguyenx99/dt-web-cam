const KEY = "actor-name";

/** Tên gọi của người đang dùng máy này – ghi vào lịch sử thao tác (dùng chung 1 tài khoản). */
export function getActor(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setActor(name: string) {
  try {
    if (name.trim()) localStorage.setItem(KEY, name.trim());
    else localStorage.removeItem(KEY);
  } catch {
    // trình duyệt chặn localStorage – bỏ qua, lịch sử sẽ không có tên
  }
}
