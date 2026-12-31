export type TourSide = "top" | "bottom" | "left" | "right";
type Box = { top: number; left: number; width: number; height: number };
/** The part of the page on screen, in page coordinates like the target's. */
type View = Box;

const PADDING = 16;
export const TOOLTIP_WIDTH = 300;
/** Room kept for the tooltip, whose real height depends on its text. */
const TOOLTIP_HEIGHT = 200;

const SIDES: TourSide[] = ["bottom", "top", "right", "left"];

function hasRoom(side: TourSide, target: Box, view: View): boolean {
  switch (side) {
    case "top":
      return target.top - TOOLTIP_HEIGHT - 2 * PADDING >= view.top;
    case "bottom":
      return target.top + target.height + TOOLTIP_HEIGHT + 2 * PADDING <= view.top + view.height;
    case "left":
      return target.left - TOOLTIP_WIDTH - 2 * PADDING >= view.left;
    default:
      return target.left + target.width + TOOLTIP_WIDTH + 2 * PADDING <= view.left + view.width;
  }
}

/**
 * Where the tooltip goes: the side the step asks for, or the first one where it fits without
 * covering the target (on a phone nothing fits to the right). With no such side, on screen wins.
 */
export function tooltipPosition(
  target: Box,
  view: View,
  wanted: TourSide = "bottom",
): { top: number; left: number } {
  const side = [wanted, ...SIDES].find((option) => hasRoom(option, target, view)) ?? wanted;

  let top = target.top + target.height / 2 - TOOLTIP_HEIGHT / 2;
  let left = target.left + target.width / 2 - TOOLTIP_WIDTH / 2;
  if (side === "top") {
    top = target.top - TOOLTIP_HEIGHT - PADDING;
  } else if (side === "bottom") {
    top = target.top + target.height + PADDING;
  } else if (side === "left") {
    left = target.left - TOOLTIP_WIDTH - PADDING;
  } else {
    left = target.left + target.width + PADDING;
  }

  const maxTop = view.top + view.height - TOOLTIP_HEIGHT - PADDING;
  const maxLeft = view.left + view.width - TOOLTIP_WIDTH - PADDING;
  return {
    top: Math.max(view.top + PADDING, Math.min(top, maxTop)),
    left: Math.max(view.left + PADDING, Math.min(left, maxLeft)),
  };
}
