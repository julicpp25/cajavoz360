interface BarcodeSvgProps {
  code: string;
  height?: number;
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
