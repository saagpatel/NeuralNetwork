"use client";

import {
	useEffect,
	useRef,
	useSyncExternalStore,
	type ReactNode,
	type RefObject,
} from "react";

const PHONE = "(max-width: 1023.98px)"; // below Tailwind's lg

/** True when side panels open as drawers over the page. */
export function usePhone(): boolean {
	return useSyncExternalStore(
		(changed) => {
			const query = window.matchMedia(PHONE);
			query.addEventListener("change", changed);
			return () => query.removeEventListener("change", changed);
		},
		() => window.matchMedia(PHONE).matches,
		() => false,
	);
}

interface SidePanelProps {
	/** From usePhone, asked once by the page so that all of it changes together. */
	phone: boolean;
	side: "left" | "right";
	label: string;
	open: boolean;
	onClose(): void;
	/** The header button that opens this panel. It gets the focus back. */
	opener: RefObject<HTMLButtonElement | null>;
	children: ReactNode;
}

/** A column beside the network on a wide screen, a drawer over it on a phone. */
export function SidePanel(props: SidePanelProps) {
	const { phone, side, label, open, onClose, opener, children } = props;
	const panel = useRef<HTMLElement>(null);
	const closeButton = useRef<HTMLButtonElement>(null);
	const drawer = phone && open;

	useEffect(() => {
		if (!drawer) return;
		const [aside, back] = [panel.current, opener.current];
		closeButton.current?.focus();
		return () => {
			// Leave the focus alone if it already moved somewhere else.
			const at = document.activeElement;
			if (!at || at === document.body || aside?.contains(at)) back?.focus();
		};
	}, [drawer, opener]);

	// Listen everywhere: a tap on plain text leaves the focus outside the drawer.
	useEffect(() => {
		if (!drawer) return;
		const onKey = (e: KeyboardEvent) => {
			// A menu or the tour that used this Escape for itself says so.
			if (e.key === "Escape" && !e.defaultPrevented) onClose();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	});

	return (
		<>
			{open && (
				<div
					className="absolute inset-0 bg-black/50 z-20 lg:hidden"
					onClick={onClose}
				/>
			)}
			<aside
				ref={panel}
				aria-label={label}
				inert={!open}
				className={[
					"flex flex-col border-slate-800 overflow-y-auto flex-shrink-0",
					"transition-all duration-200 ease-in-out",
					"max-lg:absolute max-lg:inset-y-0 max-lg:z-30 max-lg:bg-slate-950",
					side === "left"
						? "border-r max-lg:left-0"
						: "border-l max-lg:right-0",
					!open ? "w-0 overflow-hidden" : side === "left" ? "w-72" : "w-80",
				].join(" ")}
			>
				<div className="sticky top-0 z-10 flex justify-end bg-slate-950 border-b border-slate-800 p-2 lg:hidden">
					<button
						ref={closeButton}
						type="button"
						aria-label={`Close ${label.toLowerCase()}`}
						onClick={onClose}
						className="px-3 py-1.5 rounded text-xs text-slate-200 bg-slate-800 hover:bg-slate-700"
					>
						Close
					</button>
				</div>
				{children}
			</aside>
		</>
	);
}
