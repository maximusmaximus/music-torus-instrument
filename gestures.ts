/** How far a pinch must move, in pixels, before it changes the camera. */
export const PINCH_GAIN = 260;

/** World units the torus rises per pixel of two-finger travel. Screen-up is negative dy. */
export const LIFT_GAIN = 0.0045;
export const LIFT_CAP = 1.8;

export type Finger = { x: number; y: number };

/** Two fingers moving up raise the torus. Two fingers moving down lower it. */
export function liftFromDrag(lift: number, dy: number): number {
  const next = lift - dy * LIFT_GAIN;
  return Math.min(LIFT_CAP, Math.max(-LIFT_CAP, next));
}

export function centroid(fingers: Finger[]): Finger {
  let x = 0;
  let y = 0;
  const n = fingers.length || 1;
  for (const finger of fingers) {
    x += finger.x;
    y += finger.y;
  }
  return { x: x / n, y: y / n };
}

export function pairSpan(fingers: Finger[]): number {
  const a = fingers[0];
  const b = fingers[1];
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Positive when the fingers move apart: that zooms the camera in. */
export function pinchZoom(prevSpan: number, nextSpan: number): number {
  if (prevSpan <= 12) return 0;
  return (nextSpan - prevSpan) / PINCH_GAIN;
}

export type HandStep =
  | { kind: "one"; dx: number; dy: number; x: number; y: number }
  | { kind: "two"; dx: number; dy: number; zoom: number }
  | { kind: "none" };

export type HandUp = "end-one" | "end-two" | "idle";

/**
 * One finger reports pixel travel. Two fingers report the same travel for the
 * midpoint (that rotates the glass) and a pinch (that zooms). Lifting one of
 * two fingers ends the gesture; the remaining finger does not keep dragging.
 */
export class HandRig {
  private pts = new Map<number, Finger>();
  private mode: "idle" | "one" | "two" | "swallow" = "idle";
  private anchor: Finger = { x: 0, y: 0 };
  private mid: Finger = { x: 0, y: 0 };
  private span = 0;

  private pair(): Finger[] {
    return [...this.pts.values()].slice(0, 2);
  }

  down(id: number, x: number, y: number): "one" | "two" {
    this.pts.set(id, { x, y });
    if (this.pts.size >= 2) {
      const fingers = this.pair();
      this.mid = centroid(fingers);
      this.span = pairSpan(fingers);
      this.mode = "two";
      return "two";
    }
    this.mode = "one";
    this.anchor = { x, y };
    return "one";
  }

  move(id: number, x: number, y: number): HandStep {
    if (!this.pts.has(id) || this.mode === "swallow" || this.mode === "idle") return { kind: "none" };
    this.pts.set(id, { x, y });
    if (this.mode === "two") {
      const fingers = this.pair();
      const mid = centroid(fingers);
      const span = pairSpan(fingers);
      const step: HandStep = {
        kind: "two",
        dx: mid.x - this.mid.x,
        dy: mid.y - this.mid.y,
        zoom: pinchZoom(this.span, span),
      };
      this.mid = mid;
      this.span = span;
      return step;
    }
    const dx = x - this.anchor.x;
    const dy = y - this.anchor.y;
    this.anchor = { x, y };
    return { kind: "one", dx, dy, x, y };
  }

  up(id: number): HandUp {
    if (!this.pts.has(id)) return "idle";
    this.pts.delete(id);
    if (this.mode === "two") {
      if (this.pts.size >= 2) {
        const fingers = this.pair();
        this.mid = centroid(fingers);
        this.span = pairSpan(fingers);
        return "idle";
      }
      this.mode = this.pts.size === 0 ? "idle" : "swallow";
      return "end-two";
    }
    if (this.mode === "swallow") {
      if (this.pts.size === 0) this.mode = "idle";
      return "idle";
    }
    if (this.pts.size === 0) {
      this.mode = "idle";
      return "end-one";
    }
    return "idle";
  }
}
