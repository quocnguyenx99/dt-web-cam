// Nhập hoặc đồng bộ sản phẩm (ảnh, tên, giá, trạng thái sold out) từ 1 bộ sưu tập trên benandtod.com qua API.
// Cách dùng:
//   Tạo đợt mới: npm run import:atvncg [-- --dry] [--base http://localhost:5173] [--name ATVNCG26]
//   Đồng bộ đợt cũ: npm run import:atvncg -- --sync <campaignId> [--apply-soldout] [--dry] [--base http://localhost:5173]
// Mỗi size/màu là 1 món; khi tạo mới, size/màu đang hết hàng trên web được tạo ở trạng thái Ngừng bán.
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const B = opt("--base", "http://localhost:5173");
const COLLECTION_URL = opt("--url", "https://benandtod.com/collections/atvncg26");
const CAMPAIGN_NAME = opt("--name", "ATVNCG26");
const SYNC_ARG = opt("--sync", null);
const DRY = args.includes("--dry");
const APPLY_SOLDOUT = args.includes("--apply-soldout");

function getPassword() {
  if (process.env.SEED_PASSWORD) return process.env.SEED_PASSWORD;
  try {
    const env = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    const m = env.match(/^ADMIN_PASSWORD\s*=\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {
    // bỏ qua nếu không có .dev.vars
  }
  return "admin123";
}

const src = await fetch(`${COLLECTION_URL}/products.json?limit=250`, { headers: { "user-agent": "Mozilla/5.0" } });
if (!src.ok) throw new Error(`Không tải được danh sách sản phẩm: ${src.status}`);
const { products } = await src.json();

let cookie = "";
async function call(method, path, body, form) {
  const headers = { cookie, "x-actor": encodeURIComponent(SYNC_ARG ? "Đồng bộ ATVNCG26" : "Nhập ATVNCG26") };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(B + path, { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const cleanName = (t) =>
  t
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .replace(/\s*-\s*ATVNCG26\s*$/i, "")
    .replace(/(?:^|\s+)các\s+anh\s+trai(?=\s|$)/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

function category(name) {
  if (/\bset\b/i.test(name) && !/card holder|socks/i.test(name)) return "Set bộ";
  if (/jacket|hoodie/i.test(name)) return "Áo khoác";
  if (/tee|tank|shirt/i.test(name)) return "Áo";
  if (/pants|shorts/i.test(name)) return "Quần";
  if (/bandana|twilly/i.test(name)) return "Bandana & khăn";
  if (/cap|hat/i.test(name)) return "Mũ";
  return "Phụ kiện";
}

const COLOR_VI = { black: "Đen", white: "Trắng", red: "Đỏ", gray: "Xám", grey: "Xám", blue: "Xanh dương", green: "Xanh lá", yellow: "Vàng", indigo: "Chàm", cream: "Kem", silver: "Bạc" };
const colorVi = (c) => c.replace(/^(\w+)/, (w) => COLOR_VI[w.toLowerCase()] ?? w);

/** Ảnh 600px của Haravan: chèn _grande trước phần mở rộng. */
const grande = (src) => src.replace(/(\.\w+)(\?.*)?$/, "_grande$1");

function variantImage(p, v) {
  const byId = p.images.find((i) => i.id === v.image_id);
  if (byId) return byId.src;
  const color = (v.option1 ?? "").toLowerCase().split(/\s|-/)[0];
  const byName = color && p.images.find((i) => i.src.toLowerCase().includes(`${color}_-_front`));
  return (byName ?? p.images[0])?.src ?? null;
}

// Gom thành danh sách món từ website
const rows = [];
for (const p of products) {
  const name = cleanName(p.title);
  const optNames = p.options.map((o) => o.name.toLowerCase());
  const sizeIdx = optNames.findIndex((n) => n.includes("kích thước"));
  const colorIdx = optNames.findIndex((n) => n.includes("màu"));
  const colors = colorIdx >= 0 ? p.options[colorIdx].values : [];
  const multi = p.variants.length > 1;
  for (const v of p.variants) {
    const opts = [v.option1, v.option2, v.option3];
    const parts = [];
    if (multi && colors.length > 1) parts.push(colorVi(opts[colorIdx]));
    if (multi && sizeIdx >= 0) parts.push(`Size ${opts[sizeIdx]}`);
    rows.push({
      name,
      collection: category(name),
      variant: parts.join(", ") || null,
      price: Math.round(Number(v.price)),
      isActive: !!v.available,
      image: variantImage(p, v),
    });
  }
}

async function uploadImages(items) {
  const keyOf = new Map();
  let failedImages = 0;
  for (const src of new Set(items.map((r) => r.image).filter(Boolean))) {
    try {
      const res = await fetch(grande(src));
      if (!res.ok) throw new Error(String(res.status));
      const type = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
      const fd = new FormData();
      fd.append("file", new Blob([await res.arrayBuffer()], { type }), "image");
      keyOf.set(src, (await call("POST", "/api/uploads", undefined, fd)).key);
    } catch (err) {
      failedImages++;
      console.warn(`! Không tải được ảnh ${src}: ${err.message}`);
    }
  }
  if (keyOf.size || failedImages) {
    console.log(`✓ Tải ${keyOf.size} ảnh${failedImages ? `, lỗi ${failedImages}` : ""}`);
  }
  return keyOf;
}

const rowKey = (r) => `${r.name}|||${r.variant ?? ""}`;
const formatLabel = (r) => `${r.name}${r.variant ? ` (${r.variant})` : ""}`;

if (SYNC_ARG !== null) {
  const campaignId = Number(SYNC_ARG);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    throw new Error(`--sync phải là campaignId hợp lệ (nhận: ${SYNC_ARG})`);
  }

  await call("POST", "/api/auth/login", { password: getPassword() });
  const existing = await call("GET", `/api/products?campaignId=${campaignId}`);
  const existingMap = new Map(existing.map((p) => [rowKey(p), p]));
  const matchedIds = new Set();

  const unchanged = [];
  const toAdd = [];
  const toUpdatePrice = [];
  const toUpdateSoldOut = [];
  const availabilityMismatches = [];

  for (const r of rows) {
    const cur = existingMap.get(rowKey(r));
    if (!cur) {
      toAdd.push(r);
      continue;
    }
    matchedIds.add(cur.id);
    if (cur.price !== r.price) {
      toUpdatePrice.push({ cur, nextPrice: r.price });
    } else {
      unchanged.push(cur);
    }
    if (Boolean(cur.isActive)) {
      const desiredSoldOut = !r.isActive;
      if (Boolean(cur.soldOut) !== desiredSoldOut) {
        toUpdateSoldOut.push({ cur, nextSoldOut: desiredSoldOut });
      }
    }
    if (Boolean(cur.isActive) !== Boolean(r.isActive)) {
      availabilityMismatches.push({
        id: cur.id,
        name: cur.name,
        variant: cur.variant,
        localActive: Boolean(cur.isActive),
        localSoldOut: Boolean(cur.soldOut),
        webAvailable: Boolean(r.isActive),
      });
    }
  }

  const localOnly = existing.filter((p) => !matchedIds.has(p.id));

  console.log(
    `[SYNC${DRY ? " DRY" : ""}${APPLY_SOLDOUT ? " +SOLDOUT" : ""}] Đợt ${campaignId}: website ${rows.length} món, local ${existing.length} món`,
  );
  console.log(`- Unchanged (giữ nguyên giá): ${unchanged.length}`);
  console.log(`- Added (thiếu ở local): ${toAdd.length}`);
  for (const r of toAdd) {
    console.log(`  + [${r.collection}] ${formatLabel(r)} | ${r.price} | active=${r.isActive}`);
  }
  console.log(`- Price-updated (khác giá): ${toUpdatePrice.length}`);
  for (const { cur, nextPrice } of toUpdatePrice) {
    console.log(`  ~ ${formatLabel(cur)}: ${cur.price} → ${nextPrice}`);
  }
  if (APPLY_SOLDOUT) {
    console.log(`- Sold-out changes (--apply-soldout, chỉ trên món đang mở bán, giữ isActive=true): ${toUpdateSoldOut.length}`);
    for (const { cur, nextSoldOut } of toUpdateSoldOut) {
      console.log(`  ! #${cur.id} ${formatLabel(cur)}: soldOut ${Boolean(cur.soldOut)} → ${nextSoldOut}`);
    }
  } else {
    console.log(`- Availability mismatches (không tự đổi isActive): ${availabilityMismatches.length}`);
    for (const m of availabilityMismatches) {
      console.log(`  ! #${m.id} ${formatLabel(m)}: local=${m.localActive ? "active" : "inactive"}${m.localSoldOut ? "/soldOut" : ""} vs web=${m.webAvailable ? "available" : "unavailable"}`);
    }
  }
  if (localOnly.length) {
    console.log(`- Chỉ có ở local (không thấy trên web): ${localOnly.length}`);
    for (const p of localOnly) {
      console.log(`  ? #${p.id} ${formatLabel(p)}`);
    }
  }

  if (DRY) process.exit(0);

  const keyOf = toAdd.length ? await uploadImages(toAdd) : new Map();
  for (const r of toAdd) {
    await call("POST", "/api/products", {
      campaignId,
      name: r.name,
      kind: "merch",
      collection: r.collection,
      variant: r.variant,
      price: r.price,
      isActive: APPLY_SOLDOUT ? true : r.isActive,
      soldOut: APPLY_SOLDOUT ? !r.isActive : false,
      imageKey: keyOf.get(r.image) ?? null,
    });
  }

  // Gom các món cần cập nhật giá và/hoặc soldOut
  const updates = new Map();
  for (const { cur, nextPrice } of toUpdatePrice) {
    updates.set(cur.id, { cur, price: nextPrice, soldOut: Boolean(cur.soldOut) });
  }
  if (APPLY_SOLDOUT) {
    for (const { cur, nextSoldOut } of toUpdateSoldOut) {
      const entry = updates.get(cur.id) ?? { cur, price: cur.price, soldOut: Boolean(cur.soldOut) };
      entry.soldOut = nextSoldOut;
      updates.set(cur.id, entry);
    }
  }

  for (const { cur, price, soldOut } of updates.values()) {
    await call("PUT", `/api/products/${cur.id}`, {
      campaignId: cur.campaignId,
      name: cur.name,
      kind: cur.kind ?? "merch",
      collection: cur.collection,
      variant: cur.variant,
      price,
      imageKey: cur.imageKey,
      isActive: cur.isActive,
      soldOut,
    });
  }
  console.log(
    `✓ Đồng bộ xong đợt ${campaignId}: thêm ${toAdd.length}, cập nhật giá ${toUpdatePrice.length}${APPLY_SOLDOUT ? `, cập nhật soldOut ${toUpdateSoldOut.length}` : ""}`,
  );
  process.exit(0);
}

console.log(`${products.length} sản phẩm → ${rows.length} món, ${rows.filter((r) => !r.isActive).length} ngừng bán, ${new Set(rows.map((r) => r.image)).size} ảnh`);
if (DRY) {
  for (const r of rows) console.log(`${r.isActive ? " " : "x"} [${r.collection}] ${r.name}${r.variant ? ` (${r.variant})` : ""}  ${r.price}  ${r.image?.split("/").pop().slice(0, 30)}`);
  process.exit(0);
}

await call("POST", "/api/auth/login", { password: getPassword() });
const campaign = await call("POST", "/api/campaigns", { name: CAMPAIGN_NAME, isOpen: true });
console.log(`✓ Đã tạo đợt "${campaign.name}" (id ${campaign.id})`);

const keyOf = await uploadImages(rows);

for (const r of rows) {
  await call("POST", "/api/products", {
    campaignId: campaign.id,
    name: r.name,
    kind: "merch",
    collection: r.collection,
    variant: r.variant,
    price: r.price,
    isActive: r.isActive,
    soldOut: false,
    imageKey: keyOf.get(r.image) ?? null,
  });
}
console.log(`✓ Tạo ${rows.length} món (${rows.filter((r) => r.isActive).length} đang bán)`);
