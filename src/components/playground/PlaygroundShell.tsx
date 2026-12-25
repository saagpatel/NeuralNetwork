"use client";

import { useEffect, useRef, useState } from "react";
import { TUTORIALS } from "@/constants/tutorials";
import { useResultsFit } from "@/lib/run-setup";
import { readStored } from "@/lib/storage";
import { encodeState, setHashParam } from "@/lib/url-state";
import { useArchitectureStore } from "@/stores/architecture-store";
import { useTrainingStore } from "@/stores/training-store";
import type { RightPanelTab } from "@/stores/ui-store";
import { useUIStore } from "@/stores/ui-store";
import {
	getTrainingWorker,
	terminateTrainingWorker,
} from "@/workers/training.api";
// Plain imports: a tab loaded on demand would crash the page when offline.
import { ActivationViewer } from "./ActivationViewer";
import { ConfusionMatrix } from "./ConfusionMatrix";
import { DatasetSelector } from "./DatasetSelector";
import { DrawnSettings } from "./DrawnSettings";
import { HyperparamPanel } from "./HyperparamPanel";
import { LossCurveChart } from "./LossCurveChart";
import { NetworkArchitect } from "./NetworkArchitect";
import { NetworkCanvas } from "./NetworkCanvas";
import { KIND_NAMES, PrunePanel } from "./PrunePanel";
import { ScorePanel } from "./ScorePanel";
import { SharedConfigHydrator } from "./SharedConfigHydrator";
import { SidePanel, usePhone } from "./SidePanel";
import { TrainingControls } from "./TrainingControls";
import { TutorialOverlay } from "./TutorialOverlay";

const CHANGED =
	"You changed the network or dataset after the last run. Train to get new results, or change it back to see the old ones.";

export function PlaygroundShell() {
	const darkMode = useUIStore((s) => s.darkMode);
	const toggleDarkMode = useUIStore((s) => s.toggleDarkMode);
	const architectColumn = useUIStore((s) => s.architectPanelOpen);
	const toggleArchitectPanel = useUIStore((s) => s.toggleArchitectPanel);
	const metricsColumn = useUIStore((s) => s.metricsPanelOpen);
	const toggleMetricsPanel = useUIStore((s) => s.toggleMetricsPanel);
	const rightPanelTab = useUIStore((s) => s.rightPanelTab);
	const setRightPanelTab = useUIStore((s) => s.setRightPanelTab);
	const setActiveTutorial = useUIStore((s) => s.setActiveTutorial);

	const layers = useArchitectureStore((s) => s.layers);
	const inputShape = useArchitectureStore((s) => s.inputShape);
	const datasetId = useTrainingStore((s) => s.datasetId);
	const trainingConfig = useTrainingStore((s) => s.trainingConfig);
	const runId = useTrainingStore((s) => s.runId);
	const comparing = useTrainingStore((s) => s.comparing);
	const fits = useResultsFit();

	const [shareToast, setShareToast] = useState(false);
	const [shareError, setShareError] = useState<string | null>(null);
	const [tutorialMenuOpen, setTutorialMenuOpen] = useState(false);

	const TABS: { id: RightPanelTab; label: string }[] = [
		{ id: "loss", label: "Loss" },
		{ id: "confusion", label: "Confusion" },
		{ id: "activations", label: "Activations" },
		{ id: "prune", label: "Prune" },
	];

	// A wide screen shows both panels as columns. A phone starts with neither,
	// so the network shows, and opens one at a time as a drawer.
	const phone = usePhone();
	const [drawer, setDrawer] = useState<"architect" | "metrics" | null>(null);
	if (!phone && drawer) setDrawer(null); // a drawer does not come back by itself
	const architectPanelOpen = phone ? drawer === "architect" : architectColumn;
	const metricsPanelOpen = phone ? drawer === "metrics" : metricsColumn;
	const architectOpener = useRef<HTMLButtonElement>(null);
	const metricsOpener = useRef<HTMLButtonElement>(null);
	const tutorialOpener = useRef<HTMLButtonElement>(null);

	function togglePanel(panel: "architect" | "metrics") {
		if (phone) setDrawer(drawer === panel ? null : panel);
		else if (panel === "architect") toggleArchitectPanel();
		else toggleMetricsPanel();
	}

	// Load the training worker now, so Train still works if the network drops.
	useEffect(() => {
		getTrainingWorker();
		return () => {
			terminateTrainingWorker();
		};
	}, []);

	// Sync dark mode class on <html>
	useEffect(() => {
		document.documentElement.classList.toggle("dark", darkMode);
	}, [darkMode]);

	// Hydrate dark mode preference from localStorage on mount
	useEffect(() => {
		const saved = readStored("darkMode");
		if (saved === null) return;
		const shouldBeDark = saved === "true";
		if (useUIStore.getState().darkMode !== shouldBeDark) {
			useUIStore.getState().toggleDarkMode();
		}
	}, []);

	// Arrow keys move between the result tabs, as a screen reader expects.
	function handleTabKeys(e: React.KeyboardEvent) {
		const at = TABS.findIndex((t) => t.id === rightPanelTab);
		const last = TABS.length - 1;
		const next = {
			ArrowRight: at >= last ? 0 : at + 1,
			ArrowLeft: at <= 0 ? last : at - 1,
			Home: 0,
			End: last,
		}[e.key];
		if (next === undefined) return;
		e.preventDefault();
		setRightPanelTab(TABS[next].id);
		document.getElementById(`tab-${TABS[next].id}`)?.focus();
	}

	async function handleShare() {
		setShareError(null);
		setHashParam(
			"config",
			encodeState({ layers, inputShape, datasetId, trainingConfig }),
		);
		try {
			await navigator.clipboard.writeText(window.location.href);
			setShareToast(true);
			setTimeout(() => setShareToast(false), 2000);
		} catch (error) {
			console.warn("Could not copy the share link", error);
			setShareError("Could not copy link. Copy it from the address bar.");
		}
	}

	return (
		<div className="flex flex-col h-screen bg-slate-950 text-slate-100 overflow-hidden">
			<SharedConfigHydrator />
			{/* Outside the panels: news inside a closed panel is not read out. */}
			<p role="status" className="sr-only">
				{comparing !== null
					? `Comparison: training ${KIND_NAMES[comparing]}, ${Object.keys(KIND_NAMES).indexOf(comparing) + 1} of 3.`
					: !fits && CHANGED}
			</p>
			{/* Header */}
			<header className="flex items-center justify-between px-4 h-12 border-b border-slate-800 flex-shrink-0">
				<div className="flex items-center gap-3">
					<button
						type="button"
						ref={architectOpener}
						onClick={() => togglePanel("architect")}
						aria-expanded={architectPanelOpen}
						aria-label={
							architectPanelOpen
								? "Hide dataset and network"
								: "Show dataset and network"
						}
						className="p-1.5 rounded hover:bg-slate-800 transition-colors text-slate-400 hover:text-slate-200"
						title={
							architectPanelOpen
								? "Hide dataset and network"
								: "Show dataset and network"
						}
					>
						<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
							<rect x="1" y="2" width="5" height="12" rx="1" />
							<rect x="8" y="2" width="7" height="5" rx="1" />
							<rect x="8" y="9" width="7" height="5" rx="1" />
						</svg>
					</button>
					<h1 className="text-sm font-semibold tracking-tight text-slate-100">
						Neural Network Playground
					</h1>
				</div>
				<div className="flex items-center gap-2">
					{/* Tutorial button */}
					<div
						className="relative"
						onKeyDown={(e) => {
							if (e.key !== "Escape" || !tutorialMenuOpen) return;
							e.preventDefault(); // used here, so an open drawer stays
							setTutorialMenuOpen(false);
							tutorialOpener.current?.focus();
						}}
					>
						<button
							ref={tutorialOpener}
							type="button"
							onClick={() => setTutorialMenuOpen((v) => !v)}
							aria-expanded={tutorialMenuOpen}
							aria-label="Guided tutorials"
							className="p-1.5 rounded hover:bg-slate-800 transition-colors text-slate-400 hover:text-slate-200"
							title="Guided tutorials"
						>
							<svg
								width="16"
								height="16"
								viewBox="0 0 16 16"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.5"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d="M2 3h12v9H2zM5 3V1M11 3V1M2 7h12" />
							</svg>
						</button>
						{tutorialMenuOpen && (
							<div className="absolute right-0 top-full mt-1 w-56 bg-slate-900 border border-slate-700 rounded-lg shadow-xl z-50 overflow-hidden">
								<div className="px-3 py-2 border-b border-slate-800">
									<p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">
										Guided Tutorials
									</p>
								</div>
								{TUTORIALS.map((t) => (
									<button
										key={t.id}
										type="button"
										onClick={() => {
											setActiveTutorial(t.id);
											setTutorialMenuOpen(false);
										}}
										className="focus-inside w-full text-left px-3 py-2.5 hover:bg-slate-800 transition-colors"
									>
										<p className="text-xs font-medium text-slate-200">
											{t.title}
										</p>
										<p className="text-[10px] text-slate-400 mt-0.5">
											{t.description}
										</p>
									</button>
								))}
							</div>
						)}
					</div>

					{/* Share button */}
					<div className="relative">
						<button
							type="button"
							onClick={handleShare}
							aria-label="Copy share link"
							className="p-1.5 rounded hover:bg-slate-800 transition-colors text-slate-400 hover:text-slate-200"
							title="Copy share link"
						>
							<svg
								width="16"
								height="16"
								viewBox="0 0 16 16"
								fill="none"
								stroke="currentColor"
								strokeWidth="1.5"
								strokeLinecap="round"
								strokeLinejoin="round"
							>
								<path d="M10 3a2 2 0 1 0 0-2M6 8a2 2 0 1 0 0-2M10 13a2 2 0 1 0 0-2M3.5 7l9-4M3.5 9l9 4" />
							</svg>
						</button>
						<div role="status">
							{shareToast && (
								<div className="absolute right-0 top-full mt-1 px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-slate-300 whitespace-nowrap z-50">
									Link copied!
								</div>
							)}
						</div>
						{shareError && (
							<span role="alert" className="text-xs text-red-400">
								{shareError}
							</span>
						)}
					</div>

					{/* Metrics panel toggle */}
					<button
						type="button"
						ref={metricsOpener}
						onClick={() => togglePanel("metrics")}
						aria-expanded={metricsPanelOpen}
						aria-label={
							metricsPanelOpen
								? "Hide scores and results"
								: "Show scores and results"
						}
						className="p-1.5 rounded hover:bg-slate-800 transition-colors text-slate-400 hover:text-slate-200"
						title={
							metricsPanelOpen
								? "Hide scores and results"
								: "Show scores and results"
						}
					>
						<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
							<path
								d="M1 12 L4 8 L7 10 L10 5 L13 7 L15 3"
								stroke="currentColor"
								strokeWidth="1.5"
								fill="none"
								strokeLinecap="round"
								strokeLinejoin="round"
							/>
						</svg>
					</button>

					{/* Dark mode toggle */}
					<button
						type="button"
						onClick={toggleDarkMode}
						aria-label={
							darkMode ? "Switch to light mode" : "Switch to dark mode"
						}
						className="p-1.5 rounded hover:bg-slate-800 transition-colors text-slate-400 hover:text-slate-200"
						title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
					>
						{darkMode ? (
							<svg
								width="16"
								height="16"
								viewBox="0 0 16 16"
								fill="currentColor"
							>
								<circle cx="8" cy="8" r="3.5" />
								<path
									d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M3.05 12.95l1.06-1.06M11.89 4.11l1.06-1.06"
									stroke="currentColor"
									strokeWidth="1.5"
									strokeLinecap="round"
								/>
							</svg>
						) : (
							<svg
								width="16"
								height="16"
								viewBox="0 0 16 16"
								fill="currentColor"
							>
								<path d="M12 8a5 5 0 1 1-9.9-1.1A4 4 0 0 0 9.1 2.1 5 5 0 0 1 12 8z" />
							</svg>
						)}
					</button>
				</div>
			</header>

			{/* Main area. On a phone the panels open as drawers inside it. */}
			<div className="relative flex flex-1 overflow-hidden">
				<SidePanel
					phone={phone}
					side="left"
					label="Dataset and network"
					open={architectPanelOpen}
					onClose={() => togglePanel("architect")}
					opener={architectOpener}
				>
					<div className="flex flex-col gap-0 min-w-[288px]">
						<DatasetSelector />
						{datasetId === "drawn" && (
							<>
								<div className="border-t border-slate-800" />
								<DrawnSettings />
							</>
						)}
						<div className="border-t border-slate-800" />
						<NetworkArchitect />
						<div className="border-t border-slate-800" />
						<HyperparamPanel />
					</div>
				</SidePanel>

				{/* Center canvas */}
				<main
					inert={phone && drawer !== null}
					className="flex-1 overflow-hidden bg-slate-950"
				>
					<NetworkCanvas />
				</main>

				<SidePanel
					phone={phone}
					side="right"
					label="Scores and results"
					open={metricsPanelOpen}
					onClose={() => togglePanel("metrics")}
					opener={metricsOpener}
				>
					<div className="min-w-[320px] flex flex-col h-full">
						<ScorePanel />
						{/* Tab bar */}
						<div
							role="tablist"
							aria-label="Results"
							onKeyDown={handleTabKeys}
							className="flex border-b border-slate-800 flex-shrink-0"
						>
							{TABS.map((tab) => (
								<button
									key={tab.id}
									id={`tab-${tab.id}`}
									type="button"
									role="tab"
									aria-selected={rightPanelTab === tab.id}
									aria-controls="results-panel"
									tabIndex={rightPanelTab === tab.id ? 0 : -1}
									onClick={() => setRightPanelTab(tab.id)}
									className={[
										"focus-inside px-3 py-2 text-xs transition-colors",
										rightPanelTab === tab.id
											? "text-slate-200 border-b-2 border-blue-500"
											: "text-slate-400 hover:text-slate-200",
									].join(" ")}
								>
									{tab.label}
								</button>
							))}
						</div>
						{/* Tab content */}
						<div
							id="results-panel"
							role="tabpanel"
							aria-labelledby={`tab-${rightPanelTab}`}
							tabIndex={0}
							// On a short screen the drawer scrolls instead of squeezing this away.
							className="focus-inside flex-1 min-h-72 flex flex-col overflow-y-auto"
						>
							{!fits && rightPanelTab !== "prune" && (
								<p className="p-3 text-xs text-amber-300">{CHANGED}</p>
							)}
							<div className="flex-1 min-h-0">
								{fits && rightPanelTab === "loss" && <LossCurveChart />}
								{fits && rightPanelTab === "confusion" && <ConfusionMatrix />}
								{/* A new run starts with a new viewer, so no old sample stays. */}
								{fits && rightPanelTab === "activations" && (
									<ActivationViewer key={runId} />
								)}
								{rightPanelTab === "prune" && <PrunePanel />}
							</div>
						</div>
					</div>
				</SidePanel>
			</div>

			{/* Bottom training controls bar */}
			<footer className="flex-shrink-0 border-t border-slate-800">
				<TrainingControls />
				<p className="px-4 pb-1.5 text-[10px] text-slate-400">
					<a
						className="underline hover:text-slate-200"
						href="https://archive.ics.uci.edu/dataset/80/optical+recognition+of+handwritten+digits"
						target="_blank"
						rel="noreferrer"
					>
						Real digits: UCI Optical Recognition of Handwritten Digits
					</a>
					, E. Alpaydin and C. Kaynak, CC BY 4.0.
				</p>
			</footer>

			<TutorialOverlay opener={tutorialOpener} />
		</div>
	);
}
