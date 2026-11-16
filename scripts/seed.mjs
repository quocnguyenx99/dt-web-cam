// Tạo dữ liệu mẫu cho database LOCAL qua API của dev server.
// Cách dùng: npm run dev (cửa sổ khác) → npm run db:seed [-- http://localhost:5173] [--force]
// Tạo 2 đợt: "Fanmeeting Sài Gòn" (đã đóng) và "Concert Hà Nội" (đang nhận đơn): đơn shop tạo, đơn khách tự đặt, nhập hàng 2 nơi.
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
  bankBin: "970436",
  bankName: "Vietcombank",
  bankAccount: "1234567890",
  bankAccountName: "SHOP DUNG CAM",
};

// key, tên, bộ, biến thể, giá, hue ảnh (null = không ảnh), hình, đang bán
const OLD_PRODUCTS = [
  ["albumA", "Album Midnight Bloom", "Album Midnight Bloom", "Ver. A", 420000, 265, "square"],
  ["pc", "Bộ photocard 5 tấm", "Album Midnight Bloom", null, 85000, 200, "square"],
  ["lightstick", "Lightstick v2", null, null, 950000, 50, "circle"],
  ["poster", "Poster gập A3", null, null, 40000, null],
];
// Đợt mới sao chép 4 món trên rồi thêm các món sau
const NEW_PRODUCTS = [
  ["albumB", "Album Midnight Bloom", "Album Midnight Bloom", "Ver. B", 420000, 330, "square"],
  ["mkRed", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Đỏ", 65000, 0, "circle"],
  ["mkBlue", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Xanh", 65000, 215, "circle"],
  ["mkYellow", "Móc khoá acrylic chibi", "Móc khoá Chibi", "Vàng", 65000, 45, "circle"],
  ["sg", "Season's Greetings 2027", null, null, 780000, 150, "square"],
  ["sticker", "Sticker pack", null, null, 25000, null],
  ["shirtM", "Áo thun Tour 2026", "Áo Tour 2026", "Size M", 350000, 25, "square"],
  ["shirtL", "Áo thun Tour 2026", "Áo Tour 2026", "Size L", 350000, 25, "square"],
  ["postcard", "Postcard (hết hàng)", null, null, 15000, null, null, false],
];

const CUSTOMERS = [
  ["linh", "Linh Nguyễn", "facebook", "fb.com/linh.nguyen.99"],
  ["linhZalo", "Linh Nguyễn (Zalo)", "zalo", "Khác người với Linh Nguyễn bên FB, SĐT đuôi 482"],
  ["tram", "Trâm Anh", "instagram", null],
  ["thu", "Minh Thư", "facebook", "Hay nhận ở cổng trường"],
  ["ngoc", "Bảo Ngọc", "tiktok", null],
  ["vy", "Hà Vy", "facebook", null],
  ["han", "Gia Hân", "threads", null],
  ["klinh", "Khánh Linh", "instagram", null],
  ["kiet", "Tuấn Kiệt", "zalo", null],
];

const cash = { paymentStatus: "paid", paymentMethod: "cash" };
const transfer = { paymentStatus: "paid", paymentMethod: "transfer" };
const ready = { status: "ready" };
const delivered = { status: "delivered" };
const concert = { fulfillment: "concert" };
const sgPickup = { fulfillment: "sg_pickup" };
const ship = (recipientName, recipientPhone, recipientAddress, shippingFee = null) => ({
  fulfillment: "sg_ship",
  recipientName,
  recipientPhone,
  recipientAddress,
  shippingFee,
});

// ago: số giờ trước hiện tại lúc tạo đơn; steps: [số giờ sau khi tạo, thay đổi]
const OLD_ORDERS = [
  { c: "linh", ago: 1500, d: sgPickup, items: [["albumA", 1], ["pc", 2]], steps: [[26, ready], [27, transfer], [50, delivered]] },
  { c: "tram", ago: 1480, d: concert, items: [["lightstick", 1]], steps: [[24, ready], [48, cash], [48.2, delivered]] },
  { c: "kiet", ago: 1460, d: concert, items: [["poster", 2], ["pc", 1]], steps: [[3, { cancelled: true }]] },
];

const NEW_ORDERS = [
  { c: "linh", ago: 150, d: concert, items: [["albumA", 1], ["pc", 2]], steps: [[26, ready], [27, transfer]] },
  { c: "tram", ago: 140, d: ship("Trâm Anh", "0912345682", "12 Nguyễn Trãi, Phường Bến Thành, Quận 1, TP.HCM", 30000), items: [["lightstick", 1]], steps: [[48, transfer]] },
  { c: "thu", ago: 130, d: concert, items: [["mkRed", 1], ["mkBlue", 1], ["mkYellow", 1]], note: "Khách đổi ý, huỷ đơn", steps: [[3, { cancelled: true }]] },
  { c: "ngoc", ago: 120, d: sgPickup, items: [["sg", 1], ["poster", 1]], note: "Hẹn chuyển khoản cuối tuần", steps: [] },
  { c: "vy", ago: 100, d: concert, items: [["albumB", 2]], steps: [[20, ready], [21, transfer], [70, delivered]] },
  { c: "han", ago: 90, d: ship("Nguyễn Gia Hân", "0987654321", "45 Lê Văn Sỹ, Phường 13, Quận 3, TP.HCM"), items: [["shirtM", 1], ["sticker", 2]], steps: [] },
  { c: "klinh", ago: 78, d: concert, items: [["pc", 1], ["poster", 1]], steps: [[1, transfer]] },
  { c: "kiet", ago: 70, d: concert, items: [["lightstick", 1], ["mkRed", 2]], fee: { feeMode: "per_order", feeRate: 20000 }, steps: [[40, ready], [41, cash], [41.1, delivered]] },
  { c: "linhZalo", ago: 52, d: sgPickup, items: [["shirtL", 1]], steps: [] },
  // Đã đủ hàng + đã thu rồi khách đặt thêm → tự về "Đã tiếp nhận" + "Chưa thu", hiện "cần thu thêm"
  { c: "tram", ago: 45, d: concert, items: [["albumA", 1], ["albumB", 1]], steps: [[5, ready], [6, transfer], [30, { add: [["pc", 1]] }]] },
  { c: "thu", ago: 26, d: concert, items: [["mkBlue", 2], ["sticker", 1]], steps: [[8, ready]] },
  { c: "ngoc", ago: 14, d: concert, items: [["albumA", 1]], note: "Khách nhờ giữ hàng tới thứ 7", steps: [] },
  { c: "vy", ago: 6, d: sgPickup, items: [["poster", 2], ["sticker", 3]], steps: [[2, cash]] },
  { c: "klinh", ago: 2, d: concert, items: [["shirtM", 2]], steps: [[0.5, { cancelled: true }], [1, { cancelled: false }]] },
];

// Khách tự đặt trên web (giới hạn 5 đơn/phút/IP nên chỉ tạo 4). confirm = shop xác nhận sau x giờ.
const PUBLIC_ORDERS = [
  { ago: 30, socialName: "Mai Phương", platform: "facebook", d: concert, items: [["albumB", 1], ["mkYellow", 1]], confirm: 2, note: "Cho mình xin túi giấy nha" },
  { ago: 5, socialName: "Thảo Vy", platform: "instagram", d: concert, items: [["lightstick", 1], ["pc", 2]] },
  {
    ago: 3,
    socialName: "Hoàng Yến",
    platform: "tiktok",
    d: ship("Trần Hoàng Yến", "0909111222", "88 Phan Xích Long, Phường 2, Quận Phú Nhuận, TP.HCM"),
    items: [["sg", 1], ["sticker", 2]],
    note: "Ship giờ hành chính giúp mình",
  },
  { ago: 1, socialName: "Linh Nguyễn", platform: "facebook", d: sgPickup, items: [["shirtM", 1]] },
];

// [món, nơi, số lượng, ghi chú]
const STOCK = [
  ["albumA", "concert", 3, "Mua ở quầy chính thức"],
  ["albumB", "concert", 4],
  ["pc", "concert", 4],
  ["lightstick", "warehouse", 2, "Mua sẵn hôm thứ 6"],
  ["mkRed", "concert", 3],
  ["mkBlue", "concert", 1],
  ["sticker", "warehouse", 5],
  ["shirtM", "warehouse", 1],
  ["poster", "warehouse", 4],
  ["sg", "warehouse", 1],
];
// [món, chuyển từ, số lượng]
const TRANSFERS = [["lightstick", "warehouse", 1]];

// ---------- Chạy ----------
await call("POST", "/api/auth/login", { password: PASSWORD });
const existing = await call("GET", "/api/campaigns");
if (existing.length > 0 && !FORCE) {
  console.error("Database đã có dữ liệu. Thêm --force để vẫn tạo thêm dữ liệu mẫu (có thể bị trùng tên khách).");
  process.exit(1);
}

await call("PUT", "/api/settings", SETTINGS);
console.log("✓ Cài đặt: phí cam 5.000đ/món, tài khoản ngân hàng");

async function upload(name, hue, shape) {
  const fd = new FormData();
  fd.append("file", new Blob([productImage(hue, shape)], { type: "image/png" }), `${name}.png`);
  return (await call("POST", "/api/uploads", undefined, fd)).key;
}

async function createProducts(campaignId, list, ids) {
  for (const [key, name, collection, variant, price, hue, shape, isActive = true] of list) {
    const imageKey = hue === null ? null : await upload(key, hue, shape);
    ids[key] = (await call("POST", "/api/products", { campaignId, name, collection, variant, price, imageKey, isActive })).id;
  }
}

const oldCampaign = await call("POST", "/api/campaigns", {
  name: "Fanmeeting Sài Gòn 9/2026",
  isOpen: false,
  pickupNote: "Sảnh B nhà thi đấu Phú Thọ",
  pickupTimeNote: "15:00 đến 18:00",
});
const oldIds = {};
await createProducts(oldCampaign.id, OLD_PRODUCTS, oldIds);

const campaign = await call("POST", "/api/campaigns", {
  name: "Concert Hà Nội 22/11",
  isOpen: true,
  copyFromCampaignId: oldCampaign.id,
  pickupNote: "Cổng số 3 sân Mỹ Đình, bạn mặc áo cam cầm bảng tên shop",
  pickupTimeNote: "13:00 đến 18:30 ngày 22/11",
  pickupImageKey: await upload("pickup", 25, "circle"),
  pickupLat: 21.0206,
  pickupLng: 105.764,
});
// Món sao chép sang đợt mới có id mới: khớp theo tên + biến thể
const ids = {};
const copied = await call("GET", `/api/products?campaignId=${campaign.id}`);
for (const [key, name, , variant] of OLD_PRODUCTS) ids[key] = copied.find((p) => p.name === name && p.variant === variant).id;
await createProducts(campaign.id, NEW_PRODUCTS, ids);
console.log(`✓ 2 đợt bán: "${oldCampaign.name}" (đã đóng), "${campaign.name}" (đang nhận đơn, ${OLD_PRODUCTS.length + NEW_PRODUCTS.length} món)`);

const customerIds = {};
for (const [key, socialName, platform, note] of CUSTOMERS) {
  customerIds[key] = (await call("POST", "/api/customers", { socialName, platform, note })).id;
}
console.log(`✓ ${CUSTOMERS.length} khách hàng`);

const now = Date.now();
const sql = [];

/** Lùi thời gian: mỗi lần gọi API có 1 mốc thời gian riêng (thứ tự k) → đổi thành lúc tạo + offsets[k]. */
function backdate(id, ago, offsets) {
  const t = Math.round(now - ago * HOUR);
  const arr = `'${JSON.stringify(offsets)}'`;
  const at = (col) =>
    `${t} + json_extract(${arr}, '$[' || (select count(distinct e.created_at) from order_events e where e.order_id = ${id} and e.created_at < ${col}) || ']')`;
  const opt = (col) => `${col} = case when ${col} is null then null else ${at(col)} end`;
  sql.push(
    `update orders set created_at = ${t}, updated_at = ${at("updated_at")}, ${["confirmed_at", "ready_at", "delivered_at", "paid_at", "cancelled_at"].map(opt).join(", ")} where id = ${id};`,
    `update order_items set added_at = ${at("order_items.added_at")} where order_id = ${id};`,
    `update order_events set created_at = m.nt from (select id, ${t} + json_extract(${arr}, '$[' || (dense_rank() over (order by created_at) - 1) || ']') as nt from order_events where order_id = ${id}) m where order_events.id = m.id;`,
  );
}

async function runSteps(order, steps, productIds) {
  const offsets = [0];
  for (const [at, change] of steps) {
    if (change.add) {
      const items = [
        ...order.items.map((i) => ({ itemId: i.id, productId: i.productId, quantity: i.quantity })),
        ...change.add.map(([p, quantity]) => ({ productId: productIds[p], quantity })),
      ];
      const { customerId, noteInternal, feeMode, feeRate, fulfillment, recipientName, recipientPhone, recipientAddress, shippingFee } = order;
      const input = { customerId, items, noteInternal, feeMode, feeRate, fulfillment, recipientName, recipientPhone, recipientAddress, shippingFee };
      order = (await call("PUT", `/api/orders/${order.id}`, input)).order;
    } else {
      order = await call("PATCH", `/api/orders/${order.id}/state`, change);
    }
    offsets.push(Math.round(at * HOUR));
  }
  return { order, offsets };
}

async function createOrders(campaignId, productIds, list) {
  for (const o of list) {
    const fee = o.fee ?? { feeMode: SETTINGS.feeMode, feeRate: SETTINGS.feeRate };
    const items = o.items.map(([p, quantity]) => ({ productId: productIds[p], quantity }));
    const created = await call("POST", "/api/orders", { campaignId, customerId: customerIds[o.c], items, noteInternal: o.note ?? null, ...fee, ...o.d });
    const { order, offsets } = await runSteps(created, o.steps, productIds);
    backdate(order.id, o.ago, offsets);
  }
}

await createOrders(oldCampaign.id, oldIds, OLD_ORDERS);
await createOrders(campaign.id, ids, NEW_ORDERS);
console.log(`✓ ${OLD_ORDERS.length + NEW_ORDERS.length} đơn shop tạo`);

for (const o of PUBLIC_ORDERS) {
  const { code } = await call("POST", "/api/public/orders", {
    campaignId: campaign.id,
    socialName: o.socialName,
    platform: o.platform,
    items: o.items.map(([p, quantity]) => ({ productId: ids[p], quantity })),
    customerNote: o.note ?? null,
    ...o.d,
  });
  const [summary] = await call("GET", `/api/orders?campaignId=${campaign.id}&tab=all&q=${code}`);
  const { offsets } = await runSteps({ id: summary.id }, o.confirm ? [[o.confirm, { status: "preparing" }]] : [], ids);
  backdate(summary.id, o.ago, offsets);
}
console.log(`✓ ${PUBLIC_ORDERS.length} đơn khách tự đặt (${PUBLIC_ORDERS.filter((o) => !o.confirm).length} đơn chờ xác nhận)`);

for (const [p, location, quantity, note] of STOCK) {
  await call("POST", "/api/stock/moves", { campaignId: campaign.id, productId: ids[p], location, quantity, note: note ?? null });
}
for (const [p, from, quantity] of TRANSFERS) {
  await call("POST", "/api/stock/transfer", { campaignId: campaign.id, productId: ids[p], from, quantity });
}
console.log(`✓ Nhập hàng ở kho và tại concert (${STOCK.length} lần nhập, ${TRANSFERS.length} lần chuyển)`);

const file = join(mkdtempSync(join(tmpdir(), "seed-")), "backdate.sql");
writeFileSync(file, sql.join("\n"));
execFileSync("npx", ["wrangler", "d1", "execute", "atvncg-db", "--local", "--file", file], { stdio: "ignore", shell: true });
console.log("✓ Đã lùi thời gian các đơn về những ngày trước");
console.log(`\nXong! Trang khách: ${BASE}  Trang shop: ${BASE}/admin (mật khẩu ${PASSWORD})`);
