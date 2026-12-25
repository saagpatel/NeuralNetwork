"use client";

import { useRef } from "react";
import { Slider } from "@/components/ui/Slider";
import { setupKey, setupOf, useResultsFit } from "@/lib/run-setup";
import { messageOf } from "@/lib/run-training";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { getTrainingWorker } from "@/workers/training.api";
import { PruneChart } from "./PruneChart";

const GONE = "The trained network is gone. Train again.";

export function PrunePanel() {
	const datasetId = useTrainingStore((s) => s.datasetId);
	const fits = useResultsFit(); // the slider cuts the network that was trained
	const status = useTrainingStore((s) => s.status);
	const fraction = useTrainingStore((s) => s.pruneFraction);
	const pruned = useTrainingStore((s) => s.pruned);
	const pruneError = useTrainingStore((s) => s.pruneError);
	const curves = useTrainingStore((s) => s.pruneCurves);
	const pruneSetup = useTrainingStore((s) => s.pruneSetup);
	const trainingConfig = useTrainingStore((s) => s.trainingConfig);
	const layers = useArchitectureStore((s) => s.layers);
	const inputShape = useArchitectureStore((s) => s.inputShape);
	const overfittingMode = useUIStore((s) => s.overfittingMode);
	// Curves made with other settings do not compare with what would run now.
	const now = {
		layers,
		inputShape,
		datasetId,
		trainingConfig,
		overfittingMode,
	};
	const hidden = setupKey(setupOf(now)) !== pruneSetup;
	const busy = useRef(false);

	const ready = status === "complete" && datasetId === "drawn" && fits;

	// One check at a time. If the slider moves meanwhile, only the last value runs next.
	async function cut(next: number) {
		const store = useTrainingStore.getState;
		store().setPruneFraction(next);
		if (busy.current) return;
		busy.current = true;
		try {
			while (store().status === "complete") {
				const { runId, pruneFraction } = store();
				// False once the slider moved or another run began: then ask again.
				const wanted = () =>
					store().runId === runId && store().pruneFraction === pruneFraction;
				try {
					const { api, failure } = getTrainingWorker();
					const scores = api.pruneScores([pruneFraction]);
					const [reading] = (await Promise.race([scores, failure])) ?? [];
					if (!wanted()) continue;
					// A worker loaded after a failure has never seen this network.
					if (!reading) throw new Error(GONE);
					store().setPruned(reading);
					return;
				} catch (err) {
					if (!wanted()) continue;
					store().setPruneError(messageOf(err));
					return;
				}
			}
		} finally {
			busy.current = false;
		}
	}

	let readout = "Train on Drawn here to use the slider.";
	if (!fits)
		readout =
			"You changed the network or dataset after the last run. Train to prune this one, or change it back to prune the old one.";
	else if (ready && pruned)
		readout = `Kept ${pruned.kept.toLocaleString("en-US")} of ${pruned.total.toLocaleString("en-US")} connections. Real score ${pruned.score.toFixed(1)}%.`;
	else if (ready && !pruneError) readout = "Scoring the network…";
	else if (ready && pruneError !== GONE)
		readout = "Move the slider to try again.";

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
				{readout}
			</p>
			{pruneError && (
				<p role="alert" className="text-xs text-red-400">
					Training finished, but pruning could not be scored: {pruneError}
				</p>
			)}
			<PruneChart curves={curves} hidden={hidden} fraction={fraction} />
		</div>
	);
}
