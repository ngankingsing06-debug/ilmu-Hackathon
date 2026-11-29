import { clock12, hourLabel, percent } from "./format";

const W = 320;
const H = 170;
const PAD = { left: 34, right: 8, top: 22, bottom: 22 };

/**
 * Share of the day's sales by time of day (pic/04 screen 2; DESIGN.md "图表"): the day as a 3 px
 * black line, the usual day as a 2 px dashed grey line, the Sell-out marked with a ring.
 */
export function SellOutChart({
  curve,
  openMinute,
  closeMinute,
  soldOutAt,
  usualShare,
}: {
  curve: { minute: number; day: number; usual: number | null }[];
  openMinute: number;
  closeMinute: number;
  soldOutAt: string;
  usualShare: number;
}) {
  const x = (minute: number) => PAD.left + ((minute - openMinute) / (closeMinute - openMinute)) * (W - PAD.left - PAD.right);
  const y = (share: number) => PAD.top + (1 - share) * (H - PAD.top - PAD.bottom);
  const soldMinute = Number(soldOutAt.slice(0, 2)) * 60 + Number(soldOutAt.slice(3, 5));
  // The day's line stops at the Sell-out: nothing was left to sell.
  const dayPoints = [...curve.filter((p) => p.minute < soldMinute).map((p) => [p.minute, p.day] as const), [soldMinute, 1] as const];
  const usualPoints = curve.flatMap((p) => (p.usual === null ? [] : [[p.minute, p.usual] as const]));
  const line = (points: readonly (readonly [number, number])[]) => points.map(([m, s]) => `${x(m).toFixed(1)},${y(s).toFixed(1)}`).join(" ");
  const ticks = [openMinute, 12 * 60, 16 * 60, closeMinute];
  const late = x(soldMinute) > W * 0.55;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sold out at ${clock12(soldOutAt)}; on a usual day ${percent(usualShare)} is sold by then.`}>
        {[0, 0.5, 1].map((s) => (
          <g key={s}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(s)} y2={y(s)} className="grid-line" />
            <text x={PAD.left - 6} y={y(s) + 4} textAnchor="end" className="axis">
              {percent(s)}
            </text>
          </g>
        ))}
        {ticks.map((m) => (
          <text key={m} x={x(m)} y={H - 4} textAnchor="middle" className="axis">
            {hourLabel(m)}
          </text>
        ))}
        <polyline points={line(usualPoints)} className="usual" />
        <polyline points={line(dayPoints)} className="day" />
        <circle cx={x(soldMinute)} cy={y(usualShare)} r={4} className="usual-dot" />
        {/* Below both lines (they only rise), at the right edge for a late Sell-out, so it never crosses a line or leaves the card. */}
        <text x={late ? W - PAD.right : x(soldMinute) + 8} y={y(Math.min(usualShare, 0.5) - 0.22)} textAnchor={late ? "end" : "start"} className="note">
          usually {percent(usualShare)} by {clock12(soldOutAt)}
        </text>
        <circle cx={x(soldMinute)} cy={y(1)} r={6} className="ring" />
        <text x={x(soldMinute)} y={y(1) - 10} textAnchor="middle" className="mark">
          sold out {clock12(soldOutAt)}
        </text>
      </svg>
      <figcaption className="legend">
        <span>
          <i className="key day" aria-hidden="true" /> that day
        </span>
        <span>
          <i className="key usual" aria-hidden="true" /> usual same weekday
        </span>
      </figcaption>
    </figure>
  );
}
