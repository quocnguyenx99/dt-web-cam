const SHEET_ORDERS = "Đơn Order";
const SHEET_STOCK = "Kho";
const TZ = "Asia/Ho_Chi_Minh";

const BRAND_PINK = "#a8305b";
const LIGHT_PINK = "#fce7ef";
const SOFT_PINK = "#fdf2f6";
const BAND_PINK = "#fff8fb";
const DARK_PLUM = "#7a1c3f";
const BORDER_PINK = "#e9b8ca";

function doGet() {
  return jsonResponse({ ok: true, service: "atvncg-sheets-export" });
}

function doPost(e) {
  let payload;
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "";
    payload = JSON.parse(raw);
  } catch (err) {
    return jsonResponse({ ok: false, error: "Invalid JSON payload" });
  }

  const expectedToken = PropertiesService.getScriptProperties().getProperty("EXPORT_TOKEN");
  if (!expectedToken || !payload || !constantTimeEqual(String(payload.token || ""), expectedToken)) {
    return jsonResponse({ ok: false, error: "Unauthorized" });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (err) {
    return jsonResponse({ ok: false, error: "Spreadsheet is busy, please retry" });
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const generatedAt = Number(payload.generatedAt) || Date.now();
    const updatedLabel = "Cập nhật lúc " + Utilities.formatDate(new Date(generatedAt), TZ, "HH:mm dd/MM/yyyy");
    const campaignName = String(payload.campaignName || "ATVNCG2026");
    const products = Array.isArray(payload.products) ? payload.products : [];
    const orders = Array.isArray(payload.orders) ? payload.orders : [];
    const restocks = Array.isArray(payload.restocks) ? payload.restocks : [];

    const ordersSheet = getOrCreateSheet(ss, SHEET_ORDERS);
    const stockSheet = getOrCreateSheet(ss, SHEET_STOCK);

    renderOrdersSheet(ordersSheet, campaignName, updatedLabel, products, orders);
    renderStockSheet(stockSheet, campaignName, updatedLabel, products, restocks);

    ss.setActiveSheet(ordersSheet);
    ss.moveActiveSheet(1);
    ss.setActiveSheet(stockSheet);
    ss.moveActiveSheet(2);
    ss.setActiveSheet(ordersSheet);

    cleanupDefaultSheets(ss);
    SpreadsheetApp.flush();

    return jsonResponse({
      ok: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      ordersWritten: orders.length,
      batchesWritten: restocks.length,
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? String(err.message) : String(err),
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * One-time helper to configure EXPORT_TOKEN in Script Properties.
 * Run via `clasp run setExportToken --params '["<token>"]'` or Apps Script editor.
 */
function setExportToken(token) {
  if (!token || typeof token !== "string" || token.trim().length < 16) {
    throw new Error("Token must be a non-empty string with at least 16 characters");
  }
  PropertiesService.getScriptProperties().setProperty("EXPORT_TOKEN", token.trim());
  return { ok: true };
}

/**
 * Readback helper for automated verification of rendered sheets.
 */
function readExportSummary() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ordersSheet = ss.getSheetByName(SHEET_ORDERS);
  const stockSheet = ss.getSheetByName(SHEET_STOCK);
  return {
    spreadsheetUrl: ss.getUrl(),
    sheets: ss.getSheets().map((s) => s.getName()),
    orders: ordersSheet
      ? {
          rows: ordersSheet.getLastRow(),
          cols: ordersSheet.getLastColumn(),
          values: ordersSheet.getRange(1, 1, Math.min(ordersSheet.getLastRow(), 20), Math.max(ordersSheet.getLastColumn(), 1)).getDisplayValues(),
        }
      : null,
    stock: stockSheet
      ? {
          rows: stockSheet.getLastRow(),
          cols: stockSheet.getLastColumn(),
          values: stockSheet.getRange(1, 1, Math.min(stockSheet.getLastRow(), 20), Math.max(stockSheet.getLastColumn(), 1)).getDisplayValues(),
        }
      : null,
  };
}

function renderOrdersSheet(sheet, campaignName, updatedLabel, products, orders) {
  resetSheet(sheet);

  const sortedOrders = orders.slice().sort((a, b) => Number(a.code) - Number(b.code));
  const orderedProducts = products.filter((p) => {
    if (Number(p.need) > 0) return true;
    const key = String(p.id);
    return sortedOrders.some((o) => o.quantities && Number(o.quantities[key]) > 0);
  });

  const extraNames = [];
  const extraSet = {};
  for (const o of sortedOrders) {
    const extras = Array.isArray(o.extraItems) ? o.extraItems : [];
    for (const ex of extras) {
      const name = String(ex.name || "").trim();
      if (name && !extraSet[name]) {
        extraSet[name] = true;
        extraNames.push(name);
      }
    }
  }

  const productCols = orderedProducts
    .map((p) => ({ kind: "product", key: String(p.id), label: String(p.shortLabel || p.name || "") }))
    .concat(extraNames.map((name) => ({ kind: "extra", key: name, label: name })));

  const prodCount = productCols.length;
  const fixedBefore = 2; // STT đơn, Tên threads
  const fixedAfter = 4;  // Tổng tiền, Nơi nhận, Tiền mặt/ CK, Trạng thái
  const totalCols = fixedBefore + prodCount + fixedAfter;
  const totalAmountCol = fixedBefore + prodCount + 1;
  const fulfillmentCol = totalAmountCol + 1;
  const paymentCol = totalAmountCol + 2;
  const statusCol = totalAmountCol + 3;

  // Row 1: Group headers + updated timestamp
  const row1 = new Array(totalCols).fill("");
  row1[0] = updatedLabel;
  if (prodCount > 0) {
    row1[fixedBefore] = "Số lượng sp đặt mua";
  }
  row1[totalAmountCol - 1] = campaignName;

  // Row 2: Column headers
  const row2 = ["STT đơn", "Tên threads"]
    .concat(productCols.map((c) => c.label))
    .concat(["Tổng tiền", "Nơi nhận", "Tiền mặt/ CK", "Trạng thái"]);

  const allRows = [row1, row2];
  const orderStartRow = 3;

  for (const o of sortedOrders) {
    const row = new Array(totalCols).fill("");
    row[0] = Number(o.code);
    row[1] = String(o.socialName || "");

    const qMap = o.quantities || {};
    const extraMap = {};
    if (Array.isArray(o.extraItems)) {
      for (const ex of o.extraItems) {
        const k = String(ex.name || "").trim();
        if (k) extraMap[k] = (extraMap[k] || 0) + Number(ex.quantity || 0);
      }
    }

    for (let i = 0; i < prodCount; i++) {
      const colSpec = productCols[i];
      const qty = colSpec.kind === "product" ? Number(qMap[colSpec.key] || 0) : Number(extraMap[colSpec.key] || 0);
      row[fixedBefore + i] = qty > 0 ? qty : "";
    }

    row[totalAmountCol - 1] = Number(o.total || 0);
    row[fulfillmentCol - 1] = String(o.fulfillmentLabel || "");
    row[paymentCol - 1] = String(o.paymentLabel || "");
    row[statusCol - 1] = String(o.statusLabel || "");
    allRows.push(row);
  }

  const hasOrders = sortedOrders.length > 0;
  const orderEndRow = orderStartRow + sortedOrders.length - 1;
  let totalsRowIndex = 0;

  if (hasOrders) {
    const totalsRow = new Array(totalCols).fill("");
    totalsRow[0] = sortedOrders.length + " đơn";
    totalsRow[1] = "Tổng cộng";
    for (let i = 0; i < prodCount; i++) {
      const letter = colToLetter(fixedBefore + 1 + i);
      totalsRow[fixedBefore + i] = `=SUM(${letter}${orderStartRow}:${letter}${orderEndRow})`;
    }
    const totalLetter = colToLetter(totalAmountCol);
    totalsRow[totalAmountCol - 1] = `=SUM(${totalLetter}${orderStartRow}:${totalLetter}${orderEndRow})`;
    allRows.push(totalsRow);
    totalsRowIndex = allRows.length;
  } else {
    const emptyRow = new Array(totalCols).fill("");
    emptyRow[1] = "Chưa có đơn hàng nào";
    allRows.push(emptyRow);
  }

  sheet.getRange(1, 1, allRows.length, totalCols).setValues(allRows);

  // Merge Row 1 blocks cleanly
  sheet.getRange(1, 1, 1, 2).merge();
  if (prodCount > 0) {
    sheet.getRange(1, fixedBefore + 1, 1, prodCount).merge();
  }
  sheet.getRange(1, totalAmountCol, 1, fixedAfter).merge();

  // Base font & alignment
  const fullRange = sheet.getRange(1, 1, allRows.length, totalCols);
  fullRange.setFontFamily("Be Vietnam Pro").setFontSize(10).setVerticalAlignment("middle");

  // Style Row 1
  const r1Range = sheet.getRange(1, 1, 1, totalCols);
  r1Range
    .setBackground(LIGHT_PINK)
    .setFontColor(DARK_PLUM)
    .setFontWeight("bold")
    .setFontSize(10);
  sheet.getRange(1, 1).setHorizontalAlignment("left").setFontStyle("italic").setFontWeight("normal");
  if (prodCount > 0) {
    sheet.getRange(1, fixedBefore + 1).setHorizontalAlignment("center").setFontWeight("bold");
  }
  sheet.getRange(1, totalAmountCol).setHorizontalAlignment("right").setFontWeight("bold");
  sheet.setRowHeight(1, 26);

  // Style Row 2 (Brand pink header)
  const r2Range = sheet.getRange(2, 1, 1, totalCols);
  r2Range
    .setBackground(BRAND_PINK)
    .setFontColor("#ffffff")
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeight(2, 42);

  // Data rows styling
  if (hasOrders) {
    const dataRange = sheet.getRange(orderStartRow, 1, sortedOrders.length, totalCols);
    dataRange.setBorder(true, true, true, true, true, true, "#f1d7e0", SpreadsheetApp.BorderStyle.SOLID);

    const bgs = [];
    for (let r = 0; r < sortedOrders.length; r++) {
      const bg = r % 2 === 0 ? "#ffffff" : BAND_PINK;
      bgs.push(new Array(totalCols).fill(bg));
    }
    dataRange.setBackgrounds(bgs);

    sheet.getRange(orderStartRow, 1, sortedOrders.length, 1).setHorizontalAlignment("center").setFontWeight("bold").setNumberFormat('"#"0');
    sheet.getRange(orderStartRow, 2, sortedOrders.length, 1).setHorizontalAlignment("left").setFontWeight("bold").setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);

    if (prodCount > 0) {
      sheet
        .getRange(orderStartRow, fixedBefore + 1, sortedOrders.length, prodCount)
        .setHorizontalAlignment("center")
        .setNumberFormat("#,##0");
    }

    sheet
      .getRange(orderStartRow, totalAmountCol, sortedOrders.length, 1)
      .setHorizontalAlignment("right")
      .setFontWeight("bold")
      .setNumberFormat('#,##0"đ"');

    // Colored chips for Nơi nhận, Tiền mặt/ CK, Trạng thái
    const chipBgs = [];
    const chipColors = [];
    for (const o of sortedOrders) {
      const fStyle = fulfillmentStyle(o.fulfillment);
      const pStyle = paymentStyle(o.paymentStatus, o.paymentMethod);
      const sStyle = statusStyle(o.status);
      chipBgs.push([fStyle.bg, pStyle.bg, sStyle.bg]);
      chipColors.push([fStyle.fg, pStyle.fg, sStyle.fg]);
    }
    sheet
      .getRange(orderStartRow, fulfillmentCol, sortedOrders.length, 3)
      .setHorizontalAlignment("center")
      .setFontWeight("bold")
      .setBackgrounds(chipBgs)
      .setFontColors(chipColors);

    sheet.setRowHeights(orderStartRow, sortedOrders.length, 28);

    // Totals row styling
    const totRange = sheet.getRange(totalsRowIndex, 1, 1, totalCols);
    totRange
      .setBackground(SOFT_PINK)
      .setFontColor(DARK_PLUM)
      .setFontWeight("bold")
      .setBorder(true, true, true, true, true, true, BORDER_PINK, SpreadsheetApp.BorderStyle.SOLID);
    sheet.getRange(totalsRowIndex, 1).setHorizontalAlignment("center");
    sheet.getRange(totalsRowIndex, 2).setHorizontalAlignment("left");
    if (prodCount > 0) {
      sheet.getRange(totalsRowIndex, fixedBefore + 1, 1, prodCount).setHorizontalAlignment("center").setNumberFormat("#,##0");
    }
    sheet.getRange(totalsRowIndex, totalAmountCol).setHorizontalAlignment("right").setNumberFormat('#,##0"đ"');
    sheet.setRowHeight(totalsRowIndex, 32);
  }

  sheet.setFrozenRows(2);
  sheet.setFrozenColumns(2);

  // Column widths
  sheet.setColumnWidth(1, 82);
  sheet.setColumnWidth(2, 185);
  for (let i = 0; i < prodCount; i++) {
    sheet.setColumnWidth(fixedBefore + 1 + i, 118);
  }
  sheet.setColumnWidth(totalAmountCol, 125);
  sheet.setColumnWidth(fulfillmentCol, 112);
  sheet.setColumnWidth(paymentCol, 132);
  sheet.setColumnWidth(statusCol, 126);
}

function renderStockSheet(sheet, campaignName, updatedLabel, products, restocks) {
  resetSheet(sheet);

  const stockProducts = products.filter((p) => Number(p.need) > 0 || Number(p.bought) > 0);
  if (stockProducts.length === 0) {
    sheet.getRange(1, 1, 2, 2).setValues([
      ["Kho hàng – " + campaignName, updatedLabel],
      ["Chỉ tiêu", "Chưa có sản phẩm phát sinh đơn hoặc nhập kho"],
    ]);
    sheet.getRange(1, 1, 1, 2).setBackground(LIGHT_PINK).setFontColor(DARK_PLUM).setFontWeight("bold");
    sheet.getRange(2, 1, 1, 2).setBackground(BRAND_PINK).setFontColor("#ffffff").setFontWeight("bold");
    sheet.setColumnWidth(1, 190);
    sheet.setColumnWidth(2, 320);
    sheet.setFrozenRows(2);
    sheet.setFrozenColumns(1);
    return;
  }

  const prodCount = stockProducts.length;
  const totalCols = 1 + prodCount + 1; // Chỉ tiêu | <products...> | Tổng
  const totalCol = totalCols;

  const sortedBatches = restocks.slice().sort((a, b) => Number(a.batchNumber) - Number(b.batchNumber));

  // Check if any product has legacy bought qty not covered by restock batches
  const legacyByProd = {};
  let hasLegacy = false;
  for (const p of stockProducts) {
    const pid = String(p.id);
    let batchSum = 0;
    for (const b of sortedBatches) {
      batchSum += Number((b.quantities && b.quantities[pid]) || 0);
    }
    const diff = Number(p.bought || 0) - batchSum;
    if (diff !== 0) {
      legacyByProd[pid] = diff;
      hasLegacy = true;
    }
  }

  const batchRowsMeta = sortedBatches.map((b) => ({
    label: b.label || "Lần mua " + b.batchNumber,
    note: b.note || "",
    createdAt: b.createdAt || null,
    quantities: b.quantities || {},
  }));
  if (hasLegacy) {
    batchRowsMeta.push({
      label: "Nhập trước đó",
      note: "Dữ liệu tồn kho cũ (stock_moves)",
      createdAt: null,
      quantities: legacyByProd,
    });
  }

  const row1 = new Array(totalCols).fill("");
  row1[0] = "Kho hàng – " + campaignName;
  row1[1] = updatedLabel;

  const row2 = ["Chỉ tiêu"].concat(stockProducts.map((p) => String(p.shortLabel || p.name || ""))).concat(["Tổng"]);

  const needRowIdx = 3;
  const boughtRowIdx = 4;
  const missingRowIdx = 5;
  const batchStartIdx = 6;
  const batchEndIdx = batchStartIdx + batchRowsMeta.length - 1;

  const needRow = ["Số lượng cần mua"];
  const boughtRow = ["Số lượng đã mua"];
  const missingRow = ["Còn thiếu"];

  const lastProdLetter = colToLetter(1 + prodCount);

  for (let i = 0; i < prodCount; i++) {
    const p = stockProducts[i];
    const colLetter = colToLetter(2 + i);
    needRow.push(Number(p.need || 0));
    if (batchRowsMeta.length > 0) {
      boughtRow.push(`=SUM(${colLetter}${batchStartIdx}:${colLetter}${batchEndIdx})`);
    } else {
      boughtRow.push(Number(p.bought || 0));
    }
    missingRow.push(`=${colLetter}${needRowIdx}-${colLetter}${boughtRowIdx}`);
  }

  needRow.push(`=SUM(B${needRowIdx}:${lastProdLetter}${needRowIdx})`);
  boughtRow.push(`=SUM(B${boughtRowIdx}:${lastProdLetter}${boughtRowIdx})`);
  missingRow.push(`=SUMIF(B${missingRowIdx}:${lastProdLetter}${missingRowIdx},">0")`);

  const rows = [row1, row2, needRow, boughtRow, missingRow];

  for (const b of batchRowsMeta) {
    const r = [b.label];
    for (const p of stockProducts) {
      const qty = Number((b.quantities && b.quantities[String(p.id)]) || 0);
      r.push(qty !== 0 ? qty : "");
    }
    const rowIdx = rows.length + 1;
    r.push(`=SUM(B${rowIdx}:${lastProdLetter}${rowIdx})`);
    rows.push(r);
  }

  sheet.getRange(1, 1, rows.length, totalCols).setValues(rows);

  if (totalCols > 2) {
    sheet.getRange(1, 2, 1, totalCols - 1).merge();
  }

  // Base styling
  sheet.getRange(1, 1, rows.length, totalCols).setFontFamily("Be Vietnam Pro").setFontSize(10).setVerticalAlignment("middle");

  // Row 1 banner
  sheet.getRange(1, 1, 1, totalCols).setBackground(LIGHT_PINK).setFontColor(DARK_PLUM).setFontWeight("bold");
  sheet.getRange(1, 1).setHorizontalAlignment("left");
  sheet.getRange(1, 2).setHorizontalAlignment("right").setFontStyle("italic").setFontWeight("normal");
  sheet.setRowHeight(1, 26);

  // Row 2 header
  sheet
    .getRange(2, 1, 1, totalCols)
    .setBackground(BRAND_PINK)
    .setFontColor("#ffffff")
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.getRange(2, 1).setHorizontalAlignment("left");
  sheet.setRowHeight(2, 42);

  // Summary rows (3..5)
  const summaryRange = sheet.getRange(needRowIdx, 1, 3, totalCols);
  summaryRange
    .setBorder(true, true, true, true, true, true, BORDER_PINK, SpreadsheetApp.BorderStyle.SOLID)
    .setNumberFormat("#,##0")
    .setHorizontalAlignment("center");
  sheet.getRange(needRowIdx, 1, 3, 1).setHorizontalAlignment("left").setFontWeight("bold").setBackground(SOFT_PINK).setFontColor(DARK_PLUM);
  sheet.getRange(needRowIdx, 2, 2, totalCols - 1).setBackground("#ffffff").setFontWeight("bold");
  sheet.getRange(needRowIdx, totalCol, 3, 1).setBackground(SOFT_PINK).setFontWeight("bold");
  sheet.getRange(missingRowIdx, 2, 1, totalCols - 1).setFontWeight("bold");
  sheet.setRowHeights(needRowIdx, 3, 28);

  // Conditional formatting on Còn thiếu row (product columns B5:lastProdCol5)
  const missingProdRange = sheet.getRange(missingRowIdx, 2, 1, prodCount);
  const rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenNumberGreaterThan(0)
      .setBackground("#fee2e2")
      .setFontColor("#991b1b")
      .setBold(true)
      .setRanges([missingProdRange])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenNumberEqualTo(0)
      .setBackground("#dcfce7")
      .setFontColor("#166534")
      .setBold(true)
      .setRanges([missingProdRange])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenNumberLessThan(0)
      .setBackground("#fef3c7")
      .setFontColor("#92400e")
      .setBold(true)
      .setRanges([missingProdRange])
      .build(),
  ];
  sheet.setConditionalFormatRules(rules);

  // Batch rows styling + hover notes
  if (batchRowsMeta.length > 0) {
    const batchRange = sheet.getRange(batchStartIdx, 1, batchRowsMeta.length, totalCols);
    batchRange
      .setBorder(true, true, true, true, true, true, "#f1d7e0", SpreadsheetApp.BorderStyle.SOLID)
      .setNumberFormat("#,##0")
      .setHorizontalAlignment("center");

    const bgs = [];
    for (let i = 0; i < batchRowsMeta.length; i++) {
      const bg = i % 2 === 0 ? "#ffffff" : BAND_PINK;
      bgs.push(new Array(totalCols).fill(bg));
    }
    batchRange.setBackgrounds(bgs);
    sheet.getRange(batchStartIdx, 1, batchRowsMeta.length, 1).setHorizontalAlignment("left").setFontWeight("bold");
    sheet.getRange(batchStartIdx, totalCol, batchRowsMeta.length, 1).setFontWeight("bold").setBackground(SOFT_PINK);
    sheet.setRowHeights(batchStartIdx, batchRowsMeta.length, 26);

    for (let i = 0; i < batchRowsMeta.length; i++) {
      const meta = batchRowsMeta[i];
      const parts = [];
      if (meta.createdAt) {
        parts.push(Utilities.formatDate(new Date(Number(meta.createdAt)), TZ, "HH:mm dd/MM/yyyy"));
      }
      if (meta.note) parts.push(meta.note);
      if (parts.length > 0) {
        sheet.getRange(batchStartIdx + i, 1).setNote(parts.join(" — "));
      }
    }
  }

  sheet.setFrozenRows(2);
  sheet.setFrozenColumns(1);

  sheet.setColumnWidth(1, 180);
  for (let i = 0; i < prodCount; i++) {
    sheet.setColumnWidth(2 + i, 118);
  }
  sheet.setColumnWidth(totalCol, 96);
}

function getOrCreateSheet(ss, name) {
  const existing = ss.getSheetByName(name);
  return existing || ss.insertSheet(name);
}

function resetSheet(sheet) {
  sheet.setFrozenRows(0);
  sheet.setFrozenColumns(0);
  sheet.clearConditionalFormatRules();
  const bandings = sheet.getBandings();
  for (let i = 0; i < bandings.length; i++) {
    bandings[i].remove();
  }
  const maxR = Math.max(sheet.getMaxRows(), 1);
  const maxC = Math.max(sheet.getMaxColumns(), 1);
  sheet.getRange(1, 1, maxR, maxC).breakApart().clearNote();
  sheet.clear();
}

function cleanupDefaultSheets(ss) {
  const sheets = ss.getSheets();
  for (const s of sheets) {
    const name = s.getName();
    if (name !== SHEET_ORDERS && name !== SHEET_STOCK && ss.getSheets().length > 2) {
      if (name === "Sheet1" || name === "Trang tính1" || s.getLastRow() === 0) {
        ss.deleteSheet(s);
      }
    }
  }
}

function colToLetter(col) {
  let n = col;
  let s = "";
  while (n > 0) {
    const mod = (n - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    n = Math.floor((n - mod) / 26);
  }
  return s;
}

function fulfillmentStyle(f) {
  switch (f) {
    case "concert_day3":
      return { bg: "#f3e8ff", fg: "#6b21a8" };
    case "concert_day4":
      return { bg: "#fce7f3", fg: "#9d174d" };
    case "sg_pickup":
    case "sg_ship":
      return { bg: "#fef3c7", fg: "#92400e" };
    default:
      return { bg: "#ede9fe", fg: "#5b21b6" };
  }
}

function paymentStyle(paymentStatus, paymentMethod) {
  if (paymentStatus !== "paid") {
    return { bg: "#fee2e2", fg: "#991b1b" };
  }
  if (paymentMethod === "cash") {
    return { bg: "#dcfce7", fg: "#166534" };
  }
  if (paymentMethod === "transfer") {
    return { bg: "#dbeafe", fg: "#1e40af" };
  }
  return { bg: "#dcfce7", fg: "#166534" };
}

function statusStyle(status) {
  switch (status) {
    case "pending":
      return { bg: "#fef3c7", fg: "#92400e" };
    case "preparing":
      return { bg: "#e0f2fe", fg: "#075985" };
    case "ready":
      return { bg: "#dcfce7", fg: "#166534" };
    case "delivered":
      return { bg: "#f3f4f6", fg: "#374151" };
    default:
      return { bg: "#ffffff", fg: "#111827" };
  }
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
