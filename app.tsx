import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import QRCode from "qrcode";
import {
  clampEq,
  DEFAULT_EQ,
  EQ_CURVE_PRESETS,
  EQ_LIMITS,
  eqEquals,
  eqIsFlat,
  isCompactSpeakerDevice,
  isSpatialMode,
  SPATIAL_MODES,
  SpatialEngine,
  type EqSettings,
  type SpatialMode,
} from "./audio";
import type { CavityWorld } from "./cavity";
import { EqCurveGraph, formatDb, formatFreq } from "./eq-graph";
import { HandRig, liftFromDrag, rollFromTwist } from "./gestures";
import {
  angDiff,
  blendSpin,
  cavityAnchor,
  coastPose,
  composePose,
  defaultShelf,
  deviceGravity,
  flickVelocity,
  gravityToTiltOffset,
  LEVEL_TOWARD,
  normalizeVec3,
  pointToTorus,
  scaleSpin,
  screenDragInRoll,
  stepPatternPose,
  topSpawnUv,
  TUMBLE,
  tumble,
  wrap,
  wrapPi,
  type Drive,
  type MotionPattern,
  type PatternBase,
  type ProbeBody,
  type ShelfSpot,
  type TorusPose,
  type Vec3,
} from "./motion";
import {
  buildCustomPreset,
  deleteCustomPreset,
  displayPlayCount,
  findPreset,
  isBuiltinPresetId,
  loadCustomPresets,
  loadPresetCounts,
  MAX_CUSTOM_PRESETS,
  parsePopularResponse,
  PRESET_TIER_LABELS,
  PRESET_TIERS,
  PRESETS,
  rankedPopularPresets,
  recordPresetPlay,
  resolvePresetProbes,
  saveCustomPreset,
  type CustomPreset,
  type LiveSetupSnapshot,
  type PresetPlayCounts,
  type PresetTier,
  type TorusPreset,
} from "./presets";
import {
  classifySignalingStatus,
  describeTransport,
  evaluateRoomPeers,
  isAckMessage,
  normalizePairCode,
  resolvePopularUrl,
  resolveRtcUrl,
  selectDriverSeat,
  type PairRole,
  type RoomPeer,
} from "./pairing";
import { decodeState, encodeState, specsFromWire, type WireState } from "./protocol";
import {
  buildShareUrl,
  parseShareFromLocation,
  type ShareableSetup,
} from "./share";
import {
  fullscreenActive,
  heldAngle,
  homePoseForViewport,
  isMobileLandscapePlay,
  isPhoneLayout,
  orientationMode,
} from "./stage";
import {
  centsBetweenHz,
  clampA4Hz,
  clampDetail,
  clampMerge,
  DEFAULT_A4_HZ,
  gridFromDetail,
  MAX_A4_HZ,
  mergedNotes,
  midiLabel,
  MIN_A4_HZ,
  TUNING_PRESETS,
  type MergeCount,
  type TriId,
} from "./theory";
import {
  clampScale,
  clampVolume,
  instrumentFor,
  instrumentHex,
  INSTRUMENTS,
  isInstrument,
  isShape,
  MAX_SHAPES,
  shapeRadius,
  SHAPES,
  SPEC_KEY,
  type InstrumentId,
  type ProbeSpec,
  type ShapeId,
} from "./types";
import type { TorusView } from "./view";
import { Xero } from "./xero";

const MERGE_KEY = "torus-merge-v1";
const DETAIL_KEY = "torus-detail-v2";
const SPATIAL_KEY = "torus-spatial-v1";
const GRAVITY_MAG = 9.2;

type GyroState = "unavailable" | "prompt" | "on" | "off" | "denied";

type RoomClient = {
  join: () => Promise<void>;
  broadcast: (data: unknown) => void;
  send?: (data: unknown, peerId?: string) => void;
  close: () => void;
};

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
  unpinAt: (index: number) => void;
  setInstrument: (index: number, instrument: InstrumentId) => void;
  insert: () => void;
  lift: () => void;
  openInfo: () => void;
  getPose: () => { yaw: number; pitch: number };
  getSpin: () => { yaw: number; pitch: number; vy: number; vp: number };
  getGravity: () => Vec3;
  getGyroState: () => GyroState;
  setTilt: (yaw: number, pitch: number, roll?: number) => void;
  applyOrient: (beta: number, gamma: number, angle: number) => void;
  acceptPose: (yaw: number, pitch: number, vy?: number, vp?: number) => void;
  recenter: () => void;
  fitView: () => void;
  zoomBy: (delta: number) => void;
  shellAt: (x: number, y: number) => boolean;
  getZoom: () => number;
  getFitZoom: () => number;
  getBounds: () => { left: number; right: number; top: number; bottom: number; width: number; height: number } | null;
  getPan: () => number;
  getRoll: () => number;
  getShelves: () => Array<{ x: number; y: number }>;
  probeScreen: () => Array<{ x: number; y: number }>;
  containment: () => Array<{ tube: number; reach: number; inside: boolean }>;
  connect?: (code: string, name: PairRole) => Promise<void>;
  disconnect?: () => void;
  toggleGyro?: () => void;
  previewVoice?: (instrument: InstrumentId) => void;
  setSpatialMode?: (mode: SpatialMode) => void;
  getSpatialMode?: () => SpatialMode;
  setHoldZoom?: (dir: -1 | 0 | 1) => void;
  applyPreset?: (presetOrId: string | TorusPreset) => void;
  stepPreset?: (dir: -1 | 1) => void;
  applyShareSetup?: (setup: ShareableSetup) => void;
  snapshotSetup?: () => LiveSetupSnapshot | null;
  getPattern?: () => MotionPattern;
  getSceneGain?: () => number;
  getA4Hz?: () => number;
  setA4Hz?: (hz: number) => void;
  getEq?: () => EqSettings;
  setEq?: (patch: Partial<EqSettings>) => void;
  getSpectrum?: (out: Uint8Array<ArrayBuffer>) => boolean;
  getSampleRate?: () => number;
  getShareUrl?: () => string;
  markModified?: () => void;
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

const VOICE_LABELS: Record<InstrumentId, string> = {
  glass: "Glass",
  mallet: "Mallet",
  air: "Air",
  bell: "Bell",
  string: "String",
  organ: "Organ",
  synth: "Synth",
  bass: "Bass",
  harp: "Harp",
  brass: "Brass",
  reed: "Reed",
  choir: "Choir",
  kalimba: "Kalimba",
  pad: "Pad",
  pulse: "Pulse",
};

function voiceName(id: InstrumentId): string {
  return VOICE_LABELS[id] ?? "Glass";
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

function VoiceIcon({ id }: { id: InstrumentId }) {
  if (id === "glass") return <Xero name="wine-glass" />;
  if (id === "mallet") return <Xero name="hammer" />;
  if (id === "air") return <Xero name="flute" />;
  if (id === "bell") return <Xero name="bell" />;
  if (id === "string") return <Xero name="violin" />;
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "ui-ico voice-ico",
    "aria-hidden": true,
  };
  switch (id) {
    case "organ":
      return (
        <svg {...common}>
          <path d="M5 20V8M9.5 20V4M14.5 20V6M19 20v-9M3.5 20h17" />
        </svg>
      );
    case "synth":
      return (
        <svg {...common}>
          <path d="M3 16 10 7v10l7-9v8l4-4" />
        </svg>
      );
    case "bass":
      return (
        <svg {...common}>
          <rect x="4.5" y="3" width="15" height="18" rx="3" />
          <circle cx="12" cy="14" r="3.6" />
          <circle cx="12" cy="7.3" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "harp":
      return (
        <svg {...common}>
          <path d="M6 20V4c4 0 6 4 12 4l-6 12H6Z" />
          <path d="M9.2 6.8V20M12.2 8.2v9.2M15 8.5v5.1" strokeWidth="1.5" />
        </svg>
      );
    case "brass":
      return (
        <svg {...common}>
          <path d="M3 13h9l7.5-5v10L12 13" />
          <path d="M7.5 13v3a2 2 0 0 0 4 0v-3" />
        </svg>
      );
    case "reed":
      return (
        <svg {...common}>
          <path d="M7 4h3l1.5 11a2.5 2.5 0 0 0 5 .4l.7-3.4H20" />
          <circle cx="10.2" cy="9" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="10.8" cy="12.5" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "choir":
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6.2" rx="5.5" ry="2.2" />
          <path d="M6.5 14c1.6-2 3.5-3 5.5-3s3.9 1 5.5 3" />
          <path d="M4.5 18.5c2.2-2.2 4.8-3.2 7.5-3.2s5.3 1 7.5 3.2" />
        </svg>
      );
    case "kalimba":
      return (
        <svg {...common}>
          <rect x="5" y="4" width="14" height="16" rx="4" />
          <path d="M8.5 4v7.5M10.8 4v9.5M13.2 4v9.5M15.5 4v7.5" strokeWidth="1.6" />
          <circle cx="12" cy="16.2" r="1.4" />
        </svg>
      );
    case "pad":
      return (
        <svg {...common}>
          <path d="M3 12c2.5-4.5 5.5-4.5 9 0s6.5 4.5 9 0" />
          <path d="M3 17c2.5-3.5 5.5-3.5 9 0s6.5 3.5 9 0" opacity="0.65" />
          <path d="M3 7c2.5-3.5 5.5-3.5 9 0s6.5 3.5 9 0" opacity="0.65" />
        </svg>
      );
    case "pulse":
      return (
        <svg {...common}>
          <path d="M3 16h3.5V8H12v8h5.5V8H21" />
        </svg>
      );
  }
}

function TiltIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <rect x="7.5" y="3.5" width="9" height="17" rx="2" transform="rotate(-14 12 12)" />
      <path d="M4.2 14.5a8.5 8.5 0 0 1 1.1-6.9" />
      <path d="M19.8 9.5a8.5 8.5 0 0 1-1.1 6.9" />
    </svg>
  );
}

function RecenterIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <circle cx="12" cy="12" r="5.5" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function SpatialIcon({ mode }: { mode: SpatialMode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      {mode === "off" ? (
        <path d="M4.5 4.5 19.5 19.5" opacity="0.75" />
      ) : mode === "inside" ? (
        <>
          <circle cx="12" cy="12" r="5.8" strokeDasharray="3 2.6" />
          <circle cx="12" cy="12" r="9.3" />
        </>
      ) : (
        <>
          <path d="M8.1 8.1a5.5 5.5 0 0 0 0 7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8" />
          <path d="M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6" />
        </>
      )}
    </svg>
  );
}

function FullscreenIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}

function DropFreeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <path d="M12 4v12" />
      <path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
      <path d="M6 20h12" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="ui-ico" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.1.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.85.09-.67.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.35 9.35 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z" />
    </svg>
  );
}

function ShareLinkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      <circle cx="18" cy="5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="19" r="2.6" />
      <path d="m8.3 10.7 7.4-4.4M8.3 13.3l7.4 4.4" />
    </svg>
  );
}

function ChevronIcon({ dir }: { dir: "left" | "right" }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="ui-ico" aria-hidden="true">
      {dir === "right" ? <path d="m7.5 4.5 5.5 5.5-5.5 5.5" /> : <path d="m12.5 4.5-5.5 5.5 5.5 5.5" />}
    </svg>
  );
}

function ScrollStrip({
  watch,
  moreLabel = "Scroll to more controls",
  wrapClass,
  testId,
  ariaLabel,
  onOverflowChange,
  children,
}: {
  watch: string;
  moreLabel?: string;
  wrapClass?: string;
  testId?: string;
  ariaLabel?: string;
  onOverflowChange?: (overflows: boolean) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
      onOverflowChange?.(left || right);
    };
    sync();
    const rafId = window.requestAnimationFrame(sync);
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    window.addEventListener("resize", sync);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [watch]);

  const nudge = (dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(180, Math.round(el.clientWidth * 0.72)), behavior: "smooth" });
  };

  return (
    <div
      data-testid={testId ? `${testId}-wrap` : undefined}
      data-fade-left={edges.left ? "true" : "false"}
      data-fade-right={edges.right ? "true" : "false"}
      className={
        "dock-strip-wrap" +
        (wrapClass ? ` ${wrapClass}` : "") +
        (edges.left ? " has-fade-left" : "") +
        (edges.right ? " has-fade-right" : "")
      }
    >
      <div
        ref={ref}
        data-testid={testId}
        role={ariaLabel ? "group" : undefined}
        aria-label={ariaLabel}
        className="dock-strip"
        onScroll={(event) => {
          const el = event.currentTarget;
          const left = el.scrollLeft > 4;
          const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
          setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
        }}
      >
        {children}
      </div>
      {edges.left ? (
        <button
          type="button"
          data-testid={testId ? `${testId}-left` : "strip-more-left"}
          aria-label="Scroll to previous controls"
          onClick={() => nudge(-1)}
          className="strip-cue is-left"
        >
          <ChevronIcon dir="left" />
        </button>
      ) : null}
      {edges.right ? (
        <button
          type="button"
          data-testid={testId ? `${testId}-right` : "strip-more-right"}
          aria-label={moreLabel}
          onClick={() => nudge(1)}
          className="strip-cue is-right"
        >
          <ChevronIcon dir="right" />
        </button>
      ) : null}
    </div>
  );
}

type NeonHue = "cyan" | "magenta" | "lime" | "amber" | "violet";

function groupStyle(color: string): CSSProperties {
  return { "--group": color } as CSSProperties;
}

function keyStyle(color: string): CSSProperties {
  return { "--key": color } as CSSProperties;
}

function NeonKey({
  id,
  label,
  title,
  hue,
  color,
  on,
  selected,
  disabled,
  pulse,
  extraClass,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  children,
}: {
  id?: string;
  label: string;
  title?: string;
  hue?: NeonHue;
  color?: string;
  on?: boolean;
  selected?: boolean;
  disabled?: boolean;
  pulse?: boolean;
  extraClass?: string;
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
      data-selected={selected === undefined ? undefined : selected ? "true" : "false"}
      aria-label={label}
      title={title ?? label}
      aria-pressed={selected ?? on}
      disabled={disabled}
      style={color ? keyStyle(color) : undefined}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={`neon-key${hue ? ` neon-${hue}` : ""}${on ? " is-on" : ""}${selected ? " is-selected" : ""}${pulse ? " is-empty" : ""}${extraClass ? ` ${extraClass}` : ""}`}
    >
      {children}
    </button>
  );
}

function supportsElementFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as Document & { fullscreenEnabled?: boolean; webkitFullscreenEnabled?: boolean };
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  return Boolean((doc.fullscreenEnabled && el.requestFullscreen) || (doc.webkitFullscreenEnabled && el.webkitRequestFullscreen));
}

function clearPairQuery(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("control") || url.searchParams.has("listen")) {
      url.searchParams.delete("control");
      url.searchParams.delete("listen");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  } catch {
    /* ignore restricted history contexts */
  }
}

export function InstrumentApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lightRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const noteRef = useRef<HTMLDivElement>(null);
  const [specs, setSpecs] = useState<ProbeSpec[]>([]);
  const [pinnedFlags, setPinnedFlags] = useState<boolean[]>([]);
  const [merge, setMerge] = useState<MergeCount>(1);
  const [detail, setDetail] = useState(6);
  const [slot, setSlot] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<"presets" | "advanced" | "guide">("presets");
  const [presetTier, setPresetTier] = useState<"all" | PresetTier>("all");
  const [morePopular, setMorePopular] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const activePresetIdRef = useRef<string | null>(null);
  activePresetIdRef.current = activePresetId;
  const [presetModified, setPresetModified] = useState(false);
  const presetModifiedRef = useRef(false);
  const [a4Hz, setA4Hz] = useState<number>(DEFAULT_A4_HZ);
  const a4HzRef = useRef<number>(DEFAULT_A4_HZ);
  const [eq, setEq] = useState<EqSettings>(() => ({ ...DEFAULT_EQ }));
  const eqRef = useRef<EqSettings>({ ...DEFAULT_EQ });
  const [shareUrl, setShareUrl] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);
  const [presetCounts, setPresetCounts] = useState<PresetPlayCounts>(() => loadPresetCounts());
  const [globalPopular, setGlobalPopular] = useState<PresetPlayCounts>({});
  const [globalTotalPlays, setGlobalTotalPlays] = useState(0);
  const [globalSynced, setGlobalSynced] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadCustomPresets());
  const customPresetsRef = useRef<CustomPreset[]>(customPresets);
  customPresetsRef.current = customPresets;
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");
  const lastPopularFetchRef = useRef(0);
  const [role, setRole] = useState<PairRole>("solo");
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState("");
  const [linked, setLinked] = useState(false);
  const [linkPhase, setLinkPhase] = useState<"off" | "connecting" | "connected">("off");
  const [linkVia, setLinkVia] = useState<"direct" | "relay" | null>(null);
  const [audioLocked, setAudioLocked] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [voicesOverflow, setVoicesOverflow] = useState(false);
  const [pairNote, setPairNote] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [signalWarn, setSignalWarn] = useState("");
  const [fsOn, setFsOn] = useState(false);
  const [canFs, setCanFs] = useState(false);
  const [handheld, setHandheld] = useState(false);
  const [compactSpeaker, setCompactSpeaker] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeHiddenRef = useRef(false);
  const [landscapeHint, setLandscapeHint] = useState(false);
  const landscapeHintTimer = useRef<number | null>(null);
  const [spatial, setSpatial] = useState<SpatialMode>("wide");
  const spatialRef = useRef<SpatialMode>("wide");
  const spatialSavedRef = useRef(false);
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [gyroState, setGyroState] = useState<GyroState>("unavailable");
  const [tiltNotice, setTiltNotice] = useState("");
  const [booted, setBooted] = useState(false);
  const [qr, setQr] = useState("");
  const [codeOpen, setCodeOpen] = useState(false);
  const [listenUrl, setListenUrl] = useState("");
  const [driving, setDriving] = useState(false);
  const [muted, setMuted] = useState(false);
  const [spinLocked, setSpinLocked] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [voiceMenu, setVoiceMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [voicePick, setVoicePick] = useState<InstrumentId | null>(null);
  const [volPop, setVolPop] = useState<{ index: number; x: number; y: number; below: boolean } | null>(null);
  const volHold = useRef(false);
  const volTimer = useRef<number | null>(null);
  const menuDrag = useRef<{ index: number; x: number; y: number; pulled: boolean } | null>(null);
  const muteRef = useRef(false);
  const spinLockRef = useRef(false);
  const handheldRef = useRef(false);
  const voicePickRef = useRef<InstrumentId | null>(null);
  const unlockRef = useRef<(askMotion?: boolean) => void>(() => {});
  const [quiet, setQuiet] = useState(false);
  const quietRef = useRef(false);
  const joinedRef = useRef(false);

  const specsRef = useRef(specs);
  const mergeRef = useRef(merge);
  const detailRef = useRef(6);
  const slotRef = useRef(0);
  const roleRef = useRef<PairRole>(role);
  specsRef.current = specs;
  mergeRef.current = merge;
  detailRef.current = detail;
  slotRef.current = slot;
  roleRef.current = role;
  voicePickRef.current = voicePick;

  const openVolAt = (index: number, rect: DOMRect) => {
    const x = Math.min(window.innerWidth - 30, Math.max(30, rect.left + rect.width / 2));
    const below = rect.top < 176;
    const y = below ? Math.min(window.innerHeight - 170, rect.bottom) : rect.top;
    setVolPop({ index, x, y, below });
  };

  useEffect(() => {
    try {
      localStorage.removeItem(SPEC_KEY);
      const savedMerge = Number(localStorage.getItem(MERGE_KEY));
      if (savedMerge) setMerge(clampMerge(savedMerge));
      const savedDetail = Number(localStorage.getItem(DETAIL_KEY));
      if (savedDetail) setDetail(clampDetail(savedDetail));
    } catch {
      /* private mode */
    }
    const params = new URLSearchParams(window.location.search);
    const control = normalizePairCode(params.get("control") || "");
    const listen = normalizePairCode(params.get("listen") || "");
    const viewport = {
      coarse: window.matchMedia("(pointer: coarse)").matches,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const phone = isPhoneLayout(viewport);
    const compact = isCompactSpeakerDevice(viewport);
    let savedSpatial: SpatialMode | null = null;
    try {
      const raw = localStorage.getItem(SPATIAL_KEY);
      if (isSpatialMode(raw)) savedSpatial = raw;
    } catch {
      /* private mode */
    }
    const initialSpatial: SpatialMode = savedSpatial ?? (compact ? "off" : "wide");
    spatialSavedRef.current = savedSpatial !== null;
    spatialRef.current = initialSpatial;
    setSpatial(initialSpatial);
    setCompactSpeaker(compact);
    window.__torus?.setSpatialMode?.(initialSpatial);
    handheldRef.current = phone;
    setHandheld(phone);
    setOrientation(orientationMode(window.innerWidth, window.innerHeight));
    setCanFs(supportsElementFullscreen());
    if (control.length === 4) {
      setCode(control);
      setDraft(control);
      setRole("hand");
      setDriving(true);
    } else if (listen.length === 4) {
      setCode(listen);
      setDraft(listen);
      setRole("ear");
    } else if (!phone) {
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
      const viewport = {
        coarse: window.matchMedia("(pointer: coarse)").matches,
        maxTouchPoints: navigator.maxTouchPoints || 0,
        width: window.innerWidth,
        height: window.innerHeight,
      };
      const phone = isPhoneLayout(viewport);
      const compact = isCompactSpeakerDevice(viewport);
      const hideChrome = isMobileLandscapePlay(viewport);
      handheldRef.current = phone;
      setHandheld(phone);
      setCompactSpeaker(compact);
      if (hideChrome !== chromeHiddenRef.current) {
        chromeHiddenRef.current = hideChrome;
        setChromeHidden(hideChrome);
        if (landscapeHintTimer.current !== null) {
          window.clearTimeout(landscapeHintTimer.current);
          landscapeHintTimer.current = null;
        }
        if (hideChrome) {
          setVoiceMenu(null);
          setVolPop(null);
          setLandscapeHint(true);
          landscapeHintTimer.current = window.setTimeout(() => {
            landscapeHintTimer.current = null;
            setLandscapeHint(false);
          }, 2400);
        } else {
          setLandscapeHint(false);
        }
      }
      if (!spatialSavedRef.current) {
        const autoMode: SpatialMode = compact ? "off" : "wide";
        if (spatialRef.current !== autoMode) {
          spatialRef.current = autoMode;
          setSpatial(autoMode);
          window.__torus?.setSpatialMode?.(autoMode);
        }
      }
      setOrientation(orientationMode(window.innerWidth, window.innerHeight));
    };
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      if (landscapeHintTimer.current !== null) {
        window.clearTimeout(landscapeHintTimer.current);
        landscapeHintTimer.current = null;
      }
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);

  useEffect(() => {
    if (!tiltNotice) return;
    const id = window.setTimeout(() => setTiltNotice(""), 4200);
    return () => window.clearTimeout(id);
  }, [tiltNotice]);

  const popularEndpoint = resolvePopularUrl(
    (import.meta as ImportMeta & { env?: { VITE_RTC_URL?: string } }).env?.VITE_RTC_URL,
  );

  const refreshGlobalPopular = (force = false) => {
    const now = Date.now();
    if (!force && now - lastPopularFetchRef.current < 20_000) return;
    lastPopularFetchRef.current = now;
    void fetch(popularEndpoint, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const parsed = parsePopularResponse(data);
        if (!parsed) return;
        setGlobalPopular(parsed.counts);
        setGlobalTotalPlays(parsed.totalPlays);
        setGlobalSynced(true);
      })
      .catch(() => {
        /* offline or host without preset stats endpoint — fall back to local counts */
      });
  };

  useEffect(() => {
    refreshGlobalPopular(true);
  }, []);

  useEffect(() => {
    if (infoOpen) refreshGlobalPopular(false);
    else setSaveOpen(false);
  }, [infoOpen]);

  useEffect(() => {
    if (role !== "stage" || code.length < 4) {
      setQr("");
      setListenUrl("");
      return;
    }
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
    if (!copiedLink) return;
    const id = window.setTimeout(() => setCopiedLink(false), 2000);
    return () => window.clearTimeout(id);
  }, [copiedLink]);

  useEffect(() => {
    if (!copiedShare) return;
    const id = window.setTimeout(() => setCopiedShare(false), 2200);
    return () => window.clearTimeout(id);
  }, [copiedShare]);

  useEffect(() => {
    if (!booted) return;
    const live = window.__torus?.getShareUrl?.();
    if (live) setShareUrl(live);
  }, [
    booted,
    infoOpen,
    infoTab,
    specs,
    pinnedFlags,
    detail,
    merge,
    spinLocked,
    spatial,
    gyroState,
    a4Hz,
    eq,
    activePresetId,
    presetModified,
  ]);

  useEffect(() => {
    if (joinedRef.current) return;
    if (role === "solo" || code.length < 4) return;
    if (!window.__torus?.connect) return;
    joinedRef.current = true;
    void window.__torus.connect(code, role);
  }, [booted, role, code]);

  useEffect(() => {
    try {
      localStorage.setItem(SPEC_KEY, JSON.stringify(specs));
    } catch {
      /* private mode */
    }
  }, [specs]);

  useEffect(() => {
    if (!pairNote) return;
    const id = window.setTimeout(() => setPairNote(false), 3800);
    return () => window.clearTimeout(id);
  }, [pairNote]);

  useEffect(() => {
    try {
      localStorage.setItem(MERGE_KEY, String(merge));
    } catch {
      /* private mode */
    }
  }, [merge]);

  useEffect(() => {
    try {
      localStorage.setItem(DETAIL_KEY, String(detail));
    } catch {
      /* private mode */
    }
  }, [detail]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const currentHome = () => homePoseForViewport(window.innerWidth, window.innerHeight);
    let home = currentHome();
    let lastPortrait = orientationMode(window.innerWidth, window.innerHeight) === "portrait";
    let userTurned = false;

    const shelves: ShelfSpot[] = [0, 1, 2].map((i) => defaultShelf(i));
    const bodies: ProbeBody[] = specsRef.current.map((_, i) => ({
      ...topSpawnUv(home, i),
      vu: 0,
      vv: 0,
    }));
    const parked: (Vec3 | null)[] = bodies.map(() => null);
    const stuckNotes: number[][] = bodies.map(() => []);
    const drive: Drive = { screenX: 0, screenY: 0 };
    const orbit: TorusPose & { roll: number } = {
      yaw: home.yaw,
      pitch: home.pitch,
      vy: 0,
      vp: 0,
      roll: home.roll,
    };
    const spin: TorusPose = { yaw: home.yaw, pitch: home.pitch, vy: 0, vp: 0 };
    let activePattern: MotionPattern = "steady";
    let patternBase: PatternBase = { vy: 0, vp: 0, roll: home.roll };
    let patternElapsed = 0;
    let userRoll = home.roll;
    let lift = 0;
    let zoomTarget: number | null = null;
    let presetZoomRatio: number | null = null;
    let holdZoomDir: -1 | 0 | 1 = 0;
    const gyroOff = { yaw: 0, pitch: 0, roll: 0 };
    const gyro = {
      live: false,
      target: { yaw: 0, pitch: 0, roll: 0 },
    };
    let neutralGravity: Vec3 = deviceGravity(LEVEL_TOWARD, 0, 0, 1);
    let lastRawGravity: Vec3 | null = null;
    const defaultDown: Vec3 = { x: 0, y: -GRAVITY_MAG, z: 0 };
    const targetGravity: Vec3 = { ...defaultDown };
    const liveGravity: Vec3 = { ...defaultDown };

    const heldSpin = { vy: 0, vp: 0 };
    const flickTrail: { t: number; dx: number; dy: number }[] = [];
    let homing = false;
    let orbiting = false;
    const keys = { x: 0, y: 0 };
    const external = { x: 0, y: 0 };
    const insert = 1;
    let held: number | null = null;
    let last = performance.now();
    let lastSend = 0;
    let raf = 0;
    let disposed = false;
    let bootedLocal = false;
    let lastAudioLocked = false;
    const audio = new SpatialEngine();
    audio.setSpatialMode(spatialRef.current);
    let view: TorusView | null = null;
    let cavity: CavityWorld | null = null;
    let room: RoomClient | null = null;
    let activeTarget: { code: string; role: PairRole } | null = null;
    let connectSeq = 0;
    let signalingOk = false;
    let probeTimer: number | null = null;
    let timeoutTimer: number | null = null;
    let seatTimer: number | null = null;
    let keepaliveTimer: number | null = null;
    let latestPeers: RoomPeer[] = [];
    const lastHeardByPeer = new Map<string, number>();
    const lastStateByPeer = new Map<string, number>();
    const remote: { state: WireState | null; at: number; from: string } = { state: null, at: 0, from: "" };
    let selfId = "";
    const seatRef = { current: "" };
    const drivingRef = { current: roleRef.current === "hand" };
    const notes: number[][] = [];
    let dragLocal: Vec3 | null = null;
    let extracting = false;
    let lastPinnedSig = "";

    const syncPinned = () => {
      const flags = parked.map((p) => p !== null);
      const sig = flags.map((f) => (f ? "1" : "0")).join("");
      if (sig === lastPinnedSig) return;
      lastPinnedSig = sig;
      setPinnedFlags(flags);
    };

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
      orbit.roll = wrapPi(userRoll + gyroOff.roll);
      orbit.vy = spin.vy;
      orbit.vp = spin.vp;
    };

    const orientCtor =
      typeof DeviceOrientationEvent !== "undefined"
        ? (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> })
        : undefined;
    const motionCtor =
      typeof DeviceMotionEvent !== "undefined"
        ? (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> })
        : undefined;
    const needsMotionPerm = typeof orientCtor?.requestPermission === "function";
    const sensorSupported = needsMotionPerm || "ondeviceorientation" in window;
    let gyroEnabled = true;
    let gyroStateLocal: GyroState = "unavailable";
    let permGranted = !needsMotionPerm;
    let permInFlight = false;
    let orientOn = false;
    let lastRelOrientAt = 0;
    let lastOrientAt = 0;

    const updateGyroState = (next: GyroState) => {
      if (gyroStateLocal === next) return;
      gyroStateLocal = next;
      setGyroState(next);
    };

    const takeOrient = (beta: number, gamma: number, angle: number, immediate = false) => {
      if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return;
      const raw = deviceGravity(beta, gamma, angle, GRAVITY_MAG);
      lastRawGravity = raw;
      targetGravity.x = raw.x;
      targetGravity.y = raw.y;
      targetGravity.z = raw.z;
      const tracking = roleRef.current === "hand" && drivingRef.current;
      const offset = gravityToTiltOffset(
        raw,
        neutralGravity,
        tracking
          ? { yawGain: 1.15, pitchGain: 1.15, rollGain: 0.72, maxAngle: 1.45 }
          : { yawGain: 0.52, pitchGain: 0.62, rollGain: 0.34, maxAngle: 0.75 },
      );
      gyro.target.yaw = offset.yaw;
      gyro.target.pitch = offset.pitch;
      gyro.target.roll = offset.roll;
      gyro.live = true;
      if (immediate) {
        gyroEnabled = true;
        if (gyroStateLocal !== "on") updateGyroState("on");
        const snap = 0.62;
        gyroOff.yaw = wrapPi(gyroOff.yaw + angDiff(offset.yaw, gyroOff.yaw) * snap);
        gyroOff.pitch = wrapPi(gyroOff.pitch + angDiff(offset.pitch, gyroOff.pitch) * snap);
        gyroOff.roll = wrapPi(gyroOff.roll + angDiff(offset.roll, gyroOff.roll) * snap);
        liveGravity.x += (raw.x - liveGravity.x) * snap;
        liveGravity.y += (raw.y - liveGravity.y) * snap;
        liveGravity.z += (raw.z - liveGravity.z) * snap;
        showSpin();
        view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        cavity?.setPose(orbit, liveGravity);
      }
    };

    const onOrientRelative = (event: DeviceOrientationEvent) => {
      if (!handheldRef.current || !gyroEnabled) return;
      if (event.beta == null || event.gamma == null) return;
      const now = performance.now();
      lastRelOrientAt = now;
      lastOrientAt = now;
      const angle = heldAngle(screen.orientation?.angle, window.innerWidth, window.innerHeight);
      takeOrient(event.beta, event.gamma, angle);
    };

    const onOrientAbsolute = (event: DeviceOrientationEvent) => {
      if (!handheldRef.current || !gyroEnabled) return;
      const now = performance.now();
      if (now - lastRelOrientAt < 250) return;
      if (event.beta == null || event.gamma == null) return;
      lastOrientAt = now;
      const angle = heldAngle(screen.orientation?.angle, window.innerWidth, window.innerHeight);
      takeOrient(event.beta, event.gamma, angle);
    };

    const isAppleTouch =
      typeof navigator !== "undefined" &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1));

    const onMotion = (event: DeviceMotionEvent) => {
      if (!handheldRef.current || !gyroEnabled) return;
      if (performance.now() - lastOrientAt < 250) return;
      const g = event.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      // W3C accelerometers report upward reaction force (+g), whereas iOS Safari historically negates it.
      const sign = isAppleTouch ? -1 : 1;
      const gx = g.x * sign;
      const gy = g.y * sign;
      const gz = g.z * sign;
      const beta = (Math.atan2(gy, gz) * 180) / Math.PI;
      const gamma = (Math.atan2(-gx, Math.hypot(gy, gz)) * 180) / Math.PI;
      const angle = heldAngle(screen.orientation?.angle, window.innerWidth, window.innerHeight);
      takeOrient(beta, gamma, angle);
    };

    const stopOrient = () => {
      if (!orientOn) return;
      orientOn = false;
      window.removeEventListener("deviceorientation", onOrientRelative);
      window.removeEventListener("deviceorientationabsolute", onOrientAbsolute as EventListener, true);
      window.removeEventListener("devicemotion", onMotion);
    };

    const listenOrient = () => {
      if (orientOn || !sensorSupported) return;
      orientOn = true;
      window.addEventListener("deviceorientation", onOrientRelative);
      window.addEventListener("deviceorientationabsolute", onOrientAbsolute as EventListener, true);
      window.addEventListener("devicemotion", onMotion);
    };

    const initHandheld = isPhoneLayout({
      coarse: window.matchMedia("(pointer: coarse)").matches,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      width: window.innerWidth,
      height: window.innerHeight,
    });
    if (initHandheld) {
      handheldRef.current = true;
      if (needsMotionPerm) {
        updateGyroState("prompt");
      } else if (sensorSupported) {
        updateGyroState("on");
        listenOrient();
      }
    }

    const unlock = (askMotion = false, explicit = false) => {
      void audio.unlock();
      if (!sensorSupported) return;
      if (!needsMotionPerm) {
        if (handheldRef.current && gyroEnabled) {
          listenOrient();
          updateGyroState("on");
        }
        return;
      }
      if (permGranted) {
        if (gyroEnabled) {
          listenOrient();
          updateGyroState("on");
        }
        return;
      }
      if (!askMotion || permInFlight || !handheldRef.current) return;
      permInFlight = true;
      const asks: Promise<string>[] = [];
      try {
        if (orientCtor?.requestPermission) asks.push(orientCtor.requestPermission());
        if (motionCtor?.requestPermission) asks.push(motionCtor.requestPermission());
      } catch {
        permInFlight = false;
        return;
      }
      if (!asks.length) {
        permInFlight = false;
        return;
      }
      void Promise.allSettled(asks).then((results) => {
        permInFlight = false;
        if (disposed) return;
        const states = results
          .filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled")
          .map((r) => r.value);
        if (states.includes("granted")) {
          permGranted = true;
          gyroEnabled = true;
          setTiltNotice("");
          listenOrient();
          updateGyroState("on");
        } else if (states.includes("denied")) {
          gyroEnabled = false;
          stopOrient();
          updateGyroState("denied");
          if (explicit) setTiltNotice("Motion access is turned off in your browser settings.");
        }
        // If rejected without a decision (e.g. gesture type not accepted by iOS), stay in "prompt".
      });
    };
    unlockRef.current = (askMotion = false) => unlock(askMotion, false);

    const setGyroEnabled = (
      enabled: boolean,
      opts: { requestPerm?: boolean; handheldOnly?: boolean } = {},
    ) => {
      if (!enabled) {
        gyroEnabled = false;
        stopOrient();
        gyro.live = false;
        gyro.target.yaw = 0;
        gyro.target.pitch = 0;
        gyro.target.roll = 0;
        gyroOff.yaw = 0;
        gyroOff.pitch = 0;
        gyroOff.roll = 0;
        targetGravity.x = defaultDown.x;
        targetGravity.y = defaultDown.y;
        targetGravity.z = defaultDown.z;
        liveGravity.x = defaultDown.x;
        liveGravity.y = defaultDown.y;
        liveGravity.z = defaultDown.z;
        if (gyroStateLocal === "on" || (sensorSupported && handheldRef.current)) {
          updateGyroState("off");
        }
        return;
      }
      if (!sensorSupported) return;
      if (opts.handheldOnly && !handheldRef.current) return;
      if (needsMotionPerm && !permGranted) {
        if (opts.requestPerm) {
          gyroEnabled = true;
          unlock(true, false);
        }
        return;
      }
      gyroEnabled = true;
      if (lastRawGravity) neutralGravity = normalizeVec3(lastRawGravity);
      listenOrient();
      updateGyroState("on");
    };

    const toggleGyro = () => {
      void audio.unlock();
      if (!sensorSupported) {
        setTiltNotice("Motion sensor isn’t available on this device.");
        return;
      }
      if (needsMotionPerm && !permGranted) {
        unlock(true, true);
        return;
      }
      setGyroEnabled(!gyroEnabled, { requestPerm: true });
    };

    const recenter = () => {
      void audio.unlock();
      home = currentHome();
      if (lastRawGravity) neutralGravity = normalizeVec3(lastRawGravity);
      gyro.target.yaw = 0;
      gyro.target.pitch = 0;
      gyro.target.roll = 0;
      userTurned = false;
      orbiting = false;
      homing = true;
      activePattern = "steady";
      presetZoomRatio = null;
      spin.vy = 0;
      spin.vp = 0;
      if (view) zoomTarget = view.fitDistance(home);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInfoOpen(false);
        setCodeOpen(false);
        setPairOpen(false);
        setVoiceMenu(null);
        setVolPop(null);
        return;
      }
      const targetEl = event.target instanceof Element ? event.target : null;
      if (targetEl?.closest("input, textarea")) return;
      const downKey = event.type === "keydown";
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (!downKey) return;
        event.preventDefault();
        const next = scaleSpin(spin.vy, spin.vp, event.key === "ArrowRight" ? 1.01 : 0.99);
        spin.vy = next.vy;
        spin.vp = next.vp;
        userTurned = true;
        return;
      }
      if (event.key === "+" || event.key === "=") {
        if (!downKey) return;
        event.preventDefault();
        zoomTarget = null;
        view?.zoomBy(0.24);
        return;
      }
      if (event.key === "-" || event.key === "_") {
        if (!downKey) return;
        event.preventDefault();
        zoomTarget = null;
        view?.zoomBy(-0.24);
        return;
      }
      if (event.key === "0" && downKey) {
        event.preventDefault();
        recenter();
        return;
      }
      if ((event.key === "[" || event.key === "]") && downKey) {
        event.preventDefault();
        stepPreset(event.key === "]" ? 1 : -1);
        return;
      }
      if (event.key === "ArrowUp") keys.y = downKey ? 1 : keys.y > 0 ? 0 : keys.y;
      if (event.key === "ArrowDown") keys.y = downKey ? -1 : keys.y < 0 ? 0 : keys.y;
      if (downKey && (event.key === "Delete" || event.key === "Backspace")) {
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

    const linkedRef = { current: false };
    let handCount = 0;
    let dropTimer: number | null = null;
    let mutedByDrop = false;
    let muteFade = 0.22;

    const clearLinkTimers = () => {
      if (probeTimer !== null) {
        window.clearTimeout(probeTimer);
        probeTimer = null;
      }
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (seatTimer !== null) {
        window.clearInterval(seatTimer);
        seatTimer = null;
      }
      if (keepaliveTimer !== null) {
        window.clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      if (dropTimer !== null) {
        window.clearTimeout(dropTimer);
        dropTimer = null;
      }
    };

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

    const resetLinkState = () => {
      clearLinkTimers();
      signalingOk = false;
      latestPeers = [];
      lastHeardByPeer.clear();
      lastStateByPeer.clear();
      seatRef.current = "";
      remote.state = null;
      remote.at = 0;
      remote.from = "";
      handCount = 0;
      linkedRef.current = false;
      resumeAfterDrop();
      setLinked(false);
      setLinkVia(null);
    };

    const buildWireState = (display: Vec3[] | null): WireState => ({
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
      a4Hz: a4HzRef.current,
      eq: { ...eqRef.current },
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
    });

    const pushHandPacket = (client: RoomClient, now: number) => {
      lastSend = now;
      if (bootedLocal || specsRef.current.length > 0) {
        client.broadcast(encodeState(buildWireState(null)));
      } else {
        client.broadcast({ kind: "ack" });
      }
    };

    const sendSeat = (client: RoomClient, seatId: string) => {
      const payload = { kind: "seat", id: seatId };
      client.send?.(payload);
      client.broadcast(payload);
    };

    const syncLinked = (n: number, name: PairRole) => {
      handCount = n;
      if (n > 0) {
        if (dropTimer !== null) {
          window.clearTimeout(dropTimer);
          dropTimer = null;
          resumeAfterDrop();
        }
        if (timeoutTimer !== null) {
          window.clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        const was = linkedRef.current;
        linkedRef.current = true;
        setLinked(true);
        setLinkPhase("connected");
        setLinkError("");
        setSignalWarn("");
        if (!was) {
          setCodeOpen(false);
          setPairOpen(false);
          setPairNote(true);
          resumeAfterDrop();
        }
        return;
      }
      if (!linkedRef.current || dropTimer !== null) return;
      if (name === "stage") silenceForDrop();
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
        setLinkVia(null);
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
        if (name === "stage") {
          setCodeOpen(true);
        } else {
          setLinkError("Connection dropped. Tap Retry, pick another code, or play solo here.");
        }
      }, 5000);
    };

    const evaluatePeersNow = (client: RoomClient, name: PairRole, now: number, challengerId?: string) => {
      const summary = evaluateRoomPeers(name, latestPeers, lastHeardByPeer, now, { relayAvailable: signalingOk });
      setLinkVia(describeTransport(name, latestPeers, lastHeardByPeer, now));
      if (name === "stage") {
        const nextSeat = selectDriverSeat(seatRef.current, summary.liveIds, lastStateByPeer, now, challengerId);
        const seatChanged = nextSeat !== seatRef.current;
        seatRef.current = nextSeat;
        if (seatChanged || (summary.liveIds.length > 0 && !challengerId)) {
          sendSeat(client, nextSeat);
        } else if (summary.liveIds.length === 0 && summary.hasTargetRoster) {
          client.broadcast({ kind: "ack" });
        }
        syncLinked(summary.liveIds.length, name);
        if (summary.liveIds.length === 0) {
          if (summary.pending) setLinkPhase("connecting");
          else if (!linkedRef.current) setLinkPhase("off");
          if (summary.blocked) {
            setSignalWarn("A phone reached the room but the relay isn’t answering yet. Tap Retry signaling.");
          }
        }
      } else {
        if (name === "hand" && drivingRef.current && summary.hasTargetRoster && now - lastSend > 180) {
          pushHandPacket(client, now);
        }
        syncLinked(summary.liveIds.length, name);
        if (summary.liveIds.length === 0) {
          if (summary.blocked) {
            setLinkPhase("off");
            setLinkError("Direct link was blocked and the cloud relay didn’t answer. Check your connection and retry.");
          } else if (summary.pending && !linkedRef.current) {
            setLinkPhase("connecting");
          }
        }
      }
    };

    const disconnect = () => {
      connectSeq += 1;
      activeTarget = null;
      room?.close();
      room = null;
      resetLinkState();
      drivingRef.current = false;
      roleRef.current = "solo";
      joinedRef.current = false;
      clearPairQuery();
      setRole("solo");
      setDriving(false);
      setCode("");
      setLinkPhase("off");
      setPairNote(false);
      setLinkError("");
      setSignalWarn("");
      setPairOpen(false);
      setCodeOpen(false);
    };

    const rtcBase = resolveRtcUrl(
      (import.meta as ImportMeta & { env?: { VITE_RTC_URL?: string } }).env?.VITE_RTC_URL,
    );

    const probeSignaling = async (roomCode: string, peerId: string, name: PairRole, seq: number) => {
      if (disposed || seq !== connectSeq || signalingOk) return;
      let status: number | null = null;
      try {
        const params = new URLSearchParams({
          room: `mt-${roomCode}`,
          peer: peerId,
          name,
          since: "0",
        });
        const res = await fetch(`${rtcBase}?${params}`, { cache: "no-store" });
        status = res.status;
      } catch {
        status = null;
      }
      if (disposed || seq !== connectSeq || signalingOk) return;
      const verdict = classifySignalingStatus(status);
      if (verdict.ok) {
        signalingOk = true;
        setSignalWarn("");
        return;
      }
      if (name === "stage") {
        setSignalWarn(verdict.message);
      } else {
        setLinkPhase("off");
        setPairNote(false);
        setLinkError(verdict.message);
      }
    };

    const connect = async (rawCode: string, name: PairRole) => {
      const roomCode = normalizePairCode(rawCode);
      if (roomCode.length < 4 || name === "solo") return;
      const seq = ++connectSeq;
      activeTarget = { code: roomCode, role: name };
      room?.close();
      room = null;
      resetLinkState();
      roleRef.current = name;
      drivingRef.current = name === "hand";
      setLinkError("");
      setSignalWarn("");
      setPairNote(false);
      if (name === "hand" || name === "ear") setLinkPhase("connecting");
      else setLinkPhase("off");

      try {
        const mod = (await import("@/lib/multiplayer")) as {
          P2PRoom: new (opts: {
            room: string;
            selfId: string;
            name: string;
            onConnected?: () => void;
            onPeersChanged?: (peers: RoomPeer[]) => void;
            onMessage?: (from: string, data: unknown) => void;
          }) => RoomClient;
        };
        if (disposed || seq !== connectSeq) return;
        selfId = `p${Math.random().toString(36).slice(2, 12)}`;
        const next = new mod.P2PRoom({
          room: `mt-${roomCode}`,
          selfId,
          name,
          onConnected: () => {
            if (disposed || seq !== connectSeq) return;
            signalingOk = true;
            setSignalWarn("");
            evaluatePeersNow(next, name, performance.now());
          },
          onPeersChanged: (peers) => {
            if (disposed || seq !== connectSeq) return;
            latestPeers = peers;
            const alive = new Set(peers.map((p) => p.id));
            for (const id of [...lastHeardByPeer.keys()]) {
              if (!alive.has(id)) {
                lastHeardByPeer.delete(id);
                lastStateByPeer.delete(id);
              }
            }
            evaluatePeersNow(next, name, performance.now());
          },
          onMessage: (from, data) => {
            if (disposed || seq !== connectSeq) return;
            const now = performance.now();
            lastHeardByPeer.set(from, now);
            if (!latestPeers.some((peer) => peer.id === from)) {
              latestPeers = [
                ...latestPeers,
                { id: from, name: name === "stage" ? "hand" : "stage", connectionState: "connecting" },
              ];
            }
            if (isAckMessage(data)) {
              evaluatePeersNow(next, name, now);
              return;
            }
            if (data && typeof data === "object" && (data as { kind?: unknown }).kind === "seat") {
              const id = String((data as { id?: unknown }).id ?? "");
              seatRef.current = id;
              if (name === "hand") {
                const mine = id === "" || id === selfId;
                drivingRef.current = mine;
                setDriving(mine);
              }
              evaluatePeersNow(next, name, now);
              return;
            }
            const state = decodeState(data);
            if (!state) return;
            lastStateByPeer.set(from, now);
            if (name === "stage") {
              evaluatePeersNow(next, name, now, from);
            } else {
              evaluatePeersNow(next, name, now);
            }
            if (seatRef.current && from !== seatRef.current) return;
            remote.state = state;
            remote.from = from;
            remote.at = now;
          },
        });
        room = next;
        probeTimer = window.setTimeout(() => {
          void probeSignaling(roomCode, selfId, name, seq);
        }, 2200);
        if (name === "stage") {
          seatTimer = window.setInterval(() => {
            if (disposed || seq !== connectSeq) return;
            if (seatRef.current && handCount > 0) sendSeat(next, seatRef.current);
          }, 1200);
        } else {
          if (name === "hand") {
            keepaliveTimer = window.setInterval(() => {
              if (disposed || seq !== connectSeq || room !== next) return;
              if (roleRef.current !== "hand" || !drivingRef.current) return;
              const now = performance.now();
              if (now - lastSend >= 220) pushHandPacket(next, now);
            }, 220);
          }
          timeoutTimer = window.setTimeout(() => {
            if (disposed || seq !== connectSeq || linkedRef.current) return;
            if (!signalingOk) {
              void probeSignaling(roomCode, selfId, name, seq);
              return;
            }
            const summary = evaluateRoomPeers(name, latestPeers, lastHeardByPeer, performance.now(), {
              relayAvailable: signalingOk,
            });
            setLinkPhase("off");
            setLinkError(
              summary.hasTargetRoster
                ? "Connected to the room, but the other screen didn’t answer. Keep both tabs on this URL and retry."
                : `No screen answered code ${roomCode}. Check the four letters (and that both devices use this same link) and retry.`,
            );
          }, 15000);
        }
        await next.join();
      } catch {
        if (disposed || seq !== connectSeq) return;
        clearLinkTimers();
        setLinkPhase("off");
        setPairNote(false);
        const msg = "Pairing is unavailable in this standalone build. Keep playing solo right here.";
        if (name === "stage") setSignalWarn(msg);
        else setLinkError(msg);
      }
    };

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (holdZoomDir !== 0 && view) {
        zoomTarget = null;
        view.zoomBy(holdZoomDir * dt * 1.45);
      } else if (zoomTarget !== null && view) {
        const cur = view.distance();
        const step = cur + (zoomTarget - cur) * (1 - Math.exp(-9.5 * dt));
        if (Math.abs(step - zoomTarget) < 0.03) {
          view.setDistance(zoomTarget, Math.abs(zoomTarget - view.fitDistance(home)) > 0.35);
          zoomTarget = null;
        } else {
          view.setDistance(step, true);
        }
      }

      const tracking = roleRef.current === "hand" && drivingRef.current;
      const follow =
        (roleRef.current === "stage" || roleRef.current === "ear" || (roleRef.current === "hand" && !drivingRef.current)) &&
        remote.state &&
        now - remote.at < 5000 &&
        (!seatRef.current || remote.from === seatRef.current);
      let display: Vec3[] | null = null;
      if (follow && remote.state) {
        const wires = remote.state.probes;
        while (bodies.length < wires.length) {
          bodies.push({ u: Math.PI / 2, v: Math.PI / 2, vu: 0, vv: 0 });
        }
        while (bodies.length > wires.length) bodies.pop();
        while (parked.length < bodies.length) {
          parked.push(null);
          stuckNotes.push([]);
        }
        while (parked.length > bodies.length) {
          parked.pop();
          stuckNotes.pop();
        }
        wires.forEach((probe, i) => {
          const body = bodies[i];
          if (!body) return;
          body.u = probe.u;
          body.v = probe.v;
          body.vu = probe.vu;
          body.vv = probe.vv;
        });
        if (remote.state.merge !== mergeRef.current) applyMerge(remote.state.merge);
        if (remote.state.detail !== detailRef.current) applyDetail(remote.state.detail);
        if (remote.state.a4Hz !== undefined && Math.abs(remote.state.a4Hz - a4HzRef.current) >= 0.05) {
          applyA4Hz(remote.state.a4Hz, false);
        }
        if (remote.state.eq && !eqEquals(remote.state.eq, eqRef.current)) {
          applyEq(remote.state.eq, false);
        }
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
        gyroOff.roll = 0;
        lift = remote.state.lift;
        userRoll = remote.state.roll;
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
        const tiltEase = 1 - Math.exp(-(tracking ? 12 : 7.5) * dt);
        const gravEase = 1 - Math.exp(-10 * dt);
        if (gyro.live && gyroEnabled) {
          gyroOff.yaw = wrapPi(gyroOff.yaw + angDiff(gyro.target.yaw, gyroOff.yaw) * tiltEase);
          gyroOff.pitch = wrapPi(gyroOff.pitch + angDiff(gyro.target.pitch, gyroOff.pitch) * tiltEase);
          gyroOff.roll = wrapPi(gyroOff.roll + angDiff(gyro.target.roll, gyroOff.roll) * tiltEase);
          const gx = liveGravity.x + (targetGravity.x - liveGravity.x) * gravEase;
          const gy = liveGravity.y + (targetGravity.y - liveGravity.y) * gravEase;
          const gz = liveGravity.z + (targetGravity.z - liveGravity.z) * gravEase;
          const gNorm = normalizeVec3({ x: gx, y: gy, z: gz });
          liveGravity.x = gNorm.x * GRAVITY_MAG;
          liveGravity.y = gNorm.y * GRAVITY_MAG;
          liveGravity.z = gNorm.z * GRAVITY_MAG;
        } else {
          gyroOff.yaw *= 1 - tiltEase;
          gyroOff.pitch *= 1 - tiltEase;
          gyroOff.roll *= 1 - tiltEase;
          liveGravity.x += (defaultDown.x - liveGravity.x) * gravEase;
          liveGravity.y += (defaultDown.y - liveGravity.y) * gravEase;
          liveGravity.z += (defaultDown.z - liveGravity.z) * gravEase;
        }

        if (orbiting) {
          spin.vy = 0;
          spin.vp = 0;
        } else if (homing) {
          const ease = 1 - Math.exp(-6.5 * dt);
          spin.yaw = wrapPi(spin.yaw + angDiff(home.yaw, spin.yaw) * ease);
          spin.pitch = wrapPi(spin.pitch + angDiff(home.pitch, spin.pitch) * ease);
          userRoll = wrapPi(userRoll + angDiff(home.roll, userRoll) * ease);
          spin.vy = 0;
          spin.vp = 0;
          const angleHome =
            Math.abs(angDiff(home.yaw, spin.yaw)) < 0.01 &&
            Math.abs(angDiff(home.pitch, spin.pitch)) < 0.01 &&
            Math.abs(angDiff(home.roll, userRoll)) < 0.01;
          if (angleHome) {
            spin.yaw = home.yaw;
            spin.pitch = home.pitch;
            userRoll = home.roll;
          }
          lift += (0 - lift) * ease;
          if (Math.abs(lift) < 0.01) lift = 0;
          view?.setLift(lift);
          if (angleHome && lift === 0) homing = false;
        } else if (spinLockRef.current && activePattern !== "steady") {
          patternElapsed += dt;
          const stepped = stepPatternPose(activePattern, patternBase, patternElapsed, dt, {
            yaw: spin.yaw,
            pitch: spin.pitch,
            vy: spin.vy,
            vp: spin.vp,
            roll: userRoll,
          });
          spin.yaw = stepped.yaw;
          spin.pitch = stepped.pitch;
          spin.vy = stepped.vy;
          spin.vp = stepped.vp;
          userRoll = stepped.roll;
        } else {
          if (!spinLockRef.current && activePattern !== "steady") {
            activePattern = "steady";
          }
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
            ...topSpawnUv(orbit, bodies.length),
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
          cavity.setPose(orbit, liveGravity);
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

      syncPinned();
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
          midis = stuckNotes[i]!;
        } else {
          stuckNotes[i] = [];
        }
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
      const showGlass = !(tracking && linkedRef.current);
      if (showGlass) {
        view?.highlight(voiced);
        view?.render();
      }
      const remoteMute = Boolean(follow && remote.state?.muted);
      const effectiveMute = muteRef.current || (roleRef.current !== "hand" && remoteMute);
      if (effectiveMute !== quietRef.current) {
        quietRef.current = effectiveMute;
        setQuiet(effectiveMute);
      }
      audio.setSilenced(tracking);
      audio.setMuted(effectiveMute, muteFade);
      audio.setQuality(true);
      if (audio.getSpatialMode() !== spatialRef.current) {
        audio.setSpatialMode(spatialRef.current);
      }
      if (view) {
        audio.setListenerDistance(view.distance(), view.fitDistance(home));
      }
      audio.setLevels(specsRef.current.map((spec) => (spec.on ? spec.volume : 0)));
      audio.sync(
        notes,
        placed.map((p) => p.world),
        specsRef.current.map((spec) => spec.instrument),
      );
      paintLights(pcs);

      const nextAudioLocked =
        roleRef.current !== "hand" &&
        specsRef.current.length > 0 &&
        !effectiveMute &&
        !audio.isRunning();
      if (nextAudioLocked !== lastAudioLocked) {
        lastAudioLocked = nextAudioLocked;
        setAudioLocked(nextAudioLocked);
      }

      if (room && tracking && now - lastSend > 40) {
        lastSend = now;
        room.broadcast(encodeState(buildWireState(display)));
      }
      raf = requestAnimationFrame(frame);
    };

    let urlSyncTimer: number | null = null;

    const buildShareableSnapshot = (): ShareableSetup => {
      const list = specsRef.current;
      const fit = view ? view.fitDistance(orbit) : 12;
      const dist = view ? view.distance() : fit;
      const builtinSlug =
        activePresetIdRef.current && isBuiltinPresetId(activePresetIdRef.current)
          ? activePresetIdRef.current
          : null;
      return {
        presetId: builtinSlug,
        detail: detailRef.current,
        merge: mergeRef.current,
        spinLocked: spinLockRef.current,
        gyro: gyroEnabled && gyroStateLocal === "on",
        pattern: activePattern,
        pose: {
          yaw: spin.yaw,
          pitch: spin.pitch,
          roll: userRoll,
          lift,
          vy: activePattern !== "steady" ? patternBase.vy : spin.vy,
          vp: activePattern !== "steady" ? patternBase.vp : spin.vp,
        },
        zoomRatio: fit > 0 ? dist / fit : 1,
        spatial: spatialRef.current,
        a4Hz: a4HzRef.current,
        eq: { ...eqRef.current },
        probes: list.map((spec, i) => ({
          shape: spec.shape,
          instrument: spec.instrument,
          scale: spec.scale,
          volume: spec.volume,
          on: spec.on,
          pinned: parked[i] !== null && parked[i] !== undefined,
          u: bodies[i]?.u ?? Math.PI / 2,
          v: bodies[i]?.v ?? Math.PI / 2,
        })),
      };
    };

    const buildLiveShareUrl = (stripPairing = true): string => {
      const builtinSlug =
        activePresetIdRef.current && isBuiltinPresetId(activePresetIdRef.current)
          ? activePresetIdRef.current
          : null;
      return buildShareUrl(window.location.href, {
        presetId: builtinSlug,
        setup: buildShareableSnapshot(),
        customModified: presetModifiedRef.current,
        stripPairing,
      });
    };

    const syncAddressBarNow = () => {
      if (disposed || roleRef.current === "hand" || roleRef.current === "ear") return;
      try {
        const nextBar = buildLiveShareUrl(false);
        if (nextBar !== window.location.href) {
          window.history.replaceState(null, "", nextBar);
        }
      } catch {
        /* ignore restricted history contexts */
      }
      setShareUrl(buildLiveShareUrl(true));
    };

    const scheduleUrlSync = () => {
      if (disposed) return;
      if (urlSyncTimer !== null) window.clearTimeout(urlSyncTimer);
      urlSyncTimer = window.setTimeout(() => {
        urlSyncTimer = null;
        syncAddressBarNow();
      }, 240);
    };

    const markModified = () => {
      if (!presetModifiedRef.current) {
        presetModifiedRef.current = true;
        setPresetModified(true);
      }
      scheduleUrlSync();
    };

    const applyA4Hz = (hz: number, mark = true) => {
      const clean = clampA4Hz(hz);
      a4HzRef.current = clean;
      audio.setA4Hz(clean);
      setA4Hz(clean);
      if (mark) {
        markModified();
        if (room && roleRef.current === "hand" && drivingRef.current) {
          pushHandPacket(room, performance.now());
        }
      }
    };

    const applyEq = (patch: Partial<EqSettings>, mark = true) => {
      const next = clampEq({ ...eqRef.current, ...patch });
      eqRef.current = next;
      audio.setEq(next);
      setEq(next);
      if (mark) {
        markModified();
        if (room && roleRef.current === "hand" && drivingRef.current) {
          pushHandPacket(room, performance.now());
        }
      }
    };

    const addLike = (index: number) => {
      unlock(true);
      const src = specsRef.current[index];
      if (!src || specsRef.current.length >= MAX_SHAPES) return;
      const parent = bodies[index];
      bodies.push({
        u: wrap((parent?.u ?? topSpawnUv(orbit, bodies.length).u) + 0.34),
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
      syncPinned();
      markModified();
    };

    const addType = (shape: ShapeId) => {
      unlock(true);
      if (!isShape(shape) || specsRef.current.length >= MAX_SHAPES) return;
      const spawn = topSpawnUv(orbit, specsRef.current.length);
      bodies.push({
        u: spawn.u,
        v: spawn.v,
        vu: 0,
        vv: 0,
      });
      parked.push(null);
      stuckNotes.push([]);
      const instrument = voicePickRef.current ?? instrumentFor(shape);
      voicePickRef.current = null;
      setVoicePick(null);
      const next = [
        ...specsRef.current,
        { shape, scale: 1, on: true, volume: 0.8, instrument },
      ];
      specsRef.current = next;
      slotRef.current = next.length - 1;
      setSlot(next.length - 1);
      setSpecs(next);
      syncPinned();
      markModified();
    };

    const unpinAt = (index: number) => {
      if (index < 0 || index >= parked.length) return;
      parked[index] = null;
      stuckNotes[index] = [];
      cavity?.unpin(index);
      syncPinned();
      markModified();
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
      syncPinned();
      markModified();
    };

    const readViewport = () => ({
      coarse: window.matchMedia("(pointer: coarse)").matches,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      width: window.innerWidth,
      height: window.innerHeight,
    });

    const snapshotSetup = (): LiveSetupSnapshot | null => {
      const snap = buildShareableSnapshot();
      if (snap.probes.length === 0) return null;
      return {
        detail: snap.detail,
        merge: snap.merge,
        spinLocked: snap.spinLocked,
        gyro: snap.gyro,
        pattern: snap.pattern,
        pose: snap.pose,
        zoomRatio: snap.zoomRatio,
        spatial: snap.spatial,
        a4Hz: snap.a4Hz,
        eq: snap.eq,
        probes: snap.probes,
      };
    };

    const installShareSetup = (shared: ShareableSetup, immediate = false) => {
      if (disposed) return;
      const applyNow = () => {
        if (disposed) return;
        cavity?.reset();
        bodies.length = 0;
        parked.length = 0;
        stuckNotes.length = 0;
        const nextSpecs: ProbeSpec[] = [];
        const locals: Vec3[] = [];
        for (const p of shared.probes.slice(0, MAX_SHAPES)) {
          const spec: ProbeSpec = {
            shape: p.shape,
            instrument: p.instrument,
            scale: clampScale(p.scale),
            volume: clampVolume(p.volume),
            on: p.on,
          };
          const local = cavityAnchor(p.u, p.v, shapeRadius(spec.shape, spec.scale));
          bodies.push({ u: p.u, v: p.v, vu: 0, vv: 0 });
          parked.push(p.pinned ? { ...local } : null);
          stuckNotes.push([]);
          nextSpecs.push(spec);
          locals.push(local);
        }
        const detailNext = clampDetail(shared.detail);
        const mergeNext = clampMerge(shared.merge);
        applyDetail(detailNext);
        applyMerge(mergeNext);
        applySpecs(nextSpecs);
        slotRef.current = 0;
        setSlot(0);
        held = null;
        extracting = false;
        dragLocal = null;
        orbiting = false;
        homing = false;
        userTurned = true;

        spin.yaw = wrapPi(shared.pose.yaw);
        spin.pitch = wrapPi(shared.pose.pitch);
        spin.vy = shared.pose.vy;
        spin.vp = shared.pose.vp;
        userRoll = wrapPi(shared.pose.roll);
        lift = shared.pose.lift;
        view?.setLift(lift);

        spinLockRef.current = shared.spinLocked;
        setSpinLocked(shared.spinLocked);
        activePattern = shared.spinLocked ? shared.pattern : "steady";
        patternBase = { vy: shared.pose.vy, vp: shared.pose.vp, roll: userRoll };
        patternElapsed = 0;
        setGyroEnabled(shared.gyro === true, { requestPerm: false, handheldOnly: true });
        showSpin();
        view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        view?.setDetail(detailNext);

        if (cavity) {
          cavity.setPose(orbit, liveGravity);
          cavity.setGlass(detailNext);
          cavity.sync(nextSpecs, locals);
          for (let i = 0; i < locals.length; i++) {
            if (parked[i]) cavity.pin(i, parked[i]!);
          }
        }
        syncPinned();

        applyA4Hz(shared.a4Hz, false);
        applyEq(shared.eq, false);

        const compactNow = isCompactSpeakerDevice(readViewport());
        if (!compactNow || spatialRef.current !== "off" || shared.spatial === "off") {
          spatialRef.current = shared.spatial;
          audio.setSpatialMode(shared.spatial);
          setSpatial(shared.spatial);
        }

        presetZoomRatio = shared.zoomRatio;
        if (view) {
          const targetFit = view.fitDistance(orbit);
          const dist = Math.min(
            view.farDistance(),
            Math.max(view.nearDistance() + 0.4, targetFit * shared.zoomRatio),
          );
          if (immediate) {
            zoomTarget = null;
            view.setDistance(dist, Math.abs(shared.zoomRatio - 1) > 0.04);
          } else {
            zoomTarget = dist;
          }
        }

        const matchedSlug = shared.presetId && isBuiltinPresetId(shared.presetId) ? shared.presetId : null;
        activePresetIdRef.current = matchedSlug;
        setActivePresetId(matchedSlug);
        presetModifiedRef.current = true;
        setPresetModified(true);
        syncAddressBarNow();
      };
      if (immediate) applyNow();
      else audio.fadeForPreset(applyNow, { outSec: 0.22, inSec: 0.85 });
    };

    const applyPreset = (
      presetOrId: string | TorusPreset,
      opts: { immediate?: boolean; skipCount?: boolean } = {},
    ) => {
      const preset =
        typeof presetOrId === "string"
          ? findPreset(presetOrId) ?? customPresetsRef.current.find((p) => p.id === presetOrId)
          : presetOrId;
      if (!preset) return;
      if (!opts.immediate) unlock(false);
      setGyroEnabled(preset.gyro === true, {
        requestPerm: !opts.immediate && preset.gyro === true,
        handheldOnly: true,
      });
      setInfoOpen(false);
      setSaveOpen(false);
      setVoiceMenu(null);
      setVolPop(null);
      setVoicePick(null);
      voicePickRef.current = null;
      const builtin = isBuiltinPresetId(preset.id);
      activePresetIdRef.current = preset.id;
      setActivePresetId(preset.id);
      presetModifiedRef.current = !builtin;
      setPresetModified(!builtin);
      if (builtin && !opts.skipCount) {
        setPresetCounts((prev) => recordPresetPlay(preset.id, prev));
        void fetch(popularEndpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: preset.id }),
          keepalive: true,
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (disposed) return;
            const parsed = parsePopularResponse(data);
            if (!parsed) return;
            setGlobalPopular(parsed.counts);
            setGlobalTotalPlays(parsed.totalPlays);
            setGlobalSynced(true);
            lastPopularFetchRef.current = Date.now();
          })
          .catch(() => {
            /* ignore offline / blocked stats sync */
          });
      }

      const install = () => {
        if (disposed) return;
        const resolved = resolvePresetProbes(preset);
        cavity?.reset();
        bodies.length = 0;
        parked.length = 0;
        stuckNotes.length = 0;
        const nextSpecs: ProbeSpec[] = [];
        for (const item of resolved) {
          bodies.push({ u: item.u, v: item.v, vu: 0, vv: 0 });
          parked.push(item.pinned ? { ...item.local } : null);
          stuckNotes.push([]);
          nextSpecs.push(item.spec);
        }
        const detailNext = clampDetail(preset.detail);
        const mergeNext = clampMerge(preset.merge);
        applyDetail(detailNext);
        applyMerge(mergeNext);
        applySpecs(nextSpecs);
        slotRef.current = 0;
        setSlot(0);
        held = null;
        extracting = false;
        dragLocal = null;
        orbiting = false;
        homing = false;
        userTurned = true;

        spin.yaw = wrapPi(preset.pose.yaw);
        spin.pitch = wrapPi(preset.pose.pitch);
        spin.vy = preset.pose.vy;
        spin.vp = preset.pose.vp;
        userRoll = wrapPi(preset.pose.roll);
        lift = preset.pose.lift;
        view?.setLift(lift);

        spinLockRef.current = preset.spinLocked;
        setSpinLocked(preset.spinLocked);
        activePattern = preset.spinLocked ? preset.pattern : "steady";
        patternBase = {
          vy: preset.pose.vy,
          vp: preset.pose.vp,
          roll: userRoll,
        };
        patternElapsed = 0;
        if (!preset.gyro) setGyroEnabled(false);
        showSpin();
        view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        view?.setDetail(detailNext);

        if (cavity) {
          cavity.setPose(orbit, liveGravity);
          cavity.setGlass(detailNext);
          cavity.sync(
            nextSpecs,
            resolved.map((item) => item.local),
          );
          for (let i = 0; i < resolved.length; i++) {
            if (parked[i]) cavity.pin(i, parked[i]!);
            else if (resolved[i]?.kick) cavity.setVelocity(i, resolved[i]!.kick!);
          }
        }
        syncPinned();

        applyA4Hz(preset.a4Hz ?? DEFAULT_A4_HZ, false);
        applyEq(preset.eq ?? DEFAULT_EQ, false);

        const compactNow = isCompactSpeakerDevice(readViewport());
        if (!compactNow || spatialRef.current !== "off") {
          spatialRef.current = preset.spatial;
          audio.setSpatialMode(preset.spatial);
          setSpatial(preset.spatial);
        }

        presetZoomRatio = preset.zoomRatio;
        if (view) {
          const targetFit = view.fitDistance(orbit);
          const dist = Math.min(
            view.farDistance(),
            Math.max(view.nearDistance() + 0.4, targetFit * preset.zoomRatio),
          );
          if (opts.immediate) {
            zoomTarget = null;
            view.setDistance(dist, Math.abs(preset.zoomRatio - 1) > 0.04);
          } else {
            zoomTarget = dist;
          }
        }

        syncAddressBarNow();

        if (room && roleRef.current === "hand" && drivingRef.current) {
          pushHandPacket(room, performance.now());
        }
      };

      if (opts.immediate) install();
      else audio.fadeForPreset(install, { outSec: 0.22, inSec: 0.85 });
    };

    const stepPreset = (dir: -1 | 1) => {
      const curIdx = activePresetIdRef.current
        ? PRESETS.findIndex((p) => p.id === activePresetIdRef.current)
        : -1;
      const nextIdx =
        curIdx < 0
          ? dir > 0
            ? 0
            : PRESETS.length - 1
          : (curIdx + dir + PRESETS.length) % PRESETS.length;
      const target = PRESETS[nextIdx];
      if (target) applyPreset(target);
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
      setMerge: (n) => {
        applyMerge(clampMerge(n));
        markModified();
      },
      selectShape: (index, shape) => {
        if (!isShape(shape) || index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) => (i === index ? { ...spec, shape } : spec));
        applySpecs(next);
        markModified();
      },
      setScale: (index, scale) => {
        if (index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) =>
          i === index ? { ...spec, scale: clampScale(scale) } : spec,
        );
        applySpecs(next);
        markModified();
      },
      addType,
      addLike,
      removeAt,
      unpinAt,
      setInstrument: (index, instrument) => {
        if (!isInstrument(instrument) || index < 0 || index >= specsRef.current.length) return;
        const next = specsRef.current.map((spec, i) => (i === index ? { ...spec, instrument } : spec));
        applySpecs(next);
        markModified();
      },
      insert: () => {},
      lift: () => {},
      openInfo: () => setInfoOpen(true),
      getPose: () => ({ yaw: orbit.yaw, pitch: orbit.pitch }),
      getSpin: () => ({ yaw: spin.yaw, pitch: spin.pitch, vy: spin.vy, vp: spin.vp }),
      getGravity: () => ({ ...liveGravity }),
      getGyroState: () => gyroStateLocal,
      setTilt: (yaw, pitch, roll = gyroOff.roll) => {
        gyroOff.yaw = yaw;
        gyroOff.pitch = pitch;
        gyroOff.roll = roll;
        showSpin();
        view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
      },
      applyOrient: (beta, gamma, angle) => {
        takeOrient(beta, gamma, angle, true);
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
      recenter,
      fitView: () => {
        zoomTarget = null;
        presetZoomRatio = null;
        view?.fitView(currentHome());
      },
      zoomBy: (delta) => {
        zoomTarget = null;
        presetZoomRatio = null;
        view?.zoomBy(delta);
        markModified();
      },
      shellAt: (x, y) => view?.shellLocal(x, y) != null,
      getZoom: () => view?.distance() ?? 0,
      getFitZoom: () => view?.fitDistance(currentHome()) ?? 0,
      getBounds: () => view?.screenBounds() ?? null,
      getPan: () => lift,
      getRoll: () => orbit.roll,
      getShelves: () => shelves.map((spot) => ({ x: spot.x, y: spot.y })),
      probeScreen: () => view?.probeScreen() ?? [],
      containment: () => view?.containment() ?? [],
      connect,
      disconnect,
      toggleGyro,
      previewVoice: (instrument) => {
        if (muteRef.current || roleRef.current === "hand") return;
        if (audio.isRunning()) {
          audio.preview(instrument);
          return;
        }
        void audio.unlock().then(() => {
          if (!disposed && !muteRef.current && roleRef.current !== "hand" && audio.isRunning()) {
            audio.preview(instrument);
          }
        });
      },
      setSpatialMode: (mode) => {
        if (!isSpatialMode(mode)) return;
        spatialRef.current = mode;
        audio.setSpatialMode(mode);
        setSpatial(mode);
      },
      getSpatialMode: () => audio.getSpatialMode(),
      setHoldZoom: (dir) => {
        if (dir !== 0) presetZoomRatio = null;
        holdZoomDir = dir;
      },
      applyPreset: (presetOrId) => applyPreset(presetOrId),
      stepPreset,
      applyShareSetup: (setup) => installShareSetup(setup, false),
      snapshotSetup,
      getPattern: () => activePattern,
      getSceneGain: () => audio.getSceneGain(),
      getA4Hz: () => audio.getA4Hz(),
      setA4Hz: (hz) => applyA4Hz(hz, true),
      getEq: () => audio.getEq(),
      setEq: (patch) => applyEq(patch, true),
      getSpectrum: (out) => audio.getSpectrum(out),
      getSampleRate: () => audio.sampleRate || 48000,
      getShareUrl: () => buildLiveShareUrl(true),
      markModified,
    };

    const boot = async () => {
      const [{ TorusView }, cavityMod] = await Promise.all([import("./view"), import("./cavity")]);
      if (disposed || !canvas) return;
      try {
        view = new TorusView(canvas);
        view.setFullBleed(isMobileLandscapePlay(readViewport()));
        view.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        view.resize();
      } catch {
        view = null;
      }
      try {
        cavity = await cavityMod.CavityWorld.create();
        cavity.setPose(orbit, liveGravity);
      } catch {
        cavity = null;
      }
      // Restore shared full setup (?s=...) or built-in preset slug (?preset=...) right on frame 1.
      if (roleRef.current !== "hand" && roleRef.current !== "ear") {
        const shared = parseShareFromLocation(window.location.search, window.location.hash);
        if (shared.setup) {
          installShareSetup(shared.setup, true);
        } else if (shared.presetId) {
          const found = findPreset(shared.presetId);
          if (found) applyPreset(found, { immediate: true, skipCount: true });
        }
      }
      bootedLocal = true;
      if (window.__torus) window.__torus.ready = true;
      setBooted(true);
      setShareUrl(buildLiveShareUrl(true));
      raf = requestAnimationFrame(frame);
    };
    void boot();

    const onResize = () => {
      home = currentHome();
      const nowPortrait = orientationMode(window.innerWidth, window.innerHeight) === "portrait";
      const fullBleed = isMobileLandscapePlay(readViewport());
      view?.setFullBleed(fullBleed);
      view?.resize();
      if (nowPortrait !== lastPortrait) {
        lastPortrait = nowPortrait;
        if (lastRawGravity) neutralGravity = normalizeVec3(lastRawGravity);
        const hasSetup =
          activePattern !== "steady" ||
          Math.hypot(spin.vy, spin.vp) > 0.02 ||
          specsRef.current.length > 0;
        if (!userTurned && !orbiting && !hasSetup) homing = true;
        if (presetZoomRatio !== null && view) {
          const baseFit = view.fitDistance(hasSetup ? orbit : home);
          zoomTarget = Math.min(
            view.farDistance(),
            Math.max(view.nearDistance() + 0.4, baseFit * presetZoomRatio),
          );
        }
      }
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(canvas);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);

    const root = canvas.parentElement;
    const hands = new HandRig();
    let holdTimer: number | null = null;
    const holdAt = { x: 0, y: 0, t: 0, onPad: false };
    let lastTap = { x: 0, y: 0, t: 0 };
    let movedDrag = false;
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
      activePattern = "steady";
      heldSpin.vy = spin.vy;
      heldSpin.vp = spin.vp;
      spin.vy = 0;
      spin.vp = 0;
      flickTrail.length = 0;
      document.body.style.cursor = "grabbing";
    };

    const applyDrag = (dx: number, dy: number, recordFlick = true) => {
      if (dx === 0 && dy === 0) return;
      const aligned = screenDragInRoll(dx, dy, orbit.roll);
      const next = tumble(spin.yaw, spin.pitch, aligned.dx, aligned.dy);
      spin.yaw = next.yaw;
      spin.pitch = next.pitch;
      spin.vy = 0;
      spin.vp = 0;
      userTurned = true;
      if (recordFlick) {
        const now = performance.now();
        flickTrail.push({ t: now, dx: aligned.dx, dy: aligned.dy });
        const cutoff = now - 100;
        while (flickTrail.length && (flickTrail[0]?.t ?? 0) < cutoff) flickTrail.shift();
      }
      homing = false;
      showSpin();
      view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
    };

    const followRim = (x: number, y: number, stepDx: number, stepDy: number) => {
      if (!view || !grabLocal) return false;
      const next = view.pullTo(grabLocal, x, y);
      const nextSpinYaw = wrapPi(next.yaw - gyroOff.yaw);
      const nextSpinPitch = wrapPi(next.pitch - gyroOff.pitch);
      const dyaw = wrapPi(nextSpinYaw - spin.yaw);
      const dpitch = wrapPi(nextSpinPitch - spin.pitch);
      const movePx = Math.hypot(stepDx, stepDy);
      if (movePx > 2.5 && Math.hypot(dyaw, dpitch) < movePx * TUMBLE * 0.16) {
        grabLocal = null;
        return false;
      }
      spin.yaw = nextSpinYaw;
      spin.pitch = nextSpinPitch;
      spin.vy = 0;
      spin.vp = 0;
      userTurned = true;
      if (dyaw !== 0 || dpitch !== 0) {
        const now = performance.now();
        flickTrail.push({ t: now, dx: dyaw / TUMBLE, dy: dpitch / TUMBLE });
        const cutoff = now - 100;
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

    const endOrbit = (coast = true) => {
      if (!orbiting) return;
      orbiting = false;
      grabLocal = null;
      document.body.style.cursor = "";
      if (coast) {
        releaseSpin();
      } else {
        flickTrail.length = 0;
        spin.vy = heldSpin.vy;
        spin.vp = heldSpin.vp;
      }
    };

    const down = (event: PointerEvent) => {
      const targetEl = event.target as HTMLElement | null;
      if (!targetEl?.closest("[role='menu']")) setVoiceMenu(null);
      if (!targetEl?.closest("[data-vol], [data-vol-hold]")) setVolPop(null);
      const onPad = Boolean(targetEl?.closest("[data-hand-surface]"));
      if (
        !onPad &&
        targetEl?.closest("button, a, input, textarea, aside, [role='dialog'], [role='menu'], [data-dock], [data-vol]")
      ) {
        return;
      }
      unlock(false);
      const phase = hands.down(event.pointerId, event.clientX, event.clientY);
      try {
        (onPad ? targetEl : canvas)?.setPointerCapture(event.pointerId);
      } catch {
        /* synthetic events have nothing to capture */
      }
      if (phase === "two") {
        clearHold();
        held = null;
        extracting = false;
        dragLocal = null;
        grabLocal = null;
        zoomTarget = null;
        cavity?.release();
        beginOrbit();
        return;
      }
      holdAt.x = event.clientX;
      holdAt.y = event.clientY;
      holdAt.t = performance.now();
      holdAt.onPad = onPad;
      movedDrag = false;
      if (onPad) {
        held = null;
        grabLocal = null;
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
        clearHold();
        if (!chromeHiddenRef.current) {
          const index = hit;
          holdTimer = window.setTimeout(() => {
            holdTimer = null;
            if (chromeHiddenRef.current) return;
            const menuWidth = parked[index] ? 296 : 256;
            const x = Math.min(window.innerWidth - menuWidth, Math.max(12, holdAt.x - menuWidth / 2));
            const y = Math.min(window.innerHeight - 96, Math.max(64, holdAt.y - 68));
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
        }
        return;
      }
      const skin = view?.shellLocal(event.clientX, event.clientY) ?? null;
      grabLocal = skin;
      beginOrbit();
    };

    const move = (event: PointerEvent) => {
      const step = hands.move(event.pointerId, event.clientX, event.clientY);
      if (step.kind === "two") {
        clearHold();
        grabLocal = null;
        movedDrag = true;
        if (!orbiting) beginOrbit();
        applyDrag(step.dx, 0, false);
        lift = liftFromDrag(lift, step.dy);
        userTurned = true;
        view?.setLift(lift);
        if (step.zoom && !holdAt.onPad) {
          zoomTarget = null;
          presetZoomRatio = null;
          view?.zoomBy(step.zoom * 1.15);
        }
        if (step.twist) {
          userRoll = rollFromTwist(userRoll, step.twist);
          userTurned = true;
          showSpin();
          view?.setPose(orbit.yaw, orbit.pitch, orbit.roll);
        }
        return;
      }
      if (step.kind !== "one") return;
      const distMoved = Math.hypot(event.clientX - holdAt.x, event.clientY - holdAt.y);
      if (distMoved > 8) {
        movedDrag = true;
        clearHold();
      }
      if (held !== null) {
        const body = bodies[held];
        const spec = specsRef.current[held];
        if (!body || !spec) return;
        if (distMoved <= 8) return;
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
      if (grabLocal && followRim(event.clientX, event.clientY, step.dx, step.dy)) return;
      applyDrag(step.dx, step.dy, true);
    };

    const up = (event: PointerEvent) => {
      clearHold();
      const phase = hands.up(event.pointerId);
      if (phase === "end-two") {
        held = null;
        extracting = false;
        dragLocal = null;
        cavity?.release();
        endOrbit(false);
        return;
      }
      if (phase !== "end-one") return;
      const now = performance.now();
      const isTap = !movedDrag && now - holdAt.t < 380;
      if (extracting && held !== null) {
        removeAt(held);
      } else if (held !== null && dragLocal) {
        parked[held] = { x: dragLocal.x, y: dragLocal.y, z: dragLocal.z };
        syncPinned();
        markModified();
      } else if (held !== null && isTap && parked[held]) {
        unpinAt(held);
      } else if (held === null && isTap && !holdAt.onPad && view) {
        if (now - lastTap.t < 290 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 28) {
          const fit = view.fitDistance(home);
          presetZoomRatio = null;
          zoomTarget = view.distance() < fit * 0.72 ? fit : Math.max(view.nearDistance() + 1.6, fit * 0.42);
          lastTap = { x: 0, y: 0, t: 0 };
        } else {
          lastTap = { x: event.clientX, y: event.clientY, t: now };
        }
      }
      held = null;
      extracting = false;
      dragLocal = null;
      cavity?.release();
      endOrbit(!isTap);
    };

    const resetPointers = () => {
      hands.reset();
      clearHold();
      holdZoomDir = 0;
      held = null;
      extracting = false;
      dragLocal = null;
      cavity?.release();
      endOrbit(false);
    };

    const reconnectIfNeeded = () => {
      if (disposed || room || !activeTarget) return;
      void connect(activeTarget.code, activeTarget.role);
    };

    const onVisibility = () => {
      if (document.hidden) resetPointers();
      else reconnectIfNeeded();
    };

    const onPageHide = () => {
      if (!room) return;
      connectSeq += 1;
      room.close();
      room = null;
      resetLinkState();
    };

    const onPageShow = () => {
      reconnectIfNeeded();
    };

    const wheel = (event: WheelEvent) => {
      const targetEl = event.target instanceof Element ? event.target : null;
      const hold = targetEl?.closest("[data-vol-hold]");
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
        openVolAt(index, hold.getBoundingClientRect());
        return;
      }
      if (targetEl?.closest("input, textarea, [data-vol], [role='dialog']")) return;
      event.preventDefault();
      let dy = event.deltaY;
      if (event.deltaMode === 1) dy *= 40;
      else if (event.deltaMode === 2) dy *= window.innerHeight || 800;
      zoomTarget = null;
      presetZoomRatio = null;
      view?.zoomBy(-dy * 0.00125);
    };

    const eatEvent = (event: Event) => event.preventDefault();
    const wakeAudio = () => {
      void audio.unlock().then(() => {
        if (!disposed && audio.isRunning() && lastAudioLocked) {
          lastAudioLocked = false;
          setAudioLocked(false);
        }
      });
    };

    root?.addEventListener("pointerdown", down);
    root?.addEventListener("gesturestart", eatEvent, { passive: false } as AddEventListenerOptions);
    root?.addEventListener("gesturechange", eatEvent, { passive: false } as AddEventListenerOptions);
    root?.addEventListener("gestureend", eatEvent, { passive: false } as AddEventListenerOptions);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", resetPointers);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("click", wakeAudio, true);
    canvas.addEventListener("contextmenu", eatEvent);
    window.addEventListener("wheel", wheel, { passive: false });

    return () => {
      disposed = true;
      connectSeq += 1;
      if (urlSyncTimer !== null) {
        window.clearTimeout(urlSyncTimer);
        urlSyncTimer = null;
      }
      cancelAnimationFrame(raf);
      observer.disconnect();
      clearLinkTimers();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      stopOrient();
      root?.removeEventListener("pointerdown", down);
      root?.removeEventListener("gesturestart", eatEvent);
      root?.removeEventListener("gesturechange", eatEvent);
      root?.removeEventListener("gestureend", eatEvent);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", resetPointers);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("click", wakeAudio, true);
      window.removeEventListener("wheel", wheel);
      canvas.removeEventListener("contextmenu", eatEvent);
      clearHold();
      document.body.style.cursor = "";
      view?.dispose();
      cavity?.dispose();
      audio.dispose();
      room?.close();
      delete window.__torus;
    };
  }, []);

  const onShape = (index: number) => {
    unlockRef.current(false);
    if (volHold.current) {
      volHold.current = false;
      return;
    }
    const already = slot === index;
    setVoicePick(null);
    voicePickRef.current = null;
    slotRef.current = index;
    setSlot(index);
    if (!already) return;
    setSpecs((prev) => {
      const next = prev.map((spec, i) => (i === index ? { ...spec, on: !spec.on } : spec));
      specsRef.current = next;
      return next;
    });
    window.__torus?.markModified?.();
  };

  useEffect(() => {
    if (specs.length === 0) return;
    const strip = document.querySelector('[data-testid="voice-strip"]');
    const active = strip?.querySelector('[data-voice-active="true"]');
    if (!(strip instanceof HTMLElement) || !(active instanceof HTMLElement)) return;
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    if (maxScroll <= 4) return;
    const stripRect = strip.getBoundingClientRect();
    const btnRect = active.getBoundingClientRect();
    const leftInStrip = btnRect.left - stripRect.left + strip.scrollLeft;
    const rightInStrip = leftInStrip + btnRect.width;
    let nextLeft: number;
    if (leftInStrip < 72) nextLeft = 0;
    else if (strip.scrollWidth - rightInStrip < 72) nextLeft = maxScroll;
    else nextLeft = Math.max(0, Math.min(maxScroll, leftInStrip - (strip.clientWidth - btnRect.width) / 2));
    strip.scrollTo({ left: nextLeft, behavior: "smooth" });
  }, [slot, specs.length]);

  const setVolume = (index: number, volume: number) => {
    setSpecs((prev) => {
      const next = prev.map((spec, i) =>
        i === index ? { ...spec, volume: clampVolume(volume) } : spec,
      );
      specsRef.current = next;
      return next;
    });
    window.__torus?.markModified?.();
  };

  const setVoice = (instrument: InstrumentId) => {
    unlockRef.current(false);
    if (volHold.current) {
      volHold.current = false;
      return;
    }
    if (specsRef.current.length === 0) {
      setVoicePick(instrument);
      voicePickRef.current = instrument;
      window.__torus?.previewVoice?.(instrument);
      return;
    }
    setVoicePick(null);
    voicePickRef.current = null;
    const targetIndex = slotRef.current;
    setSpecs((prev) => {
      const next = prev.map((spec, i) => (i === targetIndex ? { ...spec, instrument, on: true } : spec));
      specsRef.current = next;
      return next;
    });
    window.__torus?.markModified?.();
  };

  const armVol = (index: number) => (event: { currentTarget: HTMLElement }) => {
    if (!specsRef.current[index]) return;
    const el = event.currentTarget;
    if (volTimer.current) window.clearTimeout(volTimer.current);
    volHold.current = false;
    volTimer.current = window.setTimeout(() => {
      volTimer.current = null;
      volHold.current = true;
      openVolAt(index, el.getBoundingClientRect());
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
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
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
    const homeEl = hit instanceof Element && hit.closest("[data-shape-row], [data-vol], [data-vol-hold]");
    if (!homeEl) window.__torus?.removeAt(drag.index);
  };

  const toggleMute = () => {
    unlockRef.current(false);
    muteRef.current = !muteRef.current;
    setMuted(muteRef.current);
  };

  const toggleLock = () => {
    unlockRef.current(false);
    spinLockRef.current = !spinLockRef.current;
    setSpinLocked(spinLockRef.current);
    window.__torus?.markModified?.();
  };

  const toggleFullscreen = () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitCurrentFullScreenElement?: Element | null;
      webkitExitFullscreen?: () => void;
    };
    if (fullscreenActive(doc)) {
      if (document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
      else doc.webkitExitFullscreen?.();
      return;
    }
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (el.requestFullscreen) void el.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
    else el.webkitRequestFullscreen?.();
  };

  const join = (raw?: string) => {
    unlockRef.current(true);
    const next = normalizePairCode(raw ?? draft);
    if (next.length < 4) {
      setLinkError("Enter all four characters shown on the other screen.");
      return false;
    }
    setLinkError("");
    joinedRef.current = true;
    setRole("hand");
    setDriving(true);
    setCode(next);
    setDraft(next);
    setInfoOpen(false);
    void window.__torus?.connect?.(next, "hand");
    return true;
  };

  const startHosting = () => {
    unlockRef.current(false);
    const next = makeCode();
    setLinkError("");
    setSignalWarn("");
    joinedRef.current = true;
    setRole("stage");
    setDriving(false);
    setCode(next);
    setPairOpen(false);
    setInfoOpen(false);
    setCodeOpen(true);
    void window.__torus?.connect?.(next, "stage");
  };

  const playSolo = () => {
    window.__torus?.disconnect?.();
  };

  const copyPairLink = () => {
    if (code.length < 4) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?control=${code}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(shareUrl)
        .then(() => setCopiedLink(true))
        .catch(() => {
          window.prompt("Copy pairing link:", shareUrl);
        });
    } else {
      window.prompt("Copy pairing link:", shareUrl);
    }
  };

  const holdZoomProps = (dir: -1 | 1) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      window.__torus?.zoomBy(dir * 0.24);
      window.__torus?.setHoldZoom?.(dir);
    },
    onPointerUp: () => window.__torus?.setHoldZoom?.(0),
    onPointerCancel: () => window.__torus?.setHoldZoom?.(0),
    onLostPointerCapture: () => window.__torus?.setHoldZoom?.(0),
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        window.__torus?.zoomBy(dir * 0.28);
      }
    },
  });

  const renderTiltButton = () => {
    const text =
      gyroState === "on"
        ? "Tilt on"
        : gyroState === "denied"
          ? "No tilt"
          : "Tilt off";
    const aria =
      gyroState === "prompt"
        ? "Tilt off — tap to enable tilt gyroscope"
        : gyroState === "on"
          ? "Tilt on — tap to turn off"
          : gyroState === "denied"
            ? "Motion access blocked in browser settings"
            : gyroState === "unavailable"
              ? "Tilt off — motion sensor unavailable on this device"
              : "Tilt off — tap to turn on";
    return (
      <button
        type="button"
        data-testid="gyro-toggle"
        aria-pressed={gyroState === "on"}
        aria-label={aria}
        onClick={() => window.__torus?.toggleGyro?.()}
        className={`sub-pill tilt-pill is-${gyroState}`}
      >
        <TiltIcon />
        <span>{text}</span>
      </button>
    );
  };

  const selectSpatial = (next: SpatialMode) => {
    unlockRef.current(false);
    spatialSavedRef.current = true;
    spatialRef.current = next;
    setSpatial(next);
    window.__torus?.setSpatialMode?.(next);
    window.__torus?.markModified?.();
    try {
      localStorage.setItem(SPATIAL_KEY, next);
    } catch {
      /* private mode */
    }
  };

  const cycleSpatial = () => {
    const idx = SPATIAL_MODES.indexOf(spatialRef.current);
    selectSpatial(SPATIAL_MODES[(idx + 1) % SPATIAL_MODES.length] ?? "wide");
  };

  const renderSpatialButton = (isPad: boolean) => {
    if (isPad || (compactSpeaker && role === "solo")) return null;
    const label = spatial === "inside" ? "3D Inside" : spatial === "wide" ? "3D Wide" : "3D Off";
    const title =
      spatial === "inside"
        ? "3D Inside — 360° HRTF surround centered inside the ring (best on headphones). Click to turn off."
        : spatial === "wide"
          ? "3D Wide — wide HRTF stage tied to zoom with glass-hall reverb. Click for 360° Inside."
          : "3D Off — dry centered stereo. Click for 3D Wide spatial audio.";
    return (
      <button
        type="button"
        data-testid="spatial-toggle"
        data-mode={spatial}
        aria-label={title}
        title={title}
        aria-pressed={spatial !== "off"}
        onClick={cycleSpatial}
        className={`sub-pill spatial-pill is-${spatial}`}
      >
        <SpatialIcon mode={spatial} />
        <span>{label}</span>
      </button>
    );
  };

  const renderTopChrome = (isPad: boolean) => (
    <header data-dock aria-hidden={chromeHidden || undefined} className="chrome-header">
      <div className="chrome-bar" data-testid="top-bar">
        <div className="chrome-left">
          <NeonKey id="info" label="About & controls" hue="violet" extraClass="top-btn" onClick={() => setInfoOpen(true)}>
            <Xero name="information" />
          </NeonKey>
          {role === "stage" && code ? (
            <>
              <button
                type="button"
                data-testid="pairing-code"
                aria-label={`Show pairing code ${code}`}
                title={signalWarn || `Show pairing code ${code}`}
                onClick={() => setCodeOpen(true)}
                className={
                  "neon-code top-code" +
                  (linkPhase === "connecting" ? " is-connecting" : "") +
                  (linked ? " is-live" : "") +
                  (signalWarn && !linked ? " is-warn" : "")
                }
              >
                {linked ? (
                  <span className="inline-block size-2 rounded-full bg-lime shadow-[0_0_8px_#d6ff3a]" />
                ) : signalWarn ? (
                  <span className="inline-block size-2 rounded-full bg-amber shadow-[0_0_8px_#ffe14a]" />
                ) : null}
                {code}
              </button>
              {listenUrl ? (
                <a
                  href={listenUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open listen-only tab"
                  title="Listen-only link"
                  className="neon-key neon-amber top-btn hidden sm:flex"
                >
                  <Xero name="headphone" />
                </a>
              ) : null}
            </>
          ) : role === "ear" || (role === "hand" && !driving) ? (
            <>
              <span className="neon-key neon-amber top-btn is-on" aria-label="Listening to paired screen" title="Listening">
                <Xero name="headphone" />
              </span>
              <NeonKey id="pair-leave" label="Leave room and play solo" hue="amber" extraClass="top-btn" onClick={playSolo}>
                <Xero name="cross-mark" />
              </NeonKey>
            </>
          ) : (
            <NeonKey
              id="pair-open"
              label={role === "hand" ? "Change pairing code" : "Pair with another screen"}
              hue="amber"
              extraClass="top-btn"
              on={pairOpen}
              onClick={() => {
                setLinkError("");
                setPairOpen(true);
              }}
            >
              <Xero name="link" />
            </NeonKey>
          )}
        </div>

        <div className="chrome-center">
          {linked ? (
            <div
              data-testid={isPad ? "hand-badge" : "linked-toast"}
              data-phase="connected"
              data-via={linkVia ?? ""}
              role="status"
              className={"linked-toast is-live" + (pairNote ? " is-fresh" : "")}
            >
              <span className="linked-toast-main">
                <span className="linked-dot" aria-hidden="true" />
                Linked
              </span>
              {isPad ? (
                <span className="linked-toast-sub">
                  {code}
                  {linkVia === "direct" ? " · Direct" : linkVia === "relay" ? " · Relay" : ""}
                </span>
              ) : pairNote ? (
                <span className="linked-toast-sub">Sound on this screen</span>
              ) : null}
            </div>
          ) : role === "stage" && linkPhase === "connecting" ? (
            <div data-testid="pair-status" data-phase="connecting" role="status" className="linked-toast is-connecting">
              <span className="linked-toast-main">
                <Xero name="hourglass-not-done" className="linked-spin animate-spin" />
                Linking…
              </span>
            </div>
          ) : null}
        </div>

        <div className="chrome-right">
          <button
            type="button"
            data-testid="spin-lock"
            aria-pressed={spinLocked}
            aria-label={spinLocked ? "Unlock the spin" : "Lock the spin"}
            title={spinLocked ? "Unlock spin" : "Lock current spin"}
            onClick={toggleLock}
            className={"spin-lock" + (spinLocked ? " is-on" : "")}
          >
            {spinLocked ? <Xero name="locked" /> : <Xero name="unlocked" />}
          </button>
          <button
            type="button"
            data-testid="mute"
            aria-pressed={quiet || muted}
            aria-label={quiet || muted ? "Sound off — tap to unmute" : "Sound on — tap to mute"}
            title={quiet || muted ? "Unmute" : "Mute"}
            onClick={toggleMute}
            className={"spin-lock is-sound" + (quiet || muted ? " is-on" : "")}
          >
            {quiet || muted ? <Xero name="muted-speaker" /> : <Xero name="speaker-high-volume" />}
          </button>
          {canFs && !isPad ? (
            <button
              type="button"
              data-testid="fullscreen-toggle"
              aria-pressed={fsOn}
              aria-label={fsOn ? "Exit fullscreen" : "Enter fullscreen"}
              title={fsOn ? "Exit fullscreen" : "Fullscreen"}
              onClick={toggleFullscreen}
              className="spin-lock is-subtle hidden md:flex"
            >
              <FullscreenIcon active={fsOn} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="chrome-sub-row" data-testid="top-sub-bar">
        <button
          type="button"
          data-testid="recenter"
          aria-label="Fit ring and recenter tilt"
          title="Recenter & recalibrate tilt (0)"
          onClick={() => window.__torus?.recenter()}
          className="sub-pill recenter-pill"
        >
          <RecenterIcon />
          <span>Recenter</span>
        </button>
        {renderTiltButton()}
        {renderSpatialButton(isPad)}
        {role !== "ear" ? (
          <div className="preset-stepper" data-testid="preset-stepper" role="group" aria-label="Preset switcher">
            <button
              type="button"
              data-testid="preset-prev"
              aria-label="Previous preset"
              title="Previous preset ([)"
              onClick={() => window.__torus?.stepPreset?.(-1)}
              className="preset-step-btn"
            >
              <ChevronIcon dir="left" />
            </button>
            <button
              type="button"
              data-testid="preset-current"
              aria-label="Open presets menu"
              title="Browse all 20 presets"
              onClick={() => {
                setInfoTab("presets");
                setInfoOpen(true);
              }}
              className="preset-step-name"
            >
              {activeBuiltin ? (
                <>
                  <span className="preset-step-num">{String(activeBuiltin.number).padStart(2, "0")}</span>
                  <span className="preset-step-label">{activeBuiltin.name}</span>
                </>
              ) : activeCustom ? (
                <>
                  <span className="preset-step-num">★</span>
                  <span className="preset-step-label">{activeCustom.name}</span>
                </>
              ) : (
                <span className="preset-step-label">Presets</span>
              )}
            </button>
            <button
              type="button"
              data-testid="preset-next"
              aria-label="Next preset"
              title="Next preset (])"
              onClick={() => window.__torus?.stepPreset?.(1)}
              className="preset-step-btn"
            >
              <ChevronIcon dir="right" />
            </button>
          </div>
        ) : null}
        {isPad ? (
          <button
            type="button"
            data-testid="play-solo"
            onClick={playSolo}
            className="sub-pill solo-pill"
          >
            Play solo
          </button>
        ) : null}
      </div>

      {!isPad && audioLocked ? (
        <div className="chrome-notice-row">
          <button
            type="button"
            data-testid="enable-sound"
            onClick={() => unlockRef.current(false)}
            className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-lime/70 bg-ink/90 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-lime shadow-[0_0_16px_rgba(214,255,58,0.28)]"
          >
            <Xero name="speaker-high-volume" />
            Tap to enable sound
          </button>
        </div>
      ) : null}
      {tiltNotice ? (
        <div className="chrome-notice-row">
          <p role="status" className="inline-block rounded-full border border-amber/60 bg-ink/90 px-3.5 py-1 text-xs text-amber">
            {tiltNotice}
          </p>
        </div>
      ) : null}
    </header>
  );

  const renderAdds = (inPad: boolean) => (
    <div className="dock-group add-group" style={groupStyle("#3dfff2")}>
      {SHAPES.map((shape) => {
        const color = instrumentHex(voicePick ?? instrumentFor(shape));
        return (
          <NeonKey
            key={shape}
            id={`add-${shape}`}
            label={`Drop a ${shapeName(shape)} inside the torus`}
            color={color}
            disabled={specs.length >= MAX_SHAPES}
            pulse={inPad && specs.length === 0}
            extraClass="add-btn"
            onClick={() => window.__torus?.addType(shape)}
          >
            <span className="add-plus" aria-hidden="true">+</span>
            {shapeGlyph(shape)}
            <span className="add-label" aria-hidden="true">{shapeName(shape)}</span>
          </NeonKey>
        );
      })}
    </div>
  );

  const renderObjectRow = () => {
    if (specs.length === 0) return null;
    const activeSpec = specs[slot];
    const activePinned = Boolean(pinnedFlags[slot]);
    const activeColor = activeSpec ? instrumentHex(activeSpec.instrument) : "#ff2bd6";
    return (
      <ScrollStrip
        watch={`obj:${specs.length}:${slot}:${activeSpec?.instrument ?? ""}:${activePinned ? 1 : 0}:${orientation}`}
        moreLabel="Scroll to more placed objects"
        testId="object-strip"
        ariaLabel="Placed objects — tap to select, tap selected to mute"
      >
        <div className="dock-group object-group" data-shape-row style={groupStyle(activeColor)}>
          <span className="dock-tag" style={{ "--tag": activeColor } as CSSProperties}>Select</span>
          {specs.map((spec, index) => {
            const isSelected = slot === index;
            const color = instrumentHex(spec.instrument);
            return (
              <span key={`${index}-${spec.shape}`} className="contents" data-vol-hold={index}>
                <NeonKey
                  id={`power-${index}`}
                  label={
                    isSelected
                      ? `${shapeName(spec.shape)} ${index + 1} selected (${voiceName(spec.instrument)}). Tap again to ${spec.on ? "mute" : "unmute"}, hold for volume, or drag off to remove.`
                      : `Select ${shapeName(spec.shape)} ${index + 1} (${voiceName(spec.instrument)}) to change its voice, size, or volume.`
                  }
                  color={color}
                  on={isSelected && spec.on}
                  selected={isSelected}
                  extraClass={"shape-btn" + (spec.on ? "" : " is-muted")}
                  onClick={() => onShape(index)}
                  onPointerDown={beginMenuDrag(index)}
                  onPointerMove={moveMenuDrag}
                  onPointerUp={endMenuDrag}
                  onPointerCancel={endMenuDrag}
                >
                  <span className="shape-index" aria-hidden="true">{index + 1}</span>
                  <span className={spec.on ? "shape-glyph" : "shape-glyph opacity-35"}>{shapeGlyph(spec.shape)}</span>
                  {isSelected ? (
                    <span className="shape-voice-tag" aria-hidden="true">
                      {spec.on ? voiceName(spec.instrument) : "Off"}
                    </span>
                  ) : null}
                  {pinnedFlags[index] ? <span className="pin-dot" aria-hidden="true" /> : null}
                </NeonKey>
              </span>
            );
          })}
          {activePinned ? (
            <button
              type="button"
              data-testid="unpin-selected"
              aria-label={`Release pinned ${shapeName(activeSpec?.shape)} ${slot + 1}`}
              onClick={() => window.__torus?.unpinAt(slot)}
              className="chip-pill neon-amber"
            >
              Drop
            </button>
          ) : null}
          <NeonKey
            id="remove-selected"
            label={`Remove selected ${shapeName(activeSpec?.shape)} ${slot + 1}`}
            hue="magenta"
            onClick={() => window.__torus?.removeAt(slot)}
          >
            <Xero name="cross-mark" />
          </NeonKey>
        </div>
      </ScrollStrip>
    );
  };

  const renderVoiceRow = () => {
    const activeSpec = specs[slot];
    const currentVoice = activeSpec ? activeSpec.instrument : voicePick;
    const accent = currentVoice ? instrumentHex(currentVoice) : "#c084fc";
    return (
      <div className="voice-section" data-testid="voice-section">
        <div className="voice-row-head" data-testid="voice-target">
          <span className="voice-target-main">
            <span className="voice-target-dot" style={{ background: accent, boxShadow: `0 0 8px ${accent}` }} aria-hidden="true" />
            {activeSpec ? (
              <>
                Sound for <strong>{shapeName(activeSpec.shape)} #{slot + 1}</strong>
                <span className="voice-target-sep" aria-hidden="true">·</span>
                <span className="voice-target-name" style={{ color: accent }}>{voiceName(activeSpec.instrument)}</span>
              </>
            ) : currentVoice ? (
              <>
                Next object sound
                <span className="voice-target-sep" aria-hidden="true">·</span>
                <span className="voice-target-name" style={{ color: accent }}>{voiceName(currentVoice)}</span>
              </>
            ) : (
              <>Choose a sound <span className="voice-target-sep" aria-hidden="true">·</span> <span className="opacity-80">15 voices</span></>
            )}
          </span>
          <span className="voice-row-hint" aria-hidden="true">
            {activeSpec && specs.length > 1 ? "Tap object above to switch" : voicesOverflow ? "Swipe for more" : ""}
          </span>
        </div>
        <ScrollStrip
          watch={`voices:${INSTRUMENTS.length}:${slot}:${specs.length}:${orientation}:${controlling ? 1 : 0}`}
          moreLabel="Scroll to more voices"
          wrapClass="voice-strip-wrap"
          testId="voice-strip"
          onOverflowChange={setVoicesOverflow}
          ariaLabel={
            activeSpec
              ? `Voice for ${shapeName(activeSpec.shape)} ${slot + 1} (${INSTRUMENTS.length} sounds)`
              : `Voice for the next dropped object (${INSTRUMENTS.length} sounds)`
          }
        >
          <div className="dock-group voice-group" style={groupStyle(accent)}>
            {INSTRUMENTS.map((id) => {
              const active = currentVoice === id;
              const color = instrumentHex(id);
              return (
                <span
                  key={id}
                  className="contents"
                  data-vol-hold={activeSpec ? slot : undefined}
                  onPointerDown={activeSpec ? armVol(slot) : undefined}
                  onPointerUp={activeSpec ? clearVolArm : undefined}
                  onPointerCancel={activeSpec ? clearVolArm : undefined}
                >
                  <button
                    type="button"
                    data-testid={`voice-${id}`}
                    data-voice-active={active ? "true" : "false"}
                    aria-label={
                      activeSpec
                        ? `Set ${shapeName(activeSpec.shape)} ${slot + 1} voice to ${voiceName(id)}`
                        : `Pre-select ${voiceName(id)} voice`
                    }
                    title={voiceName(id)}
                    aria-pressed={active}
                    style={keyStyle(color)}
                    onClick={() => setVoice(id)}
                    className={"neon-key voice-btn" + (active ? " is-on" : "")}
                  >
                    <VoiceIcon id={id} />
                    <span className="voice-label">{voiceName(id)}</span>
                  </button>
                </span>
              );
            })}
          </div>
        </ScrollStrip>
      </div>
    );
  };

  const renderSizeVolRow = () => {
    if (specs.length === 0) return null;
    const activeSpec = specs[slot];
    return (
      <ScrollStrip
        watch={`sv:${specs.length}:${slot}:${orientation}`}
        moreLabel="Scroll to volume controls"
        testId="size-vol-row"
        ariaLabel={`Size and volume for ${shapeName(activeSpec?.shape)} ${slot + 1}`}
      >
        <div className="size-vol-pair">
          <div className="dock-group" data-testid="size-group" style={groupStyle("#d6ff3a")}>
            <span className="dock-tag" style={{ "--tag": "#d6ff3a" } as CSSProperties}>Size</span>
            <NeonKey
              id="size-down"
              label={`Shrink the ${shapeName(activeSpec?.shape)} ${slot + 1}`}
              hue="lime"
              onClick={() => window.__torus?.setScale(slot, (activeSpec?.scale ?? 1) - 0.15)}
            >
              <Xero name="minus" />
            </NeonKey>
            <NeonKey
              id="size-up"
              label={`Grow the ${shapeName(activeSpec?.shape)} ${slot + 1}`}
              hue="lime"
              onClick={() => window.__torus?.setScale(slot, (activeSpec?.scale ?? 1) + 0.15)}
            >
              <Xero name="plus" />
            </NeonKey>
          </div>

          <div className="dock-group" data-testid="vol-group" style={groupStyle("#ffe14a")}>
            <span className="dock-tag" style={{ "--tag": "#ffe14a" } as CSSProperties}>Vol</span>
            <NeonKey
              id={`volume-down-${slot}`}
              label={`${shapeName(activeSpec?.shape)} ${slot + 1} quieter`}
              hue="amber"
              onClick={() => setVolume(slot, (activeSpec?.volume ?? 0.8) - 0.15)}
            >
              <Xero name="minus" />
            </NeonKey>
            <span className="dock-meter" aria-hidden="true">
              {[0.2, 0.4, 0.6, 0.8, 1].map((mark) => (
                <span
                  key={mark}
                  className={
                    "h-0.5 w-full rounded-sm " +
                    ((activeSpec?.volume ?? 0) >= mark - 0.01 ? "bg-amber shadow-[0_0_6px_#ffe14a]" : "bg-bone/20")
                  }
                />
              ))}
            </span>
            <NeonKey
              id={`volume-up-${slot}`}
              label={`${shapeName(activeSpec?.shape)} ${slot + 1} louder`}
              hue="amber"
              onClick={() => setVolume(slot, (activeSpec?.volume ?? 0.8) + 0.15)}
            >
              <Xero name="plus" />
            </NeonKey>
          </div>
        </div>
      </ScrollStrip>
    );
  };

  const renderGridControls = () => (
    <div className="dock-group grid-group" data-testid="grid-group" style={groupStyle("#c084fc")}>
      {booted ? (
        <label className="res-slider-wrap">
          <span className="dock-tag" style={{ "--tag": "#c084fc" } as CSSProperties}>
            △{detail}
          </span>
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
              window.__torus?.markModified?.();
            }}
            className="torus-slider"
          />
        </label>
      ) : null}
      <div className="flex flex-none items-center gap-1" role="group" aria-label="Triangles to merge">
        <span className="dock-tag hidden sm:inline" style={{ "--tag": "#c084fc" } as CSSProperties}>Chord</span>
        {([1, 2, 3] as const).map((count) => (
          <NeonKey
            key={count}
            id={`merge-${count}`}
            label={
              count === 1
                ? "Single note (one triangle)"
                : count === 2
                  ? "Minor third (two triangles)"
                  : "Minor triad (three triangles)"
            }
            hue="violet"
            on={merge === count}
            onClick={() => {
              setMerge(count);
              window.__torus?.markModified?.();
            }}
          >
            <MergeMark count={count} />
          </NeonKey>
        ))}
      </div>
    </div>
  );

  const controlling = role === "hand" && driving && linked;
  const showHandCard = (role === "hand" || role === "ear") && !linked && (linkPhase === "connecting" || Boolean(linkError));
  const popularRanked = rankedPopularPresets(presetCounts, undefined, globalPopular);
  const topPopular = popularRanked.slice(0, 3);
  const extraPopular = popularRanked.slice(3, 8);
  const visiblePresets = presetTier === "all" ? PRESETS : PRESETS.filter((p) => p.tier === presetTier);

  const openSavePreset = () => {
    if (specs.length === 0) return;
    setSaveName(`My Setup #${customPresets.length + 1}`);
    setSaveDesc("");
    setSaveOpen(true);
  };

  const commitSavePreset = () => {
    const snap = window.__torus?.snapshotSetup?.();
    if (!snap || snap.probes.length === 0) return;
    const created = buildCustomPreset({
      name: saveName || `My Setup #${customPresets.length + 1}`,
      description: saveDesc,
      snapshot: snap,
    });
    setCustomPresets((prev) => saveCustomPreset(created, prev));
    setActivePresetId(created.id);
    setSaveOpen(false);
    setSaveName("");
    setSaveDesc("");
  };

  const removeCustomPreset = (id: string) => {
    setCustomPresets((prev) => deleteCustomPreset(id, prev));
    setActivePresetId((cur) => (cur === id ? null : cur));
  };

  const updateA4Hz = (hz: number) => {
    unlockRef.current(false);
    const clean = clampA4Hz(hz);
    if (window.__torus?.setA4Hz) {
      window.__torus.setA4Hz(clean);
    } else {
      a4HzRef.current = clean;
      setA4Hz(clean);
    }
  };

  const updateEq = (patch: Partial<EqSettings>) => {
    unlockRef.current(false);
    if (window.__torus?.setEq) {
      window.__torus.setEq(patch);
    } else {
      const next = clampEq({ ...eqRef.current, ...patch });
      eqRef.current = next;
      setEq(next);
    }
  };

  const resetTuning = () => updateA4Hz(DEFAULT_A4_HZ);
  const resetEq = () => updateEq({ ...DEFAULT_EQ });
  const resetAllAdvanced = () => {
    resetTuning();
    resetEq();
  };

  const latestShareUrl = () => {
    const live = window.__torus?.getShareUrl?.() || shareUrl || window.location.href;
    if (live !== shareUrl) setShareUrl(live);
    return live;
  };

  const copyShareUrl = () => {
    const url = latestShareUrl();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(url)
        .then(() => setCopiedShare(true))
        .catch(() => {
          window.prompt("Copy setup link:", url);
        });
    } else {
      window.prompt("Copy setup link:", url);
    }
  };

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const nativeShareSetup = () => {
    const url = latestShareUrl();
    const activePreset = activePresetId ? findPreset(activePresetId) : null;
    const title = activePreset && !presetModified ? `Torus · ${activePreset.name}` : "Torus · Shared Setup";
    const text =
      activePreset && !presetModified
        ? `${activePreset.name} (${activePreset.a4Hz} Hz) — play this 3D musical torus:`
        : `Play my ${specs.length}-voice musical torus setup (A=${a4Hz.toFixed(1)} Hz):`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      void navigator.share({ title, text, url }).catch(() => {
        /* user cancelled */
      });
    } else {
      copyShareUrl();
    }
  };

  const tuningCents = centsBetweenHz(a4Hz, 440);
  const tuningCentsStr = `${tuningCents > 0.05 ? "+" : ""}${tuningCents.toFixed(1)}¢ vs 440`;
  const a4Short = Number.isInteger(a4Hz) ? `${a4Hz}` : a4Hz.toFixed(1);
  const isDefaultTuning = Math.abs(a4Hz - DEFAULT_A4_HZ) < 0.05;
  const isDefaultEq = eqEquals(eq, DEFAULT_EQ);
  const activeBuiltin = activePresetId && isBuiltinPresetId(activePresetId) ? findPreset(activePresetId) : null;
  const activeCustom =
    activePresetId && !activeBuiltin ? customPresets.find((p) => p.id === activePresetId) ?? null : null;
  const shareIsSlugOnly = Boolean(activeBuiltin && !presetModified);
  const liveShareDisplay = shareUrl || (typeof window !== "undefined" ? window.location.href : "");

  const renderPresetCard = (preset: TorusPreset, opts: { rank?: number; testId?: string; featured?: boolean } = {}) => {
    const isActive = activePresetId === preset.id;
    const pinnedCount = preset.probes.filter((p) => p.pinned).length;
    const numStr = String(preset.number).padStart(2, "0");
    const plays = opts.featured ? displayPlayCount(preset.id, globalPopular, presetCounts) : 0;
    return (
      <button
        key={opts.featured ? `pop-${preset.id}` : preset.id}
        type="button"
        data-testid={opts.testId ?? `preset-${preset.id}`}
        data-preset-id={preset.id}
        data-active={isActive ? "true" : "false"}
        onClick={() => window.__torus?.applyPreset?.(preset.id)}
        className={
          "preset-card" +
          (opts.featured ? " is-featured" : "") +
          (isActive ? " is-active" : "")
        }
      >
        <div className="preset-card-top">
          <div className="preset-card-title-wrap">
            {opts.rank !== undefined ? (
              <span className="preset-rank">#{opts.rank}</span>
            ) : (
              <span className="preset-num">{numStr}</span>
            )}
            <span className="preset-name">{preset.name}</span>
            {isActive ? <span className="preset-playing">Active</span> : null}
          </div>
          <span className="preset-dots" aria-hidden="true">
            {preset.probes.slice(0, 9).map((p, idx) => (
              <span
                key={idx}
                className={"preset-dot" + (p.pinned ? " is-pin" : "") + (p.on === false ? " is-standby" : "")}
                style={{ backgroundColor: instrumentHex(p.instrument) }}
              />
            ))}
          </span>
        </div>
        <p className="preset-tagline">{preset.tagline}</p>
        <p className="preset-desc">{preset.description}</p>
        <div className="preset-tags">
          {opts.rank !== undefined ? <span className="preset-tag is-num">#{numStr}</span> : null}
          {plays > 0 ? (
            <span className="preset-tag is-plays" data-testid={`plays-${preset.id}`}>
              {plays} {plays === 1 ? "play" : "plays"}
            </span>
          ) : null}
          {preset.tags.map((tag) => (
            <span
              key={tag}
              className={
                "preset-tag" +
                (tag.includes("Pinned") && pinnedCount > 0 ? " is-pin" : "") +
                (tag.includes("3D") ? " is-spatial" : "") +
                (tag === "Tilt On" ? " is-tilt" : "") +
                (tag.startsWith("Key:") ? " is-key" : "") +
                (tag.endsWith(" Hz") ? " is-hz" : "")
              }
            >
              {tag}
            </span>
          ))}
        </div>
      </button>
    );
  };

  return (
    <main
      data-fullscreen={fsOn ? "on" : "off"}
      data-dock-side="split"
      data-orientation={orientation}
      data-chrome-hidden={chromeHidden ? "true" : "false"}
      data-role={role}
      data-link={linkPhase}
      data-gyro={gyroState}
      className="stage-root bg-ink text-bone"
    >
      <canvas
        ref={canvasRef}
        className={
          controlling
            ? "pointer-events-none absolute inset-0 h-full w-full opacity-0"
            : "absolute inset-0 h-full w-full cursor-grab touch-none select-none"
        }
      />

      {renderTopChrome(controlling)}

      <div
        data-testid="landscape-toast"
        role="status"
        aria-live="polite"
        className={"landscape-toast" + (landscapeHint ? " is-show" : "")}
      >
        Rotate upright for menu
      </div>

      {controlling ? null : (
        <div className="pointer-events-none absolute top-1/2 right-2 z-10 flex -translate-y-1/2 flex-col gap-1" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <span
              key={i}
              ref={(el) => {
                lightRefs.current[i] = el;
              }}
              className="block size-1.5 rounded-full bg-cyan shadow-[0_0_10px_#3dfff2,0_0_16px_#ff2bd6] transition duration-150"
              style={{ opacity: 0.3 }}
            />
          ))}
        </div>
      )}

      {controlling ? (
        <div
          data-testid="hand-pad"
          data-dock
          className="hand-pad"
          onPointerDown={() => unlockRef.current(false)}
        >
          <div className="hand-grid">
            <div data-hand-surface data-testid="hand-surface" className="hand-surface">
              <div className="hand-surface-ring" />
              <div ref={noteRef} data-testid="notes" className="hand-notes" />
              <p className="hand-surface-copy">
                Tilt phone or drag with your thumb to turn the paired ring. Two fingers slide and twist. Sound plays on the paired screen.
              </p>
            </div>

            <div aria-hidden={chromeHidden || undefined} className="hand-controls">
              <div className="shape-meta-rows">
                {renderObjectRow()}
                {renderSizeVolRow()}
              </div>
              {renderVoiceRow()}
              <div className="dock-primary">
                {renderGridControls()}
                <div className={"add-corner" + (specs.length === 0 ? " is-inviting" : "")} data-testid="add-tray">
                  {renderAdds(true)}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={noteRef}
            data-testid="notes"
            className="note-readout pointer-events-none absolute inset-x-14 z-10 truncate text-center font-display text-2xl font-semibold tracking-wide sm:text-3xl"
          />

          <div className="zoom-rail" data-dock aria-hidden={chromeHidden || undefined} role="group" aria-label="Zoom">
            <button
              type="button"
              data-testid="zoom-out"
              aria-label="Zoom out"
              title="Zoom out (-)"
              className="rail-btn"
              {...holdZoomProps(-1)}
            >
              <Xero name="minus" />
            </button>
            <button
              type="button"
              data-testid="zoom-in"
              aria-label="Zoom in"
              title="Zoom in (+)"
              className="rail-btn"
              {...holdZoomProps(1)}
            >
              <Xero name="plus" />
            </button>
          </div>

          <footer data-dock aria-hidden={chromeHidden || undefined} className="chrome-bottom">
            {booted && specs.length === 0 && !showHandCard ? (
              <p data-testid="stage-hint" className="stage-hint">
                {handheld
                  ? "Drop a shape below · Tap it to assign any of the 15 voices"
                  : "Drop a shape below · Select it to assign any of the 15 voices"}
              </p>
            ) : null}
            <div className="shape-meta-rows">
              {renderObjectRow()}
              {renderSizeVolRow()}
            </div>
            {renderVoiceRow()}
            <div className="dock-primary">
              {renderGridControls()}
              <div className={"add-corner" + (specs.length === 0 ? " is-inviting" : "")} data-testid="add-tray">
                {renderAdds(false)}
              </div>
            </div>
          </footer>
        </>
      )}

      {volPop && specs[volPop.index] ? (
        <div
          data-vol
          data-testid="volume-slider"
          className={"vol-pop" + (volPop.below ? " is-below" : "")}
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

      {showHandCard ? (
        <div
          data-testid="pair-status"
          data-phase={linkError && !linked ? "error" : "connecting"}
          role="status"
          className={"pair-status is-card" + (linkError && !linked ? " is-error" : " is-connecting")}
        >
          {linkError && !linked ? (
            <>
              <span className="pair-status-title">Couldn’t pair{code ? ` (${code})` : ""}</span>
              <span className="text-sm text-bone-dim">{linkError}</span>
              <div className="pair-actions">
                {code.length === 4 ? (
                  <button
                    type="button"
                    data-testid="pair-retry"
                    className="pair-cancel is-primary"
                    onClick={() => void window.__torus?.connect?.(code, role)}
                  >
                    Retry
                  </button>
                ) : null}
                <button
                  type="button"
                  className="pair-cancel"
                  onClick={() => {
                    setLinkError("");
                    setPairOpen(true);
                  }}
                >
                  Change code
                </button>
                <button
                  type="button"
                  data-testid="play-solo"
                  className="pair-cancel"
                  onClick={playSolo}
                >
                  Play solo
                </button>
              </div>
            </>
          ) : (
            <>
              <Xero name="hourglass-not-done" className="animate-spin" />
              <span className="pair-status-title">Connecting{code ? ` ${code}` : ""}</span>
              <span className="text-xs text-bone-dim">Works on Wi-Fi or cellular — keep both screens open.</span>
              {showHandCard ? (
                <div className="pair-actions">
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
                  <button
                    type="button"
                    data-testid="play-solo"
                    className="pair-cancel is-primary"
                    onClick={playSolo}
                  >
                    Play solo
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {codeOpen && role === "stage" && code ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 px-6 backdrop-blur-sm"
          onClick={() => setCodeOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Pairing code"
            data-testid="code-center"
            className="w-full max-w-sm rounded-[2rem] bg-white px-7 py-7 text-center text-ink"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="text-xs font-semibold tracking-[0.26em] text-ink/55 uppercase">This screen</p>
            <p className="mt-2 font-display text-6xl leading-none font-semibold tracking-[0.18em] text-ink sm:text-7xl">
              {code}
            </p>
            <p className="mt-3 text-sm text-ink/75" data-testid="pair-card-status">
              {signalWarn && !linked
                ? signalWarn
                : linkPhase === "connecting"
                  ? "Connecting…"
                  : linked
                    ? linkVia === "direct"
                      ? "Connected · direct peer link."
                      : "Connected · cloud relay (Wi-Fi or cellular)."
                    : "Scan on a phone or type this code there. Works on Wi-Fi or cellular."}
            </p>
            {signalWarn && !linked ? (
              <button
                type="button"
                onClick={() => void window.__torus?.connect?.(code, "stage")}
                className="mt-3 h-9 rounded-full bg-ink px-4 text-xs font-semibold tracking-[0.12em] text-bone uppercase"
              >
                Retry signaling
              </button>
            ) : null}
            {qr ? (
              <img src={qr} alt={`Scan to control session ${code}`} className="mx-auto mt-5 block size-56 rounded-xl sm:size-64" />
            ) : null}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-testid="copy-pair-link"
                onClick={copyPairLink}
                className="h-10 rounded-full border border-ink/20 px-4 text-xs font-semibold tracking-[0.14em] text-ink/85 uppercase"
              >
                {copiedLink ? "Copied!" : "Copy link"}
              </button>
              {handheld ? (
                <button
                  type="button"
                  onClick={playSolo}
                  className="h-10 rounded-full border border-ink/20 px-4 text-xs font-semibold tracking-[0.14em] text-ink/75 uppercase"
                >
                  Stop hosting
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setCodeOpen(false)}
                className="h-10 rounded-full px-5 text-xs font-semibold tracking-[0.2em] text-ink/65 uppercase"
              >
                Close
              </button>
            </div>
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/85 px-6 backdrop-blur-sm"
          onClick={() => setPairOpen(false)}
        >
          <form
            role="dialog"
            aria-label="Pair with another screen"
            data-testid="pair-dialog"
            className="w-full max-w-sm rounded-[2rem] bg-white px-7 py-7 text-center text-ink"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const field = event.currentTarget.querySelector("input");
              const raw = field instanceof HTMLInputElement ? field.value : draft;
              if (join(raw)) setPairOpen(false);
            }}
          >
            <p className="text-xs font-semibold tracking-[0.26em] text-ink/55 uppercase">Pair controller</p>
            <p className="mt-2.5 text-sm text-ink/75">
              Open Torus on another screen and enter its four-character code to steer it with this device.
            </p>
            <input
              data-testid="pair-dialog-code"
              value={draft}
              onChange={(event) => {
                setLinkError("");
                setDraft(normalizePairCode(event.target.value));
              }}
              maxLength={4}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="ABCD"
              aria-label="Pairing code"
              className="mt-4 h-14 w-full rounded-2xl border border-ink/20 bg-slate-100 px-3 text-center font-display text-3xl font-semibold tracking-[0.3em] text-ink uppercase placeholder:text-ink/25"
            />
            {linkError ? (
              <p role="alert" className="mt-2.5 text-xs font-medium text-rose-700">
                {linkError}
              </p>
            ) : null}
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="submit"
                className="h-11 w-full rounded-full bg-ink px-6 text-sm font-semibold text-bone"
              >
                Steer that screen
              </button>
              <button
                type="button"
                data-testid="host-code"
                onClick={startHosting}
                className="h-10 w-full rounded-full border border-ink/20 px-5 text-xs font-semibold tracking-[0.12em] text-ink/80 uppercase"
              >
                Show a code on this screen
              </button>
              <button
                type="button"
                onClick={() => setPairOpen(false)}
                className="h-10 w-full rounded-full px-6 text-xs font-semibold tracking-[0.2em] text-ink/55 uppercase"
              >
                Keep playing solo
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {voiceMenu ? (
        <div
          role="menu"
          data-testid="voice-menu"
          aria-label={`Options for the ${shapeName(specs[voiceMenu.index]?.shape)}`}
          className="voice-popover neon-panel"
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
              style={keyStyle(instrumentHex(id))}
              onClick={() => {
                window.__torus?.setInstrument(voiceMenu.index, id);
                setVoiceMenu(null);
              }}
              className={
                "neon-key voice-btn" +
                (specs[voiceMenu.index]?.instrument === id ? " is-on" : "")
              }
            >
              <VoiceIcon id={id} />
              <span className="voice-label">{voiceName(id)}</span>
            </button>
          ))}
          {pinnedFlags[voiceMenu.index] ? (
            <button
              type="button"
              role="menuitem"
              aria-label="Drop free"
              title="Drop free"
              onClick={() => {
                window.__torus?.unpinAt(voiceMenu.index);
                setVoiceMenu(null);
              }}
              className="neon-key neon-amber"
            >
              <DropFreeIcon />
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            aria-label="Remove shape"
            title="Remove shape"
            onClick={() => {
              window.__torus?.removeAt(voiceMenu.index);
              setVoiceMenu(null);
            }}
            className="neon-key neon-magenta"
          >
            <Xero name="cross-mark" />
          </button>
        </div>
      ) : null}

      {infoOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/78 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setInfoOpen(false)}
        >
          <article
            role="dialog"
            aria-label="About Torus"
            className="info-sheet flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-gold/35 bg-ink-2 text-bone sm:max-w-xl sm:rounded-3xl"
            style={{ touchAction: "pan-y" }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="info-sheet-head">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-3xl leading-none font-semibold text-gold sm:text-4xl">Torus</h1>
                  <button
                    type="button"
                    data-testid="info-share-btn"
                    onClick={copyShareUrl}
                    aria-label="Copy shareable link to current setup"
                    title="Copy shareable link to current setup"
                    className={
                      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold tracking-[0.06em] uppercase transition " +
                      (copiedShare
                        ? "border-lime bg-lime text-ink shadow-[0_0_12px_rgba(214,255,58,0.5)]"
                        : "border-cyan/60 bg-cyan/12 text-cyan hover:bg-cyan hover:text-ink")
                    }
                  >
                    <ShareLinkIcon />
                    <span>{copiedShare ? "Copied!" : "Share"}</span>
                  </button>
                  <a
                    data-testid="info-github-link"
                    href="https://github.com/maximusmaximus/music-torus-instrument"
                    target="_blank"
                    rel="noreferrer"
                    aria-label="GitHub repository"
                    title="GitHub repository"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gold/55 bg-gold/10 px-3 text-[11px] font-semibold tracking-[0.06em] text-gold uppercase transition hover:bg-gold hover:text-ink"
                  >
                    <GitHubIcon />
                    <span>GitHub</span>
                  </a>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setInfoOpen(false)}
                  className="flex size-10 flex-none items-center justify-center rounded-full border border-bone/25 text-bone transition hover:border-gold/70"
                >
                  <Xero name="cross-mark" />
                </button>
              </div>
              <div role="tablist" aria-label="Info menu" className="info-tabs is-three">
                <button
                  type="button"
                  role="tab"
                  aria-selected={infoTab === "presets"}
                  data-testid="info-tab-presets"
                  onClick={() => setInfoTab("presets")}
                  className={"info-tab" + (infoTab === "presets" ? " is-active" : "")}
                >
                  <span>Presets</span>
                  <span className="info-tab-count">{PRESETS.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={infoTab === "advanced"}
                  aria-label="Advanced tuning, EQ, and share link"
                  data-testid="info-tab-advanced"
                  onClick={() => setInfoTab("advanced")}
                  className={"info-tab" + (infoTab === "advanced" ? " is-active" : "")}
                >
                  <span>Advanced</span>
                  <span className={"info-tab-pill" + (!isDefaultTuning || !eqIsFlat(eq) ? " is-hot" : "")}>
                    {a4Short}Hz
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={infoTab === "guide"}
                  aria-label="Settings and Guide"
                  data-testid="info-tab-guide"
                  onClick={() => setInfoTab("guide")}
                  className={"info-tab" + (infoTab === "guide" ? " is-active" : "")}
                >
                  <span>Settings</span>
                  {!controlling ? (
                    <span className="info-tab-pill">
                      {spatial === "off" ? (compactSpeaker ? "Spk" : "Dry") : spatial === "inside" ? "3D In" : "3D"}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>

            <div className="info-sheet-body">
              {infoTab === "presets" ? (
                <div data-testid="info-presets-panel" className="space-y-5">
                  <section data-testid="presets-popular" className="popular-box">
                    <div className="popular-head">
                      <div>
                        <h2 className="popular-title">
                          <span aria-hidden="true">★</span> Most Popular
                          {globalSynced ? (
                            <span className="popular-live-pill" data-testid="popular-live-badge">
                              Live{globalTotalPlays > 0 ? ` · ${globalTotalPlays}` : ""}
                            </span>
                          ) : null}
                        </h2>
                        <p className="popular-sub">
                          {globalSynced
                            ? "Global top 3 picks — tap any to crossfade in"
                            : "Top 3 picks — tap any to crossfade in"}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="presets-more-popular"
                        aria-expanded={morePopular}
                        onClick={() => setMorePopular((prev) => !prev)}
                        className={"more-pop-btn" + (morePopular ? " is-open" : "")}
                      >
                        {morePopular ? "Fewer" : "More popular"}
                      </button>
                    </div>
                    <div className="preset-list">
                      {topPopular.map((preset, idx) =>
                        renderPresetCard(preset, {
                          rank: idx + 1,
                          testId: `popular-preset-${idx}`,
                          featured: true,
                        }),
                      )}
                    </div>
                    {morePopular ? (
                      <div data-testid="presets-more-popular-list" className="more-popular-shelf">
                        <p className="more-popular-label">More popular favorites (#4–#8)</p>
                        <div className="preset-list">
                          {extraPopular.map((preset, idx) =>
                            renderPresetCard(preset, {
                              rank: idx + 4,
                              testId: `popular-preset-${idx + 3}`,
                              featured: true,
                            }),
                          )}
                        </div>
                      </div>
                    ) : null}
                  </section>

                  <section data-testid="presets-custom" className="custom-presets-box">
                    <div className="custom-presets-head">
                      <div>
                        <h2 className="custom-presets-title">
                          My Presets
                          {customPresets.length > 0 ? (
                            <span className="custom-count-pill">{customPresets.length}</span>
                          ) : null}
                        </h2>
                        <p className="popular-sub">
                          {specs.length > 0
                            ? "Save your current shapes, pins, grid & spin"
                            : "Drop or pick shapes first to save your own setup"}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="save-preset-open"
                        disabled={specs.length === 0 || customPresets.length >= MAX_CUSTOM_PRESETS}
                        onClick={() => (saveOpen ? setSaveOpen(false) : openSavePreset())}
                        className={"save-preset-btn" + (saveOpen ? " is-open" : "")}
                      >
                        {saveOpen ? "Cancel" : "+ Save current"}
                      </button>
                    </div>

                    {saveOpen && specs.length > 0 ? (
                      <form
                        data-testid="save-preset-form"
                        className="save-preset-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          commitSavePreset();
                        }}
                      >
                        <input
                          data-testid="save-preset-name"
                          type="text"
                          value={saveName}
                          maxLength={36}
                          required
                          placeholder="Preset name"
                          aria-label="Personal preset name"
                          onChange={(event) => setSaveName(event.target.value)}
                          className="save-preset-input"
                        />
                        <input
                          data-testid="save-preset-desc"
                          type="text"
                          value={saveDesc}
                          maxLength={110}
                          placeholder="Short note (optional)"
                          aria-label="Personal preset note"
                          onChange={(event) => setSaveDesc(event.target.value)}
                          className="save-preset-input is-sub"
                        />
                        <div className="save-preset-meta">
                          <span>
                            {specs.length} {specs.length === 1 ? "voice" : "voices"} ·{" "}
                            {pinnedFlags.filter(Boolean).length} pinned · △{detail}
                            {spinLocked ? " · Locked" : ""}
                          </span>
                          <button type="submit" data-testid="save-preset-submit" className="save-preset-submit">
                            Save
                          </button>
                        </div>
                      </form>
                    ) : null}

                    {customPresets.length > 0 ? (
                      <div className="preset-list">
                        {customPresets.map((preset) => {
                          const isActive = activePresetId === preset.id;
                          return (
                            <div
                              key={preset.id}
                              className={"custom-preset-row" + (isActive ? " is-active" : "")}
                            >
                              <button
                                type="button"
                                data-testid={`custom-preset-${preset.id}`}
                                data-preset-id={preset.id}
                                data-active={isActive ? "true" : "false"}
                                onClick={() => window.__torus?.applyPreset?.(preset)}
                                className="custom-preset-main"
                              >
                                <div className="preset-card-top">
                                  <div className="preset-card-title-wrap">
                                    <span className="preset-num is-mine">Mine</span>
                                    <span className="preset-name">{preset.name}</span>
                                    {isActive ? <span className="preset-playing">Active</span> : null}
                                  </div>
                                  <span className="preset-dots" aria-hidden="true">
                                    {preset.probes.slice(0, 9).map((p, idx) => (
                                      <span
                                        key={idx}
                                        className={
                                          "preset-dot" +
                                          (p.pinned ? " is-pin" : "") +
                                          (p.on === false ? " is-standby" : "")
                                        }
                                        style={{ backgroundColor: instrumentHex(p.instrument) }}
                                      />
                                    ))}
                                  </span>
                                </div>
                                <p className="preset-tagline">{preset.tagline}</p>
                                <p className="preset-desc">{preset.description}</p>
                                <div className="preset-tags">
                                  {preset.tags.map((tag) => (
                                    <span
                                      key={tag}
                                      className={
                                        "preset-tag" +
                                        (tag.includes("Pinned") ? " is-pin" : "") +
                                        (tag.includes("3D") ? " is-spatial" : "") +
                                        (tag === "Tilt On" ? " is-tilt" : "")
                                      }
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              </button>
                              <button
                                type="button"
                                data-testid={`delete-custom-preset-${preset.id}`}
                                aria-label={`Delete saved preset ${preset.name}`}
                                title="Delete saved preset"
                                onClick={() => removeCustomPreset(preset.id)}
                                className="custom-preset-del"
                              >
                                <Xero name="cross-mark" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : !saveOpen ? (
                      <p className="custom-presets-empty">
                        No personal presets saved yet — build or tweak a setup and save it here for instant recall.
                      </p>
                    ) : null}
                  </section>

                  <section data-testid="presets-catalog" className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="font-display text-lg font-semibold text-gold">All 20 Presets</h2>
                      <span className="text-[11px] font-semibold tracking-[0.08em] text-bone-dim uppercase">
                        01 Pure → 20 Master
                      </span>
                    </div>
                    <div role="group" aria-label="Filter presets by tier" className="tier-pills">
                      <button
                        type="button"
                        data-testid="preset-tier-all"
                        aria-pressed={presetTier === "all"}
                        onClick={() => setPresetTier("all")}
                        className={"tier-pill" + (presetTier === "all" ? " is-active" : "")}
                      >
                        All 20
                      </button>
                      {PRESET_TIERS.map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          data-testid={`preset-tier-${tier}`}
                          aria-pressed={presetTier === tier}
                          onClick={() => setPresetTier(tier)}
                          className={"tier-pill" + (presetTier === tier ? " is-active" : "")}
                        >
                          {PRESET_TIER_LABELS[tier]}
                        </button>
                      ))}
                    </div>
                    <div className="preset-list">
                      {visiblePresets.map((preset) => renderPresetCard(preset))}
                    </div>
                  </section>

                  <div className="preset-audio-shortcut">
                    <span className="text-xs text-bone-dim">
                      Tuning <strong className="text-cyan">A={a4Short} Hz</strong> ·{" "}
                      <strong className="text-bone">
                        {eqIsFlat(eq) ? "Flat EQ" : "Custom EQ"}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setInfoTab("advanced")}
                      className="text-xs font-semibold tracking-[0.06em] text-cyan uppercase underline"
                    >
                      Tuning, EQ &amp; Share →
                    </button>
                  </div>
                </div>
              ) : infoTab === "advanced" ? (
                <div data-testid="info-advanced-panel" className="space-y-4">
                  {controlling ? (
                    <div data-testid="adv-paired-banner" className="adv-paired-banner">
                      <span className="linked-dot" aria-hidden="true" />
                      <span>Sculpting paired host screen&rsquo;s tuning &amp; EQ live</span>
                    </div>
                  ) : null}
                  {/* ── Concert Pitch / Frequency Shift ── */}
                  <section data-testid="adv-tuning-section" className="adv-card is-tuning">
                    <div className="adv-head">
                      <div>
                        <h2 className="adv-title">Concert Pitch (A4)</h2>
                        <p className="adv-sub">
                          Smooth real-time frequency shift · Default 432 Hz
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="tuning-reset"
                        disabled={isDefaultTuning}
                        onClick={resetTuning}
                        className="adv-reset-btn"
                      >
                        Reset 432 Hz
                      </button>
                    </div>

                    <div className="tuning-hero">
                      <div className="tuning-readout-wrap">
                        <span data-testid="tuning-readout" className="tuning-hz">
                          {a4Hz.toFixed(1)}
                          <span className="tuning-unit"> Hz</span>
                        </span>
                        <span className="tuning-cents">{tuningCentsStr}</span>
                      </div>
                      <div className="tuning-nudges" role="group" aria-label="Fine tune frequency">
                        {([-1, -0.5, 0.5, 1] as const).map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            data-testid={`tuning-nudge-${delta > 0 ? "p" : "m"}${String(Math.abs(delta)).replace(".", "_")}`}
                            onClick={() => updateA4Hz(a4Hz + delta)}
                            className="tuning-nudge-btn"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="tuning-slider-wrap">
                      <input
                        data-testid="tuning-slider"
                        aria-label="Concert pitch A4 frequency in Hertz"
                        type="range"
                        min={MIN_A4_HZ}
                        max={MAX_A4_HZ}
                        step={0.5}
                        value={a4Hz}
                        onChange={(event) => updateA4Hz(Number(event.target.value))}
                        className="adv-slider is-cyan"
                      />
                      <div className="tuning-ticks" aria-hidden="true">
                        <span>392</span>
                        <span>415</span>
                        <span className="is-default">432</span>
                        <span>440</span>
                        <span>444</span>
                        <span>480 Hz</span>
                      </div>
                    </div>

                    <div className="adv-preset-row" role="group" aria-label="Concert pitch presets">
                      {TUNING_PRESETS.map((tp) => {
                        const active = Math.abs(a4Hz - tp.hz) < 0.08;
                        return (
                          <button
                            key={tp.hz}
                            type="button"
                            data-testid={`tuning-preset-${tp.hz}`}
                            aria-pressed={active}
                            onClick={() => updateA4Hz(tp.hz)}
                            className={"adv-chip" + (active ? " is-active" : "")}
                          >
                            <span className="adv-chip-main">{tp.label}</span>
                            <span className="adv-chip-sub">{tp.note}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* ── 3-Band Sweepable Parametric EQ ── */}
                  <section data-testid="adv-eq-section" className="adv-card is-eq">
                    <div className="adv-head">
                      <div>
                        <h2 className="adv-title">3-Band Parametric EQ</h2>
                        <p className="adv-sub">
                          Sweepable Low · Mid (Q) · High with live spectrum
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="eq-bypass"
                          aria-pressed={eq.enabled}
                          onClick={() => updateEq({ enabled: !eq.enabled })}
                          className={"adv-toggle-btn" + (eq.enabled ? " is-on" : "")}
                        >
                          {eq.enabled ? "EQ On" : "Bypassed"}
                        </button>
                        <button
                          type="button"
                          data-testid="eq-reset"
                          disabled={isDefaultEq}
                          onClick={resetEq}
                          className="adv-reset-btn"
                        >
                          Reset EQ
                        </button>
                      </div>
                    </div>

                    <EqCurveGraph
                      eq={eq}
                      active={infoOpen && infoTab === "advanced"}
                      onChange={updateEq}
                      getSpectrum={(out) => window.__torus?.getSpectrum?.(out) ?? false}
                      sampleRate={window.__torus?.getSampleRate?.() ?? 48000}
                    />

                    <div className="eq-presets-row" role="group" aria-label="EQ curve presets">
                      {EQ_CURVE_PRESETS.map((cp) => {
                        const active = eqEquals(eq, cp.eq);
                        return (
                          <button
                            key={cp.id}
                            type="button"
                            data-testid={`eq-preset-${cp.id}`}
                            aria-pressed={active}
                            onClick={() => updateEq(cp.eq)}
                            className={"eq-preset-pill" + (active ? " is-active" : "")}
                          >
                            {cp.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="eq-bands-grid">
                      {/* Low Shelf */}
                      <div className="eq-band-box is-low">
                        <div className="eq-band-head">
                          <span className="eq-band-name">Low Shelf</span>
                          <span data-testid="eq-low-val" className="eq-band-val">
                            {formatDb(eq.lowGain)} · {formatFreq(eq.lowFreq)} Hz
                          </span>
                        </div>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Gain</span>
                          <input
                            data-testid="eq-low-gain"
                            aria-label="Low band gain in dB"
                            type="range"
                            min={EQ_LIMITS.gainMin}
                            max={EQ_LIMITS.gainMax}
                            step={0.5}
                            value={eq.lowGain}
                            onChange={(e) => updateEq({ enabled: true, lowGain: Number(e.target.value) })}
                            className="adv-slider is-cyan"
                          />
                        </label>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Freq</span>
                          <input
                            data-testid="eq-low-freq"
                            aria-label="Low band frequency in Hz"
                            type="range"
                            min={EQ_LIMITS.lowFreqMin}
                            max={EQ_LIMITS.lowFreqMax}
                            step={2}
                            value={eq.lowFreq}
                            onChange={(e) => updateEq({ enabled: true, lowFreq: Number(e.target.value) })}
                            className="adv-slider is-cyan"
                          />
                        </label>
                      </div>

                      {/* Mid Peaking */}
                      <div className="eq-band-box is-mid">
                        <div className="eq-band-head">
                          <span className="eq-band-name">Mid Peak</span>
                          <span data-testid="eq-mid-val" className="eq-band-val">
                            {formatDb(eq.midGain)} · {formatFreq(eq.midFreq)} Hz · Q {eq.midQ.toFixed(2)}
                          </span>
                        </div>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Gain</span>
                          <input
                            data-testid="eq-mid-gain"
                            aria-label="Mid band gain in dB"
                            type="range"
                            min={EQ_LIMITS.gainMin}
                            max={EQ_LIMITS.gainMax}
                            step={0.5}
                            value={eq.midGain}
                            onChange={(e) => updateEq({ enabled: true, midGain: Number(e.target.value) })}
                            className="adv-slider is-lime"
                          />
                        </label>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Freq</span>
                          <input
                            data-testid="eq-mid-freq"
                            aria-label="Mid band frequency in Hz"
                            type="range"
                            min={EQ_LIMITS.midFreqMin}
                            max={EQ_LIMITS.midFreqMax}
                            step={10}
                            value={eq.midFreq}
                            onChange={(e) => updateEq({ enabled: true, midFreq: Number(e.target.value) })}
                            className="adv-slider is-lime"
                          />
                        </label>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Q</span>
                          <input
                            data-testid="eq-mid-q"
                            aria-label="Mid band Q width"
                            type="range"
                            min={EQ_LIMITS.midQMin}
                            max={EQ_LIMITS.midQMax}
                            step={0.05}
                            value={eq.midQ}
                            onChange={(e) => updateEq({ enabled: true, midQ: Number(e.target.value) })}
                            className="adv-slider is-lime"
                          />
                        </label>
                      </div>

                      {/* High Shelf */}
                      <div className="eq-band-box is-high">
                        <div className="eq-band-head">
                          <span className="eq-band-name">High Shelf</span>
                          <span data-testid="eq-high-val" className="eq-band-val">
                            {formatDb(eq.highGain)} · {formatFreq(eq.highFreq)} Hz
                          </span>
                        </div>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Gain</span>
                          <input
                            data-testid="eq-high-gain"
                            aria-label="High band gain in dB"
                            type="range"
                            min={EQ_LIMITS.gainMin}
                            max={EQ_LIMITS.gainMax}
                            step={0.5}
                            value={eq.highGain}
                            onChange={(e) => updateEq({ enabled: true, highGain: Number(e.target.value) })}
                            className="adv-slider is-magenta"
                          />
                        </label>
                        <label className="eq-param-row">
                          <span className="eq-param-lbl">Freq</span>
                          <input
                            data-testid="eq-high-freq"
                            aria-label="High band frequency in Hz"
                            type="range"
                            min={EQ_LIMITS.highFreqMin}
                            max={EQ_LIMITS.highFreqMax}
                            step={100}
                            value={eq.highFreq}
                            onChange={(e) => updateEq({ enabled: true, highFreq: Number(e.target.value) })}
                            className="adv-slider is-magenta"
                          />
                        </label>
                      </div>
                    </div>
                  </section>

                  {/* ── Share Exact Setup URL ── */}
                  <section data-testid="share-setup-section" className="adv-card is-share">
                    <div className="adv-head">
                      <div>
                        <h2 className="adv-title">Share This Setup</h2>
                        <p className="adv-sub">
                          {shareIsSlugOnly && activeBuiltin
                            ? `Clean preset slug (?preset=${activeBuiltin.id}) — auto-synced to address bar`
                            : `Full setup link (${specs.length} ${specs.length === 1 ? "voice" : "voices"} · A=${a4Short} Hz · ${eqIsFlat(eq) ? "Flat" : "Custom"} EQ · pins & spin)`}
                        </p>
                      </div>
                      <span className={"share-mode-pill" + (shareIsSlugOnly ? " is-slug" : " is-full")}>
                        {shareIsSlugOnly ? "Preset URL" : "Full State"}
                      </span>
                    </div>

                    <div className="share-url-row">
                      <input
                        data-testid="share-url-input"
                        type="text"
                        readOnly
                        value={liveShareDisplay}
                        aria-label="Shareable setup URL"
                        onFocus={(event) => event.currentTarget.select()}
                        className="share-url-input"
                      />
                      <button
                        type="button"
                        data-testid="copy-setup-url"
                        onClick={copyShareUrl}
                        className={"share-copy-btn" + (copiedShare ? " is-done" : "")}
                      >
                        {copiedShare ? "Copied!" : "Copy link"}
                      </button>
                      {canNativeShare ? (
                        <button
                          type="button"
                          data-testid="native-share-url"
                          onClick={nativeShareSetup}
                          className="share-native-btn"
                        >
                          Share…
                        </button>
                      ) : null}
                    </div>

                    <div className="adv-footer-row">
                      <span className="text-[11px] text-bone-dim">
                        Paste this URL anywhere to recreate your exact ring, voices, pins, 432 Hz shift &amp; EQ.
                      </span>
                      <button
                        type="button"
                        data-testid="adv-reset-all"
                        disabled={isDefaultTuning && isDefaultEq}
                        onClick={resetAllAdvanced}
                        className="adv-reset-btn"
                      >
                        Reset All
                      </button>
                    </div>
                  </section>
                </div>
              ) : (
                <div data-testid="info-guide-panel" className="space-y-5 text-sm leading-relaxed text-bone-dim">
                  {controlling ? null : (
                    <section
                      data-testid="info-spatial-section"
                      className="rounded-2xl border border-violet/45 bg-ink-2/90 p-3.5 shadow-[inset_0_0_16px_rgba(192,132,252,0.12)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-semibold tracking-wide text-bone">
                          Spatial Audio
                        </h2>
                        <span className="text-[11px] font-semibold tracking-[0.12em] text-violet uppercase">
                          {spatial === "off"
                            ? compactSpeaker
                              ? "Phone speaker"
                              : "Dry centered"
                            : compactSpeaker
                              ? "Earbuds · HRTF"
                              : "Binaural · HRTF"}
                        </span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Spatial audio mode"
                        className="mt-2.5 grid grid-cols-3 gap-2"
                      >
                        {(
                          [
                            { mode: "off", title: "Off", sub: compactSpeaker ? "Speaker" : "Dry" },
                            { mode: "wide", title: "3D Wide", sub: "Stage" },
                            { mode: "inside", title: "3D Inside", sub: "360° Ring" },
                          ] as const
                        ).map((opt) => {
                          const active = spatial === opt.mode;
                          const activeCls =
                            opt.mode === "inside"
                              ? "border-magenta bg-magenta/22 text-bone shadow-[0_0_16px_rgba(255,43,214,0.48)]"
                              : opt.mode === "wide"
                                ? "border-violet bg-violet/24 text-bone shadow-[0_0_14px_rgba(192,132,252,0.45)]"
                                : "border-cyan bg-cyan/18 text-bone shadow-[0_0_12px_rgba(61,255,242,0.35)]";
                          return (
                            <button
                              key={opt.mode}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              data-testid={`info-spatial-${opt.mode}`}
                              onClick={() => selectSpatial(opt.mode)}
                              className={
                                "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2 text-center transition " +
                                (active
                                  ? activeCls
                                  : "border-bone/18 bg-ink/70 text-bone-dim hover:border-bone/40 hover:text-bone")
                              }
                            >
                              <SpatialIcon mode={opt.mode} />
                              <span className="text-xs font-bold tracking-[0.05em] uppercase">{opt.title}</span>
                              <span className="text-[10px] leading-none opacity-80">{opt.sub}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-2.5 text-xs leading-snug text-bone-dim">
                        {compactSpeaker
                          ? "Off uses loud phone-speaker tuning. Switch to 3D Wide or 3D Inside with earbuds or headphones for full-range bass (28 Hz), binaural HRTF orbit, zoom depth, and glass-hall reverb."
                          : "Binaural HRTF widens the soundfield with zoom-linked depth and glass-hall reverb. For sharpest 3D Inside placement on earbuds, use regular stereo rather than OS Spatialize Stereo."}
                      </p>
                    </section>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <a
                      href="https://github.com/maximusmaximus/music-torus-instrument#readme"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center rounded-full border border-bone/25 px-3.5 text-xs font-semibold tracking-[0.06em] text-bone uppercase transition hover:border-gold/70 hover:text-gold"
                    >
                      README &amp; Guide
                    </a>
                    <a
                      href="https://github.com/maximusmaximus/music-torus-instrument/issues"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center rounded-full border border-bone/25 px-3.5 text-xs font-semibold tracking-[0.06em] text-bone-dim uppercase transition hover:border-gold/70 hover:text-gold"
                    >
                      Issues
                    </a>
                  </div>

                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Start &amp; Presets</h2>
                    <p className="mt-1">
                      Open the Presets tab anytime to crossfade into 20 progressive starting scenes—from a single rolling crystal orb to nine-voice 3D spatial symphonies with pinned chords and choreographed spin patterns. Or tap Sphere, Prism, or Cube along the bottom row to build your own setup from scratch.
                    </p>
                  </section>
                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Portrait, Landscape &amp; Tilt</h2>
                    <p className="mt-1">
                      In portrait mode on a phone, the ring opens standing vertical with full menus. Tilt your phone sideways to landscape to automatically hide the buttons and perform full-screen with your current setup—then rotate back upright whenever you want the menu items back. Tilting shifts real 3D Rapier gravity across the hollow glass tube.
                    </p>
                  </section>
                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Thumbs &amp; Zoom</h2>
                    <p className="mt-1">
                      Drag anywhere on the screen with one finger or thumb to spin the torus; flick to keep it coasting, and tap the lock button to hold its speed. Use two fingers to pinch-zoom in and out, slide vertically, or twist to roll. You can also zoom one-handed with the + and − buttons (tap or hold), double-tap the background to jump between close-up and fit view, or use the scroll wheel / keyboard (+, −, 0, arrow keys).
                    </p>
                    <p className="mt-2">
                      Drag a shape onto a triangle and release to pin that note in place. Tap a pinned shape (or tap Drop) to release it back to gravity. Hold a shape for quick voice/remove options, drag it past the ring, or tap × in the bottom strip to remove it.
                    </p>
                  </section>
                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Voices &amp; Grid</h2>
                    <p className="mt-1">
                      Choose from 15 colored voices along the scrollable voice strip: Glass, Mallet, Air, Bell, String, Organ, Synth, Bass, Harp, Brass, Reed, Choir, Kalimba, Pad, and Pulse. Tap a numbered chip in the Select row (or tap a shape in the ring) to select it without changing its voice, then tap any voice to assign it immediately. Tap the selected chip again to mute or wake it. Size and Vol sit side by side right above the voice strip (or press and hold a chip for a fine vertical fader). Use the △ slider (4–36) for triangle density and 1 / 2 / 3 for a single note, minor third, or minor triad.
                    </p>
                  </section>
                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Pairing Screens</h2>
                    <p className="mt-1">
                      A desktop opens with a four-character code beside the i button (or pick “Show a code on this screen” inside the link dialog). Scan the QR code, share the link with Copy link, or enter the code on a phone—on Wi-Fi or cellular—to steer silently via cloud WebSocket relay (upgrading to a verified direct peer link when available) while keeping sound on the host screen. On a phone alone, Torus stays fully standalone and never requires a connection.
                    </p>
                  </section>
                  <section>
                    <h2 className="font-display text-xl font-semibold text-gold">Credits</h2>
                    <p className="mt-1">
                      Open source on{" "}
                      <a
                        className="text-gold underline"
                        href="https://github.com/maximusmaximus/music-torus-instrument"
                        target="_blank"
                        rel="noreferrer"
                      >
                        GitHub
                      </a>
                      . Musical tiling from Áureo Puerta Carreño’s{" "}
                      <a
                        className="text-gold underline"
                        href="https://doi.org/10.5281/zenodo.24096984"
                        target="_blank"
                        rel="noreferrer"
                      >
                        preprint
                      </a>
                      . Physics by{" "}
                      <a
                        className="text-gold underline"
                        href="https://github.com/dimforge/rapier"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Rapier
                      </a>
                      . Icons by{" "}
                      <a
                        className="text-gold underline"
                        href="https://github.com/maximusmaximus/xeroemoji"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Xero Emoji
                      </a>
                      .
                    </p>
                  </section>

                  {role === "stage" ? (
                    <p className="text-sm text-gold">
                      This screen’s code is <strong className="tracking-[0.2em]">{code}</strong>.{" "}
                      {signalWarn ? <span className="text-amber">{signalWarn}</span> : "One phone controls it."}
                    </p>
                  ) : (
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const field = event.currentTarget.querySelector("input");
                        join(field instanceof HTMLInputElement ? field.value : draft);
                      }}
                    >
                      <input
                        data-testid="pair-code"
                        value={draft}
                        onChange={(event) => {
                          setLinkError("");
                          setDraft(normalizePairCode(event.target.value));
                        }}
                        maxLength={4}
                        autoCapitalize="characters"
                        placeholder="ABCD"
                        aria-label="Pairing code"
                        className="h-12 w-28 rounded-2xl border border-bone/25 bg-ink px-3 text-center font-semibold tracking-[0.28em] text-bone uppercase"
                      />
                      <button type="submit" className="h-12 rounded-full bg-ice px-5 text-sm font-semibold text-ink">
                        Drive that screen
                      </button>
                      {linked ? (
                        <button
                          type="button"
                          onClick={playSolo}
                          className="h-12 rounded-full border border-amber/70 px-4 text-xs font-semibold tracking-[0.1em] text-amber uppercase"
                        >
                          Play solo
                        </button>
                      ) : null}
                    </form>
                  )}
                  {linkError ? <p className="text-xs text-amber">{linkError}</p> : null}

                  <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                    <li>
                      <a
                        className="font-medium text-gold underline"
                        href="https://github.com/maximusmaximus/music-torus-instrument"
                        target="_blank"
                        rel="noreferrer"
                      >
                        GitHub repository
                      </a>
                    </li>
                    <li>
                      <a
                        className="text-gold underline"
                        href="https://github.com/maximusmaximus/music-torus-instrument/releases"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Releases
                      </a>
                    </li>
                    <li>
                      <a
                        className="text-gold underline"
                        href="https://github.com/maximusmaximus/secret-pattern-music"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Pattern repo
                      </a>
                    </li>
                    <li>
                      <a
                        className="text-gold underline"
                        href="https://doi.org/10.5281/zenodo.24096984"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Research paper
                      </a>
                    </li>
                    <li>
                      <a
                        className="text-gold underline"
                        href="https://thesecretpatternofmusic.com"
                        target="_blank"
                        rel="noreferrer"
                      >
                        thesecretpatternofmusic.com
                      </a>
                    </li>
                  </ul>
                  <p className="font-display text-lg text-bone">
                    Made in SF with ❤️ by{" "}
                    <a className="text-gold underline" href="https://maxi.grok.me" target="_blank" rel="noreferrer">
                      maxi.grok.me
                    </a>
                  </p>
                </div>
              )}
            </div>
          </article>
        </div>
      ) : null}
    </main>
  );
}
