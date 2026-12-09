import type { Fulfillment, OrderStatus, PaymentMethod, PaymentStatus } from "./constants";
import type { SheetsExportPayload } from "./types";

export const SHEET_ORDERS_NAME = "Đơn Order";
export const SHEET_STOCK_NAME = "Kho";
export const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

export const EXCEL_COLORS = {
  brandPink: "FFA8305B",
  lightPink: "FFFCE7EF",
  softPink: "FFFDF2F6",
  bandPink: "FFFFF8FB",
  darkPlum: "FF7A1C3F",
  borderPink: "FFE9B8CA",
  dataBorderPink: "FFF1D7E0",
  white: "FFFFFFFF",
} as const;

export interface ExcelColorPair {
  bg: string;
  fg: string;
}

export interface ExcelFormulaValue {
  formula: string;
  result: number;
}

export type ExcelCellValue = string | number | ExcelFormulaValue;

export interface ExcelMergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface OrdersSheetLayout {
  sheetName: typeof SHEET_ORDERS_NAME;
  rows: ExcelCellValue[][];
  merges: ExcelMergeRange[];
  totalCols: number;
  prodCount: number;
  fixedBefore: number;
  fixedAfter: number;
  totalAmountCol: number;
  fulfillmentCol: number;
  paymentCol: number;
  statusCol: number;
  orderStartRow: number;
  orderCount: number;
  totalsRowIndex: number | null;
  columnWidthsPx: number[];
  frozenRows: number;
  frozenCols: number;
  orderChipStyles: Array<{
    fulfillment: ExcelColorPair;
    payment: ExcelColorPair;
    status: ExcelColorPair;
  }>;
}

export interface StockBatchRowMeta {
  rowIndex: number;
  label: string;
  noteText: string | null;
}

export interface StockSheetLayout {
  sheetName: typeof SHEET_STOCK_NAME;
  isEmptyProducts: boolean;
  rows: ExcelCellValue[][];
  merges: ExcelMergeRange[];
  totalCols: number;
  prodCount: number;
  needRowIdx: number;
  boughtRowIdx: number;
  missingRowIdx: number;
  batchStartIdx: number;
  batchRowsMeta: StockBatchRowMeta[];
  missingProductStyles: ExcelColorPair[];
  columnWidthsPx: number[];
  frozenRows: number;
  frozenCols: number;
}

function getVietnamDateParts(ms: number) {
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(safeMs));

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  return {
    year: map.year ?? "1970",
    month: map.month ?? "01",
    day: map.day ?? "01",
    hour: map.hour ?? "00",
    minute: map.minute ?? "00",
  };
}

/** Định dạng "HH:mm dd/MM/yyyy" theo giờ Việt Nam (UTC+7), khớp apps-script/Code.js. */
export function formatVietnamDateTime(ms: number): string {
  const { hour, minute, day, month, year } = getVietnamDateParts(ms);
  return `${hour}:${minute} ${day}/${month}/${year}`;
}

/** Định dạng "YYYYMMDD-HHmm" theo giờ Việt Nam (UTC+7) cho tên file .xlsx. */
export function formatVietnamFilenameStamp(ms: number): string {
  const { year, month, day, hour, minute } = getVietnamDateParts(ms);
  return `${year}${month}${day}-${hour}${minute}`;
}

export function sanitizeCampaignFilenameSegment(campaignName: string): string {
  const stripped = campaignName.replace(/^'+/, "").trim();
  const cleaned = stripped
    .replace(/[/\\:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "campaign";
}

export function buildExcelFilename(campaignName: string, generatedAt: number): string {
  const segment = sanitizeCampaignFilenameSegment(campaignName);
  const stamp = formatVietnamFilenameStamp(generatedAt);
  return `pickmerch-${segment}-${stamp}.xlsx`;
}

export function colToLetter(col: number): string {
  let n = col;
  let s = "";
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - mod) / 26);
  }
  return s;
}

/**
 * Payload từ server dùng sanitizeSheetCell() thêm dấu `'` đầu cho `@...` để Google Sheets không hiểu nhầm công thức.
 * Trong .xlsx, ô chuỗi không bao giờ thực thi công thức, nên bỏ `'` cho handle `@...` (không chứa `(`) để hiển thị tự nhiên.
 */
export function displayExcelString(value: string): string {
  if (value.startsWith("'@") && !value.includes("(")) {
    return value.slice(1);
  }
  return value;
}

function toArgb(hex: string): string {
  return `FF${hex.replace(/^#/, "").toUpperCase()}`;
}

export function fulfillmentExcelStyle(f: Fulfillment): ExcelColorPair {
  switch (f) {
    case "concert_day3":
      return { bg: toArgb("#f3e8ff"), fg: toArgb("#6b21a8") };
    case "concert_day4":
      return { bg: toArgb("#fce7f3"), fg: toArgb("#9d174d") };
    case "sg_pickup":
    case "sg_ship":
    case "sg_1012":
    case "sg_1112":
    case "sg_1212":
    case "sg_1312":
      return { bg: toArgb("#fef3c7"), fg: toArgb("#92400e") };
    default:
      return { bg: toArgb("#ede9fe"), fg: toArgb("#5b21b6") };
  }
}

export function paymentExcelStyle(paymentStatus: PaymentStatus, paymentMethod: PaymentMethod | null): ExcelColorPair {
  if (paymentStatus !== "paid") {
    return { bg: toArgb("#fee2e2"), fg: toArgb("#991b1b") };
  }
  if (paymentMethod === "cash") {
    return { bg: toArgb("#dcfce7"), fg: toArgb("#166534") };
  }
  if (paymentMethod === "transfer") {
    return { bg: toArgb("#dbeafe"), fg: toArgb("#1e40af") };
  }
  return { bg: toArgb("#dcfce7"), fg: toArgb("#166534") };
}

export function statusExcelStyle(status: OrderStatus): ExcelColorPair {
  switch (status) {
    case "pending":
      return { bg: toArgb("#fef3c7"), fg: toArgb("#92400e") };
    case "preparing":
      return { bg: toArgb("#e0f2fe"), fg: toArgb("#075985") };
    case "ready":
      return { bg: toArgb("#dcfce7"), fg: toArgb("#166534") };
    case "delivered":
      return { bg: toArgb("#f3f4f6"), fg: toArgb("#374151") };
    default:
      return { bg: toArgb("#ffffff"), fg: toArgb("#111827") };
  }
}

export function missingQtyExcelStyle(missing: number): ExcelColorPair {
  if (missing > 0) return { bg: toArgb("#fee2e2"), fg: toArgb("#991b1b") };
  if (missing === 0) return { bg: toArgb("#dcfce7"), fg: toArgb("#166534") };
  return { bg: toArgb("#fef3c7"), fg: toArgb("#92400e") };
}

export function buildOrdersSheetLayout(payload: SheetsExportPayload): OrdersSheetLayout {
  const generatedAt = Number(payload.generatedAt) || Date.now();
  const updatedLabel = `Cập nhật lúc ${formatVietnamDateTime(generatedAt)}`;
  const campaignName = displayExcelString(String(payload.campaignName || "ATVNCG2026"));
  const sortedOrders = [...payload.orders].sort((a, b) => Number(a.code) - Number(b.code));

  const extraNames: string[] = [];
  const extraSet = new Set<string>();
  for (const o of sortedOrders) {
    for (const ex of o.extraItems ?? []) {
      const name = String(ex.name || "").trim();
      if (name && !extraSet.has(name)) {
        extraSet.add(name);
        extraNames.push(name);
      }
    }
  }

  const productCols = [
    ...payload.products.map((p) => ({
      kind: "product" as const,
      key: String(p.id),
      label: displayExcelString(String(p.shortLabel || p.name || "")),
    })),
    ...extraNames.map((name) => ({
      kind: "extra" as const,
      key: name,
      label: displayExcelString(name),
    })),
  ];

  const prodCount = productCols.length;
  const fixedBefore = 2; // STT đơn, Tên threads
  const fixedAfter = 4; // Tổng tiền, Nơi nhận, Tiền mặt/ CK, Trạng thái
  const totalCols = fixedBefore + prodCount + fixedAfter;
  const totalAmountCol = fixedBefore + prodCount + 1;
  const fulfillmentCol = totalAmountCol + 1;
  const paymentCol = totalAmountCol + 2;
  const statusCol = totalAmountCol + 3;

  const row1: ExcelCellValue[] = new Array<ExcelCellValue>(totalCols).fill("");
  row1[0] = updatedLabel;
  if (prodCount > 0) {
    row1[fixedBefore] = "Số lượng sp đặt mua";
  }
  row1[totalAmountCol - 1] = campaignName;

  const row2: ExcelCellValue[] = [
    "STT đơn",
    "Tên threads",
    ...productCols.map((c) => c.label),
    "Tổng tiền",
    "Nơi nhận",
    "Tiền mặt/ CK",
    "Trạng thái",
  ];

  const rows: ExcelCellValue[][] = [row1, row2];
  const orderStartRow = 3;
  const colSums = new Array<number>(prodCount).fill(0);
  let grandTotalSum = 0;
  const orderChipStyles: OrdersSheetLayout["orderChipStyles"] = [];

  for (const o of sortedOrders) {
    const row: ExcelCellValue[] = new Array<ExcelCellValue>(totalCols).fill("");
    row[0] = Number(o.code);
    row[1] = displayExcelString(String(o.socialName || ""));

    const qMap = o.quantities ?? {};
    const extraMap = new Map<string, number>();
    for (const ex of o.extraItems ?? []) {
      const k = String(ex.name || "").trim();
      if (k) extraMap.set(k, (extraMap.get(k) ?? 0) + Number(ex.quantity || 0));
    }

    for (let i = 0; i < prodCount; i++) {
      const colSpec = productCols[i];
      const qty = colSpec.kind === "product" ? Number(qMap[colSpec.key] || 0) : Number(extraMap.get(colSpec.key) || 0);
      row[fixedBefore + i] = qty;
      colSums[i] += qty;
    }

    const orderTotal = Number(o.total || 0);
    grandTotalSum += orderTotal;

    row[totalAmountCol - 1] = orderTotal;
    row[fulfillmentCol - 1] = displayExcelString(String(o.fulfillmentLabel || ""));
    row[paymentCol - 1] = displayExcelString(String(o.paymentLabel || ""));
    row[statusCol - 1] = displayExcelString(String(o.statusLabel || ""));
    rows.push(row);

    orderChipStyles.push({
      fulfillment: fulfillmentExcelStyle(o.fulfillment),
      payment: paymentExcelStyle(o.paymentStatus, o.paymentMethod),
      status: statusExcelStyle(o.status),
    });
  }

  const hasOrders = sortedOrders.length > 0;
  const orderEndRow = orderStartRow + sortedOrders.length - 1;
  let totalsRowIndex: number | null = null;

  if (hasOrders) {
    const totalsRow: ExcelCellValue[] = new Array<ExcelCellValue>(totalCols).fill("");
    totalsRow[0] = `${sortedOrders.length} đơn`;
    totalsRow[1] = "Tổng cộng";
    for (let i = 0; i < prodCount; i++) {
      const letter = colToLetter(fixedBefore + 1 + i);
      totalsRow[fixedBefore + i] = {
        formula: `SUM(${letter}${orderStartRow}:${letter}${orderEndRow})`,
        result: colSums[i],
      };
    }
    const totalLetter = colToLetter(totalAmountCol);
    totalsRow[totalAmountCol - 1] = {
      formula: `SUM(${totalLetter}${orderStartRow}:${totalLetter}${orderEndRow})`,
      result: grandTotalSum,
    };
    rows.push(totalsRow);
    totalsRowIndex = rows.length;
  } else {
    const emptyRow: ExcelCellValue[] = new Array<ExcelCellValue>(totalCols).fill("");
    emptyRow[1] = "Chưa có đơn hàng nào";
    rows.push(emptyRow);
  }

  const merges: ExcelMergeRange[] = [{ startRow: 1, startCol: 1, endRow: 1, endCol: 2 }];
  if (prodCount > 0) {
    merges.push({ startRow: 1, startCol: fixedBefore + 1, endRow: 1, endCol: fixedBefore + prodCount });
  }
  merges.push({ startRow: 1, startCol: totalAmountCol, endRow: 1, endCol: totalCols });

  const columnWidthsPx = [
    82,
    185,
    ...new Array<number>(prodCount).fill(118),
    125,
    112,
    132,
    126,
  ];

  return {
    sheetName: SHEET_ORDERS_NAME,
    rows,
    merges,
    totalCols,
    prodCount,
    fixedBefore,
    fixedAfter,
    totalAmountCol,
    fulfillmentCol,
    paymentCol,
    statusCol,
    orderStartRow,
    orderCount: sortedOrders.length,
    totalsRowIndex,
    columnWidthsPx,
    frozenRows: 2,
    frozenCols: 2,
    orderChipStyles,
  };
}

export function buildStockSheetLayout(payload: SheetsExportPayload): StockSheetLayout {
  const generatedAt = Number(payload.generatedAt) || Date.now();
  const updatedLabel = `Cập nhật lúc ${formatVietnamDateTime(generatedAt)}`;
  const campaignName = displayExcelString(String(payload.campaignName || "ATVNCG2026"));
  const stockProducts = payload.products;

  if (stockProducts.length === 0) {
    return {
      sheetName: SHEET_STOCK_NAME,
      isEmptyProducts: true,
      rows: [
        [`Kho hàng – ${campaignName}`, updatedLabel],
        ["Chỉ tiêu", "Chưa có sản phẩm nào trong đợt bán"],
      ],
      merges: [],
      totalCols: 2,
      prodCount: 0,
      needRowIdx: 3,
      boughtRowIdx: 4,
      missingRowIdx: 5,
      batchStartIdx: 6,
      batchRowsMeta: [],
      missingProductStyles: [],
      columnWidthsPx: [190, 320],
      frozenRows: 2,
      frozenCols: 1,
    };
  }

  const prodCount = stockProducts.length;
  const totalCols = 1 + prodCount + 1;
  const sortedBatches = [...payload.restocks].sort((a, b) => Number(a.batchNumber) - Number(b.batchNumber));

  const legacyByProd: Record<string, number> = {};
  let hasLegacy = false;
  for (const p of stockProducts) {
    const pid = String(p.id);
    let batchSum = 0;
    for (const b of sortedBatches) {
      batchSum += Number(b.quantities?.[pid] || 0);
    }
    const diff = Number(p.bought || 0) - batchSum;
    if (diff !== 0) {
      legacyByProd[pid] = diff;
      hasLegacy = true;
    }
  }

  const batchEntries = sortedBatches.map((b) => ({
    label: displayExcelString(b.label || `Lần mua ${b.batchNumber}`),
    note: b.note ? displayExcelString(b.note) : "",
    createdAt: b.createdAt || null,
    quantities: b.quantities ?? {},
  }));
  if (hasLegacy) {
    batchEntries.push({
      label: "Nhập trước đó",
      note: "Dữ liệu tồn kho cũ (stock_moves)",
      createdAt: null,
      quantities: legacyByProd,
    });
  }

  const row1: ExcelCellValue[] = new Array<ExcelCellValue>(totalCols).fill("");
  row1[0] = `Kho hàng – ${campaignName}`;
  row1[1] = updatedLabel;

  const row2: ExcelCellValue[] = [
    "Chỉ tiêu",
    ...stockProducts.map((p) => displayExcelString(String(p.shortLabel || p.name || ""))),
    "Tổng",
  ];

  const needRowIdx = 3;
  const boughtRowIdx = 4;
  const missingRowIdx = 5;
  const batchStartIdx = 6;
  const batchEndIdx = batchStartIdx + batchEntries.length - 1;
  const lastProdLetter = colToLetter(1 + prodCount);

  const needRow: ExcelCellValue[] = ["Số lượng cần mua"];
  const boughtRow: ExcelCellValue[] = ["Số lượng đã mua"];
  const missingRow: ExcelCellValue[] = ["Còn thiếu"];
  const missingProductStyles: ExcelColorPair[] = [];

  let totalNeedSum = 0;
  let totalBoughtSum = 0;
  let totalPositiveMissingSum = 0;

  for (const [i, p] of stockProducts.entries()) {
    const colLetter = colToLetter(2 + i);
    const needQty = Number(p.need || 0);
    const boughtQty =
      batchEntries.length > 0
        ? batchEntries.reduce((sum, b) => sum + Number(b.quantities[String(p.id)] || 0), 0)
        : Number(p.bought || 0);
    const missingQty = needQty - boughtQty;

    totalNeedSum += needQty;
    totalBoughtSum += boughtQty;
    if (missingQty > 0) totalPositiveMissingSum += missingQty;

    needRow.push(needQty);
    if (batchEntries.length > 0) {
      boughtRow.push({
        formula: `SUM(${colLetter}${batchStartIdx}:${colLetter}${batchEndIdx})`,
        result: boughtQty,
      });
    } else {
      boughtRow.push(boughtQty);
    }
    missingRow.push({
      formula: `${colLetter}${needRowIdx}-${colLetter}${boughtRowIdx}`,
      result: missingQty,
    });
    missingProductStyles.push(missingQtyExcelStyle(missingQty));
  }

  needRow.push({
    formula: `SUM(B${needRowIdx}:${lastProdLetter}${needRowIdx})`,
    result: totalNeedSum,
  });
  boughtRow.push({
    formula: `SUM(B${boughtRowIdx}:${lastProdLetter}${boughtRowIdx})`,
    result: totalBoughtSum,
  });
  missingRow.push({
    formula: `SUMIF(B${missingRowIdx}:${lastProdLetter}${missingRowIdx},">0")`,
    result: totalPositiveMissingSum,
  });

  const rows: ExcelCellValue[][] = [row1, row2, needRow, boughtRow, missingRow];
  const batchRowsMeta: StockBatchRowMeta[] = [];

  for (const b of batchEntries) {
    const rowIdx = rows.length + 1;
    const r: ExcelCellValue[] = [b.label];
    let rowTotal = 0;
    for (const p of stockProducts) {
      const qty = Number(b.quantities[String(p.id)] || 0);
      r.push(qty);
      rowTotal += qty;
    }
    r.push({
      formula: `SUM(B${rowIdx}:${lastProdLetter}${rowIdx})`,
      result: rowTotal,
    });
    rows.push(r);

    const noteParts: string[] = [];
    if (b.createdAt) {
      noteParts.push(formatVietnamDateTime(Number(b.createdAt)));
    }
    if (b.note) {
      noteParts.push(b.note);
    }
    batchRowsMeta.push({
      rowIndex: rowIdx,
      label: b.label,
      noteText: noteParts.length > 0 ? noteParts.join(" — ") : null,
    });
  }

  const merges: ExcelMergeRange[] = totalCols > 2 ? [{ startRow: 1, startCol: 2, endRow: 1, endCol: totalCols }] : [];
  const columnWidthsPx = [180, ...new Array<number>(prodCount).fill(118), 96];

  return {
    sheetName: SHEET_STOCK_NAME,
    isEmptyProducts: false,
    rows,
    merges,
    totalCols,
    prodCount,
    needRowIdx,
    boughtRowIdx,
    missingRowIdx,
    batchStartIdx,
    batchRowsMeta,
    missingProductStyles,
    columnWidthsPx,
    frozenRows: 2,
    frozenCols: 1,
  };
}
