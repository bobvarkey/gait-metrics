// Parsers for results produced by the pose-gait tool (gait-pose analyze / tremor) and OpenCap/OpenSim .mot files.
// Only values present in the loaded file are exposed; nothing is estimated or filled in.

export type Num = number | null;

export interface GaitMetrics {
  [key: string]: unknown;
}

export interface CurveSet {
  percent: number[];
  L: { mean: Record<string, number[]>; sd?: Record<string, number[]> };
  R: { mean: Record<string, number[]>; sd?: Record<string, number[]> };
}

export interface AngleStats {
  mean?: Num;
  sd?: Num;
  min?: Num;
  max?: Num;
  range?: Num;
  frames?: Num;
}

export interface GaitRun {
  kind: 'gait';
  name: string;
  tool?: string;
  input?: { fps?: Num; clip_start_s?: Num; clip_end_s?: Num };
  calibrationMethod?: string;
  metrics: GaitMetrics;
  quality?: Record<string, unknown>;
  definitions: Record<string, string>;
  /** joint angle statistics keyed by label, e.g. "3D world" or "2D image plane" */
  angleSets: { label: string; angles: Record<string, AngleStats> }[];
  /** gait-cycle curves keyed by label, e.g. "3D world" */
  curveSets: { label: string; curves: CurveSet }[];
  gaitCycles: Record<string, unknown>;
}

export interface TremorHand {
  side: string;
  unit?: string;
  frames_analysed?: Num;
  duration_s?: Num;
  band_hz?: number[];
  frequency_resolution_hz?: Num;
  dominant_frequency_hz?: Num;
  rms_displacement?: Num;
  rms_principal_axis?: Num;
  amplitude_peak_to_peak?: Num;
  band_power_fraction?: Num;
  frequency_stability?: {
    windows?: Num;
    window_s?: Num;
    frequency_hz_mean?: Num;
    frequency_hz_sd?: Num;
    frequency_cv_pct?: Num;
    windows_within_1hz_of_peak_pct?: Num;
  };
  window_frequencies?: { t_s: number; hz: Num }[];
  warnings?: string[];
  error?: string;
}

export interface TremorRun {
  kind: 'tremor';
  name: string;
  tool?: string;
  task?: string;
  hands: TremorHand[];
  leftRight?: { frequency_difference_hz?: Num; rms_ratio_left_right?: Num; rms_symmetry_index_pct?: Num };
  definitions: Record<string, string>;
}

export interface MotRun {
  kind: 'mot';
  name: string;
  time: number[];
  columns: Record<string, number[]>;
  inDegrees: boolean;
}

export type LoadedRun = GaitRun | TremorRun | MotRun;

export class ParseError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (isObj(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'string') out[k] = x;
  return out;
};

function numArray(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  return v.map((x) => (isNum(x) ? x : NaN));
}

function parseCurveSet(v: unknown): CurveSet | null {
  if (!isObj(v) || !Array.isArray(v.percent)) return null;
  const percent = numArray(v.percent);
  if (!percent) return null;
  const side = (s: unknown) => {
    if (!isObj(s) || !isObj(s.mean)) return null;
    const grab = (o: unknown) => {
      const r: Record<string, number[]> = {};
      if (isObj(o)) for (const [k, a] of Object.entries(o)) {
        const arr = numArray(a);
        if (arr && arr.length === percent.length) r[k] = arr;
      }
      return r;
    };
    return { mean: grab(s.mean), sd: s.sd ? grab(s.sd) : undefined };
  };
  const L = side(v.L);
  const R = side(v.R);
  if (!L || !R) return null;
  if (!Object.keys(L.mean).length && !Object.keys(R.mean).length) return null;
  return { percent, L, R };
}

function parseAngleStats(v: unknown): Record<string, AngleStats> {
  const out: Record<string, AngleStats> = {};
  if (!isObj(v)) return out;
  for (const [k, s] of Object.entries(v)) {
    if (!isObj(s)) continue;
    const pick = (x: unknown): Num => (isNum(x) ? x : null);
    out[k] = { mean: pick(s.mean), sd: pick(s.sd), min: pick(s.min), max: pick(s.max), range: pick(s.range), frames: pick(s.frames) };
  }
  return out;
}

/** gait-pose analyze output (<stem>_metrics.json). */
export function parseGaitJson(data: unknown, name = 'gait'): GaitRun {
  if (!isObj(data) || !isObj(data.metrics)) throw new ParseError('Not a gait-pose metrics file');
  const metrics = data.metrics as GaitMetrics;
  const kin = isObj(data.kinematics) ? data.kinematics : null;
  const angleSets: GaitRun['angleSets'] = [];
  if (kin) {
    const a3 = parseAngleStats(kin.angles_3d_deg);
    const a2 = parseAngleStats(kin.angles_2d_deg);
    if (Object.keys(a3).length) angleSets.push({ label: '3D', angles: a3 });
    if (Object.keys(a2).length) angleSets.push({ label: '2D', angles: a2 });
  }
  if (!angleSets.length) {
    const ja = parseAngleStats(metrics.joint_angles);
    if (Object.keys(ja).length) angleSets.push({ label: '2D', angles: ja });
  }
  const curveSets: GaitRun['curveSets'] = [];
  if (kin && isObj(kin.curves)) {
    for (const [label, c] of Object.entries(kin.curves)) {
      const cs = parseCurveSet(c);
      if (cs) curveSets.push({ label: label.startsWith('3D') ? '3D' : label.startsWith('2D') ? '2D' : label, curves: cs });
    }
  }
  const input = isObj(data.input) ? data.input : {};
  const cal = isObj(data.calibration) ? data.calibration : {};
  return {
    kind: 'gait',
    name,
    tool: typeof data.tool === 'string' ? data.tool : undefined,
    input: {
      fps: isNum(input.fps) ? input.fps : null,
      clip_start_s: isNum(input.clip_start_s) ? input.clip_start_s : null,
      clip_end_s: isNum(input.clip_end_s) ? input.clip_end_s : null,
    },
    calibrationMethod: typeof cal.method === 'string' ? cal.method : undefined,
    metrics,
    quality: isObj(data.quality) ? data.quality : undefined,
    definitions: { ...strMap(data.definitions), ...strMap(kin?.definitions) },
    angleSets,
    curveSets,
    gaitCycles: kin && isObj(kin.gait_cycles) ? kin.gait_cycles : {},
  };
}

/** gait-pose tremor output (<stem>_tremor.json). */
export function parseTremorJson(data: unknown, name = 'tremor'): TremorRun {
  if (!isObj(data) || !isObj(data.hands)) throw new ParseError('Not a gait-pose tremor file');
  const hands: TremorHand[] = [];
  for (const [side, h] of Object.entries(data.hands)) {
    if (!isObj(h)) continue;
    const pick = (x: unknown): Num => (isNum(x) ? x : null);
    const fs = isObj(h.frequency_stability) ? h.frequency_stability : undefined;
    hands.push({
      side,
      unit: typeof h.unit === 'string' ? h.unit : undefined,
      frames_analysed: pick(h.frames_analysed),
      duration_s: pick(h.duration_s),
      band_hz: numArray(h.band_hz) ?? undefined,
      frequency_resolution_hz: pick(h.frequency_resolution_hz),
      dominant_frequency_hz: pick(h.dominant_frequency_hz),
      rms_displacement: pick(h.rms_displacement),
      rms_principal_axis: pick(h.rms_principal_axis),
      amplitude_peak_to_peak: pick(h.amplitude_peak_to_peak),
      band_power_fraction: pick(h.band_power_fraction),
      frequency_stability: fs
        ? {
            windows: pick(fs.windows),
            window_s: pick(fs.window_s),
            frequency_hz_mean: pick(fs.frequency_hz_mean),
            frequency_hz_sd: pick(fs.frequency_hz_sd),
            frequency_cv_pct: pick(fs.frequency_cv_pct),
            windows_within_1hz_of_peak_pct: pick(fs.windows_within_1hz_of_peak_pct),
          }
        : undefined,
      window_frequencies: Array.isArray(h.window_frequencies)
        ? h.window_frequencies.filter(isObj).map((w) => ({ t_s: Number(w.t_s), hz: pick(w.hz) }))
        : undefined,
      warnings: Array.isArray(h.warnings) ? h.warnings.filter((w): w is string => typeof w === 'string') : undefined,
      error: typeof h.error === 'string' ? h.error : undefined,
    });
  }
  if (!hands.length) throw new ParseError('The tremor file has no hands');
  const lr = isObj(data.left_right) ? data.left_right : undefined;
  return {
    kind: 'tremor',
    name,
    tool: typeof data.tool === 'string' ? data.tool : undefined,
    task: typeof data.task === 'string' ? data.task : undefined,
    hands,
    leftRight: lr
      ? {
          frequency_difference_hz: isNum(lr.frequency_difference_hz) ? lr.frequency_difference_hz : null,
          rms_ratio_left_right: isNum(lr.rms_ratio_left_right) ? lr.rms_ratio_left_right : null,
          rms_symmetry_index_pct: isNum(lr.rms_symmetry_index_pct) ? lr.rms_symmetry_index_pct : null,
        }
      : undefined,
    definitions: strMap(data.definitions),
  };
}

/** OpenSim/OpenCap .mot (tab or whitespace separated, header ending in "endheader"). */
export function parseMot(text: string, name = 'motion'): MotRun {
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex((l) => l.trim().toLowerCase() === 'endheader');
  if (end < 0) throw new ParseError('Not a .mot file (no endheader)');
  let inDegrees = true;
  for (const l of lines.slice(0, end)) {
    const m = l.trim().match(/^indegrees\s*=\s*(\w+)/i);
    if (m) inDegrees = m[1].toLowerCase() !== 'no';
  }
  const header = lines[end + 1]?.trim().split(/\s+/) ?? [];
  if (header[0]?.toLowerCase() !== 'time' || header.length < 2) throw new ParseError('The .mot file has no time column');
  const time: number[] = [];
  const cols: number[][] = header.slice(1).map(() => []);
  for (const l of lines.slice(end + 2)) {
    if (!l.trim()) continue;
    const p = l.trim().split(/\s+/);
    if (p.length < header.length) continue;
    const t = Number(p[0]);
    if (!Number.isFinite(t)) continue;
    time.push(t);
    for (let i = 1; i < header.length; i++) {
      const v = Number(p[i]);
      cols[i - 1].push(Number.isFinite(v) ? v : NaN); // "nan" parses to NaN
    }
  }
  if (time.length < 2) throw new ParseError('The .mot file has no data rows');
  const k = inDegrees ? 1 : 180 / Math.PI;
  const columns: Record<string, number[]> = {};
  header.slice(1).forEach((h, i) => {
    // OpenSim translations (tx, ty, tz, *_tx...) are never degrees; keep angles only
    if (/_t[xyz]$|^t[xyz]$/.test(h)) return;
    columns[h] = cols[i].map((v) => v * k);
  });
  return { kind: 'mot', name, time, columns, inDegrees: true };
}

export function minMaxRange(a: number[]): { min: number; max: number; range: number } | null {
  let min = Infinity, max = -Infinity;
  for (const v of a) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return Number.isFinite(min) ? { min, max, range: max - min } : null;
}

/** Parse a user-chosen file by extension and content. */
export async function parseFile(file: File): Promise<LoadedRun> {
  const text = await file.text();
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mot')) return parseMot(text, file.name);
  if (lower.endsWith('.json')) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new ParseError('Not valid JSON');
    }
    if (isObj(data) && isObj(data.hands)) return parseTremorJson(data, file.name);
    return parseGaitJson(data, file.name);
  }
  throw new ParseError('Use a gait-pose .json or an OpenCap .mot file');
}
