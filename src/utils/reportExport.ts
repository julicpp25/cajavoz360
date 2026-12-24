import QRCode from 'qrcode';
import type { CatalogItemDoc, ExpenseDoc, SaleDoc } from '../types/pos';

export interface CashierSummaryRow {
  employeeName: string;
  saleCount: number;
  totalAmount: number;
  sharePct: number;
}

export interface SalesReportExportParams {
  storeName: string;
  storeCode: string;
  periodLabel: string;
  staffLabel: string;
  staffFilterLabel: string;
  sales: SaleDoc[];
  expenses?: ExpenseDoc[];
  cashierSummary: CashierSummaryRow[];
}

export function resizeImageToDataUrl(
  file: File,
  maxSize = 256,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function csvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function safeFilePart(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'reporte';
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportFilteredSalesCsv(params: SalesReportExportParams) {
  const expenses = params.expenses ?? [];
  const totalSales = params.sales.reduce((acc, s) => acc + s.amount, 0);
  const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const cashExpenses = expenses
    .filter((e) => e.paymentSource === 'caja')
    .reduce((acc, e) => acc + e.amount, 0);
  const netBalance = totalSales - totalExpenses;
  const lines: string[] = [];

  lines.push([csvCell('Reporte VozCaja POS'), csvCell(params.storeName), csvCell(params.storeCode)].join(','));
  lines.push([csvCell('Periodo'), csvCell(params.periodLabel), csvCell(`${params.staffLabel}: ${params.staffFilterLabel}`)].join(','));
  lines.push([
    csvCell('Ingresos (S/)'),
    totalSales.toFixed(2),
    csvCell('Egresos (S/)'),
    totalExpenses.toFixed(2),
    csvCell('Egresos Caja (S/)'),
    cashExpenses.toFixed(2),
    csvCell('Balance Neto (S/)'),
    netBalance.toFixed(2),
  ].join(','));
  lines.push('');

  lines.push([csvCell(`Resumen ingresos por ${params.staffLabel}`), csvCell('Ventas'), csvCell('Total (S/)'), csvCell('Participación (%)')].join(','));
  params.cashierSummary.forEach((row) => {
    lines.push([csvCell(row.employeeName), row.saleCount, row.totalAmount.toFixed(2), row.sharePct.toFixed(1)].join(','));
  });
  lines.push('');

  lines.push([
    csvCell('Tipo'),
    csvCell('Fecha'),
    csvCell('Hora'),
    csvCell('Detalle / Categoría'),
    csvCell('Monto (S/)'),
    csvCell(params.staffLabel),
    csvCell('Origen / Nota'),
    csvCell('Código / Dictado'),
  ].join(','));

  params.sales.forEach((s) => {
    const dt = new Date(s.createdAt);
    lines.push([
      csvCell('INGRESO'),
      csvCell(dt.toLocaleDateString('es-PE')),
      csvCell(dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })),
      csvCell(s.itemName),
      s.amount.toFixed(2),
      csvCell(s.employeeName),
      csvCell(s.note ?? ''),
      csvCell(s.barcode || s.rawVoiceText),
    ].join(','));
  });

  expenses.forEach((e) => {
    const dt = new Date(e.createdAt);
    lines.push([
      csvCell('EGRESO'),
      csvCell(dt.toLocaleDateString('es-PE')),
      csvCell(dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })),
      csvCell(`${e.description} (${e.category})`),
      (-e.amount).toFixed(2),
      csvCell(e.employeeName),
      csvCell(`${e.paymentSource === 'caja' ? 'Caja del turno' : 'Fondo externo'}${e.note ? ` · ${e.note}` : ''}`),
      csvCell(e.rawVoiceText ?? ''),
    ].join(','));
  });

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(
    blob,
    `movimientos-${safeFilePart(params.storeCode)}-${safeFilePart(params.periodLabel)}.csv`
  );
}

/**
 * Escapa texto a literal PDF usando WinAnsiEncoding (conserva tildes y eñes en Helvetica).
 */
function pdfTextEscape(raw: string): string {
  const safe = raw.replace(/[\r\n\t]+/g, ' ');
  let out = '';
  for (let i = 0; i < safe.length; i++) {
    const code = safe.charCodeAt(i);
    if (safe[i] === '(' || safe[i] === ')' || safe[i] === '\\') {
      out += '\\' + safe[i];
    } else if (code >= 32 && code <= 126) {
      out += safe[i];
    } else if (code >= 160 && code <= 255) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else if (code === 0x2013 || code === 0x2014) {
      out += '-';
    } else {
      out += '?';
    }
  }
  return out;
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, Math.max(0, maxLen - 1)) + '.';
}

function finalizePdfPages(pages: string[][], pageW: number, pageH: number, leftMargin: number, footerPrefix: string, filename: string) {
  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageObjNums: number[] = [];
  pages.forEach((pageCmds, idx) => {
    const footer = `BT 0.50 g /F1 7.5 Tf 1 0 0 1 ${leftMargin.toFixed(1)} 22.0 Tm (${pdfTextEscape(footerPrefix)} - Pagina ${idx + 1} de ${pages.length}) Tj ET`;
    const stream = [...pageCmds, footer].join('\n');
    const contentNum = objects.length + 1;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageNum = objects.length + 1;
    pageObjNums.push(pageNum);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>`
    );
  });

  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  triggerDownload(blob, filename);
}

/**
 * Generador PDF multipágina en TypeScript puro con Ingresos y Egresos separados.
 */
export function exportFilteredSalesPdf(params: SalesReportExportParams) {
  const PAGE_W = 595.28; // A4 pt
  const PAGE_H = 841.89;
  const LEFT = 40;
  const RIGHT = PAGE_W - 40;

  const expenses = params.expenses ?? [];
  const totalSales = params.sales.reduce((acc, s) => acc + s.amount, 0);
  const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
  const cashExpenses = expenses
    .filter((e) => e.paymentSource === 'caja')
    .reduce((acc, e) => acc + e.amount, 0);
  const netBalance = totalSales - totalExpenses;

  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = PAGE_H - 48;

  const drawText = (x: number, py: number, text: string, size = 9, bold = false, gray = 0.08) => {
    const fontKey = bold ? '/F2' : '/F1';
    cmds.push(
      `BT ${gray.toFixed(2)} g ${fontKey} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${py.toFixed(1)} Tm (${pdfTextEscape(text)}) Tj ET`
    );
  };

  const drawLine = (x1: number, py: number, x2: number, gray = 0.85) => {
    cmds.push(`${gray.toFixed(2)} G 0.6 w ${x1.toFixed(1)} ${py.toFixed(1)} m ${x2.toFixed(1)} ${py.toFixed(1)} l S`);
  };

  const drawRect = (x: number, py: number, w: number, h: number, gray = 0.95) => {
    cmds.push(`${gray.toFixed(2)} g ${x.toFixed(1)} ${py.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
  };

  const startNewPage = (continuation = false) => {
    if (cmds.length > 0) pages.push(cmds);
    cmds = [];
    y = PAGE_H - 48;
    drawText(LEFT, y, `Reporte de Ingresos y Egresos - ${params.storeName} (${params.storeCode})`, 13.5, true, 0.06);
    y -= 16;
    drawText(
      LEFT,
      y,
      `Periodo: ${params.periodLabel}  |  ${params.staffLabel}: ${params.staffFilterLabel}${continuation ? '  (cont.)' : ''}`,
      9,
      false,
      0.38
    );
    y -= 10;
    drawLine(LEFT, y, RIGHT, 0.78);
    y -= 18;
  };

  startNewPage(false);

  // KPI strip: Ingresos, Egresos, Egresos Caja, Balance Neto
  drawRect(LEFT, y - 34, RIGHT - LEFT, 42, 0.95);
  drawText(LEFT + 10, y - 8, `INGRESOS (${params.sales.length})`, 7, true, 0.42);
  drawText(LEFT + 10, y - 24, `S/ ${totalSales.toFixed(2)}`, 11.5, true, 0.05);
  drawText(LEFT + 145, y - 8, `EGRESOS (${expenses.length})`, 7, true, 0.42);
  drawText(LEFT + 145, y - 24, `-S/ ${totalExpenses.toFixed(2)}`, 11.5, true, 0.15);
  drawText(LEFT + 280, y - 8, 'EGRESOS DE CAJA', 7, true, 0.42);
  drawText(LEFT + 280, y - 24, `-S/ ${cashExpenses.toFixed(2)}`, 11.5, true, 0.2);
  drawText(LEFT + 410, y - 8, 'BALANCE NETO', 7, true, 0.42);
  drawText(LEFT + 410, y - 24, `S/ ${netBalance.toFixed(2)}`, 11.5, true, 0.05);
  y -= 54;

  // Cashier summary table
  drawText(LEFT, y, `Ingresos por ${params.staffLabel}`, 11, true, 0.08);
  y -= 14;
  drawRect(LEFT, y - 4, RIGHT - LEFT, 16, 0.92);
  drawText(LEFT + 8, y, params.staffLabel, 8.5, true, 0.25);
  drawText(LEFT + 240, y, 'Ventas', 8.5, true, 0.25);
  drawText(LEFT + 330, y, 'Participacion', 8.5, true, 0.25);
  drawText(RIGHT - 70, y, 'Total (S/)', 8.5, true, 0.25);
  y -= 18;

  if (params.cashierSummary.length === 0) {
    drawText(LEFT + 8, y, 'Sin ventas registradas en este periodo.', 9, false, 0.45);
    y -= 18;
  } else {
    for (const row of params.cashierSummary) {
      if (y < 70) startNewPage(true);
      drawText(LEFT + 8, y, truncateText(row.employeeName, 36), 9, false, 0.1);
      drawText(LEFT + 245, y, String(row.saleCount), 9, false, 0.2);
      drawText(LEFT + 335, y, `${row.sharePct.toFixed(1)}%`, 9, false, 0.2);
      drawText(RIGHT - 70, y, `S/ ${row.totalAmount.toFixed(2)}`, 9, true, 0.08);
      y -= 6;
      drawLine(LEFT, y, RIGHT, 0.91);
      y -= 12;
    }
  }

  y -= 12;
  if (y < 110) startNewPage(true);

  // Sales detail table
  drawText(LEFT, y, 'Detalle de Ingresos (Ventas)', 11, true, 0.08);
  y -= 14;

  const drawSalesHeader = () => {
    drawRect(LEFT, y - 4, RIGHT - LEFT, 16, 0.92);
    drawText(LEFT + 6, y, 'Fecha / Hora', 8, true, 0.25);
    drawText(LEFT + 95, y, 'Producto / Servicio', 8, true, 0.25);
    drawText(LEFT + 315, y, truncateText(params.staffLabel, 14), 8, true, 0.25);
    drawText(RIGHT - 65, y, 'Monto', 8, true, 0.25);
    y -= 17;
  };
  drawSalesHeader();

  if (params.sales.length === 0) {
    drawText(LEFT + 6, y, 'No hay ventas registradas para este filtro.', 9, false, 0.45);
    y -= 16;
  } else {
    for (const s of params.sales) {
      if (y < 54) {
        startNewPage(true);
        drawSalesHeader();
      }
      const dt = new Date(s.createdAt);
      const stamp = `${dt.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' })} ${dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`;
      drawText(LEFT + 6, y, stamp, 8, false, 0.3);
      drawText(LEFT + 95, y, truncateText(s.itemName + (s.note ? ` (${s.note})` : ''), 40), 8.5, false, 0.08);
      drawText(LEFT + 315, y, truncateText(s.employeeName, 18), 8, false, 0.25);
      drawText(RIGHT - 65, y, `S/ ${s.amount.toFixed(2)}`, 8.5, true, 0.08);
      y -= 5;
      drawLine(LEFT, y, RIGHT, 0.92);
      y -= 11;
    }
  }

  if (expenses.length > 0) {
    y -= 14;
    if (y < 110) startNewPage(true);
    drawText(LEFT, y, 'Detalle de Egresos y Gastos', 11, true, 0.08);
    y -= 14;

    const drawExpensesHeader = () => {
      drawRect(LEFT, y - 4, RIGHT - LEFT, 16, 0.92);
      drawText(LEFT + 6, y, 'Fecha / Hora', 8, true, 0.25);
      drawText(LEFT + 95, y, 'Concepto', 8, true, 0.25);
      drawText(LEFT + 280, y, 'Categoria / Origen', 8, true, 0.25);
      drawText(RIGHT - 65, y, 'Monto', 8, true, 0.25);
      y -= 17;
    };
    drawExpensesHeader();

    for (const e of expenses) {
      if (y < 54) {
        startNewPage(true);
        drawExpensesHeader();
      }
      const dt = new Date(e.createdAt);
      const stamp = `${dt.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: '2-digit' })} ${dt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`;
      drawText(LEFT + 6, y, stamp, 8, false, 0.3);
      drawText(LEFT + 95, y, truncateText(e.description + (e.note ? ` (${e.note})` : ''), 34), 8.5, false, 0.08);
      drawText(
        LEFT + 280,
        y,
        truncateText(`${e.category} · ${e.paymentSource === 'caja' ? 'Caja' : 'Externo'}`, 24),
        8,
        false,
        0.25
      );
      drawText(RIGHT - 65, y, `-S/ ${e.amount.toFixed(2)}`, 8.5, true, 0.12);
      y -= 5;
      drawLine(LEFT, y, RIGHT, 0.92);
      y -= 11;
    }
  }

  pages.push(cmds);
  finalizePdfPages(
    pages,
    PAGE_W,
    PAGE_H,
    LEFT,
    'VozCaja POS',
    `reporte-${safeFilePart(params.storeCode)}-${safeFilePart(params.periodLabel)}.pdf`
  );
}

/**
 * Genera una planilla A4 multipagina de etiquetas QR recortables con precio y codigo interno/EAN.
 */
export function exportQrLabelsPdf(params: {
  storeName: string;
  storeCode: string;
  items: CatalogItemDoc[];
}) {
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const LEFT = 34;
  const COLS = 3;
  const ROWS = 4;
  const CARD_W = 166;
  const CARD_H = 168;
  const GAP_X = 14;
  const GAP_Y = 14;
  const TOP_Y = PAGE_H - 90;

  const usableItems = params.items.filter((i) => (i.barcode || i.id).trim().length > 0);
  if (usableItems.length === 0) return;

  const pages: string[][] = [];
  const perPage = COLS * ROWS;

  for (let start = 0; start < usableItems.length; start += perPage) {
    const slice = usableItems.slice(start, start + perPage);
    const cmds: string[] = [];

    const drawText = (x: number, py: number, text: string, size = 9, bold = false, gray = 0.08) => {
      const fontKey = bold ? '/F2' : '/F1';
      cmds.push(
        `BT ${gray.toFixed(2)} g ${fontKey} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${py.toFixed(1)} Tm (${pdfTextEscape(text)}) Tj ET`
      );
    };

    drawText(LEFT, PAGE_H - 42, `Etiquetas QR para Bodega - ${params.storeName} (${params.storeCode})`, 13, true, 0.06);
    drawText(
      LEFT,
      PAGE_H - 58,
      'Imprime esta hoja en papel adhesivo o A4, recorta cada cuadro y pegalo en tus productos o estantes.',
      8.5,
      false,
      0.38
    );

    slice.forEach((item, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      const cardX = LEFT + col * (CARD_W + GAP_X);
      const cardTop = TOP_Y - row * (CARD_H + GAP_Y);
      const cardBottom = cardTop - CARD_H;

      // Borde punteado de recorte
      cmds.push(`0.75 G 0.7 w [3 3] 0 d ${cardX.toFixed(1)} ${cardBottom.toFixed(1)} ${CARD_W.toFixed(1)} ${CARD_H.toFixed(1)} re S [] 0 d`);

      const code = (item.barcode || item.id).trim();
      const qr = QRCode.create(code, { errorCorrectionLevel: 'M' });
      const modules = qr.modules.size;
      const qrSizePt = 88;
      const cellPt = qrSizePt / modules;
      const qrX = cardX + (CARD_W - qrSizePt) / 2;
      const qrTop = cardTop - 16;

      cmds.push('0.05 g');
      for (let r = 0; r < modules; r++) {
        for (let c = 0; c < modules; c++) {
          if (qr.modules.get(r, c)) {
            const x = qrX + c * cellPt;
            const y = qrTop - (r + 1) * cellPt;
            cmds.push(`${x.toFixed(2)} ${y.toFixed(2)} ${cellPt.toFixed(2)} ${cellPt.toFixed(2)} re f`);
          }
        }
      }

      drawText(cardX + 10, cardBottom + 44, truncateText(item.name, 26), 9.5, true, 0.06);
      drawText(cardX + 10, cardBottom + 28, `S/ ${item.referencePrice.toFixed(2)}`, 11, true, 0.05);
      drawText(cardX + 10, cardBottom + 13, truncateText(code, 24), 7.5, false, 0.35);
    });

    pages.push(cmds);
  }

  finalizePdfPages(
    pages,
    PAGE_W,
    PAGE_H,
    LEFT,
    'Etiquetas QR VozCaja POS',
    `etiquetas-qr-${safeFilePart(params.storeCode)}.pdf`
  );
}
