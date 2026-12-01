import type { Borders, Cell, Fill, Font, Worksheet } from "exceljs";
import {
  buildExcelFilename,
  buildOrdersSheetLayout,
  buildStockSheetLayout,
  EXCEL_COLORS,
  type ExcelCellValue,
} from "@shared/excel-layout";
import type { SheetsExportPayload } from "@shared/types";

const FONT_NAME = "Be Vietnam Pro";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function pxToExcelWidth(px: number): number {
  return Math.max(8, Math.round((px / 7) * 10) / 10);
}

function pxToPt(px: number): number {
  return Math.round(px * 0.75);
}

function solidFill(argb: string): Fill {
  return {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb },
  };
}

function thinBorders(argb: string): Partial<Borders> {
  const side = { style: "thin" as const, color: { argb } };
  return { top: side, left: side, bottom: side, right: side };
}

function toExcelJsValue(val: ExcelCellValue): string | number | { formula: string; result: number } {
  if (typeof val === "object" && val !== null && "formula" in val) {
    return { formula: val.formula, result: val.result };
  }
  return val;
}

function setBaseFont(cell: Cell, opts: Partial<Font> = {}) {
  cell.font = {
    name: FONT_NAME,
    size: 10,
    ...opts,
  };
  cell.alignment = {
    vertical: "middle",
    ...cell.alignment,
  };
}

function renderOrdersWorksheet(ws: Worksheet, payload: SheetsExportPayload) {
  const layout = buildOrdersSheetLayout(payload);

  for (const [rIdx, rowValues] of layout.rows.entries()) {
    const excelRow = ws.getRow(rIdx + 1);
    for (const [cIdx, value] of rowValues.entries()) {
      excelRow.getCell(cIdx + 1).value = toExcelJsValue(value);
    }
  }

  for (const m of layout.merges) {
    ws.mergeCells(m.startRow, m.startCol, m.endRow, m.endCol);
  }

  // Row 1 banner
  const r1 = ws.getRow(1);
  r1.height = pxToPt(26);
  for (let c = 1; c <= layout.totalCols; c++) {
    const cell = r1.getCell(c);
    cell.fill = solidFill(EXCEL_COLORS.lightPink);
    setBaseFont(cell, { color: { argb: EXCEL_COLORS.darkPlum }, bold: true });
  }
  r1.getCell(1).alignment = { horizontal: "left", vertical: "middle" };
  setBaseFont(r1.getCell(1), { color: { argb: EXCEL_COLORS.darkPlum }, bold: false, italic: true });
  if (layout.prodCount > 0) {
    const prodHeaderCell = r1.getCell(layout.fixedBefore + 1);
    prodHeaderCell.alignment = { horizontal: "center", vertical: "middle" };
    setBaseFont(prodHeaderCell, { color: { argb: EXCEL_COLORS.darkPlum }, bold: true });
  }
  const campaignCell = r1.getCell(layout.totalAmountCol);
  campaignCell.alignment = { horizontal: "right", vertical: "middle" };
  setBaseFont(campaignCell, { color: { argb: EXCEL_COLORS.darkPlum }, bold: true });

  // Row 2 column header
  const r2 = ws.getRow(2);
  r2.height = pxToPt(42);
  for (let c = 1; c <= layout.totalCols; c++) {
    const cell = r2.getCell(c);
    cell.fill = solidFill(EXCEL_COLORS.brandPink);
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    setBaseFont(cell, { color: { argb: EXCEL_COLORS.white }, bold: true });
  }

  // Order rows
  if (layout.orderCount > 0) {
    const dataBorders = thinBorders(EXCEL_COLORS.dataBorderPink);
    for (let i = 0; i < layout.orderCount; i++) {
      const rowNum = layout.orderStartRow + i;
      const row = ws.getRow(rowNum);
      row.height = pxToPt(28);
      const stripeBg = i % 2 === 0 ? EXCEL_COLORS.white : EXCEL_COLORS.bandPink;
      const chips = layout.orderChipStyles[i];

      for (let c = 1; c <= layout.totalCols; c++) {
        const cell = row.getCell(c);
        cell.border = dataBorders;
        cell.fill = solidFill(stripeBg);
        setBaseFont(cell);
      }

      const codeCell = row.getCell(1);
      codeCell.alignment = { horizontal: "center", vertical: "middle" };
      codeCell.numFmt = '"#"0';
      setBaseFont(codeCell, { bold: true });

      const nameCell = row.getCell(2);
      nameCell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
      setBaseFont(nameCell, { bold: true });

      for (let p = 0; p < layout.prodCount; p++) {
        const qtyCell = row.getCell(layout.fixedBefore + 1 + p);
        qtyCell.alignment = { horizontal: "center", vertical: "middle" };
        qtyCell.numFmt = "#,##0";
      }

      const totalCell = row.getCell(layout.totalAmountCol);
      totalCell.alignment = { horizontal: "right", vertical: "middle" };
      totalCell.numFmt = '#,##0"đ"';
      setBaseFont(totalCell, { bold: true });

      const fCell = row.getCell(layout.fulfillmentCol);
      fCell.fill = solidFill(chips.fulfillment.bg);
      fCell.alignment = { horizontal: "center", vertical: "middle" };
      setBaseFont(fCell, { bold: true, color: { argb: chips.fulfillment.fg } });

      const pCell = row.getCell(layout.paymentCol);
      pCell.fill = solidFill(chips.payment.bg);
      pCell.alignment = { horizontal: "center", vertical: "middle" };
      setBaseFont(pCell, { bold: true, color: { argb: chips.payment.fg } });

      const sCell = row.getCell(layout.statusCol);
      sCell.fill = solidFill(chips.status.bg);
      sCell.alignment = { horizontal: "center", vertical: "middle" };
      setBaseFont(sCell, { bold: true, color: { argb: chips.status.fg } });
    }

    // Totals row
    if (layout.totalsRowIndex) {
      const totRow = ws.getRow(layout.totalsRowIndex);
      totRow.height = pxToPt(32);
      const totBorders = thinBorders(EXCEL_COLORS.borderPink);
      for (let c = 1; c <= layout.totalCols; c++) {
        const cell = totRow.getCell(c);
        cell.fill = solidFill(EXCEL_COLORS.softPink);
        cell.border = totBorders;
        setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.darkPlum } });
      }
      totRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
      totRow.getCell(2).alignment = { horizontal: "left", vertical: "middle" };
      for (let p = 0; p < layout.prodCount; p++) {
        const c = totRow.getCell(layout.fixedBefore + 1 + p);
        c.alignment = { horizontal: "center", vertical: "middle" };
        c.numFmt = "#,##0";
      }
      const totAmtCell = totRow.getCell(layout.totalAmountCol);
      totAmtCell.alignment = { horizontal: "right", vertical: "middle" };
      totAmtCell.numFmt = '#,##0"đ"';
    }
  } else {
    const emptyRow = ws.getRow(layout.orderStartRow);
    emptyRow.height = pxToPt(28);
    const cell = emptyRow.getCell(2);
    cell.alignment = { horizontal: "left", vertical: "middle" };
    setBaseFont(cell, { italic: true });
  }

  layout.columnWidthsPx.forEach((px, idx) => {
    ws.getColumn(idx + 1).width = pxToExcelWidth(px);
  });

  ws.views = [{ state: "frozen", xSplit: layout.frozenCols, ySplit: layout.frozenRows }];
}

function renderStockWorksheet(ws: Worksheet, payload: SheetsExportPayload) {
  const layout = buildStockSheetLayout(payload);

  for (const [rIdx, rowValues] of layout.rows.entries()) {
    const excelRow = ws.getRow(rIdx + 1);
    for (const [cIdx, value] of rowValues.entries()) {
      excelRow.getCell(cIdx + 1).value = toExcelJsValue(value);
    }
  }

  for (const m of layout.merges) {
    ws.mergeCells(m.startRow, m.startCol, m.endRow, m.endCol);
  }

  if (layout.isEmptyProducts) {
    const r1 = ws.getRow(1);
    r1.height = pxToPt(26);
    for (let c = 1; c <= 2; c++) {
      const cell = r1.getCell(c);
      cell.fill = solidFill(EXCEL_COLORS.lightPink);
      setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.darkPlum } });
    }
    const r2 = ws.getRow(2);
    r2.height = pxToPt(32);
    for (let c = 1; c <= 2; c++) {
      const cell = r2.getCell(c);
      cell.fill = solidFill(EXCEL_COLORS.brandPink);
      setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.white } });
    }
    layout.columnWidthsPx.forEach((px, idx) => {
      ws.getColumn(idx + 1).width = pxToExcelWidth(px);
    });
    ws.views = [{ state: "frozen", xSplit: layout.frozenCols, ySplit: layout.frozenRows }];
    return;
  }

  // Row 1 banner
  const r1 = ws.getRow(1);
  r1.height = pxToPt(26);
  for (let c = 1; c <= layout.totalCols; c++) {
    const cell = r1.getCell(c);
    cell.fill = solidFill(EXCEL_COLORS.lightPink);
    setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.darkPlum } });
  }
  r1.getCell(1).alignment = { horizontal: "left", vertical: "middle" };
  r1.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
  setBaseFont(r1.getCell(2), { bold: false, italic: true, color: { argb: EXCEL_COLORS.darkPlum } });

  // Row 2 header
  const r2 = ws.getRow(2);
  r2.height = pxToPt(42);
  for (let c = 1; c <= layout.totalCols; c++) {
    const cell = r2.getCell(c);
    cell.fill = solidFill(EXCEL_COLORS.brandPink);
    cell.alignment = { horizontal: c === 1 ? "left" : "center", vertical: "middle", wrapText: true };
    setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.white } });
  }

  // Summary rows (3..5)
  const summaryBorders = thinBorders(EXCEL_COLORS.borderPink);
  for (const rNum of [layout.needRowIdx, layout.boughtRowIdx, layout.missingRowIdx]) {
    const row = ws.getRow(rNum);
    row.height = pxToPt(28);
    for (let c = 1; c <= layout.totalCols; c++) {
      const cell = row.getCell(c);
      cell.border = summaryBorders;
      cell.numFmt = "#,##0";
      cell.alignment = { horizontal: c === 1 ? "left" : "center", vertical: "middle" };

      if (c === 1) {
        cell.fill = solidFill(EXCEL_COLORS.softPink);
        setBaseFont(cell, { bold: true, color: { argb: EXCEL_COLORS.darkPlum } });
      } else if (c === layout.totalCols) {
        cell.fill = solidFill(EXCEL_COLORS.softPink);
        setBaseFont(cell, { bold: true });
      } else if (rNum === layout.missingRowIdx) {
        const tone = layout.missingProductStyles[c - 2];
        cell.fill = solidFill(tone.bg);
        setBaseFont(cell, { bold: true, color: { argb: tone.fg } });
      } else {
        cell.fill = solidFill(EXCEL_COLORS.white);
        setBaseFont(cell, { bold: true });
      }
    }
  }

  // Batch rows (6+)
  const batchBorders = thinBorders(EXCEL_COLORS.dataBorderPink);
  for (const [i, meta] of layout.batchRowsMeta.entries()) {
    const row = ws.getRow(meta.rowIndex);
    row.height = pxToPt(26);
    const stripeBg = i % 2 === 0 ? EXCEL_COLORS.white : EXCEL_COLORS.bandPink;

    for (let c = 1; c <= layout.totalCols; c++) {
      const cell = row.getCell(c);
      cell.border = batchBorders;
      cell.numFmt = "#,##0";
      cell.alignment = { horizontal: c === 1 ? "left" : "center", vertical: "middle" };

      if (c === layout.totalCols) {
        cell.fill = solidFill(EXCEL_COLORS.softPink);
        setBaseFont(cell, { bold: true });
      } else if (c === 1) {
        cell.fill = solidFill(stripeBg);
        setBaseFont(cell, { bold: true });
      } else {
        cell.fill = solidFill(stripeBg);
        setBaseFont(cell);
      }
    }

    if (meta.noteText) {
      row.getCell(1).note = meta.noteText;
    }
  }

  layout.columnWidthsPx.forEach((px, idx) => {
    ws.getColumn(idx + 1).width = pxToExcelWidth(px);
  });

  ws.views = [{ state: "frozen", xSplit: layout.frozenCols, ySplit: layout.frozenRows }];
}

export async function buildCampaignWorkbookBuffer(payload: SheetsExportPayload): Promise<{
  filename: string;
  buffer: ArrayBuffer;
}> {
  const excelModule = await import("exceljs");
  const ExcelJS = (excelModule.default ?? excelModule) as typeof import("exceljs");

  const wb = new ExcelJS.Workbook();
  wb.creator = "Pick merch";
  wb.created = new Date(Number(payload.generatedAt) || Date.now());

  const ordersSheet = wb.addWorksheet("Đơn Order");
  const stockSheet = wb.addWorksheet("Kho");

  renderOrdersWorksheet(ordersSheet, payload);
  renderStockWorksheet(stockSheet, payload);

  const raw = await wb.xlsx.writeBuffer();
  const buffer = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).slice().buffer;
  const filename = buildExcelFilename(payload.campaignName, Number(payload.generatedAt) || Date.now());

  return { filename, buffer };
}

export async function downloadCampaignExcel(payload: SheetsExportPayload): Promise<{
  filename: string;
  ordersCount: number;
  batchesCount: number;
}> {
  const { filename, buffer } = await buildCampaignWorkbookBuffer(payload);
  const blob = new Blob([buffer], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return {
    filename,
    ordersCount: payload.orders.length,
    batchesCount: payload.restocks.length,
  };
}
