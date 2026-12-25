"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { loadBestReal } from "@/lib/best-real";
import { useTrainingStore } from "@/stores/training-store";
import { getTrainingWorker } from "@/workers/training.api";

function percent(value: number | null): string {
	return value === null ? "–" : `${value.toFixed(1)}%`;
}

export function ScorePanel() {
	const datasetId = useTrainingStore((s) => s.datasetId);
	const status = useTrainingStore((s) => s.status);
	const drawn = useTrainingStore((s) => s.drawnScore);
	const real = useTrainingStore((s) => s.realScore);
	const best = useTrainingStore((s) => s.bestReal);
	const sealed = useTrainingStore((s) => s.sealedScore);
	const runId = useTrainingStore((s) => s.runId);
	const runDataset = useTrainingStore((s) => s.runDataset);
	const [scoring, setScoring] = useState<number | null>(null); // the run being scored

	useEffect(() => {
		const saved = loadBestReal();
		if (saved > 0) useTrainingStore.getState().setBestReal(saved);
	}, []);

	if (datasetId !== "drawn") return null;

	async function finalScore() {
		setScoring(runId);
		try {
			const score = await getTrainingWorker().api.scoreSealed();
			const store = useTrainingStore.getState();
			// The answer belongs to the run it was asked for, not to a newer one.
			if (store.runId === runId) store.setSealedScore(score);
		} finally {
			setScoring((run) => (run === runId ? null : run));
		}
	}

	return (
		<section
			aria-label="Scores"
			className="border-b border-slate-800 p-3 flex flex-col gap-2"
		>
			<div className="grid grid-cols-2 gap-2" aria-live="polite">
				<div data-testid="drawn-score">
					<p className="text-[10px] text-slate-400">Drawn digits</p>
					<p className="text-xl font-mono text-slate-100">{percent(drawn)}</p>
				</div>
				<div data-testid="real-score">
					<p className="text-[10px] text-slate-400">Real handwriting</p>
					<p className="text-xl font-mono text-slate-100">{percent(real)}</p>
				</div>
			</div>
			<p className="text-[10px] text-slate-400">
				Drawn: 1,000 fresh digits from the same pen. Real: 1,000 scans of real
				handwriting. It trains on neither.
				{best !== null && (
					<>
						{" "}
						Number to beat, your best real score:{" "}
						<b className="text-slate-200">{percent(best)}</b>.
					</>
				)}
			</p>
			<div className="flex items-center gap-2">
				<Button
					variant="secondary"
					size="sm"
					disabled={
						status !== "complete" ||
						runDataset !== "drawn" ||
						scoring === runId ||
						sealed !== null
					}
					onClick={finalScore}
				>
					Final score
				</Button>
				<span data-testid="sealed-score" className="text-xs text-slate-300">
					{sealed === null
						? "Sealed set: not scored"
						: `Sealed set: ${percent(sealed)}`}
				</span>
			</div>
			<p className="text-[10px] text-slate-400">
				The sealed set is 1,797 scans from 13 other writers. It is scored only
				when you press the button.
			</p>
		</section>
	);
}
