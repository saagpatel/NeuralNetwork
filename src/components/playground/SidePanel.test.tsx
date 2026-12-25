import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { SidePanel } from "./SidePanel";

function Page({ phone }: { phone: boolean }) {
	const [open, setOpen] = useState(false);
	const opener = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button ref={opener} onClick={() => setOpen(true)}>
				Show
			</button>
			<button>Elsewhere</button>
			<SidePanel
				phone={phone}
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

afterEach(cleanup);

describe("SidePanel", () => {
	it("as a drawer, takes the focus and gives it back on close or Escape", () => {
		const page = render(<Page phone />);
		const show = page.getByText("Show");
		const close = page.getByLabelText("Close scores and results");
		for (const leave of [
			() => fireEvent.click(close),
			() => fireEvent.keyDown(page.getByText("Inside"), { key: "Escape" }),
			() => {
				act(() => close.blur()); // as after a tap on plain text
				fireEvent.keyDown(document.body, { key: "Escape" });
			},
		]) {
			fireEvent.click(show);
			expect(document.activeElement).toBe(close);
			expect(close.closest("aside")?.hasAttribute("inert")).toBe(false);
			leave();
			expect(document.activeElement).toBe(show);
			expect(close.closest("aside")?.hasAttribute("inert")).toBe(true);
		}
	});

	it("leaves the focus alone if it already moved out of the drawer", () => {
		const page = render(<Page phone />);
		fireEvent.click(page.getByText("Show"));
		act(() => page.getByText("Elsewhere").focus());
		fireEvent.keyDown(document.body, { key: "Escape" });
		expect(document.activeElement).toBe(page.getByText("Elsewhere"));
		const aside = page.getByText("Inside").closest("aside");
		expect(aside?.hasAttribute("inert")).toBe(true);
	});

	it("as a column, leaves the focus where it is", () => {
		const page = render(<Page phone={false} />);
		act(() => page.getByText("Elsewhere").focus());
		fireEvent.click(page.getByText("Show"));
		expect(document.activeElement).toBe(page.getByText("Elsewhere"));
	});
});
