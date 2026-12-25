import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidePanel } from "./SidePanel";

function screenIs(phone: boolean) {
	vi.stubGlobal("matchMedia", () => ({
		matches: phone,
		addEventListener() {},
		removeEventListener() {},
	}));
}

function Page() {
	const [open, setOpen] = useState(false);
	const opener = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button ref={opener} onClick={() => setOpen(true)}>
				Show
			</button>
			<button>Elsewhere</button>
			<SidePanel
				side="right"
				label="Scores and results"
				open={open}
				onClose={() => setOpen(false)}
				opener={opener}
			>
				<button>Inside</button>
			</SidePanel>
		</>
	);
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("SidePanel", () => {
	it("as a drawer, takes the focus and gives it back on close or Escape", () => {
		screenIs(true);
		const page = render(<Page />);
		const show = page.getByText("Show");
		const close = page.getByLabelText("Close scores and results");
		for (const leave of [
			() => fireEvent.click(close),
			() => fireEvent.keyDown(page.getByText("Inside"), { key: "Escape" }),
		]) {
			fireEvent.click(show);
			expect(document.activeElement).toBe(close);
			expect(close.closest("aside")?.hasAttribute("inert")).toBe(false);
			leave();
			expect(document.activeElement).toBe(show);
			expect(close.closest("aside")?.hasAttribute("inert")).toBe(true);
		}
	});

	it("as a column, leaves the focus where it is", () => {
		screenIs(false);
		const page = render(<Page />);
		act(() => page.getByText("Elsewhere").focus());
		fireEvent.click(page.getByText("Show"));
		expect(document.activeElement).toBe(page.getByText("Elsewhere"));
	});
});
