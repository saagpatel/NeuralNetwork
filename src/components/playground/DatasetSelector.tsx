"use client";

import { DATASETS } from "@/constants/datasets";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import type { DatasetId } from "@/types";

const OWN_FILE_IDS: DatasetId[] = ["mnist", "fashion-mnist", "cifar10"];

export function DatasetSelector() {
	const datasetId = useTrainingStore((s) => s.datasetId);
	const status = useTrainingStore((s) => s.status);
	const loadProgress = useTrainingStore((s) => s.datasetLoadProgress);
	const setDataset = useTrainingStore((s) => s.setDataset);
	const setInputShape = useArchitectureStore((s) => s.setInputShape);

	const isTraining = ["loading", "training", "paused"].includes(status);

	function handleSelect(id: DatasetId) {
		if (isTraining) return;
		const meta = DATASETS[id];
		setDataset(id);
		setInputShape(meta.inputShape);
	}

	const renderCard = (id: DatasetId) => {
		const meta = DATASETS[id];
		const isSelected = datasetId === id;
		const disabled = isTraining;
		return (
			<button
				key={id}
				type="button"
				disabled={disabled}
				onClick={() => handleSelect(id)}
				className={[
					"w-full text-left px-3 py-2 rounded border transition-colors",
					isSelected
						? "border-blue-500 bg-blue-500/10"
						: "border-slate-700 bg-slate-900 hover:border-slate-500",
					disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
				]
					.filter(Boolean)
					.join(" ")}
			>
				<div className="flex justify-between items-center">
					<span className="text-xs font-medium text-slate-200">
						{meta.name}
					</span>
					<div className="flex gap-1 items-center">
						<span className="text-[10px] text-slate-400">
							{meta.downloadSizeMB === 0
								? "No download"
								: `${meta.downloadSizeMB} MB`}
						</span>
					</div>
				</div>
				<p className="text-[10px] text-slate-400 mt-0.5 leading-tight">
					{meta.inputShape.join("×")} · {meta.numClasses} classes ·{" "}
					{meta.trainSize.toLocaleString("en-US")} train
				</p>
			</button>
		);
	};

	return (
		<div className="p-3">
			<p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">
				Dataset
			</p>
			<div className="flex flex-col gap-1.5">
				{renderCard("drawn")}
				<details className="mt-1" open={OWN_FILE_IDS.includes(datasetId)}>
					<summary className="text-[10px] text-slate-400 cursor-pointer">
						Add your own files
					</summary>
					<p className="text-[10px] text-slate-400 my-1.5 leading-tight">
						These three need files you host yourself. See the README.
					</p>
					<div className="flex flex-col gap-1.5">
						{OWN_FILE_IDS.map(renderCard)}
					</div>
				</details>
			</div>

			{/* Dataset load progress bar */}
			{status === "loading" && loadProgress > 0 && loadProgress < 1 && (
				<div className="mt-2">
					<div className="flex justify-between text-[10px] text-slate-400 mb-1">
						<span>Downloading dataset…</span>
						<span>{Math.round(loadProgress * 100)}%</span>
					</div>
					<div className="h-1 bg-slate-800 rounded overflow-hidden">
						<div
							className="h-full bg-blue-500 transition-all duration-100"
							style={{ width: `${loadProgress * 100}%` }}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
