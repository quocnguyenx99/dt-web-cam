# Đơn Cam – quản lý & tra cứu đơn hàng

Web app gồm 2 phần:

- **Khách hàng**
  - `/` trang chính: đặt hàng, tra cứu, nơi nhận hàng, các đơn đã đặt trên máy này.
  - `/dat-hang`: khách tự chọn món, chọn cách nhận (tại concert / SG tự lấy / SG ship) rồi đặt.
  - `/don/<số đơn>?k=<mã>`: bill có QR chuyển khoản và nút **Lưu ảnh bill** để gửi vào inbox shop.
  - `/tra-cuu`: tra bằng số đơn + social name, hoặc chỉ social name.
  - `/nhan-hang`: ảnh, chỉ dẫn, bản đồ điểm nhận hàng tại concert.
- **Quản trị** (`/admin`), mọi trang lọc theo **đợt bán** chọn ở đầu trang:
  - Đơn hàng: xác nhận/từ chối đơn khách tự đặt, tiến độ Đã tiếp nhận → Đã đủ hàng → Đã giao, thu tiền, gộp/tách đơn, hình thức nhận và phí ship.
  - Kho: tổng hợp Cần mua, Đã mua, Còn thiếu / Dư theo từng lần nhập hàng (Lần 1, Lần 2…); gợi ý đơn đủ hàng để soạn.
  - Đợt bán: tạo đợt (sao chép món từ đợt cũ), mở/đóng nhận đơn, sửa điểm nhận (ảnh, "Lấy vị trí của tôi", dán link Google Maps).
  - Sản phẩm, khách, tổng kết (kèm nút **Xuất Google Sheet**), cài đặt (phí cam, tài khoản ngân hàng cho QR).

Số đơn là số tăng dần toàn hệ thống (#1, #2…). Đơn khách tự đặt ở trạng thái "Chờ shop xác nhận" và chưa tính vào số cần mua cho tới khi shop xác nhận.

Công nghệ: React + Vite + TypeScript + Tailwind + shadcn/ui · Hono trên Cloudflare Workers · D1 (database) · R2 (ảnh).

## Chạy trên máy

```bash
npm install
npm run db:migrate:local   # tạo database local
npm run dev                # http://localhost:5173
```

- Biến môi trường local nằm trong `.dev.vars` (xem mẫu ở `.dev.vars.example`, file `.dev.vars` không được commit lên git):
  - `ADMIN_PASSWORD`: mật khẩu admin khi chạy local (mặc định `admin123`).
  - `SESSION_SECRET`: khoá ký cookie phiên đăng nhập.
  - `APPS_SCRIPT_URL`: URL Web App (`/exec`) của Google Apps Script dùng cho nút **Xuất Google Sheet**.
  - `SHEETS_EXPORT_TOKEN`: token bí mật dùng chung giữa Worker và Apps Script (khớp với Script Property `EXPORT_TOKEN`).
- Dữ liệu mẫu: khi `npm run dev` đang chạy, mở cửa sổ khác chạy `npm run db:seed` (chỉ dùng cho database local, không chạy khi database đã có đợt bán; tạo 2 đợt, đơn mẫu, đơn chờ xác nhận và số liệu kho).
- Nhập sản phẩm ATVNCG26 (ảnh, tên, giá) từ benandtod.com vào 1 đợt bán mới: khi `npm run dev` đang chạy, chạy `npm run import:atvncg` (thêm `-- --dry` để xem trước, không tạo gì). Mỗi size/màu là 1 món, size/màu đang hết hàng trên web để Ngừng bán.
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
4. Đặt mật khẩu admin, khoá ký phiên và cấu hình xuất Google Sheet (nếu dùng):
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put APPS_SCRIPT_URL
   npx wrangler secret put SHEETS_EXPORT_TOKEN
   ```
   Trong Google Apps Script (`apps-script/`), cài đặt Script Property `EXPORT_TOKEN` trùng với `SHEETS_EXPORT_TOKEN`, cấp quyền truy cập cho Web App và deploy với `executeAs: USER_DEPLOYING`, `access: ANYONE_ANONYMOUS`.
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
shared/      logic & kiểu dùng chung: chuẩn hoá tên, tính tiền, schema Zod
worker/      API Hono: routes/, lib/order-logic.ts, lib/stock-logic.ts, lib/sheets-export.ts, db/schema.ts
src/         giao diện React: pages/LookupPage.tsx (khách), pages/admin/* (quản trị)
apps-script/ Google Apps Script Web App xuất bảng tính Google Sheet (quản lý bằng clasp)
migrations/  SQL tạo bảng cho D1
```
