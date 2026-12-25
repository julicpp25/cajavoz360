import type { ExpenseCategory, ExpensePaymentSource } from '../types/pos';

export interface ParsedVoiceSale {
  rawText: string;
  itemName: string;
  amount: number;
  confidence: 'high' | 'medium';
}

export interface ParsedMovement {
  type: 'sale' | 'expense';
  rawText: string;
  itemName: string;
  amount: number;
  confidence: 'high' | 'medium';
  expenseCategory: ExpenseCategory;
  paymentSource: ExpensePaymentSource;
}

const UNITS: Record<string, number> = {
  cero: 0,
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiun: 21,
  veintiuno: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
};

const TENS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const HUNDREDS: Record<string, number> = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  doscientas: 200,
  trescientos: 300,
  trescientas: 300,
  cuatrocientos: 400,
  quinientos: 500,
  seiscientos: 600,
  setecientos: 700,
  ochocientos: 800,
  novecientos: 900,
};

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function parseSpanishNumberTokens(tokens: string[]): number | null {
  let total = 0;
  let current = 0;
  let matched = false;

  for (const raw of tokens) {
    const t = stripAccents(raw);
    if (t === 'y') continue;
    if (t in HUNDREDS) {
      current += HUNDREDS[t];
      matched = true;
    } else if (t in TENS) {
      current += TENS[t];
      matched = true;
    } else if (t in UNITS) {
      current += UNITS[t];
      matched = true;
    } else if (t === 'mil') {
      total += (current === 0 ? 1 : current) * 1000;
      current = 0;
      matched = true;
    } else {
      break;
    }
  }

  return matched ? total + current : null;
}

function parseNumericToken(rawNum: string): number {
  let clean = rawNum.trim();
  // "1,000" or "1,000.50" -> remove thousands comma; "12,50" -> replace decimal comma with dot
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(clean)) {
    clean = clean.replace(/,/g, '');
  } else {
    clean = clean.replace(',', '.');
  }
  return parseFloat(clean);
}

/**
 * Convierte frases rápidas de mostrador en español a ítem + monto en soles.
 * Ejemplos:
 * - "buzo, ochenta soles" -> { itemName: "Buzo", amount: 80 }
 * - "dos polos sesenta soles" -> { itemName: "Dos polos", amount: 60 }
 * - "gaseosa tres litros doce cincuenta" -> { itemName: "Gaseosa tres litros", amount: 12.5 }
 * - "jean azul 95.50" -> { itemName: "Jean azul", amount: 95.5 }
 * - "200 soles gaseosas" -> { itemName: "Gaseosas", amount: 200 }
 */
export function parseVoiceSale(rawInput: string): ParsedVoiceSale | null {
  const cleaned = rawInput.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // 1. Detectar monto numérico al final (ej. "80", "80.50", "S/ 12,50", "1,000 soles")
  const numericTailRegex = /(?:s\/\.?\s*)?(\d+(?:,\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:soles?|sol)?\s*$/i;
  const numMatch = cleaned.match(numericTailRegex);
  if (numMatch) {
    const amount = parseNumericToken(numMatch[1]);
    if (Number.isFinite(amount) && amount > 0) {
      const itemRaw = cleaned
        .slice(0, numMatch.index ?? cleaned.length)
        .replace(/[,;\-–]+$/g, '')
        .replace(/\b(a|en|por|de)\s*$/i, '')
        .trim();
      const itemName = capitalizeFirst(itemRaw || 'Venta rápida');
      return { rawText: cleaned, itemName, amount, confidence: 'high' };
    }
  }

  // 1b. Detectar monto numérico al inicio (ej. "200 soles gaseosas", "S/ 1000 mercadería")
  const numericLeadRegex = /^(?:s\/\.?\s*)?(\d+(?:,\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:soles?|sol)?(?:\s+(?:de|en|por))?\s+(.+)$/i;
  const leadMatch = cleaned.match(numericLeadRegex);
  if (leadMatch) {
    const amount = parseNumericToken(leadMatch[1]);
    const itemRaw = leadMatch[2].replace(/^[,;\-–]+\s*/, '').trim();
    if (Number.isFinite(amount) && amount > 0 && itemRaw) {
      return {
        rawText: cleaned,
        itemName: capitalizeFirst(itemRaw),
        amount,
        confidence: 'high',
      };
    }
  }

  // 2. Separar por coma primero ("buzo, ochenta soles")
  const commaParts = cleaned.split(',');
  if (commaParts.length >= 2) {
    const itemPart = commaParts.slice(0, -1).join(',').trim();
    const amountPart = commaParts[commaParts.length - 1]
      .replace(/soles?|sol|con/gi, ' ')
      .trim();
    const amountTokens = amountPart.split(/\s+/).filter(Boolean);
    const amountParsed = parseSpanishWordsWithCents(amountTokens);
    if (amountParsed !== null && amountParsed > 0) {
      return {
        rawText: cleaned,
        itemName: capitalizeFirst(itemPart || 'Venta rápida'),
        amount: amountParsed,
        confidence: 'high',
      };
    }
  }

  // 3. Buscar palabras numéricas desde el final de la frase
  const withoutCurrency = cleaned.replace(/\b(soles?|sol)\b/gi, '').trim();
  const words = withoutCurrency.split(/\s+/).filter(Boolean);
  let startIdx = words.length;
  for (let i = words.length - 1; i >= 0; i--) {
    const norm = stripAccents(words[i]);
    if (
      norm in UNITS ||
      norm in TENS ||
      norm in HUNDREDS ||
      norm === 'mil' ||
      norm === 'y' ||
      norm === 'con' ||
      norm === 'medio'
    ) {
      startIdx = i;
    } else {
      break;
    }
  }

  if (startIdx < words.length) {
    const numberSlice = words.slice(startIdx);
    const amountParsed = parseSpanishWordsWithCents(numberSlice);
    if (amountParsed !== null && amountParsed > 0) {
      const itemPart = words
        .slice(0, startIdx)
        .join(' ')
        .replace(/[,;\-–]+$/g, '')
        .trim();
      return {
        rawText: cleaned,
        itemName: capitalizeFirst(itemPart || 'Venta rápida'),
        amount: amountParsed,
        confidence: itemPart ? 'high' : 'medium',
      };
    }
  }

  return null;
}

function parseSpanishWordsWithCents(tokens: string[]): number | null {
  const normalized = tokens.map(stripAccents);
  const conIdx = normalized.indexOf('con');
  if (conIdx !== -1) {
    const main = parseSpanishNumberTokens(normalized.slice(0, conIdx));
    const cents = parseSpanishNumberTokens(normalized.slice(conIdx + 1));
    if (main !== null) {
      return Number((main + (cents ?? 0) / 100).toFixed(2));
    }
  }

  // Caso "doce cincuenta" -> 12.50
  if (normalized.length === 2 && normalized[0] in UNITS && normalized[1] in TENS) {
    const major = UNITS[normalized[0]];
    const minor = TENS[normalized[1]];
    if (major >= 1 && major <= 29 && minor >= 10) {
      return Number((major + minor / 100).toFixed(2));
    }
  }

  return parseSpanishNumberTokens(normalized);
}

function capitalizeFirst(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatSoles(amount: number): string {
  return `S/ ${amount.toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function sanitizeWhatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9')) {
    return `51${digits}`;
  }
  return digits;
}

export function inferExpenseCategory(text: string): ExpenseCategory {
  const norm = stripAccents(text);
  if (/(sueldo|personal|planilla|adelanto|jornal|colaborador|cajero|cajera|mozo|ayudante)/.test(norm)) {
    return 'Personal';
  }
  if (/(luz|agua|internet|telefono|alquiler|renta|recibo|cable|gas|servicio)/.test(norm)) {
    return 'Servicios';
  }
  if (/(mercaderia|proveedor|compra|gaseosa|gaseosas|abarrotes|insumo|insumos|stock|reposicion|caja de|cajas de|mayorista)/.test(norm)) {
    return 'Mercadería';
  }
  return 'Otros';
}

export function parseVoiceMovement(rawInput: string): ParsedMovement | null {
  const cleaned = rawInput.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  const norm = stripAccents(cleaned);
  const isExpense =
    /^(egreso|gasto|gaste|compra|compre|pago|pagar|pague|adelanto|sueldo|alquiler|flete|pasaje|proveedor|salida|retiro)\b/.test(norm) ||
    /\b(egreso|gasto|compra de mercaderia|pago de personal|pago de gaseosas|pago de servicio)\b/.test(norm);

  const strippedForParse = isExpense
    ? cleaned.replace(/^(egreso|gasto)\s*(?:de\s+)?[:,-]?\s*/i, '').trim()
    : cleaned;
  const parsed = parseVoiceSale(strippedForParse || cleaned);
  if (!parsed) return null;

  return {
    type: isExpense ? 'expense' : 'sale',
    rawText: cleaned,
    itemName: parsed.itemName === 'Venta rápida' && isExpense ? 'Egreso general' : parsed.itemName,
    amount: parsed.amount,
    confidence: parsed.confidence,
    expenseCategory: inferExpenseCategory(cleaned),
    paymentSource: /\b(externo|yape personal|transferencia|banco|tarjeta)\b/.test(norm) ? 'externo' : 'caja',
  };
}

export function buildShiftWhatsappMessage(params: {
  storeName: string;
  storeCode: string;
  employeeName: string;
  openedAt: string;
  closedAt: string;
  totalSales: number;
  saleCount: number;
  totalExpenses?: number;
  cashExpenses?: number;
  expenseCount?: number;
  topLines: string[];
}): string {
  const opened = new Date(params.openedAt).toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const closed = new Date(params.closedAt).toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const totalExpenses = params.totalExpenses ?? 0;
  const cashExpenses = params.cashExpenses ?? totalExpenses;
  const expenseCount = params.expenseCount ?? 0;
  const netCash = params.totalSales - cashExpenses;

  const header = `*Cierre de turno — ${params.storeName}* (${params.storeCode})`;
  const expenseLines =
    expenseCount > 0 || totalExpenses > 0
      ? `\nEgresos (${expenseCount}): -${formatSoles(totalExpenses)}${
          cashExpenses !== totalExpenses ? ` (de caja: -${formatSoles(cashExpenses)})` : ''
        }\nEfectivo neto en caja: *${formatSoles(netCash)}*`
      : '';
  const meta = `Colaborador: ${params.employeeName}\nHorario: ${opened} - ${closed}\nVentas registradas: ${params.saleCount}\nIngresos por ventas: *${formatSoles(params.totalSales)}*${expenseLines}`;
  const detail = params.topLines.length
    ? `\n\nÚltimos registros:\n${params.topLines.map((l) => `• ${l}`).join('\n')}`
    : '';
  return `${header}\n\n${meta}${detail}\n\nEnviado desde VozCaja POS`;
}

export function buildWhatsappUrl(phone: string, message: string): string {
  const cleanPhone = sanitizeWhatsappNumber(phone);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
