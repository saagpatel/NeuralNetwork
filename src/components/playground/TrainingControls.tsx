"use client";

import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { validateArchitecture } from "@/lib/architecture-validator";
import { resetTraining, startTraining, togglePause } from "@/lib/run-training";
import { useArchitectureStore } from "@/stores/architecture-store";
import {
	runPhase,
	settingsLocked,
	useTrainingStore,
} from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";

export function TrainingControls() {
	const status = useTrainingStore((s) => s.status);
	const currentEpoch = useTrainingStore((s) => s.currentEpoch);
	const currentBatch = useTrainingStore((s) => s.currentBatch);
	const totalBatches = useTrainingStore((s) => s.totalBatches);
	const totalEpochs = useTrainingStore((s) => s.totalEpochs);
	const trainingConfig = useTrainingStore((s) => s.trainingConfig);
	const errorMessage = useTrainingStore((s) => s.errorMessage);

	const overfittingMode = useUIStore((s) => s.overfittingMode);
	const toggleOverfittingMode = useUIStore((s) => s.toggleOverfittingMode);

	const layers = useArchitectureStore((s) => s.layers);
	const inputShape = useArchitectureStore((s) => s.inputShape);

	const locked = useTrainingStore(settingsLocked);
	const comparing = useTrainingStore((s) => s.comparing);
	const phase = useTrainingStore(runPhase);
	const isActive = phase === "training" || phase === "paused";
	const handlePlayPause = isActive ? togglePause : startTraining;

	const validationErrors = validateArchitecture(layers, inputShape);
	const hasErrors = validationErrors.some((e) => e.severity === "error");

	const batchProgress = totalBatches > 0 ? currentBatch / totalBatches : 0;

	const STATUS_LABELS: Record<string, string> = {
		idle: "Ready",
		loading: "Loading…",
		training: "Training",
		paused: "Paused",
		complete: "Complete",
		error: "Error",
	};

	const STATUS_COLORS: Record<string, string> = {
		idle: "text-slate-400",
		loading: "text-blue-400",
		training: "text-green-400",
		paused: "text-yellow-400",
		complete: "text-blue-300",
		error: "text-red-400",
	};

	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 min-h-14">
			{errorMessage && (
				<p role="alert" className="text-xs text-red-400">
					Training failed: {errorMessage}
				</p>
			)}
			{/* Play/Pause */}
			<Button
				variant="primary"
				size="md"
				disabled={
					hasErrors ||
					status === "loading" ||
					(!isActive && status === "complete" ? false : false)
				}
				onClick={handlePlayPause}
				title={
					phase === "training"
						? "Pause training"
						: phase === "paused"
							? "Resume training"
							: "Start training"
				}
			>
				{phase === "training" ? (
					<>
						<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
							<rect x="2" y="1" width="3" height="10" rx="0.5" />
							<rect x="7" y="1" width="3" height="10" rx="0.5" />
						</svg>
						Pause
					</>
				) : phase === "paused" ? (
					<>
						<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
							<path d="M2 1.5l9 4.5-9 4.5V1.5z" />
						</svg>
						Resume
					</>
				) : (
					<>
						<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
							<path d="M2 1.5l9 4.5-9 4.5V1.5z" />
						</svg>
						Train
					</>
				)}
			</Button>

			{/* Reset */}
			<Button
				variant="secondary"
				size="md"
				disabled={status === "idle"}
				onClick={resetTraining}
				title="Reset training"
			>
				Reset
			</Button>

			<div className="w-px h-6 bg-slate-800" />

			{/* Epoch / batch progress */}
			<div className="flex items-center gap-2 min-w-0">
				<span className="text-xs text-slate-400 whitespace-nowrap">
					Epoch{" "}
					<span className="font-mono text-slate-200">
						{currentEpoch + 1}/
						{status === "idle" ? trainingConfig.epochs : totalEpochs}
					</span>
				</span>
				<div className="w-24 h-1.5 bg-slate-800 rounded overflow-hidden">
					<div
						className="h-full bg-blue-500 transition-all duration-100"
						style={{ width: `${batchProgress * 100}%` }}
					/>
				</div>
				<span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
					{currentBatch}/{totalBatches}
				</span>
			</div>

			<div className="w-px h-6 bg-slate-800" />

			{/* Overfitting mode toggle */}
			<Tooltip content="Limit training to 500 samples for 50 epochs to demonstrate overfitting">
				<button
					type="button"
					onClick={toggleOverfittingMode}
					disabled={locked}
					aria-pressed={overfittingMode}
					className={[
						"px-2 py-1 rounded text-xs border transition-colors",
						overfittingMode
							? "border-orange-500 bg-orange-500/15 text-orange-300"
							: "border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200",
						locked ? "opacity-40 cursor-not-allowed" : "",
					]
						.filter(Boolean)
						.join(" ")}
				>
					Overfit demo
				</button>
			</Tooltip>

			<div className="ml-auto">
				<span
					role="status"
					className={`text-xs font-medium ${STATUS_COLORS[phase] ?? "text-slate-400"}`}
				>
					{/* One word for all three runs, not "Complete" after each. */}
					{comparing && phase !== "paused"
						? "Comparing"
						: (STATUS_LABELS[phase] ?? phase)}
				</span>
			</div>

			{/* Validation error hint */}
			{hasErrors && (
				<span className="text-xs text-red-400">
					Fix architecture errors first
				</span>
			)}
		</div>
	);
}
