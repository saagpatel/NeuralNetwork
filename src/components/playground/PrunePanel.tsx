"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Slider } from "@/components/ui/Slider";
import { compareRegularizers } from "@/lib/run-training";
import { useTrainingStore } from "@/stores/training-store";
import { getTrainingWorker } from "@/workers/training.api";
import { PruneChart } from "./PruneChart";

export function PrunePanel() {
	const datasetId = useTrainingStore((s) => s.datasetId);
	const runDataset = useTrainingStore((s) => s.runDataset);
	const status = useTrainingStore((s) => s.status);
	const fraction = useTrainingStore((s) => s.pruneFraction);
	const pruned = useTrainingStore((s) => s.pruned);
	const curves = useTrainingStore((s) => s.pruneCurves);
	const busy = useRef(false);

	const ready =
		status === "complete" && datasetId === "drawn" && runDataset === "drawn";
	const running = status === "training" || status === "loading";

	// One check at a time. If the slider moves meanwhile, only the last value runs next.
	async function cut(next: number) {
		const store = useTrainingStore.getState;
		store().setPruneFraction(next);
		if (busy.current) return;
		busy.current = true;
		try {
			while (store().status === "complete") {
				const { runId, pruneFraction } = store();
				const [reading] =
					(await getTrainingWorker().api.pruneScores([pruneFraction])) ?? [];
				// A reading of an older run says nothing about this one.
				if (store().runId !== runId) continue;
				if (reading) store().setPruned(reading);
				if (store().pruneFraction === pruneFraction) return;
			}
		} finally {
			busy.current = false;
		}
	}

	return (
		<div className="p-3 flex flex-col gap-3 overflow-y-auto h-full">
			<p className="text-xs font-medium text-slate-400 uppercase tracking-wider">
				Prune
			</p>
			<p className="text-[10px] text-slate-400">
				Cut the weakest connections and see if it still reads. The slider
				removes kernel weights from the smallest up, across all layers. Biases
				stay.
			</p>
			<Slider
				label="Connections removed"
				value={fraction}
				min={0}
				max={0.995}
				step={0.005}
				disabled={!ready}
				format={(v) => `${+(v * 100).toFixed(1)}%`}
				onChange={cut}
			/>
			<p
				className="text-xs text-slate-300"
				aria-live="polite"
				data-testid="prune-readout"
			>
				{ready && pruned
					? `Kept ${pruned.kept.toLocaleString("en-US")} of ${pruned.total.toLocaleString("en-US")} connections. Real score ${pruned.score.toFixed(1)}%.`
					: ready
						? "Scoring the network…"
						: "Train on Drawn here to use the slider."}
			</p>
			<PruneChart curves={curves} fraction={fraction} />
			<Button
				variant="secondary"
				size="sm"
				disabled={running || datasetId !== "drawn"}
				onClick={compareRegularizers}
			>
				Train plain, L1 and L2
			</Button>
			<p className="text-[10px] text-slate-400">
				Trains three networks, one after another, with your settings. L1 and L2
				use the rate under Hyperparameters.
			</p>
		</div>
	);
}
