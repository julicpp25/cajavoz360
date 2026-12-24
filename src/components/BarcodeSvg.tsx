import { useMemo } from 'react';
import QRCode from 'qrcode';

interface BarcodeSvgProps {
  code: string;
  height?: number;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Genera un codigo interno corto y unico para productos de bodega sin codigo de barras de fabrica.
 */
export function generateInternalBodegaCode(name = '', existingCodes: string[] = []): string {
  const cleanPrefix = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 2)
    .padEnd(2, 'X');

  const existingSet = new Set(existingCodes.map((c) => c.trim().toUpperCase()));
  for (let attempt = 0; attempt < 25; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    const candidate = `VC-${cleanPrefix}${suffix}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `VC-${Date.now().toString(36).slice(-6).toUpperCase()}`;
}

export function isInternalQrCode(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return false;
  return /^VC-/i.test(trimmed) || !/^\d{8,14}$/.test(trimmed);
}

/**
 * Renderiza un código QR real y escaneable en SVG usando la matriz Reed-Solomon de `qrcode`.
 */
export function QrCodeSvg({ code, size = 84 }: { code: string; size?: number }) {
  const value = code.trim() || 'VC-BODEGA';
  const matrix = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const rects: { x: number; y: number }[] = [];
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.modules.get(row, col)) {
          rects.push({ x: col, y: row });
        }
      }
    }
    return { count, rects };
  }, [value]);

  const quiet = 2;
  const viewSize = matrix.count + quiet * 2;

  return (
    <div className="inline-flex flex-col items-center bg-white border border-slate-200 rounded-md p-1.5">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        role="img"
        aria-label={`Código QR ${value}`}
        shapeRendering="crispEdges"
      >
        <rect x={0} y={0} width={viewSize} height={viewSize} fill="#FFFFFF" />
        {matrix.rects.map((cell, idx) => (
          <rect
            key={idx}
            x={cell.x + quiet}
            y={cell.y + quiet}
            width={1}
            height={1}
            fill="#0F172A"
          />
        ))}
      </svg>
      <span className="mt-1 font-mono text-[9.5px] tracking-wider text-slate-700 font-semibold">
        {value}
      </span>
    </div>
  );
}

/**
 * Renderiza un código de barras SVG determinista basado en el valor EAN/SKU.
 */
export function BarcodeSvg({ code, height = 38 }: BarcodeSvgProps) {
  const digits = code.replace(/\s+/g, '') || '7750000000000';
  const bars: { x: number; w: number }[] = [];
  let cursor = 6;

  // Guardas de inicio
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 5;

  for (let i = 0; i < digits.length; i++) {
    const ch = digits.charCodeAt(i);
    const pattern = [
      ((ch >> 0) & 1) ? 3 : 1,
      ((ch >> 1) & 1) ? 2 : 1,
      ((ch >> 2) & 1) ? 3 : 1,
      ((ch >> 3) & 1) ? 2 : 1,
    ];
    bars.push({ x: cursor, w: pattern[0] });
    cursor += pattern[0] + pattern[1];
    bars.push({ x: cursor, w: pattern[2] });
    cursor += pattern[2] + pattern[3];
  }

  // Guardas finales
  bars.push({ x: cursor, w: 2 });
  cursor += 4;
  bars.push({ x: cursor, w: 2 });
  cursor += 8;

  return (
    <div className="inline-flex flex-col items-center bg-white border border-slate-200 rounded-md px-2 py-1.5">
      <svg
        width={Math.max(120, Math.min(220, cursor))}
        height={height}
        viewBox={`0 0 ${cursor} ${height}`}
        role="img"
        aria-label={`Código de barras ${code}`}
        className="w-full max-w-[190px]"
      >
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={height} fill="#0F172A" />
        ))}
      </svg>
      <span className="mt-1 font-mono text-[10px] tracking-widest text-slate-600 tabular-nums">
        {digits}
      </span>
    </div>
  );
}
