"use client";

import { useEffect, useRef } from "react";
import { Slider } from "@/components/ui/Slider";
import { drawParamsOf, inkToFloats } from "@/lib/drawn-dataset";
import { DIGIT_SIZE, generateDrawnSet } from "@/lib/drawn-digits";
import { scoringSet } from "@/lib/scoring";
import { useTrainingStore } from "@/stores/training-store";

const CELL = 26;

/** Paint 10 digits (floats 0..1, 784 each) as one row of the preview. */
function paintRow(
	ctx: CanvasRenderingContext2D,
	floats: Float32Array,
	row: number,
) {
	const tile = document.createElement("canvas");
	tile.width = tile.height = DIGIT_SIZE;
	const tileCtx = tile.getContext("2d");
	if (!tileCtx) return;
	for (let n = 0; n < 10; n++) {
		const img = tileCtx.createImageData(DIGIT_SIZE, DIGIT_SIZE);
		for (let i = 0; i < DIGIT_SIZE * DIGIT_SIZE; i++) {
			const v = Math.round(floats[n * 784 + i] * 255);
			img.data.set([v, v, v, 255], i * 4);
		}
		tileCtx.putImageData(img, 0, 0);
		ctx.drawImage(tile, n * CELL, row * CELL, CELL, CELL);
	}
}

export function DrawnSettings() {
	const config = useTrainingStore((s) => s.trainingConfig);
	const status = useTrainingStore((s) => s.status);
	const update = useTrainingStore((s) => s.updateTrainingConfig);
	const canvas = useRef<HTMLCanvasElement>(null);
	const disabled = status === "training" || status === "loading";
	const { wobble, slant, thickness } = drawParamsOf(config);
	const seed = config.seed ?? 1;

	useEffect(() => {
		const ctx = canvas.current?.getContext("2d");
		if (!ctx) return;
		ctx.fillStyle = "#0f172a";
		ctx.fillRect(0, 0, 10 * CELL, 2 * CELL);
		const drawn = generateDrawnSet(10, seed, { wobble, slant, thickness });
		paintRow(ctx, inkToFloats(drawn.images), 0);
		let stale = false;
		import("@/lib/real-digits-visible").then(({ VISIBLE_PACK }) => {
			const real = scoringSet("visible", VISIBLE_PACK);
			if (!stale) paintRow(ctx, real.images.subarray(0, 7840), 1);
		});
		return () => {
			stale = true;
		};
	}, [seed, wobble, slant, thickness]);

	return (
		<div className="p-3 flex flex-col gap-3">
			<p className="text-xs font-medium text-slate-400 uppercase tracking-wider">
				Pen
			</p>
			<canvas
				ref={canvas}
				width={10 * CELL}
				height={2 * CELL}
				className="rounded border border-slate-700"
				role="img"
				aria-label="Top row: ten digits drawn with these pen settings. Bottom row: ten real digits for comparison."
			/>
			<Slider
				label="Wobble"
				value={wobble}
				min={0}
				max={1}
				step={0.05}
				disabled={disabled}
				format={(v) => v.toFixed(2)}
				onChange={(v) => update({ wobble: v })}
			/>
			<Slider
				label="Slant"
				value={slant}
				min={-0.5}
				max={0.5}
				step={0.05}
				disabled={disabled}
				format={(v) => v.toFixed(2)}
				onChange={(v) => update({ slant: v })}
			/>
			<Slider
				label="Thickness"
				value={thickness}
				min={0.6}
				max={1.6}
				step={0.1}
				disabled={disabled}
				format={(v) => `${v.toFixed(1)}x`}
				onChange={(v) => update({ thickness: v })}
			/>
			<p className="text-[10px] text-slate-400">
				These change the digits it draws: 6,000 to train on and 1,000 for the
				drawn score. Seed {seed}.
			</p>
		</div>
	);
}
