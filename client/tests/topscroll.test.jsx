import { describe, expect, it } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";

import TopScroll from "@/components/TopScroll";

const size = (el, clientWidth, scrollWidth) =>
	Object.defineProperties(el, { clientWidth: { value: clientWidth, configurable: true }, scrollWidth: { value: scrollWidth, configurable: true } });

describe("the scrollbar above a wide table", () => {
	it("is_drawn_only_when_the_table_is_wider_than_its_box", () => {
		const ui = <TopScroll><table /></TopScroll>;
		const { container, rerender } = render(ui);
		expect(container.querySelector(".topscroll")).toBeNull();
		size(container.querySelector(".scroll"), 1000, 1640);
		rerender(<TopScroll><table /></TopScroll>);
		expect(container.querySelector(".topscroll > div").style.width).toBe("1640px");
	});

	it("moves_the_table_and_is_moved_by_it", () => {
		const { container, rerender } = render(<TopScroll><table /></TopScroll>);
		const box = container.querySelector(".scroll");
		size(box, 1000, 1640);
		rerender(<TopScroll><table /></TopScroll>);
		const bar = container.querySelector(".topscroll");
		act(() => { bar.scrollLeft = 300; fireEvent.scroll(bar); });
		expect(box.scrollLeft).toBe(300);
		act(() => { box.scrollLeft = 80; fireEvent.scroll(box); });
		expect(bar.scrollLeft).toBe(80);
	});
});
