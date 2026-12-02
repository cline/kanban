import type { MouseEvent as ReactMouseEvent } from "react";
import { useCallback } from "react";

import { useResizeDrag } from "@/resize/use-resize-drag";

/**
 * Builds a horizontal resize-drag handler that updates a ratio relative to the
 * container width. Shared by the task-card, agent/diff, and diff file-tree splitters.
 */
export function useRatioResizeHandler(
	containerRef: React.RefObject<HTMLElement | null>,
	ratio: number,
	setRatio: (ratio: number) => void,
	startDrag: ReturnType<typeof useResizeDrag>["startDrag"],
	invert = false,
): (event: ReactMouseEvent<HTMLDivElement>) => void {
	return useCallback(
		(event: ReactMouseEvent<HTMLDivElement>) => {
			const container = containerRef.current;
			if (!container) {
				return;
			}
			const containerWidth = Math.max(container.offsetWidth, 1);
			const startX = event.clientX;
			const sign = invert ? -1 : 1;
			const applyDelta = (pointerX: number) => {
				setRatio(ratio + sign * ((pointerX - startX) / containerWidth));
			};
			startDrag(event, { axis: "x", cursor: "ew-resize", onMove: applyDelta, onEnd: applyDelta });
		},
		[containerRef, ratio, setRatio, startDrag, invert],
	);
}
