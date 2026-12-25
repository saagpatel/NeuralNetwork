"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { TUTORIALS } from "@/constants/tutorials";
import { useArchitectureStore } from "@/stores/architecture-store";
import { settingsLocked, useTrainingStore } from "@/stores/training-store";
import { useUIStore } from "@/stores/ui-store";

interface TutorialOverlayProps {
	/** The button that opens the tour menu. It gets the focus back. */
	opener: RefObject<HTMLButtonElement | null>;
}

export function TutorialOverlay({ opener }: TutorialOverlayProps) {
	const activeTutorialId = useUIStore((s) => s.activeTutorialId);
	const tutorialStep = useUIStore((s) => s.tutorialStep);
	const setTutorialStep = useUIStore((s) => s.setTutorialStep);
	const setActiveTutorial = useUIStore((s) => s.setActiveTutorial);
	const setRightPanelTab = useUIStore((s) => s.setRightPanelTab);
	const overfittingMode = useUIStore((s) => s.overfittingMode);
	const toggleOverfittingMode = useUIStore((s) => s.toggleOverfittingMode);
	const applyPreset = useArchitectureStore((s) => s.applyPreset);

	const locked = useTrainingStore(settingsLocked);
	const [done, setDone] = useState(""); // the step whose changes were made last

	const tutorial = TUTORIALS.find((t) => t.id === activeTutorialId);
	const step = tutorial?.steps[tutorialStep];
	const here = step ? `${activeTutorialId}/${tutorialStep}` : "";
	const [held, setHeld] = useState(""); // the step that had to wait for a run
	// A step that changes settings waits while a run has them locked. After the
	// run it waits for Next, so the new results stay until they were seen.
	const waits =
		(locked || here === held) &&
		here !== done &&
		Boolean(step?.presetId || step?.enableOverfitting);

	useEffect(() => {
		setHeld(waits ? here : "");
		if (waits || here === done) return;
		setDone(here);
		if (!step) return;

		if (step.presetId) {
			applyPreset(step.presetId);
		}

		if (step.switchTab) {
			setRightPanelTab(step.switchTab);
		}

		if (step.enableOverfitting && !overfittingMode) {
			toggleOverfittingMode();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [here, waits]);

	const box = useRef<HTMLDivElement>(null);
	const open = step !== undefined;

	// Choosing a tour moves the focus into it, closing it moves the focus back.
	useEffect(() => {
		if (!open) return;
		const back = opener.current;
		box.current?.focus();
		return () => {
			if (document.activeElement === document.body) back?.focus();
		};
	}, [open, opener]);

	// A button that switched off with this step may have dropped the focus.
	useEffect(() => {
		if (document.activeElement === document.body) box.current?.focus();
	}, [here, waits]);

	if (!tutorial || !step) return null;

	const isLast = tutorialStep === tutorial.steps.length - 1;
	let { title, body } = step;
	if (waits) {
		title = locked ? "Waiting for your run" : "Your run is over";
		body = locked
			? "The next step changes the network or the settings. Press Next when your run ends, or press Reset first."
			: "The next step changes the network or the settings. Look at your results, then press Next.";
	}

	return (
		<div
			role="dialog"
			aria-label={tutorial.title}
			ref={box}
			tabIndex={-1}
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				e.preventDefault(); // used here, so an open drawer stays
				setActiveTutorial(null);
			}}
			className="fixed bottom-4 right-4 w-80 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50"
		>
			<div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
				<span className="text-xs font-medium text-slate-300">
					{tutorial.title}
				</span>
				<div className="flex items-center gap-3">
					<span className="text-[10px] text-slate-400">
						{tutorialStep + 1}/{tutorial.steps.length}
					</span>
					<button
						type="button"
						onClick={() => setActiveTutorial(null)}
						aria-label="Close tutorial"
						className="text-slate-400 hover:text-slate-200 transition-colors"
					>
						<svg
							width="14"
							height="14"
							viewBox="0 0 14 14"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeLinecap="round"
						>
							<path d="M1 1l12 12M13 1L1 13" />
						</svg>
					</button>
				</div>
			</div>
			<div aria-live="polite" className="px-4 py-3">
				<p className="text-xs font-semibold text-slate-200 mb-1">{title}</p>
				<p className="text-xs text-slate-400 leading-relaxed">{body}</p>
			</div>
			<div className="flex items-center justify-between px-4 py-3 border-t border-slate-800">
				<button
					type="button"
					onClick={() => setTutorialStep(tutorialStep - 1)}
					disabled={tutorialStep === 0}
					className="text-xs text-slate-400 hover:text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
				>
					Back
				</button>
				<div className="flex gap-1">
					{tutorial.steps.map((_, i) => (
						<div
							key={i}
							className={`w-1.5 h-1.5 rounded-full transition-colors ${
								i === tutorialStep ? "bg-blue-500" : "bg-slate-700"
							}`}
						/>
					))}
				</div>
				<button
					type="button"
					onClick={() => {
						if (waits) setHeld("");
						else if (isLast) setActiveTutorial(null);
						else setTutorialStep(tutorialStep + 1);
					}}
					disabled={waits && locked}
					className="text-xs text-blue-400 hover:text-blue-300 disabled:opacity-30 disabled:cursor-not-allowed font-medium transition-colors"
				>
					{isLast && !waits ? "Finish" : "Next"}
				</button>
			</div>
		</div>
	);
}
