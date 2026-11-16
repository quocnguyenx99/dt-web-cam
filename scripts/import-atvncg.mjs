// Nhập sản phẩm (ảnh, tên, giá) từ 1 bộ sưu tập trên benandtod.com vào 1 đợt bán MỚI qua API.
// Cách dùng: npm run dev (cửa sổ khác) → npm run import:atvncg [-- --dry] [--base http://localhost:5173] [--name ATVNCG26]
// Mỗi size/màu là 1 món; size/màu đang hết hàng trên web được tạo ở trạng thái Ngừng bán.
const args = process.argv.slice(2);
const opt = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const B = opt("--base", "http://localhost:5173");
const COLLECTION_URL = opt("--url", "https://benandtod.com/collections/atvncg26");
const CAMPAIGN_NAME = opt("--name", "ATVNCG26");
const DRY = args.includes("--dry");

const src = await fetch(`${COLLECTION_URL}/products.json?limit=250`, { headers: { "user-agent": "Mozilla/5.0" } });
if (!src.ok) throw new Error(`Không tải được danh sách sản phẩm: ${src.status}`);
const { products } = await src.json();

let cookie = "";
async function call(method, path, body, form) {
  const headers = { cookie, "x-actor": encodeURIComponent("Nhập ATVNCG26") };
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

// Gom thành danh sách món sẽ tạo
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

console.log(`${products.length} sản phẩm → ${rows.length} món, ${rows.filter((r) => !r.isActive).length} ngừng bán, ${new Set(rows.map((r) => r.image)).size} ảnh`);
if (DRY) {
  for (const r of rows) console.log(`${r.isActive ? " " : "x"} [${r.collection}] ${r.name}${r.variant ? ` (${r.variant})` : ""}  ${r.price}  ${r.image?.split("/").pop().slice(0, 30)}`);
  process.exit(0);
}

await call("POST", "/api/auth/login", { password: process.env.SEED_PASSWORD ?? "admin123" });
const campaign = await call("POST", "/api/campaigns", { name: CAMPAIGN_NAME, isOpen: true });
console.log(`✓ Đã tạo đợt "${campaign.name}" (id ${campaign.id})`);

const keyOf = new Map();
let failedImages = 0;
for (const src of new Set(rows.map((r) => r.image).filter(Boolean))) {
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
console.log(`✓ Tải ${keyOf.size} ảnh${failedImages ? `, lỗi ${failedImages}` : ""}`);

for (const r of rows) {
  await call("POST", "/api/products", {
    campaignId: campaign.id,
    name: r.name,
    collection: r.collection,
    variant: r.variant,
    price: r.price,
    isActive: r.isActive,
    imageKey: keyOf.get(r.image) ?? null,
  });
}
console.log(`✓ Tạo ${rows.length} món (${rows.filter((r) => r.isActive).length} đang bán)`);
