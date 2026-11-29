// Tạo bộ dữ liệu test đầy đủ (~15 khách, 22 đơn, 2 lần nhập kho) trên database LOCAL qua API thực của app.
// Cách dùng:
//   npm run dev (ở terminal khác)
//   node scripts/seed-test-orders.mjs [--url http://localhost:5173] [--report /path/to/test-data.md] [--no-wipe]
// CHÚ Ý: Chỉ chạy trên database LOCAL (atvncg-db --local), từ chối chạy với --remote.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
if (args.includes("--remote")) {
  console.error("✗ Từ chối chạy với --remote. Script này chỉ dành cho database LOCAL.");
  process.exit(1);
}

const urlFlagIdx = args.indexOf("--url");
const BASE =
  (urlFlagIdx >= 0 ? args[urlFlagIdx + 1] : args.find((a) => a.startsWith("http"))) ?? "http://localhost:5173";

const reportFlagIdx = args.indexOf("--report");
const REPORT_PATH = reportFlagIdx >= 0 ? args[reportFlagIdx + 1] : null;
const NO_WIPE = args.includes("--no-wipe");

const parsedBase = new URL(BASE);
if (!["localhost", "127.0.0.1"].includes(parsedBase.hostname)) {
  console.error(`✗ Từ chối chạy trên host không phải local: ${parsedBase.hostname}`);
  process.exit(1);
}

function readLocalAdminPassword() {
  if (process.env.SEED_PASSWORD) return process.env.SEED_PASSWORD;
  const devVarsPath = resolve(process.cwd(), ".dev.vars");
  if (existsSync(devVarsPath)) {
    const line = readFileSync(devVarsPath, "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("ADMIN_PASSWORD="));
    if (line) return line.slice("ADMIN_PASSWORD=".length).trim();
  }
  return "admin123";
}

const PASSWORD = readLocalAdminPassword();
let cookie = "";

function runD1Json(sql) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "atvncg-db", "--local", "--json", "--command", sql], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(out);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function getLocalCounts(campaignId) {
  const queries = [
    ["campaigns", "SELECT count(*) as c FROM campaigns"],
    ["products", `SELECT count(*) as c FROM products WHERE campaign_id = ${campaignId}`],
    ["orders", "SELECT count(*) as c FROM orders"],
    ["order_items", "SELECT count(*) as c FROM order_items"],
    ["order_events", "SELECT count(*) as c FROM order_events"],
    ["customers", "SELECT count(*) as c FROM customers"],
    ["restock_batches", "SELECT count(*) as c FROM restock_batches"],
    ["restock_items", "SELECT count(*) as c FROM restock_items"],
    ["stock_moves", "SELECT count(*) as c FROM stock_moves"],
  ];
  const res = runD1Json(queries.map(([, q]) => q).join("; "));
  const counts = {};
  queries.forEach(([key], idx) => {
    counts[key] = Number(res[idx]?.results?.[0]?.c ?? 0);
  });
  return counts;
}

function wipeAllOrdersLocal() {
  const sql = [
    "DELETE FROM restock_items;",
    "DELETE FROM restock_batches;",
    "DELETE FROM stock_moves;",
    "DELETE FROM order_events;",
    "DELETE FROM order_items;",
    "DELETE FROM orders;",
    "DELETE FROM customers;",
  ].join(" ");
  runD1Json(sql);
}

async function api(method, path, body, extraHeaders = {}) {
  const headers = { cookie, "x-actor": encodeURIComponent("Seed Test DWC-11"), ...extraHeaders };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const data = await res.json().catch(() => null);
  await new Promise((r) => setTimeout(r, 8));
  return { status: res.status, ok: res.ok, data };
}

async function mustApi(method, path, body, extraHeaders = {}) {
  const res = await api(method, path, body, extraHeaders);
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

async function main() {
  // 1. Đăng nhập admin & tìm đợt ATVNCG2026
  await mustApi("POST", "/api/auth/login", { password: PASSWORD });
  const campaigns = await mustApi("GET", "/api/campaigns");
  const campaign = campaigns.find((c) => c.name === "ATVNCG2026") ?? campaigns[0];
  if (!campaign) throw new Error("Không tìm thấy đợt bán nào trong database local");
  console.log(`→ Đợt bán: #${campaign.id} "${campaign.name}"`);

  const beforeCounts = getLocalCounts(campaign.id);
  console.log("→ Counts trước khi xoá:", JSON.stringify(beforeCounts));

  if (!NO_WIPE) {
    wipeAllOrdersLocal();
    const afterWipeCounts = getLocalCounts(campaign.id);
    console.log("→ Counts sau khi xoá:", JSON.stringify(afterWipeCounts));
    for (const key of ["orders", "order_items", "order_events", "customers", "restock_batches", "restock_items", "stock_moves"]) {
      if (afterWipeCounts[key] !== 0) {
        throw new Error(`Wipe chưa sạch bảng ${key}: còn ${afterWipeCounts[key]} dòng`);
      }
    }
  }

  // 2. Lấy danh sách sản phẩm thật của đợt
  const productList = await mustApi("GET", `/api/products?campaignId=${campaign.id}`);
  const findProduct = (name, variant = null) => {
    const found = productList.find(
      (p) => p.name === name && (variant === null ? p.variant === null : p.variant === variant),
    );
    if (!found) throw new Error(`Không tìm thấy sản phẩm "${name}" (${variant ?? "null"})`);
    return found;
  };

  const P = {
    BOX: findProduct("Box thẻ card"),
    PACK: findProduct("Pack thẻ card"),
    BANDANA_TM: findProduct("Thiên Mã Bandana"),
    BANDANA_TP: findProduct("Tempo Bandana"),
    BANDANA_VL: findProduct("Valory Bandana"),
    TOWEL: findProduct("Atlantis Towel"),
    KEYCHAIN: findProduct("Firegem Keychain"),
    SOCKS: findProduct("Imprint Socks - 3 PAIR SET"),
    RAINCOAT: findProduct("Noah Raincoat"),
    TANK_BLACK_M: findProduct("Arcadia Tank Top", "Đen, Size M"),
    TANK_BLACK_L: findProduct("Arcadia Tank Top", "Đen, Size L"),
    TANK_GRAY_S: findProduct("Arcadia Tank Top", "Xám, Size S"),
    CAP: findProduct("Fue Cap"),
    AETHER_S: findProduct("Aether Shorts", "Size S"),
    CADENCE_L: findProduct("Cadence Shorts", "Size L"),
    SOLD_BANDANA_HM: findProduct("Hào Môn Bandana"),
    SOLD_TEE_FS: findProduct("Firesteed Tee", "Trắng, Size S"),
  };

  // Helpers tạo đơn qua API thật
  let publicReqCounter = 1;
  const createdRecords = [];

  async function ensureAdminCustomer(socialName, note = null) {
    const existing = await mustApi("GET", `/api/customers/check?name=${encodeURIComponent(socialName)}`);
    if (existing) return existing;
    return mustApi("POST", "/api/customers", { socialName, platform: "threads", note });
  }

  async function placePublicOrder(spec) {
    const ip = `203.0.113.${publicReqCounter++}`;
    const created = await mustApi(
      "POST",
      "/api/public/orders",
      {
        campaignId: campaign.id,
        socialName: spec.socialName,
        platform: "threads",
        fulfillment: spec.fulfillment,
        customerNote: spec.customerNote ?? null,
        items: spec.items.map(([p, quantity]) => ({ productId: p.id, quantity })),
      },
      { "cf-connecting-ip": ip },
    );

    const summaries = await mustApi("GET", `/api/orders?campaignId=${campaign.id}&tab=all&q=${created.code}`);
    const summary = summaries.find((o) => o.code === created.code);
    if (!summary) throw new Error(`Không tìm thấy đơn #${created.code} vừa tạo`);

    for (const step of spec.steps ?? []) {
      await mustApi("PATCH", `/api/orders/${summary.id}/state`, step);
    }

    const detail = await mustApi("GET", `/api/orders/${summary.id}`);
    createdRecords.push({ spec, detail });
    return detail;
  }

  async function placeAdminOrder(spec) {
    const customer = await ensureAdminCustomer(spec.socialName);
    const created = await mustApi("POST", "/api/orders", {
      campaignId: campaign.id,
      customerId: customer.id,
      fulfillment: spec.fulfillment,
      recipientName: spec.recipientName ?? null,
      recipientPhone: spec.recipientPhone ?? null,
      recipientAddress: spec.recipientAddress ?? null,
      shippingFee: spec.shippingFee ?? null,
      noteInternal: spec.noteInternal ?? null,
      feeMode: "per_item",
      feeRate: 0,
      items: spec.items.map(([p, quantity]) => ({ productId: p.id, quantity })),
    });

    for (const step of spec.steps ?? []) {
      await mustApi("PATCH", `/api/orders/${created.id}/state`, step);
    }

    const detail = await mustApi("GET", `/api/orders/${created.id}`);
    createdRecords.push({ spec, detail });
    return detail;
  }

  // 3. Tạo 22 đơn mẫu cho 15 khách hàng (qua /api/public/orders & /api/orders)
  // C1: @thao.vy.2k (3 đơn cộng dồn chạm trần 5 món / 725k)
  await placePublicOrder({
    label: "Đơn 1/3 của @thao.vy.2k · Đã thu trước CK",
    socialName: "@thao.vy.2k",
    fulfillment: "concert_day3",
    items: [[P.PACK, 2]],
    steps: [{ status: "preparing" }, { paymentStatus: "paid", paymentMethod: "transfer" }],
  });
  await placePublicOrder({
    label: "Đơn 2/3 của @thao.vy.2k · Đủ hàng, chưa thu",
    socialName: "@thao.vy.2k",
    fulfillment: "concert_day3",
    items: [
      [P.KEYCHAIN, 1],
      [P.BANDANA_TM, 1],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }],
  });
  await placePublicOrder({
    label: "Đơn 3/3 của @thao.vy.2k · Chờ xác nhận (chạm đúng 5 món)",
    socialName: "@thao.vy.2k",
    fulfillment: "concert_day3",
    items: [[P.BANDANA_TP, 1]],
    steps: [],
  });

  // C2: @minhanh.atvncg (chạm trần 5 món + promo -20k)
  await placePublicOrder({
    label: "Chạm đúng 5 món + giảm 20k · Đã giao + CK",
    socialName: "@minhanh.atvncg",
    fulfillment: "concert_day4",
    items: [[P.PACK, 5]],
    steps: [{ status: "preparing" }, { status: "ready" }, { status: "delivered", paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C3: @baprangbo_vn (chạm đúng 800.000đ)
  await placePublicOrder({
    label: "Chạm đúng 800.000đ · Đã giao + TM",
    socialName: "@baprangbo_vn",
    fulfillment: "sg_pickup",
    items: [
      [P.TANK_BLACK_M, 1],
      [P.AETHER_S, 1],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }, { status: "delivered", paymentStatus: "paid", paymentMethod: "cash" }],
  });

  // C4: @khanh.linh.sg (Box + 2 Pack = chạm đúng 3 món withBox)
  await placePublicOrder({
    label: "Đơn có Box thẻ chạm 3 món (1.440k) · Đủ hàng + thu trước CK",
    socialName: "@khanh.linh.sg",
    fulfillment: "concert_day3",
    items: [
      [P.BOX, 1],
      [P.PACK, 2],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }, { paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C5: @duc.huy.98 (1 đơn huỷ tạo trước + 1 đơn Box thẻ active)
  await placePublicOrder({
    label: "Đơn huỷ #1 (không tính Kho & rule)",
    socialName: "@duc.huy.98",
    fulfillment: "sg_pickup",
    items: [
      [P.RAINCOAT, 1],
      [P.BANDANA_VL, 1],
    ],
    steps: [{ cancelled: true }],
  });
  await placePublicOrder({
    label: "Đơn Box thẻ + Tank Xám S (1.575k <= 1.600k) · Thu trước CK",
    socialName: "@duc.huy.98",
    fulfillment: "concert_day4",
    items: [
      [P.BOX, 1],
      [P.TANK_GRAY_S, 1],
    ],
    steps: [{ status: "preparing" }, { paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C6: @ngoc.tram.threads (2 đơn: đơn 4 món promo -20k + đơn 1 món chờ xác nhận)
  await placePublicOrder({
    label: "Đơn 1/2 · 4 món giảm 20k · Đã tiếp nhận",
    socialName: "@ngoc.tram.threads",
    fulfillment: "sg_pickup",
    items: [
      [P.BANDANA_TM, 2],
      [P.TOWEL, 2],
    ],
    steps: [{ status: "preparing" }],
  });
  await placePublicOrder({
    label: "Đơn 2/2 · Chờ xác nhận",
    socialName: "@ngoc.tram.threads",
    fulfillment: "sg_pickup",
    items: [[P.BANDANA_VL, 1]],
    steps: [],
  });

  // C7: @hoang.nam.hn (2 đơn: 1 khách SG pickup + 1 admin SG ship có phí ship)
  await placePublicOrder({
    label: "Đơn 1/2 · Khách đặt SG pickup · Đủ hàng",
    socialName: "@hoang.nam.hn",
    fulfillment: "sg_pickup",
    items: [
      [P.TANK_BLACK_L, 1],
      [P.KEYCHAIN, 1],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }],
  });
  await placeAdminOrder({
    label: "Đơn 2/2 · Admin tạo SG ship (ship 30k) · Đã giao + TM",
    socialName: "@hoang.nam.hn",
    fulfillment: "sg_ship",
    recipientName: "Nguyễn Hoàng Nam",
    recipientPhone: "0909123456",
    recipientAddress: "45 Lê Lợi, Q.1, TP.HCM",
    shippingFee: 30_000,
    items: [[P.SOCKS, 1]],
    steps: [{ status: "ready" }, { status: "delivered", paymentStatus: "paid", paymentMethod: "cash" }],
  });

  // C8: @quynh.anh.day3 (Chờ xác nhận)
  await placePublicOrder({
    label: "Đơn chờ xác nhận · Day 3",
    socialName: "@quynh.anh.day3",
    fulfillment: "concert_day3",
    items: [
      [P.AETHER_S, 1],
      [P.TOWEL, 1],
    ],
    steps: [],
  });

  // C9: @tuan.kiet.sg (Admin tạo chứa 2 món soldOut + SG ship)
  await placeAdminOrder({
    label: "Admin tạo món hết hàng (soldOut) · SG ship + thu trước CK",
    socialName: "@tuan.kiet.sg",
    fulfillment: "sg_ship",
    recipientName: "Trần Tuấn Kiệt",
    recipientPhone: "0918222333",
    recipientAddress: "120 Nguyễn Đình Chiểu, Q.3, TP.HCM",
    shippingFee: 35_000,
    noteInternal: "Hàng sold out shop giữ sẵn 1 bộ",
    items: [
      [P.SOLD_BANDANA_HM, 1],
      [P.SOLD_TEE_FS, 1],
    ],
    steps: [{ paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C10: @phuong.mai.04 (Delivered + TM)
  await placePublicOrder({
    label: "Đã giao + thu tiền mặt · Day 4",
    socialName: "@phuong.mai.04",
    fulfillment: "concert_day4",
    items: [
      [P.TANK_BLACK_M, 1],
      [P.KEYCHAIN, 1],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }, { status: "delivered", paymentStatus: "paid", paymentMethod: "cash" }],
  });

  // C11: @gia.bao.music (Ready + thu trước CK)
  await placePublicOrder({
    label: "Đủ hàng + thu trước CK · Day 4",
    socialName: "@gia.bao.music",
    fulfillment: "concert_day4",
    items: [
      [P.CADENCE_L, 1],
      [P.BANDANA_TP, 1],
    ],
    steps: [{ status: "preparing" }, { status: "ready" }, { paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C12: @ha.my.97 (Preparing + chưa thu)
  await placePublicOrder({
    label: "Đã tiếp nhận, chưa thu · Day 3",
    socialName: "@ha.my.97",
    fulfillment: "concert_day3",
    items: [
      [P.TANK_BLACK_L, 1],
      [P.BANDANA_VL, 1],
    ],
    steps: [{ status: "preparing" }],
  });

  // C13: @trung.hieu.vt (Admin tạo SG pickup · Delivered + CK)
  await placeAdminOrder({
    label: "Admin tạo · SG pickup · Đã giao + CK",
    socialName: "@trung.hieu.vt",
    fulfillment: "sg_pickup",
    items: [
      [P.CAP, 1],
      [P.SOCKS, 1],
    ],
    steps: [{ status: "ready" }, { status: "delivered", paymentStatus: "paid", paymentMethod: "transfer" }],
  });

  // C14: @bao.ngoc.2001 (1 preparing + 1 admin cancelled)
  await placePublicOrder({
    label: "Đơn 1/2 · Đã tiếp nhận, chưa thu · Day 4",
    socialName: "@bao.ngoc.2001",
    fulfillment: "concert_day4",
    items: [
      [P.RAINCOAT, 1],
      [P.KEYCHAIN, 1],
    ],
    steps: [{ status: "preparing" }],
  });
  await placeAdminOrder({
    label: "Đơn huỷ #2 (admin huỷ, không tính Kho)",
    socialName: "@bao.ngoc.2001",
    fulfillment: "concert_day3",
    noteInternal: "Khách đổi ý xin huỷ",
    items: [[P.CAP, 2]],
    steps: [{ cancelled: true }],
  });

  // C15: @khang.duy.at (2 đơn: 1 khách đặt preparing+CK, 1 admin SG ship ready+unpaid)
  await placePublicOrder({
    label: "Đơn 1/2 · Khách đặt + thu trước CK · Day 3",
    socialName: "@khang.duy.at",
    fulfillment: "concert_day3",
    items: [
      [P.TANK_BLACK_M, 1],
      [P.PACK, 1],
    ],
    steps: [{ status: "preparing" }, { paymentStatus: "paid", paymentMethod: "transfer" }],
  });
  await placeAdminOrder({
    label: "Đơn 2/2 · Admin SG ship (báo ship sau) · Đủ hàng",
    socialName: "@khang.duy.at",
    fulfillment: "sg_ship",
    recipientName: "Vũ Khang Duy",
    recipientPhone: "0988777666",
    recipientAddress: "88 Cách Mạng Tháng 8, Q.10, TP.HCM",
    shippingFee: null,
    items: [
      [P.CADENCE_L, 1],
      [P.TANK_BLACK_L, 1],
    ],
    steps: [{ status: "ready" }],
  });

  // 4. Kiểm thử các trường hợp VI PHẠM RULE (bắt buộc bị HTTP 409 từ chối, không tạo đơn)
  const rejections = [];
  const rejectCases = [
    {
      name: "Vượt giới hạn 5 món cộng dồn (@thao.vy.2k đã có 5 món, đặt thêm 1 Pack thẻ)",
      body: {
        campaignId: campaign.id,
        socialName: "@thao.vy.2k",
        platform: "threads",
        fulfillment: "concert_day3",
        items: [{ productId: P.PACK.id, quantity: 1 }],
      },
    },
    {
      name: "Vượt giới hạn 800.000đ thường (2x Aether Shorts = 850.000đ)",
      body: {
        campaignId: campaign.id,
        socialName: "@test.vuot.tien",
        platform: "threads",
        fulfillment: "concert_day3",
        items: [{ productId: P.AETHER_S.id, quantity: 2 }],
      },
    },
    {
      name: "Vượt giới hạn 1.600.000đ đơn có Box (Box 1.200k + Cadence Shorts 455k = 1.655k)",
      body: {
        campaignId: campaign.id,
        socialName: "@test.vuot.box",
        platform: "threads",
        fulfillment: "concert_day4",
        items: [
          { productId: P.BOX.id, quantity: 1 },
          { productId: P.CADENCE_L.id, quantity: 1 },
        ],
      },
    },
  ];

  for (const rc of rejectCases) {
    const ip = `203.0.113.${publicReqCounter++}`;
    const res = await api("POST", "/api/public/orders", rc.body, { "cf-connecting-ip": ip });
    if (res.status !== 409) {
      throw new Error(`Rule test thất bại (${rc.name}): kỳ vọng 409 nhưng nhận ${res.status} ${JSON.stringify(res.data)}`);
    }
    rejections.push({ name: rc.name, status: res.status, error: res.data?.error });
    console.log(`✓ Bị chặn đúng rule (HTTP ${res.status}): ${rc.name} -> "${res.data?.error}"`);
  }

  // 5. Tạo 3 lần nhập kho (Lần 1, Lần 2, Lần 3) có đủ Thiếu / Đủ / Dư + giữ ít nhất 1 món chưa nhập lần nào
  const now = Date.now();
  const batch1 = await mustApi("POST", "/api/stock/batches", {
    campaignId: campaign.id,
    note: "Đợt 1 – gom trước concert",
    createdAt: now - 48 * 3_600_000,
    items: [
      { productId: P.PACK.id, quantity: 4 },
      { productId: P.BOX.id, quantity: 1 },
      { productId: P.BANDANA_TM.id, quantity: 2 },
      { productId: P.BANDANA_TP.id, quantity: 2 },
      { productId: P.TOWEL.id, quantity: 2 },
      { productId: P.KEYCHAIN.id, quantity: 2 },
      { productId: P.SOCKS.id, quantity: 2 },
      { productId: P.TANK_BLACK_M.id, quantity: 2 },
      { productId: P.AETHER_S.id, quantity: 2 },
      { productId: P.CAP.id, quantity: 1 },
    ],
  });
  const batch2 = await mustApi("POST", "/api/stock/batches", {
    campaignId: campaign.id,
    note: "Đợt 2 – nhập bổ sung lần 2",
    createdAt: now - 24 * 3_600_000,
    items: [
      { productId: P.PACK.id, quantity: 5 },
      { productId: P.BOX.id, quantity: 1 },
      { productId: P.BANDANA_TM.id, quantity: 2 },
      { productId: P.TOWEL.id, quantity: 1 },
      { productId: P.SOCKS.id, quantity: 1 },
      { productId: P.TANK_BLACK_M.id, quantity: 1 },
      { productId: P.TANK_GRAY_S.id, quantity: 1 },
      { productId: P.RAINCOAT.id, quantity: 2 },
    ],
  });
  const batch3 = await mustApi("POST", "/api/stock/batches", {
    campaignId: campaign.id,
    note: "Đợt 3 – nhập vét trước ngày diễn",
    createdAt: now - 6 * 3_600_000,
    items: [
      { productId: P.PACK.id, quantity: 3 },
      { productId: P.CAP.id, quantity: 1 },
      { productId: P.CADENCE_L.id, quantity: 1 },
      { productId: P.TANK_BLACK_L.id, quantity: 1 },
      { productId: P.BANDANA_VL.id, quantity: 1 },
    ],
  });
  const batches = [batch1, batch2, batch3];
  console.log(
    `✓ Đã tạo ${batches.length} lần nhập kho: ${batches.map((b) => `Lần ${b.batchNumber} (${b.totalQuantity} sp)`).join(", ")}`,
  );

  // 6. Đọc lại toàn bộ số liệu thực tế từ API để đối chiếu & xuất báo cáo
  const [afterCounts, orderCounts, stockReport] = [
    getLocalCounts(campaign.id),
    await mustApi("GET", `/api/orders/counts?campaignId=${campaign.id}`),
    await mustApi("GET", `/api/stock?campaignId=${campaign.id}`),
  ];

  console.log("→ Counts sau khi seed:", JSON.stringify(afterCounts));
  console.log("→ Order status counts:", JSON.stringify(orderCounts));
  console.log("→ Stock summary:", JSON.stringify(stockReport.summary));

  if (REPORT_PATH) {
    const md = formatTestReportMarkdown({
      campaign,
      beforeCounts,
      afterCounts,
      orderCounts,
      createdRecords,
      stockReport,
      batches,
      rejections,
    });
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, md, "utf8");
    console.log(`✓ Đã ghi báo cáo đối chiếu: ${REPORT_PATH}`);
  }
}

function vnd(n) {
  return `${new Intl.NumberFormat("vi-VN").format(n)}đ`;
}

function formatTestReportMarkdown({
  campaign,
  beforeCounts,
  afterCounts,
  orderCounts,
  createdRecords,
  stockReport,
  batches,
  rejections,
}) {
  const statusLabel = {
    pending: "Chờ xác nhận",
    preparing: "Đã tiếp nhận",
    ready: "Đã đủ hàng",
    delivered: "Đã giao",
  };
  const fulfillLabel = {
    concert_day3: "Day 3",
    concert_day4: "Day 4",
    sg_pickup: "Sài Gòn",
    sg_ship: "SG – ship",
    concert: "Concert",
  };
  const payLabel = (d) => {
    if (d.paymentStatus !== "paid") return "Chưa thu";
    return d.paymentMethod === "cash" ? "Tiền mặt" : "Chuyển khoản";
  };

  const lines = [];
  lines.push(`# Dữ liệu kiểm thử DWC-11 — ${campaign.name}`);
  lines.push("");
  lines.push(`- **Đợt bán:** #${campaign.id} \`${campaign.name}\``);
  lines.push(`- **Số lượng bảng trước khi xoá:** ${JSON.stringify(beforeCounts)}`);
  lines.push(`- **Số lượng bảng sau khi seed:** ${JSON.stringify(afterCounts)}`);
  lines.push(
    `- **Đếm theo trạng thái (\`/api/orders/counts\`):** pending=${orderCounts.pending}, preparing=${orderCounts.preparing}, ready=${orderCounts.ready}, delivered=${orderCounts.delivered}, cancelled=${orderCounts.cancelled}, unpaid=${orderCounts.unpaid}`,
  );
  lines.push(
    `- **Tổng hợp Kho (\`/api/stock\`):** activeOrderCount=${stockReport.summary.activeOrderCount}, totalNeed=${stockReport.summary.totalNeed}, totalMissing=${stockReport.summary.totalMissing}`,
  );
  lines.push("");
  lines.push("## 1. Danh sách 22 đơn hàng đã tạo qua API");
  lines.push("");
  lines.push("| STT | Khách | Nguồn | Trạng thái | Thanh toán | Nơi nhận | Món | Tổng tiền | Ghi chú kịch bản |");
  lines.push("|---:|---|---|---|---|---|---|---:|---|");

  for (const { spec, detail } of createdRecords) {
    const st = detail.cancelledAt ? "Đã huỷ" : statusLabel[detail.status];
    const itemText = detail.items.map((i) => `${i.quantity}× ${i.name}`).join(", ");
    const extras = [];
    if (detail.discountAmount > 0) extras.push(`KM -${vnd(detail.discountAmount)}`);
    if (detail.shippingFee) extras.push(`Ship +${vnd(detail.shippingFee)}`);
    const totalCell = extras.length ? `${vnd(detail.total)} (${extras.join(", ")})` : vnd(detail.total);
    lines.push(
      `| #${detail.code} | ${detail.socialName} | ${detail.source} | ${st} | ${payLabel(detail)} | ${fulfillLabel[detail.fulfillment]} | ${itemText} | ${totalCell} | ${spec.label} |`,
    );
  }

  lines.push("");
  lines.push("## 2. Số liệu Kho kỳ vọng theo từng sản phẩm (chỉ tính đơn chưa huỷ)");
  lines.push("");
  for (const b of batches) {
    lines.push(`- **Lần mua ${b.batchNumber}:** ${b.note} (${b.items.length} món, tổng ${b.totalQuantity} sp)`);
  }
  lines.push("");
  const batchCols = batches.map((b) => `Lần ${b.batchNumber}`).join(" + ");
  lines.push(`| Sản phẩm | Phân loại | Cần mua | Đã mua (${batchCols}) | Còn thiếu | Dư | Tình trạng |`);
  lines.push("|---|---|---:|---:|---:|---:|---|");

  const batchMaps = batches.map((b) => new Map(b.items.map((i) => [i.productId, i.quantity])));

  for (const r of stockReport.rows.filter((x) => x.need > 0 || x.bought > 0)) {
    const qs = batchMaps.map((m) => m.get(r.productId) ?? 0);
    const state = r.bought === 0 ? "Thiếu (chưa nhập lần nào)" : r.missing > 0 ? "Thiếu" : r.surplus > 0 ? "Dư" : "Đủ";
    lines.push(
      `| ${r.name} | ${r.variant ?? "—"} | ${r.need} | ${r.bought} (${qs.join(" + ")}) | ${r.missing} | ${r.surplus} | ${state} |`,
    );
  }

  lines.push("");
  lines.push("## 3. Kiểm thử chặn vượt Rule mua hàng (HTTP 409)");
  lines.push("");
  for (const r of rejections) {
    lines.push(`- **${r.name}** → HTTP \`${r.status}\`: \`${r.error}\``);
  }
  lines.push("");
  return lines.join("\n");
}

main().catch((err) => {
  console.error("✗ Seed thất bại:", err);
  process.exit(1);
});
