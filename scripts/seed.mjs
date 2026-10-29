// Tạo dữ liệu mẫu cho database LOCAL qua API của dev server.
// Cách dùng: npm run dev (cửa sổ khác) → npm run db:seed [-- http://localhost:5173] [--force]
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:5173";
const FORCE = args.includes("--force");
const PASSWORD = process.env.SEED_PASSWORD ?? "admin123";
const HOUR = 3_600_000;

let cookie = "";
async function call(method, path, body, form) {
  const headers = { cookie, "x-actor": encodeURIComponent("Dữ liệu mẫu") };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(BASE + path, { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  // Tách các lần gọi ra ≥1ms để mỗi thao tác có mốc thời gian riêng (dùng khi lùi thời gian bên dưới)
  await new Promise((r) => setTimeout(r, 5));
  return data;
}

// ---------- Ảnh PNG đơn giản (nền pastel + hình tròn), không cần thư viện ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}
function productImage(hue, shape) {
  const size = 320;
  const bg = hsl(hue, 0.7, 0.9);
  const main = hsl(hue, 0.6, 0.55);
  const dark = hsl(hue, 0.55, 0.4);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x - size / 2;
      const dy = y - size / 2;
      let color = (x + y) % 40 < 20 ? bg : hsl(hue, 0.7, 0.87);
      const inside = shape === "square" ? Math.max(Math.abs(dx), Math.abs(dy)) < 95 : dx * dx + dy * dy < 105 * 105;
      if (inside) color = main;
      if (inside && dx * dx + (dy + 35) * (dy + 35) < 28 * 28) color = [255, 255, 255];
      if (inside && dy > 40 && dy < 55 && Math.abs(dx) < 60) color = dark;
      raw.set(color, y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- Dữ liệu ----------
const SETTINGS = {
  shopName: "Shop Đứng Cam",
  contactUrl: "https://m.me/",
  contactNote: "Nhắn tin cho shop để hẹn giờ và chỗ nhận hàng nhé!",
  feeMode: "per_item",
  feeRate: 5000,
};

// key, tên, bộ, biến thể, giá, hue ảnh (null = không ảnh), hình, đang bán
const PRODUCTS = [
  ["albumA", "Album Midnight Bloom", "Album Midnight Bloom", "Ver. A", 420000, 265, "square"],
  ["albumB", "Album Midnight Bloom", "Album Midnight Bloom", "Ver. B", 420000, 330, "square"],
  ["pc", "Bộ photocard 5 tấm", "Album Midnight Bloom", null, 85000, 200, "square"],
  ["lightstick", "Lightstick v2", null, null, 950000, 50, "circle"],
  ["mkRed", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Đỏ", 65000, 0, "circle"],
  ["mkBlue", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Xanh", 65000, 215, "circle"],
  ["mkYellow", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Vàng", 65000, 45, "circle"],
  ["sg", "Season's Greetings 2027", null, null, 780000, 150, "square"],
  ["poster", "Poster gập A3", null, null, 40000, null],
  ["sticker", "Sticker pack", null, null, 25000, null],
  ["shirtM", "Áo thun Tour 2026", "Áo Tour 2026", "Size M", 350000, 25, "square"],
  ["shirtL", "Áo thun Tour 2026", "Áo Tour 2026", "Size L", 350000, 25, "square"],
  ["postcard", "Postcard (hết hàng)", null, null, 15000, null, null, false],
];

const CUSTOMERS = [
  ["linh", "Linh Nguyễn", "facebook", "fb.com/linh.nguyen.99"],
  ["linhZalo", "Linh Nguyễn (Zalo)", "zalo", "Khác người với Linh Nguyễn bên FB – SĐT đuôi 482"],
  ["tram", "Trâm Anh", "instagram", null],
  ["thu", "Minh Thư", "facebook", "Hay nhận ở cổng trường"],
  ["ngoc", "Bảo Ngọc", "tiktok", null],
  ["vy", "Hà Vy", "facebook", null],
  ["han", "Gia Hân", "threads", null],
  ["klinh", "Khánh Linh", "instagram", null],
  ["kiet", "Tuấn Kiệt", "zalo", null],
  ["phuong", "Mai Phương", "facebook", "Mới hỏi giá, chưa chốt đơn"],
];

const cash = { paymentStatus: "paid", paymentMethod: "cash" };
const transfer = { paymentStatus: "paid", paymentMethod: "transfer" };
const ready = { status: "ready" };
const delivered = { status: "delivered" };

// ago: số giờ trước hiện tại lúc tạo đơn; steps: [số giờ sau khi tạo, thay đổi]
const ORDERS = [
  { c: "linh", ago: 220, items: [["albumA", 1], ["pc", 2]], steps: [[26, ready], [27, transfer], [50, delivered]] },
  { c: "tram", ago: 196, items: [["lightstick", 1]], steps: [[24, ready], [48, cash], [48.2, delivered]] },
  { c: "thu", ago: 170, items: [["mkRed", 1], ["mkBlue", 1], ["mkYellow", 1]], note: "Khách đổi ý, huỷ đơn", steps: [[3, { cancelled: true }]] },
  { c: "ngoc", ago: 150, items: [["sg", 1], ["poster", 1]], note: "Đã giao, hẹn chuyển khoản cuối tuần", steps: [[30, ready], [55, delivered]] },
  { c: "vy", ago: 125, items: [["albumB", 2]], steps: [[20, ready], [21, transfer]] },
  { c: "han", ago: 100, items: [["shirtM", 1], ["sticker", 2]], steps: [[18, ready]] },
  { c: "klinh", ago: 78, items: [["pc", 1], ["poster", 1]], steps: [[1, transfer]] },
  { c: "kiet", ago: 70, items: [["lightstick", 1], ["mkRed", 2]], fee: { feeMode: "per_order", feeRate: 20000 }, steps: [[40, ready], [41, cash], [41.1, delivered]] },
  { c: "linhZalo", ago: 52, items: [["shirtL", 1]], steps: [] },
  // Đã soạn xong + đã thu rồi khách đặt thêm → tự về "Đang soạn" + "Chưa thu", hiện "cần thu thêm"
  { c: "tram", ago: 45, items: [["albumA", 1], ["albumB", 1]], steps: [[5, ready], [6, transfer], [30, { add: [["pc", 1]] }]] },
  { c: "thu", ago: 26, items: [["mkBlue", 2], ["sticker", 1]], steps: [[8, ready]] },
  { c: "ngoc", ago: 14, items: [["albumA", 1]], note: "Khách nhờ giữ hàng tới thứ 7", steps: [] },
  { c: "vy", ago: 6, items: [["poster", 2], ["sticker", 3]], steps: [[2, ready], [2.1, cash]] },
  { c: "han", ago: 4, items: [["sg", 1]], steps: [] },
  { c: "linh", ago: 3, items: [["mkYellow", 1], ["pc", 1]], steps: [] },
  { c: "klinh", ago: 2, items: [["shirtM", 2]], steps: [[0.5, { cancelled: true }], [1, { cancelled: false }]] },
];

// ---------- Chạy ----------
await call("POST", "/api/auth/login", { password: PASSWORD });
const existing = await call("GET", "/api/products");
if ((Array.isArray(existing) ? existing.length : 0) > 0 && !FORCE) {
  console.error("Database đã có sản phẩm. Thêm --force để vẫn tạo thêm dữ liệu mẫu (có thể bị trùng tên khách).");
  process.exit(1);
}

await call("PUT", "/api/settings", SETTINGS);
console.log("✓ Cài đặt: phí cam 5.000đ/món");

const productIds = {};
for (const [key, name, collection, variant, price, hue, shape, isActive = true] of PRODUCTS) {
  let imageKey = null;
  if (hue !== null) {
    const fd = new FormData();
    fd.append("file", new Blob([productImage(hue, shape)], { type: "image/png" }), `${key}.png`);
    imageKey = (await call("POST", "/api/uploads", undefined, fd)).key;
  }
  productIds[key] = (await call("POST", "/api/products", { name, collection, variant, price, imageKey, isActive })).id;
}
console.log(`✓ ${PRODUCTS.length} sản phẩm`);

const customerIds = {};
for (const [key, socialName, platform, note] of CUSTOMERS) {
  customerIds[key] = (await call("POST", "/api/customers", { socialName, platform, note })).id;
}
console.log(`✓ ${CUSTOMERS.length} khách hàng`);

const now = Date.now();
const sql = [];
for (const o of ORDERS) {
  const fee = o.fee ?? { feeMode: SETTINGS.feeMode, feeRate: SETTINGS.feeRate };
  const lines = o.items.map(([p, quantity]) => ({ productId: productIds[p], quantity }));
  let order = await call("POST", "/api/orders", { customerId: customerIds[o.c], items: lines, noteInternal: o.note ?? null, ...fee });
  const offsets = [0];
  for (const [at, change] of o.steps) {
    if (change.add) {
      const items = [
        ...order.items.map((i) => ({ itemId: i.id, productId: i.productId, quantity: i.quantity })),
        ...change.add.map(([p, quantity]) => ({ productId: productIds[p], quantity })),
      ];
      order = (await call("PUT", `/api/orders/${order.id}`, { items, noteInternal: order.noteInternal, feeMode: order.feeMode, feeRate: order.feeRate })).order;
    } else {
      order = await call("PATCH", `/api/orders/${order.id}/state`, change);
    }
    offsets.push(Math.round(at * HOUR));
  }

  // Lùi thời gian: mỗi lần gọi API ở trên có 1 mốc thời gian riêng (thứ tự k) → đổi thành created + offsets[k]
  const id = order.id;
  const t = Math.round(now - o.ago * HOUR);
  const arr = `'${JSON.stringify(offsets)}'`;
  const at = (col) =>
    `${t} + json_extract(${arr}, '$[' || (select count(distinct e.created_at) from order_events e where e.order_id = ${id} and e.created_at < ${col}) || ']')`;
  const opt = (col) => `${col} = case when ${col} is null then null else ${at(col)} end`;
  sql.push(
    `update orders set created_at = ${t}, updated_at = ${at("updated_at")}, ${["ready_at", "delivered_at", "paid_at", "cancelled_at"].map(opt).join(", ")} where id = ${id};`,
    `update order_items set added_at = ${at("order_items.added_at")} where order_id = ${id};`,
    `update order_events set created_at = m.nt from (select id, ${t} + json_extract(${arr}, '$[' || (dense_rank() over (order by created_at) - 1) || ']') as nt from order_events where order_id = ${id}) m where order_events.id = m.id;`,
  );
}
console.log(`✓ ${ORDERS.length} đơn hàng`);

const file = join(mkdtempSync(join(tmpdir(), "seed-")), "backdate.sql");
writeFileSync(file, sql.join("\n"));
execFileSync("npx", ["wrangler", "d1", "execute", "atvncg-db", "--local", "--file", file], { stdio: "ignore", shell: true });
console.log("✓ Đã lùi thời gian các đơn về 9 ngày gần đây");
console.log(`\nXong! Mở ${BASE}/admin (mật khẩu ${PASSWORD}) hoặc tra cứu khách tại ${BASE}/?name=Linh%20Nguyễn`);
