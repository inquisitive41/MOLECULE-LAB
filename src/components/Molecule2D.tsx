import { getElement } from '../../shared/elements.ts';
import type { MolecularGraph } from '../../shared/types.ts';

interface Molecule2DProps {
  graph: MolecularGraph;
  width?: number;
  height?: number;
  className?: string;
  showAtomLabels?: boolean;
  dark?: boolean;
}

export function Molecule2D({
  graph,
  width = 220,
  height = 140,
  className = '',
  showAtomLabels = true,
  dark = true,
}: Molecule2DProps) {
  if (!graph.atoms.length) {
    return (
      <div
        className={`flex items-center justify-center text-xs text-slate-500 ${className}`}
        style={{ width, height }}
      >
        —
      </div>
    );
  }

  const padding = 22;
  const xs = graph.atoms.map((a) => a.x);
  const ys = graph.atoms.map((a) => a.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const spanX = Math.max(maxX - minX, 32);
  const spanY = Math.max(maxY - minY, 32);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const project = (x: number, y: number) => ({
    px: width / 2 + (x - cx) * scale,
    py: height / 2 + (y - cy) * scale,
  });

  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const bondStroke = dark ? '#94A3B8' : '#334155';
  const bgHalo = dark ? '#0F1623' : '#FFFFFF';
  const fontSize = Math.max(8, Math.min(13, scale * 13));

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label="2D molecular structure"
    >
      {/* Bonds */}
      {graph.bonds.map((b) => {
        const a1 = atomMap.get(b.from);
        const a2 = atomMap.get(b.to);
        if (!a1 || !a2) return null;
        const p1 = project(a1.x, a1.y);
        const p2 = project(a2.x, a2.y);
        const dx = p2.px - p1.px;
        const dy = p2.py - p1.py;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 2.6;
        const ny = (dx / len) * 2.6;

        if (b.order === 2) {
          return (
            <g key={b.id}>
              <line x1={p1.px + nx} y1={p1.py + ny} x2={p2.px + nx} y2={p2.py + ny} stroke={bondStroke} strokeWidth={1.5} strokeLinecap="round" />
              <line x1={p1.px - nx} y1={p1.py - ny} x2={p2.px - nx} y2={p2.py - ny} stroke={bondStroke} strokeWidth={1.5} strokeLinecap="round" />
            </g>
          );
        }
        if (b.order === 3) {
          return (
            <g key={b.id}>
              <line x1={p1.px} y1={p1.py} x2={p2.px} y2={p2.py} stroke={bondStroke} strokeWidth={1.3} strokeLinecap="round" />
              <line x1={p1.px + nx * 1.4} y1={p1.py + ny * 1.4} x2={p2.px + nx * 1.4} y2={p2.py + ny * 1.4} stroke={bondStroke} strokeWidth={1.3} strokeLinecap="round" />
              <line x1={p1.px - nx * 1.4} y1={p1.py - ny * 1.4} x2={p2.px - nx * 1.4} y2={p2.py - ny * 1.4} stroke={bondStroke} strokeWidth={1.3} strokeLinecap="round" />
            </g>
          );
        }
        if (b.order === 1.5 || b.aromatic) {
          return (
            <g key={b.id}>
              <line x1={p1.px} y1={p1.py} x2={p2.px} y2={p2.py} stroke={bondStroke} strokeWidth={1.6} strokeLinecap="round" />
              <line
                x1={p1.px + nx * 1.25}
                y1={p1.py + ny * 1.25}
                x2={p2.px + nx * 1.25}
                y2={p2.py + ny * 1.25}
                stroke={bondStroke}
                strokeWidth={1.1}
                strokeDasharray="3 2.5"
                strokeLinecap="round"
              />
            </g>
          );
        }
        return (
          <line
            key={b.id}
            x1={p1.px}
            y1={p1.py}
            x2={p2.px}
            y2={p2.py}
            stroke={bondStroke}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        );
      })}

      {/* Heteroatoms & labeled nodes */}
      {showAtomLabels &&
        graph.atoms.map((a) => {
          const isCarbon = a.element === 'C' && (!a.charge || a.charge === 0);
          if (isCarbon && graph.atoms.length > 1) return null;
          const p = project(a.x, a.y);
          const el = getElement(a.element);
          const labelColor =
            a.element === 'C'
              ? dark
                ? '#E2E8F0'
                : '#0F172A'
              : el.cpkHex;
          const chg = a.charge && a.charge !== 0 ? (a.charge > 0 ? `+${a.charge > 1 ? a.charge : ''}` : `${a.charge < -1 ? a.charge : '-'}`) : '';

          return (
            <g key={a.id}>
              <circle cx={p.px} cy={p.py} r={fontSize * 0.72} fill={bgHalo} />
              <text
                x={p.px}
                y={p.py + fontSize * 0.36}
                textAnchor="middle"
                fill={labelColor}
                fontSize={fontSize}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {a.element}
                {chg}
              </text>
            </g>
          );
        })}
    </svg>
  );
}
