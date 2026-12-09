/** A phone-sized touch screen, even when the browser reports a fine pointer. */
export function isPhoneLayout(input: {
  coarse: boolean;
  maxTouchPoints: number;
  width: number;
  height: number;
}): boolean {
  if (input.coarse) return true;
  const short = Math.min(input.width, input.height);
  return input.maxTouchPoints > 0 && short <= 540;
}

/** Lock only while portrait, so a phone that is already landscape can stay fullscreen. */
export function shouldLockOrientation(width: number, height: number): boolean {
  return height > width;
}

export function orientationMode(width: number, height: number): "portrait" | "landscape" {
  return height >= width ? "portrait" : "landscape";
}

/**
 * Angle of the screen the person is looking at.
 * Trust the browser when it matches the window. If the phone is sideways
 * but the browser still says portrait (or the reverse), follow the window
 * so the gyro still levels.
 */
export function heldAngle(reported: number | null | undefined, width: number, height: number): number {
  const wide = width > height;
  const angle =
    typeof reported === "number" && Number.isFinite(reported)
      ? ((Math.round(reported) % 360) + 360) % 360
      : wide
        ? 90
        : 0;
  const portraitAngle = angle === 0 || angle === 180;
  if (wide && portraitAngle) return 90;
  if (!wide && !portraitAngle) return 0;
  return angle;
}

export type DockSide = "split" | "top" | "bottom";

/**
 * Where the controls sit.
 * A tall screen has room above and below the glass, so the bars split.
 * A short screen keeps one bar, on the edge the system chrome is not eating.
 */
export function dockSide(width: number, height: number, topInset = 0, bottomInset = 0): DockSide {
  const tall = height > 700 && height > width * 0.72;
  if (tall) return "split";
  if (bottomInset > topInset + 6) return "top";
  if (topInset > bottomInset + 6) return "bottom";
  return height < width ? "bottom" : "top";
}

export function fullscreenActive(doc: {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  webkitCurrentFullScreenElement?: Element | null;
}): boolean {
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.webkitCurrentFullScreenElement);
}

export type StageHost = {
  active: () => boolean;
  requestFullscreen?: () => Promise<void> | void;
  webkitRequestFullscreen?: () => void;
  lockLandscape?: () => Promise<void>;
};

export type StageResult = "on" | "blocked";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Enter fullscreen, then lock landscape only if the host asks.
 * `requestFullscreen` is invoked synchronously so the browser still sees the tap.
 * A request that never settles is treated as blocked so landscape does not stay covered.
 */
export async function enterLandscapeStage(
  host: StageHost,
  sleep: (ms: number) => Promise<void> = delay,
): Promise<StageResult> {
  const lock = async () => {
    try {
      await host.lockLandscape?.();
    } catch {
      /* the browser refused the lock; fullscreen can still stand */
    }
  };
  if (host.active()) {
    await lock();
    return "on";
  }
  if (host.requestFullscreen) {
    let pending: Promise<void> | void;
    try {
      pending = host.requestFullscreen();
    } catch (error) {
      pending = Promise.reject(error);
    }
    const timeout = sleep(800).then(() => Promise.reject(new Error("slow")));
    void timeout.catch(() => undefined);
    try {
      await Promise.race([Promise.resolve(pending), timeout]);
    } catch {
      /* try the older call */
    }
    if (host.active()) {
      await lock();
      return "on";
    }
  }
  if (host.webkitRequestFullscreen) {
    try {
      host.webkitRequestFullscreen();
    } catch {
      /* ignore */
    }
    await sleep(350);
    if (host.active()) {
      await lock();
      return "on";
    }
  }
  await lock();
  return "blocked";
}
