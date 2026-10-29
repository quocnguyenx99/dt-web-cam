# Đơn Cam – quản lý & tra cứu đơn hàng

Web app gồm 2 phần:

- **Khách hàng** (`/`): nhập đúng social name để xem tất cả đơn, tiến độ (Đang soạn → Có thể nhận → Đã giao) và trạng thái thanh toán. Link `/?name=<tên>` sẽ tự tra cứu (dùng trong tin nhắn gửi khách).
- **Quản trị** (`/admin`): tạo đơn bằng cách chọn sản phẩm có ảnh, đổi trạng thái 1 chạm có Hoàn tác, thu tiền (tiền mặt/chuyển khoản), gộp/tách đơn, quản lý sản phẩm, khách, tổng kết, cài đặt phí cam.

Công nghệ: React + Vite + TypeScript + Tailwind + shadcn/ui · Hono trên Cloudflare Workers · D1 (database) · R2 (ảnh).

## Chạy trên máy

```bash
npm install
npm run db:migrate:local   # tạo database local
npm run dev                # http://localhost:5173
```

- Mật khẩu admin khi chạy local nằm trong `.dev.vars` (mặc định `admin123`).
- Dữ liệu mẫu: khi `npm run dev` đang chạy, mở cửa sổ khác chạy `npm run db:seed` (chỉ dùng cho database local, không chạy khi database đã có sản phẩm).
- Thử trên điện thoại cùng mạng Wi-Fi: mở địa chỉ `Network` mà `npm run dev` in ra.
- `npm test` chạy test logic nghiệp vụ, `npm run typecheck` kiểm tra kiểu.

## Deploy lên Cloudflare (gói miễn phí)

1. Tạo tài khoản tại https://dash.cloudflare.com rồi đăng nhập:
   ```bash
   npx wrangler login
   ```
2. Tạo database và bucket ảnh:
   ```bash
   npx wrangler d1 create atvncg-db
   npx wrangler r2 bucket create atvncg-images
   ```
   Lệnh `d1 create` in ra `database_id` → dán vào `wrangler.jsonc` thay cho `00000000-...`.
   (R2 cần bật một lần trong dashboard, mục R2. Gói miễn phí có 10GB.)
3. Tạo bảng trên database thật:
   ```bash
   npm run db:migrate:remote
   ```
4. Đặt mật khẩu admin và khoá ký phiên (chuỗi ngẫu nhiên dài):
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
5. Deploy:
   ```bash
   npm run deploy
   ```
   Trang web chạy tại `https://atvncg.<tên-tài-khoản>.workers.dev`.

### Gắn tên miền riêng (khi đã mua)

Thêm domain vào Cloudflare (đổi nameserver theo hướng dẫn), sau đó vào **Workers & Pages → atvncg → Settings → Domains & Routes → Add → Custom domain**, nhập ví dụ `don.tenmien.vn`.

### Đổi mật khẩu

`npx wrangler secret put ADMIN_PASSWORD` – mọi máy đang đăng nhập sẽ phải đăng nhập lại.

## Thay đổi database

Sửa `worker/db/schema.ts` → `npm run db:generate` → `npm run db:migrate:local` (và `db:migrate:remote` khi deploy).

## Cấu trúc

```
shared/   logic & kiểu dùng chung: chuẩn hoá tên, tính tiền, schema Zod
worker/   API Hono: routes/, lib/order-logic.ts (quy tắc gộp đơn, trạng thái), db/schema.ts
src/      giao diện React: pages/LookupPage.tsx (khách), pages/admin/* (quản trị)
migrations/  SQL tạo bảng cho D1
```
