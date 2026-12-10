import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import QRCode from "qrcode";
import { SpatialEngine } from "./audio";
import type { CavityWorld } from "./cavity";
import { HandRig, liftFromDrag, rollFromTwist } from "./gestures";
import {
  angDiff,
  blendSpin,
  cavityAnchor,
  coastPose,
  composePose,
  defaultShelf,
  flickVelocity,
  levelOffset,
  pointToTorus,
  scaleSpin,
  TUMBLE,
  tumble,
  wrap,
  wrapPi,
  type Drive,
  type ProbeBody,
  type ShelfSpot,
  type TorusPose,
  type Vec3,
} from "./motion";
import { decodeState, encodeState, specsFromWire, type WireState } from "./protocol";
import { fullscreenActive, heldAngle, isPhoneLayout } from "./stage";
import {
  clampDetail,
  clampMerge,
  gridFromDetail,
  mergedNotes,
  midiLabel,
  triangleCount,
  type MergeCount,
  type TriId,
} from "./theory";
import {
  clampScale,
  clampVolume,
  instrumentFor,
  isInstrument,
  isShape,
  MAX_SHAPES,
  SHAPES,
  INSTRUMENTS,
  shapeRadius,
  SPEC_KEY,
  type InstrumentId,
  type ProbeSpec,
  type ShapeId,
} from "./types";
import type { TorusView } from "./view";
import { Xero } from "./xero";

const MERGE_KEY = "torus-merge-v1";
const DETAIL_KEY = "torus-detail-v2";

type Role = "solo" | "stage" | "hand" | "ear";

type TorusHandle = {
  ready: boolean;
  setDrive: (x: number, y: number) => void;
  getBodies: () => ProbeBody[];
  getNotes: () => number[][];
  getMerge: () => MergeCount;
  setMerge: (n: number) => void;
  selectShape: (slot: number, shape: ShapeId) => void;
  setScale: (slot: number, scale: number) => void;
  addType: (shape: ShapeId) => void;
  addLike: (index: number) => void;
  removeAt: (index: number) => void;
  setInstrument: (index: number, instrument: InstrumentId) => void;
  insert: () => void;
  lift: () => void;
  openInfo: () => void;
  getPose: () => { yaw: number; pitch: number };
  getSpin: () => { yaw: number; pitch: number; vy: number; vp: number };
  setTilt: (yaw: number, pitch: number) => void;
  applyOrient: (beta: number, gamma: number, angle: number) => void;
  acceptPose: (yaw: number, pitch: number, vy?: number, vp?: number) => void;
  shellAt: (x: number, y: number) => boolean;
  getZoom: () => number;
  getPan: () => number;
  getRoll: () => number;
  getShelves: () => Array<{ x: number; y: number }>;
  probeScreen: () => Array<{ x: number; y: number }>;
  containment: () => Array<{ tube: number; reach: number; inside: boolean }>;
};

declare global {
  interface Window {
    __torus?: TorusHandle;
  }
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(-1, n));
}

function shapeName(shape: ShapeId | undefined): string {
  if (shape === "box") return "Cube";
  if (shape === "triangle") return "Prism";
  return "Sphere";
}

function voiceName(id: InstrumentId): string {
  if (id === "mallet") return "Mallet";
  if (id === "air") return "Air";
  if (id === "bell") return "Bell";
  if (id === "string") return "String";
  return "Glass";
}

function makeCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

function shapeGlyph(shape: ShapeId) {
  const name = shape === "box" ? "ice" : shape === "triangle" ? "red-triangle-pointed-up" : "crystal-ball";
  return <Xero name={name} />;
}

function MergeMark({ count }: { count: MergeCount }) {
  return <Xero name={count === 1 ? "keycap-1" : count === 2 ? "keycap-2" : "keycap-3"} />;
}

type NeonHue = "cyan" | "magenta" | "lime" | "amber" | "violet";

function groupStyle(color: string): CSSProperties {
  return { "--group": color } as CSSProperties;
}

const VOICE_HUE: Record<InstrumentId, NeonHue> = {
  glass: "cyan",
  mallet: "amber",
  air: "lime",
  bell: "violet",
  string: "magenta",
};

function NeonKey({
  id,
  label,
  hue,
  on,
  disabled,
  pulse,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  children,
}: {
  id?: string;
  label: string;
  hue: NeonHue;
  on?: boolean;
  disabled?: boolean;
  pulse?: boolean;
  onClick?: () => void;
  onPointerDown?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={id}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={`neon-key neon-${hue}${on ? " is-on" : ""}${pulse ? " is-empty" : ""}`}
    >
      {children}
    </button>
  );
}

function VoiceIcon({ id }: { id: InstrumentId }) {
  const name =
    id === "mallet" ? "hammer" : id === "air" ? "flute" : id === "bell" ? "bell" : id === "string" ? "violin" : "wine-glass";
  return <Xero name={name} />;
}

export function InstrumentApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lightRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const noteRef = useRef<HTMLDivElement>(null);
  const [specs, setSpecs] = useState<ProbeSpec[]>([]);
  const [merge, setMerge] = useState<MergeCount>(1);
  const [detail, setDetail] = useState(6);
  const [slot, setSlot] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [role, setRole] = useState<Role>("solo");
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState("");
  const [linked, setLinked] = useState(false);
  const [linkPhase, setLinkPhase] = useState<"off" | "connecting" | "connected">("off");
  const [pairNote, setPairNote] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [fsOn, setFsOn] = useState(false);
  const [booted, setBooted] = useState(false);
  const [qr, setQr] = useState("");
  const [codeOpen, setCodeOpen] = useState(false);
  const [listenUrl, setListenUrl] = useState("");
  const [driving, setDriving] = useState(false);
  const [coach, setCoach] = useState(false);
  const [muted, setMuted] = useState(false);
  const [spinLocked, setSpinLocked] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [voiceMenu, setVoiceMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [voicePick, setVoicePick] = useState<InstrumentId | null>(null);
  const [volPop, setVolPop] = useState<{ index: number; x: number; y: number } | null>(null);
  const volHold = useRef(false);
  const volTimer = useRef<number | null>(null);
  const menuDrag = useRef<{ index: number; x: number; y: number; pulled: boolean } | null>(null);
  const muteRef = useRef(false);
  const spinLockRef = useRef(false);
  const handheldRef = useRef(false);
  const unlockRef = useRef<() => void>(() => {});
  const [quiet, setQuiet] = useState(false);
  const quietRef = useRef(false);
  const joinedRef = useRef(false);
  const dismissCoachRef = useRef<() => void>(() => {});

  const specsRef = useRef(specs);
  const mergeRef = useRef(merge);
  const detailRef = useRef(6);
  const slotRef = useRef(0);
  const roleRef = useRef(role);
  specsRef.current = specs;
  mergeRef.current = merge;
  detailRef.current = detail;
  slotRef.current = slot;
  roleRef.current = role;
  dismissCoachRef.current = () => {
    setCoach(false);
    try {
      sessionStorage.setItem("torus-coach-v2", "1");
    } catch {
      /* private mode */
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem(SPEC_KEY);
    } catch {
      /* private mode */
    }
    const savedMerge = Number(localStorage.getItem(MERGE_KEY));
    if (savedMerge) setMerge(clampMerge(savedMerge));
    const savedDetail = Number(localStorage.getItem(DETAIL_KEY));
    if (savedDetail) setDetail(clampDetail(savedDetail));
    const params = new URLSearchParams(window.location.search);
    const control = (params.get("control") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const listen = (params.get("listen") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const coarse = isPhoneLayout({
      coarse: window.matchMedia("(pointer: coarse)").matches,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      width: window.innerWidth,
      height: window.innerHeight,
    });
    if (control.length >= 4) {
      setCode(control.slice(0, 4));
      setRole("hand");
      setDriving(true);
    } else if (listen.length >= 4) {
      setCode(listen.slice(0, 4));
      setRole("ear");
    } else if (!coarse) {
      setCode(makeCode());
      setRole("stage");
    } else {
      setRole("solo");
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitCurrentFullScreenElement?: Element | null;
      };
      setFsOn(fullscreenActive(doc));
      handheldRef.current = isPhoneLayout({
        coarse: window.matchMedia("(pointer: coarse)").matches,
        maxTouchPoints: navigator.maxTouchPoints || 0,
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    const enterFullscreen = () => {
      if (!handheldRef.current) return;
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitCurrentFullScreenElement?: Element | null;
      };
      if (fullscreenActive(doc)) return;
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
      try {
        if (el.requestFullscreen) void el.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
        else el.webkitRequestFullscreen?.();
      } catch {
        /* the browser kept the address bar */
      }
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    window.addEventListener("pointerdown", enterFullscreen, true);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
      window.removeEventListener("pointerdown", enterFullscreen, true);
    };
  }, []);

  useEffect(() => {
    if (role !== "stage" || code.length < 4) return;
    const controlUrl = `${window.location.origin}${window.location.pathname}?control=${code}`;
    const earUrl = `${window.location.origin}${window.location.pathname}?listen=${code}`;
    setListenUrl(earUrl);
    void QRCode.toDataURL(controlUrl, {
      margin: 2,
      width: 512,
      errorCorrectionLevel: "H",
      color: { dark: "#070604", light: "#ffffff" },
    }).then(setQr);
  }, [role, code]);

  useEffect(() => {
    if (!booted || joinedRef.current) return;
    if (role === "solo" || code.length < 4) return;
    joinedRef.current = true;
    const hook = window.__torus as (TorusHandle & { connect?: (c: string, n: string) => void }) | undefined;
    const name = role === "stage" ? "stage" : role === "ear" ? "ear" : "hand";
    hook?.connect?.(code, name);
  }, [booted, role, code]);

  useEffect(() => {
    localStorage.setItem(SPEC_KEY, JSON.stringify(specs));
  }, [specs]);

  useEffect(() => {
    if (!pairNote) return;
    const id = window.setTimeout(() => setPairNote(false), 4200);
    return () => window.clearTimeout(id);
  }, [pairNote]);

  useEffect(() => {
    localStorage.setItem(MERGE_KEY, String(merge));
  }, [merge]);

  useEffect(() => {
    localStorage.setItem(DETAIL_KEY, String(detail));
  }, [detail]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const shelves: ShelfSpot[] = [0, 1, 2].map((i) => defaultShelf(i));
    const bodies: ProbeBody[] = specsRef.current.map((_, i) => ({
      u: Math.PI / 2 + (i - 1) * 0.62,
      v: Math.PI / 2,
      vu: 0,
      vv: 0,
    }));
    const parked: (Vec3 | null)[] = bodies.map(() => null);
    const stuckNotes: number[][] = bodies.map(() => []);
    const drive: Drive = { screenX: 0, screenY: 0 };
    const HOME_YAW = 0.62;
    const HOME_PITCH = 0.92;
    const orbit: TorusPose & { roll: number } = { yaw: HOME_YAW, pitch: HOME_PITCH, vy: 0, vp: 0, roll: 0 };
    const spin: TorusPose = { yaw: HOME_YAW, pitch: HOME_PITCH, vy: 0, vp: 0 };
    let lift = 0;
    const gyroOff = { yaw: 0, pitch: 0 };
    const heldSpin = { vy: 0, vp: 0 };
    const flickTrail: { t: number; dx: number; dy: number }[] = [];
    let homing = false;
    let orbiting = false;
    const keys = { x: 0, y: 0 };
    const gyro = { live: false, target: { yaw: 0, pitch: 0 } };
    const external = { x: 0, y: 0 };
    let insert = 1;
    let target = 1;
    let held: number | null = null;
    let last = performance.now();
    let lastSend = 0;
    let raf = 0;
    let disposed = false;
    const audio = new SpatialEngine();
    let view: TorusView | null = null;
    let cavity: CavityWorld | null = null;
    let room: { broadcast: (data: unknown) => void; close: () => void } | null = null;
    const remote: { state: WireState | null; at: number; from: string } = { state: null, at: 0, from: "" };
    let selfId = "";
    const seatRef = { current: "" };
    const drivingRef = { current: roleRef.current === "hand" };
    const notes: number[][] = [];
    let armed = false;
    let dragLocal: Vec3 | null = null;
    let extracting = false;

    const applySpecs = (next: ProbeSpec[]) => {
      specsRef.current = next;
      setSpecs(next);
    };
    const applyMerge = (next: MergeCount) => {
      mergeRef.current = next;
      setMerge(next);
    };
    const applyDetail = (next: number) => {
      const clamped = clampDetail(next);
      detailRef.current = clamped;
      setDetail(clamped);
    };

    const showSpin = () => {
      const shown = composePose(spin, gyroOff);
      orbit.yaw = shown.yaw;
      orbit.pitch = shown.pitch;
      orbit.vy = spin.vy;
      orbit.vp = spin.vp;
    };

    let orientOn = false;
    let lastOrientAt = 0;
    const onOrient = (event: DeviceOrientationEvent) => {
      if (!handheldRef.current) return;
      if (event.beta == null || event.gamma == null) return;
      lastOrientAt = performance.now();
      const angle = heldAngle(screen.orientation?.angle, window.innerWidth, window.innerHeight);
      takeOrient(event.beta, event.gamma, angle);
    };
    const onMotion = (event: DeviceMotionEvent) => {
      if (!handheldRef.current) return;
      if (performance.now() - lastOrientAt < 200) return;
      const gravity = event.accelerationIncludingGravity;
      if (!gravity || gravity.x == null || gravity.y == null || gravity.z == null) return;
      const beta = (Math.atan2(gravity.y, gravity.z) * 180) / Math.PI;
      const gamma = (Math.atan2(-gravity.x, Math.hypot(gravity.y, gravity.z)) * 180) / Math.PI;
      const angle = heldAngle(screen.orientation?.angle, window.innerWidth, window.innerHeight);
      takeOrient(beta, gamma, angle);
    };
    const listenOrient = () => {
      if (orientOn) return;
      orientOn = true;
      window.addEventListener("deviceorientationabsolute", onOrient as EventListener, true);
      window.addEventListener("deviceorientation", onOrient);
      window.addEventListener("devicemotion", onMotion);
    };

    const seekLevel = (pull: number) => {
      const tracking = roleRef.current === "hand" && drivingRef.current;
      if (tracking) {
        gyroOff.yaw = gyro.target.yaw;
        gyroOff.pitch = gyro.target.pitch;
      } else {
        gyroOff.yaw = wrapPi(gyroOff.yaw + angDiff(gyro.target.yaw, gyroOff.yaw) * pull);
        gyroOff.pitch = wrapPi(gyroOff.pitch + angDiff(gyro.target.pitch, gyroOff.pitch) * pull);
      }
      if (orbiting || spinLockRef.current) return;
      const home = tracking ? 1 : pull;
      spin.yaw = wrapPi(spin.yaw + angDiff(HOME_YAW, spin.yaw) * home);
      spin.pitch = wrapPi(spin.pitch + angDiff(HOME_PITCH, spin.pitch) * home);
      if (!tracking) {
        spin.vy *= 1 - pull;
        spin.vp *= 1 - pull;
      }
    };

    const takeOrient = (beta: number, gamma: number, angle: number) => {
      const tilt = levelOffset(beta, gamma, angle);
      gyro.target.yaw = tilt.yaw;
      gyro.target.pitch = tilt.pitch;
      gyro.live = true;
      seekLevel(0.62);
      showSpin();
      view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
    };

    const unlock = () => {
      void audio.unlock();
      const orientCtor = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<string>;
      };
      const motionCtor = DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<string>;
      };
      if (armed) {
        listenOrient();
        return;
      }
      armed = true;
      const asks: Promise<string>[] = [];
      if (typeof orientCtor.requestPermission === "function") asks.push(orientCtor.requestPermission());
      if (typeof motionCtor.requestPermission === "function") asks.push(motionCtor.requestPermission());
      listenOrient();
      if (asks.length) {
        void Promise.all(asks)
          .then((states) => {
            if (states.some((state) => state === "denied")) {
              window.removeEventListener("deviceorientation", onOrient);
              window.removeEventListener("deviceorientationabsolute", onOrient as EventListener, true);
              window.removeEventListener("devicemotion", onMotion);
              orientOn = false;
            }
          })
          .catch(() => undefined);
      }
    };
    unlockRef.current = unlock;

    if (handheldRef.current) {
      const ctor = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      if (typeof ctor.requestPermission !== "function") listenOrient();
    }

    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea")) return;
      const down = event.type === "keydown";
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (!down) return;
        event.preventDefault();
        const next = scaleSpin(spin.vy, spin.vp, event.key === "ArrowRight" ? 1.01 : 0.99);
        spin.vy = next.vy;
        spin.vp = next.vp;
        return;
      }
      if (event.key === "ArrowUp") keys.y = down ? 1 : keys.y > 0 ? 0 : keys.y;
      if (event.key === "ArrowDown") keys.y = down ? -1 : keys.y < 0 ? 0 : keys.y;
      if (down && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        const index = slotRef.current;
        if (specsRef.current[index]) removeAt(index);
      }
    };

    const paintLights = (pcs: Set<number>) => {
      for (let k = 0; k < 12; k++) {
        const el = lightRefs.current[k];
        if (!el) continue;
        const pc = (2 + 7 * k) % 12;
        const on = pcs.has(pc);
        el.style.opacity = on ? "1" : "0.28";
        el.style.transform = on ? "scale(1.4)" : "scale(1)";
      }
    };

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const follow =
        (roleRef.current === "stage" || roleRef.current === "ear" || (roleRef.current === "hand" && !drivingRef.current)) &&
        remote.state &&
        now - remote.at < 1100 &&
        (!seatRef.current || remote.from === seatRef.current);
      let display: Vec3[] | null = null;
      if (follow && remote.state) {
        const wires = remote.state.probes;
        while (bodies.length < wires.length) {
          bodies.push({ u: Math.PI / 2, v: Math.PI / 2, vu: 0, vv: 0 });
        }
        while (bodies.length > wires.length) bodies.pop();
        wires.forEach((probe, i) => {
          const body = bodies[i];
          if (!body) return;
          body.u = probe.u;
          body.v = probe.v;
          body.vu = probe.vu;
          body.vv = probe.vv;
        });
        insert = 1;
        target = 1;
        if (remote.state.merge !== mergeRef.current) applyMerge(remote.state.merge);
        if (remote.state.detail !== detailRef.current) applyDetail(remote.state.detail);
        const nextSpecs = specsFromWire(remote.state.probes);
        if (JSON.stringify(nextSpecs) !== JSON.stringify(specsRef.current)) applySpecs(nextSpecs);
        const age = Math.min(0.2, Math.max(0, (now - remote.at) / 1000));
        const yaw = wrapPi(remote.state.yaw + remote.state.vy * age);
        const pitch = wrapPi(remote.state.pitch + remote.state.vp * age);
        orbit.yaw = yaw;
        orbit.pitch = pitch;
        orbit.vy = remote.state.vy;
        orbit.vp = remote.state.vp;
        spin.yaw = yaw;
        spin.pitch = pitch;
        spin.vy = remote.state.vy;
        spin.vp = remote.state.vp;
        gyroOff.yaw = 0;
        gyroOff.pitch = 0;
        lift = remote.state.lift;
        orbit.roll = remote.state.roll;
        view?.setLift(lift);
        display = wires.map((probe, i) => {
          if (probe.x != null && probe.y != null && probe.z != null) {
            return { x: probe.x, y: probe.y, z: probe.z };
          }
          const spec = nextSpecs[i];
          return cavityAnchor(
            probe.u,
            probe.v,
            shapeRadius(spec?.shape ?? "sphere", spec?.scale ?? 1),
          );
        });
      } else {
        if (orbiting) {
          spin.vy = 0;
          spin.vp = 0;
        } else if (homing) {
          const ease = 1 - Math.exp(-5 * dt);
          spin.yaw = wrapPi(spin.yaw + angDiff(HOME_YAW, spin.yaw) * ease);
          spin.pitch = wrapPi(spin.pitch + angDiff(HOME_PITCH, spin.pitch) * ease);
          spin.vy = 0;
          spin.vp = 0;
          gyroOff.yaw *= 1 - ease;
          gyroOff.pitch *= 1 - ease;
          const angleHome =
            Math.abs(angDiff(HOME_YAW, spin.yaw)) < 0.01 && Math.abs(angDiff(HOME_PITCH, spin.pitch)) < 0.01;
          if (angleHome) {
            spin.yaw = HOME_YAW;
            spin.pitch = HOME_PITCH;
            gyroOff.yaw = 0;
            gyroOff.pitch = 0;
          }
          lift += (0 - lift) * ease;
          if (Math.abs(lift) < 0.01) lift = 0;
          view?.setLift(lift);
          orbit.roll = wrapPi(orbit.roll + angDiff(0, orbit.roll) * ease);
          if (Math.abs(orbit.roll) < 0.01) orbit.roll = 0;
          if (angleHome && lift === 0 && orbit.roll === 0) homing = false;
        } else if (gyro.live && handheldRef.current && !orbiting) {
          const ease = 1 - Math.exp(-5 * dt);
          seekLevel(ease);
          if (spinLockRef.current) {
            const stepped = coastPose(spin, dt, true);
            spin.yaw = stepped.yaw;
            spin.pitch = stepped.pitch;
            spin.vy = stepped.vy;
            spin.vp = stepped.vp;
          }
        } else {
          const stepped = coastPose(spin, dt, spinLockRef.current);
          spin.yaw = stepped.yaw;
          spin.pitch = stepped.pitch;
          spin.vy = stepped.vy;
          spin.vp = stepped.vp;
        }
        showSpin();
        drive.screenX = clamp01(external.x + keys.x);
        drive.screenY = clamp01(external.y + keys.y);
        const specs = specsRef.current;
        while (bodies.length < specs.length) {
          bodies.push({
            u: Math.PI / 2 + bodies.length * 0.42,
            v: Math.PI / 2,
            vu: 0,
            vv: 0,
          });
        }
        while (bodies.length > specs.length) bodies.pop();
        while (parked.length < bodies.length) {
          parked.push(null);
          stuckNotes.push([]);
        }
        while (parked.length > bodies.length) {
          parked.pop();
          stuckNotes.pop();
        }
        const poses = bodies.map((body, i) =>
          cavityAnchor(body.u, body.v, shapeRadius(specs[i]?.shape ?? "sphere", specs[i]?.scale ?? 1)),
        );
        if (cavity) {
          cavity.setPose(orbit);
          cavity.setGlass(detailRef.current);
          cavity.sync(specs, poses);
          if (held !== null && dragLocal) cavity.hold(held, dragLocal);
          else cavity.release();
          for (let i = 0; i < bodies.length; i++) {
            if (held === i && dragLocal) cavity.unpin(i);
            else if (parked[i]) cavity.pin(i, parked[i]!);
            else cavity.unpin(i);
          }
          if (Math.hypot(drive.screenX, drive.screenY) > 0.08) cavity.nudge(drive);
          cavity.step(dt, specs, held);
          display = cavity.locals();
          display.forEach((point, i) => {
            const body = bodies[i];
            if (!body) return;
            const uv = pointToTorus(point);
            body.u = uv.u;
            body.v = uv.v;
          });
        } else {
          display = poses;
        }
      }

      view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
      view?.setDetail(detailRef.current);
      view?.setSlot(slotRef.current);
      view?.setHeld(held);

      const pcs = new Set<number>();
      const voiced: TriId[] = [];
      const labels: string[] = [];
      const shapeNotes: string[] = [];
      const grid = gridFromDetail(detailRef.current);
      notes.length = bodies.length;
      for (let i = 0; i < bodies.length; i++) {
        const body = bodies[i];
        const spec = specsRef.current[i];
        if (!body) continue;
        if (!spec?.on) {
          notes[i] = [];
          shapeNotes[i] = "";
          continue;
        }
        const hit = mergedNotes(body.u, body.v, mergeRef.current, grid);
        let midis = [...new Set(hit.midis)];
        const placing = held === i && dragLocal != null;
        if (placing) stuckNotes[i] = midis;
        else if (parked[i]) {
          if (!stuckNotes[i]?.length) stuckNotes[i] = midis;
          midis = stuckNotes[i];
        } else stuckNotes[i] = [];
        notes[i] = midis;
        voiced.push(...hit.tris);
        for (const midi of midis) {
          labels.push(midiLabel(midi));
          pcs.add(((midi % 12) + 12) % 12);
        }
        shapeNotes[i] = placing || parked[i] ? midis.map((midi) => midiLabel(midi)).join(" ") : "";
      }
      if (noteRef.current) noteRef.current.textContent = [...new Set(labels)].join("  ");
      view?.setShapeNotes(shapeNotes);
      const placed = view?.place(bodies, specsRef.current, 1, shelves, display) ?? [];
      const showGlass = !(roleRef.current === "hand" && drivingRef.current);
      if (showGlass) {
        view?.highlight(voiced);
        view?.render();
      }
      const phoneDrives = roleRef.current === "hand" && drivingRef.current;
      const remoteMute = Boolean(follow && remote.state?.muted);
      const effectiveMute = muteRef.current || (roleRef.current !== "hand" && remoteMute);
      if (effectiveMute !== quietRef.current) {
        quietRef.current = effectiveMute;
        setQuiet(effectiveMute);
      }
      audio.setSilenced(phoneDrives);
      audio.setMuted(effectiveMute, muteFade);
      audio.setQuality(true);
      audio.setLevels(specsRef.current.map((spec) => (spec.on ? spec.volume : 0)));
      audio.sync(
        notes,
        placed.map((p) => p.world),
        specsRef.current.map((spec) => spec.instrument),
      );
      paintLights(pcs);

      if (room && roleRef.current === "hand" && drivingRef.current && now - lastSend > 40) {
        lastSend = now;
        const wire: WireState = {
          v: 1,
          inserted: insert,
          merge: mergeRef.current,
          detail: detailRef.current,
          yaw: orbit.yaw,
          pitch: orbit.pitch,
          vy: spin.vy,
          vp: spin.vp,
          lift,
          roll: orbit.roll,
          muted: muteRef.current,
          probes: bodies.map((body, i) => ({
            u: body.u,
            v: body.v,
            vu: body.vu,
            vv: body.vv,
            shape: specsRef.current[i]?.shape ?? "sphere",
            scale: specsRef.current[i]?.scale ?? 1,
            on: specsRef.current[i]?.on === true,
            vol: specsRef.current[i]?.volume ?? 0.8,
            instrument: specsRef.current[i]?.instrument ?? instrumentFor(specsRef.current[i]?.shape ?? "sphere"),
            hx: shelves[i]?.x ?? (i - 1) * 1.2,
            hy: shelves[i]?.y ?? defaultShelf(Math.min(i, 2)).y,
            x: display?.[i]?.x ?? null,
            y: display?.[i]?.y ?? null,
            z: display?.[i]?.z ?? null,
          })),
        };
        room.broadcast(encodeState(wire));
      }
      raf = requestAnimationFrame(frame);
    };

    const linkedRef = { current: false };
    let handCount = 0;
    let dropTimer: number | null = null;
    let mutedByDrop = false;
    let muteFade = 0.22;
    const silenceForDrop = () => {
      if (muteRef.current) return;
      muteFade = 0.55;
      muteRef.current = true;
      mutedByDrop = true;
      setMuted(true);
    };
    const resumeAfterDrop = () => {
      if (!mutedByDrop) return;
      mutedByDrop = false;
      muteFade = 0.4;
      muteRef.current = false;
      setMuted(false);
    };
    const syncLinked = (n: number) => {
      handCount = n;
      if (n > 0) {
        if (dropTimer) {
          window.clearTimeout(dropTimer);
          dropTimer = null;
          resumeAfterDrop();
        }
        const was = linkedRef.current;
        linkedRef.current = true;
        setLinked(true);
        setLinkPhase("connected");
        if (!was) {
          setCodeOpen(false);
          setPairOpen(false);
          setPairNote(true);
          resumeAfterDrop();
        }
        return;
      }
      if (!linkedRef.current || dropTimer) return;
      silenceForDrop();
      remote.at = 0;
      spin.vy = 0;
      spin.vp = 0;
      dropTimer = window.setTimeout(() => {
        dropTimer = null;
        if (handCount > 0) {
          resumeAfterDrop();
          return;
        }
        linkedRef.current = false;
        setLinked(false);
        setLinkPhase("off");
        setPairNote(false);
        remote.state = null;
        remote.at = 0;
        orbiting = false;
        homing = true;
        spin.vy = 0;
        spin.vp = 0;
        orbit.vy = 0;
        orbit.vp = 0;
        document.body.style.cursor = "";
        setCodeOpen(true);
      }, 1200);
    };

    const connect = async (roomCode: string, name: string) => {
      setLinkError("");
      if (name === "hand") {
        setLinkPhase("connecting");
        setPairNote(false);
      }
      room?.close();
      const { P2PRoom } = await import("@/lib/multiplayer");
      selfId = `p${Math.random().toString(36).slice(2, 12)}`;
      drivingRef.current = name === "hand";
      const next = new P2PRoom({
        room: `mt-${roomCode}`,
        selfId,
        name,
        onPeersChanged: (peers) => {
          const up = (peer: { connectionState: string; via: "relay" | null }) =>
            peer.connectionState === "connected" || peer.via === "relay";
          const hands = peers.filter((peer) => peer.name === "hand" && up(peer));
          const handPending = peers.some(
            (peer) =>
              peer.name === "hand" &&
              !up(peer) &&
              peer.connectionState !== "failed" &&
              peer.connectionState !== "closed",
          );
          if (name === "stage") {
            const keep = hands.some((peer) => peer.id === seatRef.current);
            const seat = keep ? seatRef.current : (hands[0]?.id ?? "");
            seatRef.current = seat;
            next.broadcast({ kind: "seat", id: seat });
            syncLinked(hands.length);
            if (hands.length === 0 && handPending) setLinkPhase("connecting");
            else if (hands.length === 0 && !linkedRef.current) setLinkPhase("off");
          } else {
            const live = peers.filter((peer) => up(peer)).length;
            syncLinked(live);
            if (live === 0 && peers.length > 0) setLinkPhase("connecting");
          }
        },
        onMessage: (from, data) => {
          if (data && typeof data === "object" && (data as { kind?: unknown }).kind === "seat") {
            const id = String((data as { id?: unknown }).id ?? "");
            seatRef.current = id;
            if (name === "hand") {
              const mine = id === "" || id === selfId;
              drivingRef.current = mine;
              setDriving(mine);
            }
            return;
          }
          const state = decodeState(data);
          if (!state) return;
          if (seatRef.current && from !== seatRef.current) return;
          remote.state = state;
          remote.from = from;
          remote.at = performance.now();
        },
      });
      room = next;
      try {
        await next.join();
      } catch {
        setLinkPhase("off");
        setPairNote(false);
        setLinkError("The link did not open. Stay on this page and try the code again.");
      }
    };

    window.__torus = {
      ready: false,
      setDrive: (x, y) => {
        external.x = clamp01(x);
        external.y = clamp01(y);
      },
      getBodies: () => bodies.map((b) => ({ ...b })),
      getNotes: () => notes.map((n) => [...n]),
      getMerge: () => mergeRef.current,
      setMerge: (n) => applyMerge(clampMerge(n)),
      selectShape: (index, shape) => {
        if (!isShape(shape) || index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) => (i === index ? { ...spec, shape } : spec));
        applySpecs(next);
      },
      setScale: (index, scale) => {
        if (index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) =>
          i === index ? { ...spec, scale: clampScale(scale) } : spec,
        );
        applySpecs(next);
      },
      addType: (shape) => addType(shape),
      addLike: (index) => addLike(index),
      removeAt: (index) => removeAt(index),
      setInstrument: (index, instrument) => {
        if (!isInstrument(instrument) || index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) => (i === index ? { ...spec, instrument } : spec));
        applySpecs(next);
      },
      insert: () => {
        target = 1;
      },
      lift: () => {
        target = 0;
      },
      openInfo: () => setInfoOpen(true),
      getPose: () => ({ yaw: orbit.yaw, pitch: orbit.pitch }),
      getSpin: () => ({ yaw: spin.yaw, pitch: spin.pitch, vy: spin.vy, vp: spin.vp }),
      setTilt: (yaw, pitch) => {
        gyroOff.yaw = yaw;
        gyroOff.pitch = pitch;
        showSpin();
        view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
      },
      applyOrient: (beta, gamma, angle) => {
        takeOrient(beta, gamma, angle);
      },
      acceptPose: (yaw, pitch, vy = 0, vp = 0) => {
        const state: WireState = {
          v: 1,
          inserted: 1,
          merge: mergeRef.current,
          detail: detailRef.current,
          yaw,
          pitch,
          vy,
          vp,
          lift: 0,
          roll: 0,
          muted: false,
          probes: remote.state?.probes ?? [],
        };
        seatRef.current = "qa";
        remote.state = state;
        remote.from = "qa";
        remote.at = performance.now();
      },
      shellAt: (x, y) => view?.shellLocal(x, y) != null,
      getZoom: () => view?.distance() ?? 0,
      getPan: () => lift,
      getRoll: () => orbit.roll,
      getShelves: () => shelves.map((spot) => ({ x: spot.x, y: spot.y })),
      probeScreen: () => view?.probeScreen() ?? [],
      containment: () => view?.containment() ?? [],
    };

    const boot = async () => {
      const [{ TorusView }, cavityMod] = await Promise.all([import("./view"), import("./cavity")]);
      if (disposed || !canvas) return;
      view = new TorusView(canvas);
      view.resize();
      try {
        cavity = await cavityMod.CavityWorld.create();
      } catch {
        cavity = null;
      }
      if (window.__torus) window.__torus.ready = true;
      setBooted(true);
      raf = requestAnimationFrame(frame);
    };
    void boot();

    const onResize = () => view?.resize();
    const observer = new ResizeObserver(onResize);
    observer.observe(canvas);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);

    const addLike = (index: number) => {
      const src = specsRef.current[index];
      if (!src || specsRef.current.length >= MAX_SHAPES) return;
      const parent = bodies[index];
      bodies.push({
        u: wrap((parent?.u ?? Math.PI / 2) + 0.42),
        v: parent?.v ?? Math.PI / 2,
        vu: 0,
        vv: 0,
      });
      parked.push(null);
      stuckNotes.push([]);
      const next = [...specsRef.current, { ...src, on: true }];
      specsRef.current = next;
      slotRef.current = next.length - 1;
      setSlot(next.length - 1);
      setSpecs(next);
    };
    const addType = (shape: ShapeId) => {
      if (!isShape(shape) || specsRef.current.length >= MAX_SHAPES) return;
      bodies.push({
        u: Math.PI / 2 + specsRef.current.length * 0.38,
        v: Math.PI / 2,
        vu: 0,
        vv: 0,
      });
      parked.push(null);
      stuckNotes.push([]);
      const next = [
        ...specsRef.current,
        { shape, scale: 1, on: true, volume: 0.8, instrument: instrumentFor(shape) },
      ];
      specsRef.current = next;
      slotRef.current = next.length - 1;
      setSlot(next.length - 1);
      setSpecs(next);
    };
    const removeAt = (index: number) => {
      if (index < 0 || index >= bodies.length) return;
      cavity?.forget(index);
      bodies.splice(index, 1);
      parked.splice(index, 1);
      stuckNotes.splice(index, 1);
      const next = specsRef.current.filter((_, i) => i !== index);
      specsRef.current = next;
      if (slotRef.current >= next.length) {
        slotRef.current = Math.max(0, next.length - 1);
        setSlot(slotRef.current);
      } else if (slotRef.current > index) {
        slotRef.current -= 1;
        setSlot(slotRef.current);
      }
      setSpecs(next);
    };

    const root = canvas.parentElement;
    const hands = new HandRig();
    let holdTimer: number | null = null;
    const holdAt = { x: 0, y: 0 };
    const clearHold = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
    };
    let grabLocal: Vec3 | null = null;
    const beginOrbit = () => {
      if (orbiting) return;
      orbiting = true;
      homing = false;
      heldSpin.vy = spin.vy;
      heldSpin.vp = spin.vp;
      spin.vy = 0;
      spin.vp = 0;
      flickTrail.length = 0;
      document.body.style.cursor = "grabbing";
    };
    const applyDrag = (dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return;
      const next = tumble(spin.yaw, spin.pitch, dx, dy);
      spin.yaw = next.yaw;
      spin.pitch = next.pitch;
      spin.vy = 0;
      spin.vp = 0;
      flickTrail.push({ t: performance.now(), dx, dy });
      const cutoff = performance.now() - 100;
      while (flickTrail.length && (flickTrail[0]?.t ?? 0) < cutoff) flickTrail.shift();
      homing = false;
      showSpin();
      view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
    };
    const followRim = (x: number, y: number) => {
      if (!view || !grabLocal) return false;
      const next = view.pullTo(grabLocal, x, y);
      const dyaw = wrapPi(next.yaw - spin.yaw);
      const dpitch = wrapPi(next.pitch - spin.pitch);
      spin.yaw = next.yaw;
      spin.pitch = next.pitch;
      spin.vy = 0;
      spin.vp = 0;
      if (dyaw !== 0 || dpitch !== 0) {
        flickTrail.push({ t: performance.now(), dx: -dyaw / TUMBLE, dy: dpitch / TUMBLE });
        const cutoff = performance.now() - 100;
        while (flickTrail.length && (flickTrail[0]?.t ?? 0) < cutoff) flickTrail.shift();
      }
      homing = false;
      showSpin();
      view.setPose(orbit.yaw, orbit.pitch, orbit.roll);
      return true;
    };
    const releaseSpin = () => {
      let dx = 0;
      let dy = 0;
      for (const sample of flickTrail) {
        dx += sample.dx;
        dy += sample.dy;
      }
      const first = flickTrail[0];
      const lastEv = flickTrail[flickTrail.length - 1];
      const dt = first && lastEv ? Math.max(0.016, (lastEv.t - first.t) / 1000) : 0.016;
      const flick = flickVelocity(dx, dy, dt);
      const blended = blendSpin(heldSpin, flick, Math.hypot(dx, dy) < 8);
      spin.vy = blended.vy;
      spin.vp = blended.vp;
      flickTrail.length = 0;
      showSpin();
    };
    const endOrbit = () => {
      if (!orbiting) return;
      orbiting = false;
      grabLocal = null;
      document.body.style.cursor = "";
      releaseSpin();
    };
    const down = (event: PointerEvent) => {
      const targetEl = event.target as HTMLElement | null;
      if (!targetEl?.closest("[role='menu']")) setVoiceMenu(null);
      if (!targetEl?.closest("[data-vol], [data-vol-hold]")) setVolPop(null);
      if (targetEl?.closest("button, a, input, textarea, aside, [role='dialog'], [role='menu'], [data-dock]")) return;
      unlock();
      const phase = hands.down(event.pointerId, event.clientX, event.clientY);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* synthetic events have nothing to capture */
      }
      if (phase === "two") {
        clearHold();
        held = null;
        extracting = false;
        dragLocal = null;
        grabLocal = null;
        cavity?.release();
        beginOrbit();
        return;
      }
      const plus = view?.pickPlus(event.clientX, event.clientY) ?? null;
      if (plus !== null) {
        addLike(plus);
        held = null;
        extracting = false;
        dragLocal = null;
        return;
      }
      const hit = view?.pick(event.clientX, event.clientY) ?? null;
      held = hit;
      extracting = false;
      dragLocal = null;
      if (hit !== null) {
        slotRef.current = hit;
        setSlot(hit);
        dismissCoachRef.current();
        clearHold();
        holdAt.x = event.clientX;
        holdAt.y = event.clientY;
        const index = hit;
        holdTimer = window.setTimeout(() => {
          holdTimer = null;
          const x = Math.min(window.innerWidth - 196, Math.max(12, holdAt.x - 16));
          const y = Math.min(window.innerHeight - 292, Math.max(12, holdAt.y - 8));
          const open = () => setVoiceMenu({ index, x, y });
          try {
            flushSync(open);
          } catch {
            open();
          }
          held = null;
          extracting = false;
          dragLocal = null;
          cavity?.release();
        }, 420);
        return;
      }
      const skin = view?.shellLocal(event.clientX, event.clientY) ?? null;
      if (skin) {
        grabLocal = skin;
        beginOrbit();
      }
    };
    const move = (event: PointerEvent) => {
      const step = hands.move(event.pointerId, event.clientX, event.clientY);
      if (step.kind === "two") {
        clearHold();
        grabLocal = null;
        if (!orbiting) beginOrbit();
        applyDrag(step.dx, 0);
        lift = liftFromDrag(lift, step.dy);
        view?.setLift(lift);
        if (step.zoom) view?.zoomBy(step.zoom);
        if (step.twist) {
          orbit.roll = rollFromTwist(orbit.roll, step.twist);
          view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        }
        return;
      }
      if (step.kind !== "one") return;
      if (holdTimer !== null && Math.hypot(event.clientX - holdAt.x, event.clientY - holdAt.y) > 8) clearHold();
      if (held !== null) {
        const body = bodies[held];
        const spec = specsRef.current[held];
        if (!body || !spec) return;
        const moved = Math.hypot(event.clientX - holdAt.x, event.clientY - holdAt.y) > 8;
        if (!moved) return;
        if (parked[held]) {
          parked[held] = null;
          stuckNotes[held] = [];
          cavity?.unpin(held);
        }
        const under = document.elementFromPoint(event.clientX, event.clientY);
        const overMenu = under instanceof Element && !!under.closest("[data-dock], [data-testid=add-tray]");
        const outside = overMenu || (view?.pastTheRing(event.clientX, event.clientY) ?? false);
        const hitUv = outside ? null : (view?.surfaceAt(event.clientX, event.clientY) ?? null);
        if (hitUv) {
          extracting = false;
          body.u = hitUv.u;
          body.v = hitUv.v;
          body.vu = 0;
          body.vv = 0;
          dragLocal = cavityAnchor(body.u, body.v, shapeRadius(spec.shape, spec.scale));
          parked[held] = { x: dragLocal.x, y: dragLocal.y, z: dragLocal.z };
          cavity?.hold(held, dragLocal);
        } else if (outside) {
          extracting = true;
          dragLocal = null;
          parked[held] = null;
        }
        return;
      }
      if (!orbiting) return;
      if (grabLocal && followRim(event.clientX, event.clientY)) return;
      applyDrag(step.dx, step.dy);
    };
    const up = (event: PointerEvent) => {
      clearHold();
      const phase = hands.up(event.pointerId);
      if (phase === "end-two") {
        if (extracting && held !== null) removeAt(held);
        else if (held !== null && dragLocal) parked[held] = { x: dragLocal.x, y: dragLocal.y, z: dragLocal.z };
        held = null;
        extracting = false;
        dragLocal = null;
        cavity?.release();
        endOrbit();
        return;
      }
      if (phase !== "end-one") return;
      if (extracting && held !== null) removeAt(held);
      else if (held !== null && dragLocal) parked[held] = { x: dragLocal.x, y: dragLocal.y, z: dragLocal.z };
      held = null;
      extracting = false;
      dragLocal = null;
      cavity?.release();
      endOrbit();
    };
    const wheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const hold = target?.closest("[data-vol-hold]");
      if (hold) {
        event.preventDefault();
        const index = Number(hold.getAttribute("data-vol-hold"));
        if (!Number.isFinite(index)) return;
        const dir = event.deltaY > 0 ? -0.05 : 0.05;
        setSpecs((prev) => {
          const next = prev.map((spec, i) =>
            i === index ? { ...spec, volume: clampVolume(spec.volume + dir) } : spec,
          );
          specsRef.current = next;
          return next;
        });
        const rect = hold.getBoundingClientRect();
        setVolPop({ index, x: rect.left + rect.width / 2, y: rect.top });
        return;
      }
      if (target?.closest("input, textarea, [data-vol]")) return;
      event.preventDefault();
      let dy = event.deltaY;
      if (event.deltaMode === 1) dy *= 100;
      else if (event.deltaMode === 2) dy *= window.innerHeight || 800;
      view?.zoomBy(-dy * 0.00115);
    };
    const eatMenu = (event: Event) => event.preventDefault();
    root?.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    canvas.addEventListener("contextmenu", eatMenu);
    window.addEventListener("wheel", wheel, { passive: false });

    const apiConnect = { connect };
    (window.__torus as TorusHandle & { connect?: typeof connect }).connect = apiConnect.connect;

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("deviceorientation", onOrient);
      window.removeEventListener("deviceorientationabsolute", onOrient as EventListener, true);
      window.removeEventListener("devicemotion", onMotion);
      root?.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("wheel", wheel);
      canvas.removeEventListener("contextmenu", eatMenu);
      clearHold();
      if (dropTimer) window.clearTimeout(dropTimer);
      document.body.style.cursor = "";
      view?.dispose();
      cavity?.dispose();
      audio.dispose();
      room?.close();
      delete window.__torus;
    };
  }, []);

  const onShape = (index: number) => {
    if (volHold.current) {
      volHold.current = false;
      return;
    }
    const already = slot === index;
    const pick = voicePick;
    setSlot(index);
    setSpecs((prev) => {
      const next = prev.map((spec, i) => {
        if (i !== index) return spec;
        const withVoice = pick ? { ...spec, instrument: pick } : spec;
        if (!already) return withVoice.on ? withVoice : { ...withVoice, on: true };
        if (pick) return { ...withVoice, on: true };
        return { ...spec, on: !spec.on };
      });
      specsRef.current = next;
      return next;
    });
  };

  const setVolume = (index: number, volume: number) => {
    setSpecs((prev) => {
      const next = prev.map((spec, i) =>
        i === index ? { ...spec, volume: clampVolume(volume) } : spec,
      );
      specsRef.current = next;
      return next;
    });
  };

  const setVoice = (instrument: InstrumentId) => {
    if (volHold.current) {
      volHold.current = false;
      return;
    }
    setVoicePick(instrument);
    setSpecs((prev) => {
      const next = prev.map((spec, i) => (i === slot ? { ...spec, instrument } : spec));
      specsRef.current = next;
      return next;
    });
  };

  const armVol = (index: number) => (event: { currentTarget: HTMLElement }) => {
    if (!specsRef.current[index]) return;
    const el = event.currentTarget;
    if (volTimer.current) window.clearTimeout(volTimer.current);
    volHold.current = false;
    volTimer.current = window.setTimeout(() => {
      volTimer.current = null;
      volHold.current = true;
      const rect = el.getBoundingClientRect();
      setVolPop({ index, x: rect.left + rect.width / 2, y: rect.top });
    }, 320);
  };

  const clearVolArm = () => {
    if (volTimer.current) {
      window.clearTimeout(volTimer.current);
      volTimer.current = null;
    }
  };

  const beginMenuDrag = (index: number) => (event: React.PointerEvent<HTMLButtonElement>) => {
    armVol(index)(event);
    menuDrag.current = { index, x: event.clientX, y: event.clientY, pulled: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveMenuDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = menuDrag.current;
    if (!drag || drag.pulled) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 28) return;
    drag.pulled = true;
    clearVolArm();
    setVolPop(null);
    volHold.current = true;
  };

  const endMenuDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = menuDrag.current;
    menuDrag.current = null;
    clearVolArm();
    if (!drag?.pulled) return;
    volHold.current = true;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const home = hit instanceof Element && hit.closest("[data-shape-row], [data-vol], [data-vol-hold]");
    if (!home) window.__torus?.removeAt(drag.index);
  };

  const toggleMute = () => {
    muteRef.current = !muteRef.current;
    setMuted(muteRef.current);
  };

  const toggleLock = () => {
    spinLockRef.current = !spinLockRef.current;
    setSpinLocked(spinLockRef.current);
  };

  const join = (raw?: string) => {
    const next = (raw ?? draft).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if (next.length < 4) {
      setLinkError("Enter all four letters from the computer.");
      return false;
    }
    setLinkError("");
    joinedRef.current = true;
    setRole("hand");
    setDriving(true);
    setCode(next);
    setDraft(next);
    const hook = window.__torus as (TorusHandle & { connect?: (c: string, n: string) => void }) | undefined;
    hook?.connect?.(next, "hand");
    return true;
  };

  const renderSession = (withSound = true) => (
    <>
      {withSound ? (
        <div className="dock-group" style={groupStyle("#ff2bd6")}>
          <NeonKey
            id="mute"
            label={quiet || muted ? "Unmute" : "Mute"}
            hue="magenta"
            on={quiet || muted}
            onClick={toggleMute}
          >
            {quiet || muted ? <Xero name="muted-speaker" /> : <Xero name="speaker-high-volume" />}
          </NeonKey>
        </div>
      ) : null}
      <div className="dock-group" style={groupStyle("#ffe14a")}>
        {role === "stage" && code ? (
          <button
            type="button"
            data-testid="pairing-code"
            aria-label={`Show code ${code}`}
            onClick={() => setCodeOpen(true)}
            className={
              "neon-code" +
              (linkPhase === "connecting" ? " is-connecting" : "") +
              (linked ? " is-live" : "")
            }
          >
            {linked ? <span className="mr-1 inline-block size-1.5 rounded-full bg-magenta align-middle shadow-[0_0_8px_#ff2bd6]" /> : null}
            {code}
          </button>
        ) : null}
        {role === "stage" && listenUrl ? (
          <a href={listenUrl} target="_blank" rel="noreferrer" aria-label="Listen" className="neon-key neon-amber">
            <Xero name="headphone" />
          </a>
        ) : null}
        {role === "solo" ? (
          <NeonKey id="pair-open" label="Enter a code" hue="amber" on={pairOpen} onClick={() => setPairOpen(true)}>
            <Xero name="link" />
          </NeonKey>
        ) : null}
        {role === "ear" || (role === "hand" && !driving) ? (
          <span className="neon-key neon-amber is-on" aria-label="Listening">
            <Xero name="headphone" />
          </span>
        ) : null}
        {role === "hand" && driving ? (
          <span className="neon-key neon-magenta" aria-label="Sound is on the paired screen">
            <Xero name="muted-speaker" />
          </span>
        ) : null}
        <NeonKey id="info" label="About this instrument" hue="violet" onClick={() => setInfoOpen(true)}>
          <Xero name="information" />
        </NeonKey>
      </div>
    </>
  );

  const renderAdds = (inPad: boolean) => (
    <div className="dock-group" style={groupStyle("#3dfff2")}>
      {SHAPES.map((shape) => (
        <NeonKey
          key={shape}
          id={`add-${shape}`}
          label={`Drop a ${shapeName(shape)} inside the torus`}
          hue={VOICE_HUE[instrumentFor(shape)]}
          disabled={specs.length >= MAX_SHAPES}
          pulse={inPad && specs.length === 0}
          onClick={() => window.__torus?.addType(shape)}
        >
          {shapeGlyph(shape)}
        </NeonKey>
      ))}
    </div>
  );

  const renderPlay = (withAdds: boolean) => (
    <>
      {withAdds ? renderAdds(true) : null}
      {specs.length > 0 ? (
        <div className="dock-group" data-shape-row style={groupStyle("#ff2bd6")}>
          {specs.map((spec, index) => (
            <span key={`${index}-${spec.shape}`} className="contents" data-vol-hold={index}>
              <NeonKey
                id={`power-${index}`}
                label={
                  slot === index
                    ? `${spec.on ? "Silence" : "Drop"} the ${shapeName(spec.shape)}. Drag it off the row to remove it.`
                    : `Choose the ${shapeName(spec.shape)}. Drag it off the row to remove it.`
                }
                hue={VOICE_HUE[spec.instrument]}
                on={slot === index && spec.on}
                onClick={() => onShape(index)}
                onPointerDown={beginMenuDrag(index)}
                onPointerMove={moveMenuDrag}
                onPointerUp={endMenuDrag}
                onPointerCancel={endMenuDrag}
              >
                <span className={spec.on ? "" : "opacity-35"}>{shapeGlyph(spec.shape)}</span>
              </NeonKey>
            </span>
          ))}
        </div>
      ) : null}
      {specs.length > 0 ? (
        <div className="dock-group" style={groupStyle("#ffe14a")}>
          <NeonKey
            id={`volume-down-${slot}`}
            label={`${shapeName(specs[slot]?.shape)} quieter`}
            hue="amber"
            onClick={() => setVolume(slot, (specs[slot]?.volume ?? 0.8) - 0.15)}
          >
            <Xero name="minus" />
          </NeonKey>
          <span className="flex h-8 w-1.5 flex-col-reverse justify-center gap-0.5" aria-hidden="true">
            {[0.2, 0.4, 0.6, 0.8, 1].map((mark) => (
              <span
                key={mark}
                className={
                  "h-1 w-full rounded-sm " +
                  ((specs[slot]?.volume ?? 0) >= mark - 0.01 ? "bg-amber shadow-[0_0_6px_#ffe14a]" : "bg-bone/15")
                }
              />
            ))}
          </span>
          <NeonKey
            id={`volume-up-${slot}`}
            label={`${shapeName(specs[slot]?.shape)} louder`}
            hue="amber"
            onClick={() => setVolume(slot, (specs[slot]?.volume ?? 0.8) + 0.15)}
          >
            <Xero name="plus" />
          </NeonKey>
          <NeonKey
            id="size-down"
            label={`Shrink the ${shapeName(specs[slot]?.shape)}`}
            hue="lime"
            onClick={() => window.__torus?.setScale(slot, (specs[slot]?.scale ?? 1) - 0.15)}
          >
            <Xero name="minus" />
          </NeonKey>
          <NeonKey
            id="size-up"
            label={`Grow the ${shapeName(specs[slot]?.shape)}`}
            hue="lime"
            onClick={() => window.__torus?.setScale(slot, (specs[slot]?.scale ?? 1) + 0.15)}
          >
            <Xero name="plus" />
          </NeonKey>
        </div>
      ) : null}
      {specs.length > 0 ? (
        <div className="dock-group" style={groupStyle("#c084fc")} role="group" aria-label="Instrument for the selected shape">
          {INSTRUMENTS.map((id) => (
            <span
              key={id}
              className="contents"
              data-vol-hold={slot}
              onPointerDown={armVol(slot)}
              onPointerUp={clearVolArm}
              onPointerCancel={clearVolArm}
            >
              <NeonKey
                id={`voice-${id}`}
                label={voiceName(id)}
                hue={VOICE_HUE[id]}
                on={voicePick === id || specs[slot]?.instrument === id}
                onClick={() => setVoice(id)}
              >
                <VoiceIcon id={id} />
              </NeonKey>
            </span>
          ))}
        </div>
      ) : null}
      <div className="dock-group" style={groupStyle("#c084fc")}>
        {booted ? (
          <label className="flex items-center px-1">
            <input
              data-testid="triangles"
              aria-label="Number of triangles"
              type="range"
              min={4}
              max={36}
              step={1}
              value={detail}
              onChange={(event) => {
                const next = clampDetail(Number(event.target.value));
                detailRef.current = next;
                setDetail(next);
              }}
              className="torus-slider"
              style={{ width: "5.5rem" }}
            />
          </label>
        ) : null}
        <div className="flex" role="group" aria-label="Triangles to merge">
          {([1, 2, 3] as const).map((count) => (
            <NeonKey
              key={count}
              id={`merge-${count}`}
              label={
                count === 1
                  ? "One triangle, one note"
                  : count === 2
                    ? "This triangle and the minor third"
                    : "Fourth, note, and fifth"
              }
              hue="violet"
              on={merge === count}
              onClick={() => setMerge(count)}
            >
                <MergeMark count={count} />
            </NeonKey>
          ))}
        </div>
      </div>
    </>
  );

  const renderTips = () => (
    <>
      {linkError ? <p className="px-3 py-1 text-xs text-magenta">{linkError}</p> : null}
    </>
  );

  const controlling = role === "hand" && driving;

  return (
    <main
      data-fullscreen={fsOn ? "on" : "off"}
      data-dock-side="split"
      data-role={role}
      data-link={linkPhase}
      className={
        "relative overflow-hidden bg-ink text-bone " + (fsOn ? "fixed inset-0 h-full w-full" : "h-dvh")
      }
    >
      <canvas
        ref={canvasRef}
        className={
          controlling
            ? "pointer-events-none absolute inset-0 h-full w-full opacity-0"
            : "absolute inset-0 h-full w-full cursor-grab touch-none select-none"
        }
      />

      <div className="corner-tools">
        {controlling ? null : (
          <button
            type="button"
            data-testid="mute"
            aria-pressed={quiet || muted}
            aria-label={quiet || muted ? "Unmute" : "Mute"}
            onClick={toggleMute}
            className={"spin-lock is-sound" + (quiet || muted ? " is-on" : "")}
          >
            {quiet || muted ? <Xero name="muted-speaker" /> : <Xero name="speaker-high-volume" />}
          </button>
        )}
        <button
          type="button"
          data-testid="spin-lock"
          aria-pressed={spinLocked}
          aria-label={spinLocked ? "Unlock the spin" : "Lock the spin"}
          onClick={toggleLock}
          className={"spin-lock" + (spinLocked ? " is-on" : "")}
        >
          {spinLocked ? <Xero name="locked" /> : <Xero name="unlocked" />}
        </button>
      </div>

      {controlling ? null : (
        <div className="pointer-events-none absolute top-1/2 right-2 z-10 flex -translate-y-1/2 flex-col gap-1">
          {Array.from({ length: 12 }, (_, i) => (
            <span
              key={i}
              ref={(el) => {
                lightRefs.current[i] = el;
              }}
              className="block size-1.5 rounded-full bg-cyan shadow-[0_0_10px_#3dfff2,0_0_16px_#ff2bd6] transition duration-150"
              style={{ opacity: 0.35 }}
            />
          ))}
        </div>
      )}

      {controlling ? (
        <div
          data-testid="hand-pad"
          data-dock
          className="hand-pad"
          onPointerDown={() => unlockRef.current()}
        >
          <div className="hand-grid">
            {renderSession()}
            {renderPlay(true)}
            <div ref={noteRef} data-testid="notes" className="hand-notes" />
            {renderTips()}
          </div>
        </div>
      ) : (
        <>
          <div ref={noteRef} data-testid="notes" className="note-readout pointer-events-none absolute inset-x-4 z-10 truncate text-center font-display text-3xl tracking-wide" />

          <header data-dock className="chrome-top">
            <div className="chrome-row">
              {renderSession(false)}
              {renderTips()}
            </div>
          </header>
          <footer data-dock className="chrome-bottom">
            <div className="chrome-row">{renderPlay(false)}</div>
            <div className={"add-corner" + (specs.length === 0 ? " is-inviting" : "")} data-testid="add-tray">
              {renderAdds(false)}
            </div>
          </footer>
        </>
      )}

      {volPop && specs[volPop.index] ? (
        <div
          data-vol
          data-testid="volume-slider"
          className="vol-pop"
          style={{ left: volPop.x, top: volPop.y }}
        >
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            aria-label={`Volume for the ${shapeName(specs[volPop.index]?.shape)}`}
            value={specs[volPop.index]?.volume ?? 0.8}
            onChange={(event) => setVolume(volPop.index, Number(event.target.value))}
          />
        </div>
      ) : null}

      {linkPhase === "connecting" || pairNote ? (
        <div
          data-testid="pair-status"
          data-phase={pairNote && linkPhase === "connected" ? "connected" : "connecting"}
          role="status"
          className={
            "pair-status" +
            (role === "hand" ? " is-card" : "") +
            (pairNote && linkPhase === "connected" ? " is-connected" : " is-connecting")
          }
        >
          {pairNote && linkPhase === "connected" ? (
            <>
              <span className="pair-status-title">Connected</span>
              <span>On the same network this works better.</span>
            </>
          ) : (
            <>
              <Xero name="hourglass-not-done" className="animate-spin" />
              <span className="pair-status-title">Connecting{code ? ` ${code}` : ""}</span>
              <span>On the same network this is more reliable.</span>
              {role === "hand" ? (
                <button
                  type="button"
                  className="pair-cancel"
                  onClick={() => {
                    setLinkPhase("off");
                    setPairNote(false);
                    setPairOpen(true);
                  }}
                >
                  Try another code
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {codeOpen && role === "stage" && code ? (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-ink/80 px-6"
          onClick={() => setCodeOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Pairing code"
            data-testid="code-center"
            className="w-full max-w-sm rounded-[2rem] bg-white px-8 py-8 text-center"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="text-xs tracking-[0.28em] text-ink/50 uppercase">This screen</p>
            <p className="mt-3 font-display text-7xl leading-none tracking-[0.18em] text-ink">{code}</p>
            <p className="mt-4 text-sm text-ink/70" data-testid="pair-card-status">
              {linkPhase === "connecting"
                ? "Connecting…"
                : linked
                  ? "Connected. On the same network this works better."
                  : "Waiting for a phone"}
            </p>
            {qr ? (
              <img src={qr} alt={`Scan to control session ${code}`} className="mx-auto mt-6 block size-64" />
            ) : null}
            <button
              type="button"
              onClick={() => setCodeOpen(false)}
              className="mt-6 h-11 rounded-full px-6 text-xs tracking-[0.22em] text-ink/60 uppercase"
            >
              Close
            </button>
          </div>
        </div>
      ) : null}

      {!booted ? (
        <div
          data-testid="boot"
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
        >
          <Xero name="hourglass-not-done" className="is-boot animate-spin" />
        </div>
      ) : null}

      {pairOpen ? (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-ink px-6"
          onClick={() => setPairOpen(false)}
        >
          <form
            role="dialog"
            aria-label="Enter the pairing code"
            data-testid="pair-dialog"
            className="w-full max-w-sm rounded-[2rem] bg-white px-8 py-8 text-center"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const field = event.currentTarget.querySelector("input");
              const raw = field instanceof HTMLInputElement ? field.value : draft;
              if (join(raw)) setPairOpen(false);
            }}
          >
            <p className="text-xs tracking-[0.28em] text-ink/50 uppercase">Computer code</p>
            <p className="mt-3 text-sm text-ink/70">
              Open this site on a computer, then type the four letters it shows.
            </p>
            <input
              data-testid="pair-dialog-code"
              value={draft}
              onChange={(event) => setDraft(event.target.value.toUpperCase())}
              maxLength={4}
              autoCapitalize="characters"
              aria-label="Pairing code"
              className="mt-4 h-14 w-full rounded-2xl border border-ink/15 bg-bone px-3 text-center font-display text-4xl tracking-[0.28em] text-ink uppercase"
            />
            <button type="submit" className="mt-4 h-11 rounded-full bg-ink px-6 text-sm text-bone">
              Steer that screen
            </button>
            <button
              type="button"
              onClick={() => setPairOpen(false)}
              className="mt-2 h-11 rounded-full px-6 text-xs tracking-[0.22em] text-ink/50 uppercase"
            >
              Close
            </button>
            {linkError ? <p className="mt-2 text-xs text-gold">{linkError}</p> : null}
          </form>
        </div>
      ) : null}

      {voiceMenu ? (
        <div
          role="menu"
          data-testid="voice-menu"
          aria-label={`Voice for the ${shapeName(specs[voiceMenu.index]?.shape)}`}
          className="absolute z-50 flex gap-1 rounded-full p-1"
          style={{ left: voiceMenu.x, top: voiceMenu.y, ...groupStyle("#c084fc") }}
        >
          {INSTRUMENTS.map((id) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={specs[voiceMenu.index]?.instrument === id}
              aria-label={voiceName(id)}
              data-testid={`voice-menu-${id}`}
              onClick={() => {
                window.__torus?.setInstrument(voiceMenu.index, id);
                setVoiceMenu(null);
              }}
              className={
                `neon-key neon-${VOICE_HUE[id]}` +
                (specs[voiceMenu.index]?.instrument === id ? " is-on" : "")
              }
            >
              <VoiceIcon id={id} />
            </button>
          ))}
        </div>
      ) : null}

      {infoOpen ? (
        <div className="absolute inset-0 z-30 flex items-end justify-center bg-ink/70 sm:items-center">
          <article className="max-h-[86%] w-full overflow-y-auto rounded-t-3xl border border-gold/30 bg-ink-2 px-6 py-6 text-bone sm:max-w-lg sm:rounded-3xl">
            <div className="flex items-start justify-between gap-4">
              <h1 className="font-display text-4xl leading-none text-gold">Torus</h1>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setInfoOpen(false)}
                className="flex size-11 items-center justify-center rounded-full border border-bone/20 text-bone"
              >
                <Xero name="cross-mark" />
              </button>
            </div>
            <div className="mt-5 space-y-5 text-sm leading-relaxed text-bone-dim">
              <section>
                <h2 className="font-display text-2xl text-gold">Start</h2>
                <p className="mt-1">
                  The ring opens empty. The blinking shapes in the bottom corner drop one inside the glass, and the tone fades in.
                </p>
              </section>
              <section>
                <h2 className="font-display text-2xl text-gold">Inside</h2>
                <p className="mt-1">
                  A shape stays in the tube. It falls with the tilt of the ring and rests on the
                  inner surface. It does not float outside the glass. The note follows it as it
                  rolls from triangle to triangle.
                </p>
              </section>
              <section>
                <h2 className="font-display text-2xl text-gold">Move</h2>
                <p className="mt-1">
                  Drag the glass and keep pulling. The part under your hand follows. Pull down on the outside facing you and the ring rolls toward you. Pull down on the far inside and that edge goes down, so the ring rolls up and away. Pull the near rim up and it rolls away.
                  Let go and it keeps spinning that way. Spin again to go faster, then it slows down. The lock in the top corner holds the speed it has right now. The sound button is beside it.
                  The scroll wheel zooms. The ring can shrink until it is a quarter of the screen.
                  Drag a shape onto a triangle and hold it there. It stays, that note holds, and the name stays above it.
                  Drag the shape past the ring, or drag its button off the row, or select it and press delete, and it leaves.
                  Two fingers slide the glass up or down. One finger up and the other down twists the glass the way the fingers turn. Pinch to zoom. One finger still turns it.
                  On a phone, the screen fills the window. Hold it upright or sideways and the buttons stay put. When the phone is level, the glass eases back to level. Tilt and it follows.
                  Left and right arrows change the spin by one percent. Up and down nudge the shapes.
                </p>
              </section>
              <section>
                <h2 className="font-display text-2xl text-gold">Sound</h2>
                <p className="mt-1">
                  Glass is a singing bowl, Mallet a soft bar, Air a flute, Bell a chime, and String a bowed tone.
                  Each voice has its own color, and the shape uses that color.
                  Choose a voice, then a shape, or the other way around. Hold a shape or a voice, or scroll on it, and a slider sets that shape’s volume.
                  Tap that shape again in the row to silence it. The tone fades out, and fades back in when you turn it on.
                </p>
                <p className="mt-2">
                  Chord 1 is the triangle under the shape. 2 adds the minor third. 3 is the fourth,
                  the note, and the fifth. The slider sets how many triangles cover the torus.
                </p>
              </section>
              <section>
                <h2 className="font-display text-2xl text-gold">Screens</h2>
                <p className="mt-1">
                  A computer shows a code. Click it to bring the code to the center. A phone enters that code and becomes the controller:
                  the buttons sit in the middle of the screen and the ring stays on the computer. Move the phone and the computer’s ring follows.
                  When the link comes up, both screens say they are connected. On the same network the motion stays smoother.
                  The phone stays silent. If the phone drops, the sound fades, the ring returns to center, and the code comes back for the next person.
                  Each computer has its own code, so several pairs can play at once. Mute on the phone quiets the computer too.
                  The listen link is for everyone else. A phone used on its own does not join a room until you enter a code.
                </p>
              </section>
              <section>
                <h2 className="font-display text-2xl text-gold">Where this comes from</h2>
                <p className="mt-1">
                  The triangles are Áureo Puerta Carreño’s musical surface. The shapes are rigid
                  bodies in{" "}
                  <a className="text-gold underline" href="https://github.com/dimforge/rapier">
                    Rapier
                  </a>
                  , held inside the glass. The icons are{" "}
                  <a className="text-gold underline" href="https://github.com/maximusmaximus/xeroemoji">
                    Xero Emoji
                  </a>{" "}
                  by Max Infeld.
                </p>
              </section>
            </div>

            {role === "stage" ? (
              <p className="mt-5 text-sm text-gold">
                This screen’s code is {code}. One phone controls it.
              </p>
            ) : (
              <form
                className="mt-5 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const field = event.currentTarget.querySelector("input");
                  join(field instanceof HTMLInputElement ? field.value : draft);
                }}
              >
                <input
                  data-testid="pair-code"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value.toUpperCase())}
                  maxLength={4}
                  autoCapitalize="characters"
                  aria-label="Pairing code"
                  className="h-12 w-28 rounded-2xl border border-bone/20 bg-ink px-3 tracking-[0.3em] text-bone uppercase"
                />
                <button type="submit" className="h-12 rounded-full bg-ice px-4 text-sm text-ink">
                  Drive that screen
                </button>
                {linked ? <span className="self-center text-xs text-ice">linked</span> : null}
              </form>
            )}
            {linkError ? <p className="mt-2 text-xs text-gold">{linkError}</p> : null}

            <ul className="mt-6 space-y-2 text-sm">
              <li>
                <a className="text-gold underline" href="https://doi.org/10.5281/zenodo.24096984">
                  The paper
                </a>
              </li>
              <li>
                <a className="text-gold underline" href="https://thesecretpatternofmusic.com">
                  thesecretpatternofmusic.com
                </a>
              </li>
              <li>
                <a className="text-gold underline" href="https://github.com/maximusmaximus/secret-pattern-music">
                  Pattern code
                </a>
              </li>
              <li>
                <a
                  className="text-gold underline"
                  href="https://github.com/maximusmaximus/music-torus-instrument"
                >
                  Instrument code
                </a>
              </li>
            </ul>
            <p className="mt-6 font-display text-xl text-bone">
              Made in SF with ❤️ by{" "}
              <a className="text-gold" href="https://maxi.grok.me">
                maxi.grok.me
              </a>
            </p>
          </article>
        </div>
      ) : null}
    </main>
  );
}
