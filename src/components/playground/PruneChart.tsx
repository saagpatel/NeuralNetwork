import type { PruneCurve, RegularizationType } from "@/types";

const KINDS: {
	kind: RegularizationType;
	label: string;
	stroke: string;
	dash?: string;
}[] = [
	{ kind: "none", label: "Plain", stroke: "#3b82f6" },
	{ kind: "l1", label: "L1", stroke: "#f59e0b", dash: "5 3" },
	{ kind: "l2", label: "L2", stroke: "#22c55e", dash: "1.5 3" },
];
const W = 300;
const H = 170;
const PAD = { left: 30, right: 10, top: 10, bottom: 28 };
const TICKS = [0, 0.5, 0.9, 0.99, 0.995];

// Spread the right end out: 0%, 90%, 99% and 99.5% sit evenly on the axis.
const spread = (fraction: number) => -Math.log10(1 - fraction);
const MAX = spread(0.995);
const x = (fraction: number) =>
	PAD.left + (spread(fraction) / MAX) * (W - PAD.left - PAD.right);
const y = (score: number) =>
	PAD.top + (1 - score / 100) * (H - PAD.top - PAD.bottom);
const pct = (fraction: number) => `${+(fraction * 100).toFixed(1)}%`;

export function PruneChart({
	curves,
	fraction,
}: {
	curves: Partial<Record<RegularizationType, PruneCurve>>;
	fraction: number;
}) {
	const shown = KINDS.filter((k) => curves[k.kind]);
	return (
		<figure className="m-0">
			<svg
				viewBox={`0 0 ${W} ${H}`}
				role="img"
				aria-labelledby="prune-title"
				className="w-full"
			>
				<title id="prune-title">
					Real score as connections are removed. Lines for plain, L1 and L2
					runs.
				</title>
				{[0, 25, 50, 75, 100].map((s) => (
					<g key={s} className="text-[8px]" fill="#94a3b8">
						<line
							x1={PAD.left}
							x2={W - PAD.right}
							y1={y(s)}
							y2={y(s)}
							stroke="#1e293b"
						/>
						<text x={PAD.left - 4} y={y(s) + 3} textAnchor="end">
							{s}
						</text>
					</g>
				))}
				{TICKS.map((t) => (
					<text
						key={t}
						x={x(t)}
						y={H - 14}
						textAnchor="middle"
						fontSize="8"
						fill="#94a3b8"
					>
						{pct(t)}
					</text>
				))}
				<text
					x={W / 2}
					y={H - 2}
					textAnchor="middle"
					fontSize="8"
					fill="#94a3b8"
				>
					Connections removed
				</text>
				<line
					x1={x(fraction)}
					x2={x(fraction)}
					y1={PAD.top}
					y2={H - PAD.bottom}
					stroke="#64748b"
					strokeDasharray="2 2"
				/>
				{shown.map((k) => (
					<polyline
						key={k.kind}
						fill="none"
						stroke={k.stroke}
						strokeWidth="1.5"
						strokeDasharray={k.dash}
						points={curves[k.kind]!.points.map(
							(p) => `${x(p.fraction)},${y(p.score)}`,
						).join(" ")}
					/>
				))}
			</svg>
			<figcaption className="flex gap-3 text-[10px] text-slate-400">
				{KINDS.map((k) => (
					<span
						key={k.kind}
						style={{ color: curves[k.kind] ? k.stroke : undefined }}
					>
						{k.label}
						{curves[k.kind] ? "" : " (not run)"}
					</span>
				))}
			</figcaption>
			<p className="sr-only">
				Real score by share of connections removed.{" "}
				{shown
					.map(
						(k) =>
							`${k.label}: ${curves[k.kind]!.points.map((p) => `${pct(p.fraction)} ${p.score}%`).join(", ")}.`,
					)
					.join(" ")}
			</p>
		</figure>
	);
}
