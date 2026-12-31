import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";

import { centredAt, useStripArrows } from "@/lib/activeinview";

/* Employee Profile's row of tabs (31 December 2026): it scrolled the tab just
   pressed out of sight. jsdom lays nothing out, so the boxes are given. */
const box = (left, width) => ({ getBoundingClientRect: () => ({ left, width }) });

describe("a strip of tabs", () => {
	it("is_scrolled_from_its_own_edge_wherever_it_is_on_the_page", () => {
		/* 600 wide, 700 from the page's left; the tab starts 500 into it. */
		const strip = { ...box(700, 600), scrollLeft: 0, clientWidth: 600 };
		expect(centredAt(strip, box(1200, 100))).toBe(250);
		/* The same tab, asked again once it is there, stays there. */
		expect(centredAt({ ...strip, scrollLeft: 250 }, box(950, 100))).toBe(250);
		expect(centredAt(strip, box(710, 100))).toBe(0);
	});

	it("draws_an_arrow_only_at_an_end_that_has_more", () => {
		function Strip() {
			const ref = useRef(null);
			const a = useStripArrows(ref);
			return (
				<>
					<nav onScroll={a.onScroll} ref={(el) => {
						ref.current = el;
						if (el) { el.scrollTo = go; Object.defineProperties(el, { clientWidth: { value: 600, configurable: true }, scrollWidth: { value: 1000, configurable: true } }); }
					}} />
					{a.left ? <button onClick={() => a.move(-1)}>L</button> : null}
					{a.right ? <button onClick={() => a.move(1)}>R</button> : null}
				</>
			);
		}
		const go = vi.fn();
		const { container } = render(<Strip />);
		const said = () => [...container.querySelectorAll("button")].map((b) => b.textContent).join("");
		const at = (x) => act(() => { const n = container.querySelector("nav"); n.scrollLeft = x; fireEvent.scroll(n); });
		expect(said()).toBe("R");
		act(() => container.querySelector("button").click());
		expect(go.mock.calls[0][0].left).toBe(420);
		at(200);
		expect(said()).toBe("LR");
		at(400);
		expect(said()).toBe("L");
	});
});
