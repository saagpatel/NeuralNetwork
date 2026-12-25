"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Slider } from "@/components/ui/Slider";
import { setupKey, setupOf, useResultsFit } from "@/lib/run-setup";
import { compareRegularizers } from "@/lib/run-training";
import { useArchitectureStore } from "@/stores/architecture-store";
import { settingsLocked, useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";
import { getTrainingWorker } from "@/workers/training.api";
import { PruneChart } from "./PruneChart";

const KIND_NAMES = { none: "plain", l1: "L1", l2: "L2" };

export function PrunePanel() {
	const datasetId = useTrainingStore((s) => s.datasetId);
	const fits = useResultsFit(); // the slider cuts the network that was trained
	const status = useTrainingStore((s) => s.status);
	const fraction = useTrainingStore((s) => s.pruneFraction);
	const pruned = useTrainingStore((s) => s.pruned);
	const pruneError = useTrainingStore((s) => s.pruneError);
	const comparing = useTrainingStore((s) => s.comparing);
	const locked = useTrainingStore(settingsLocked);
	const allCurves = useTrainingStore((s) => s.pruneCurves);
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
	const curves = setupKey(setupOf(now)) === pruneSetup ? allCurves : {};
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
				const { api, failure } = getTrainingWorker();
				const scores = api.pruneScores([pruneFraction]);
				const [reading] = (await Promise.race([scores, failure])) ?? [];
				// A reading of an older run says nothing about this one.
				if (store().runId !== runId) continue;
				if (reading) store().setPruned(reading);
				if (store().pruneFraction === pruneFraction) return;
			}
		} catch (err) {
			store().setPruneError(err instanceof Error ? err.message : String(err));
		} finally {
			busy.current = false;
		}
	}

	return (
		<div className="p-3 flex flex-col gap-3">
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
					: ready && !pruneError
						? "Scoring the network…"
						: "Train on Drawn here to use the slider."}
			</p>
			{pruneError && (
				<p role="alert" className="text-xs text-red-400">
					Training finished, but pruning could not be scored: {pruneError}
				</p>
			)}
			<PruneChart curves={curves} fraction={fraction} />
			<Button
				variant="secondary"
				size="sm"
				disabled={locked || datasetId !== "drawn"}
				onClick={compareRegularizers}
			>
				{comparing === null
					? "Train plain, L1 and L2"
					: `Training ${KIND_NAMES[comparing]}…`}
			</Button>
			<p role="status" className="sr-only">
				{comparing !== null &&
					`Comparison: training ${KIND_NAMES[comparing]}, ${Object.keys(KIND_NAMES).indexOf(comparing) + 1} of 3.`}
			</p>
			<p className="text-[10px] text-slate-400">
				Trains three networks, one after another, with your settings. L1 and L2
				use the rate under Hyperparameters.
			</p>
		</div>
	);
}
