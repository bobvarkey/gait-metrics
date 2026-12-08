// Plain-text result builders: test name, "<Item>: <value>" lines, no markdown, URLs, timestamps or disclaimers.
// Only values that exist are written.
import { GaitRun, MotRun, TremorHand, TremorRun, isNum, minMaxRange } from './gaitData';
import type { TremorRecordingResult } from './spectrum';

export interface Field {
  key: string;
  label: string;
  unit: string;
  decimals: number;
  /** key into the loaded file's definitions, for the hover text */
  def?: string;
}

export const GAIT_FIELDS: Field[] = [
  { key: 'gait_speed_m_s', label: 'Gait speed', unit: 'm/s', decimals: 2, def: 'gait_speed_m_s' },
  { key: 'live_speed_mean_m_s', label: 'Live speed mean', unit: 'm/s', decimals: 2, def: 'live_speed_m_s' },
  { key: 'live_speed_max_m_s', label: 'Live speed max', unit: 'm/s', decimals: 2, def: 'live_speed_m_s' },
  { key: 'live_speed_min_m_s', label: 'Live speed min', unit: 'm/s', decimals: 2, def: 'live_speed_m_s' },
  { key: 'cadence_steps_min', label: 'Cadence', unit: 'steps/min', decimals: 0, def: 'cadence_steps_min' },
  { key: 'step_length_cm_mean', label: 'Step length', unit: 'cm', decimals: 1, def: 'step_length_cm' },
  { key: 'step_time_s_mean', label: 'Step time', unit: 's', decimals: 2, def: 'step_time_s' },
  { key: 'stride_length_cm_mean', label: 'Stride length', unit: 'cm', decimals: 1, def: 'stride_length_cm' },
  { key: 'stride_time_s_mean', label: 'Stride time', unit: 's', decimals: 2, def: 'stride_time_s' },
  { key: 'leg_travel_cm_mean', label: 'Leg travel', unit: 'cm', decimals: 1, def: 'leg_travel_cm' },
  { key: 'step_length_cv_pct', label: 'Step length variability', unit: '%', decimals: 1, def: 'cv_pct' },
  { key: 'step_time_cv_pct', label: 'Step time variability', unit: '%', decimals: 1, def: 'cv_pct' },
  { key: 'distance_m', label: 'Distance', unit: 'm', decimals: 2 },
  { key: 'analysed_duration_s', label: 'Analysed duration', unit: 's', decimals: 1 },
  { key: 'steps', label: 'Steps', unit: '', decimals: 0 },
  { key: 'strides', label: 'Strides', unit: '', decimals: 0 },
];

export const SPEED_DROP_FIELDS: Field[] = [
  { key: 'first_segment_m_s', label: 'Speed first segment', unit: 'm/s', decimals: 2, def: 'speed_drop' },
  { key: 'last_segment_m_s', label: 'Speed last segment', unit: 'm/s', decimals: 2, def: 'speed_drop' },
  { key: 'drop_m_s', label: 'Speed drop', unit: 'm/s', decimals: 2, def: 'speed_drop' },
  { key: 'drop_pct', label: 'Speed drop', unit: '%', decimals: 1, def: 'speed_drop' },
];

export const SYMMETRY_LABELS: Record<string, string> = {
  step_length_cm: 'Step length',
  step_time_s: 'Step time',
  leg_travel_cm: 'Leg travel',
  stride_time_s: 'Stride time',
  knee_flexion_range_deg: 'Knee flexion range',
  hip_flexion_range_deg: 'Hip flexion range',
};

export const ANGLE_LABELS: Record<string, string> = {
  hip_flexion_L: 'Hip flexion left',
  hip_flexion_R: 'Hip flexion right',
  knee_flexion_L: 'Knee flexion left',
  knee_flexion_R: 'Knee flexion right',
  ankle_dorsiflexion_L: 'Ankle dorsiflexion left',
  ankle_dorsiflexion_R: 'Ankle dorsiflexion right',
  trunk_tilt_forward: 'Trunk tilt forward',
  trunk_lean_lateral: 'Trunk lean lateral',
  pelvis_obliquity: 'Pelvis obliquity',
  pelvis_rotation: 'Pelvis rotation',
  pelvis_tilt: 'Pelvis tilt',
};

export function angleLabel(k: string): string {
  if (ANGLE_LABELS[k]) return ANGLE_LABELS[k];
  const t = k.replace(/_r$/, ' right').replace(/_l$/, ' left').replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const fmt = (v: number, decimals: number) => v.toFixed(decimals);
export const withUnit = (v: number, f: { unit: string; decimals: number }) =>
  `${fmt(v, f.decimals)}${f.unit ? ` ${f.unit}` : ''}`;

const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function symmetryRows(run: GaitRun) {
  const sym = obj(run.metrics.symmetry);
  const rows: { key: string; label: string; left: number | null; right: number | null; si: number | null; unit: string }[] = [];
  if (!sym) return rows;
  for (const [key, v] of Object.entries(sym)) {
    const o = obj(v);
    if (!o) continue;
    const left = isNum(o.left) ? o.left : null;
    const right = isNum(o.right) ? o.right : null;
    const si = isNum(o.symmetry_index_pct) ? o.symmetry_index_pct : null;
    if (left === null && right === null && si === null) continue;
    const unit = key.endsWith('_cm') ? 'cm' : key.endsWith('_s') ? 's' : key.endsWith('_deg') ? '°' : '';
    rows.push({ key, label: SYMMETRY_LABELS[key] ?? key.replace(/_/g, ' '), left, right, si, unit });
  }
  return rows;
}

function line(out: string[], item: string, v: number | null | undefined, unit: string, decimals: number) {
  if (isNum(v)) out.push(`${item}: ${fmt(v, decimals)}${unit ? ` ${unit}` : ''}`);
}

export function gaitText(run: GaitRun, angleSet?: string): string {
  const out: string[] = ['Gait analysis'];
  for (const f of GAIT_FIELDS) {
    const v = run.metrics[f.key];
    if (isNum(v)) line(out, f.label, v, f.unit, f.decimals);
  }
  const sd = obj(run.metrics.speed_drop);
  if (sd) for (const f of SPEED_DROP_FIELDS) line(out, f.label, isNum(sd[f.key]) ? (sd[f.key] as number) : null, f.unit, f.decimals);
  for (const r of symmetryRows(run)) {
    line(out, `${r.label} left`, r.left, r.unit, r.unit === 's' ? 2 : 1);
    line(out, `${r.label} right`, r.right, r.unit, r.unit === 's' ? 2 : 1);
    line(out, `${r.label} symmetry index`, r.si, '%', 1);
  }
  const set = run.angleSets.find((s) => s.label === angleSet) ?? run.angleSets[0];
  if (set) {
    for (const [k, a] of Object.entries(set.angles)) {
      const label = angleLabel(k);
      line(out, `${label} min`, a.min, '°', 1);
      line(out, `${label} max`, a.max, '°', 1);
      line(out, `${label} range`, a.range, '°', 1);
    }
  }
  return out.join('\n');
}

export function handLines(h: TremorHand, prefix: string, out: string[]) {
  if (h.error) return;
  const u = h.unit ?? '';
  const stab = h.frequency_stability;
  line(out, `${prefix}Dominant frequency`, h.dominant_frequency_hz, 'Hz', 2);
  line(out, `${prefix}RMS displacement`, h.rms_displacement, u, 3);
  line(out, `${prefix}Peak-to-peak amplitude`, h.amplitude_peak_to_peak, u, 3);
  line(out, `${prefix}Band power fraction`, isNum(h.band_power_fraction) ? h.band_power_fraction * 100 : null, '%', 1);
  line(out, `${prefix}Frequency SD`, stab?.frequency_hz_sd, 'Hz', 2);
  line(out, `${prefix}Frequency CV`, stab?.frequency_cv_pct, '%', 1);
  line(out, `${prefix}Windows within 1 Hz of peak`, stab?.windows_within_1hz_of_peak_pct, '%', 0);
}

export function tremorRunText(run: TremorRun): string {
  const out: string[] = ['Tremor analysis'];
  const two = run.hands.length > 1;
  for (const h of run.hands) {
    const prefix = two ? `${h.side === 'L' ? 'Left' : h.side === 'R' ? 'Right' : h.side} ` : '';
    handLines(h, prefix, out);
  }
  const lr = run.leftRight;
  if (lr) {
    line(out, 'Frequency difference left minus right', lr.frequency_difference_hz, 'Hz', 2);
    line(out, 'RMS ratio left to right', lr.rms_ratio_left_right, '', 2);
    line(out, 'RMS symmetry index', lr.rms_symmetry_index_pct, '%', 1);
  }
  return out.join('\n');
}

export function motText(run: MotRun): string {
  const out: string[] = ['Joint angles'];
  for (const [k, v] of Object.entries(run.columns)) {
    const m = minMaxRange(v);
    if (!m) continue;
    const label = angleLabel(k);
    out.push(`${label} min: ${fmt(m.min, 1)} °`);
    out.push(`${label} max: ${fmt(m.max, 1)} °`);
    out.push(`${label} range: ${fmt(m.range, 1)} °`);
  }
  return out.join('\n');
}

/** Phone motion-sensor tremor assessment. Numbers only. */
export function phoneTremorText(r: TremorRecordingResult): string {
  const out: string[] = ['Tremor assessment'];
  line(out, 'Dominant frequency', r.dominantFrequencyHz, 'Hz', 2);
  line(out, 'RMS amplitude', r.rms, 'm/s²', 3);
  line(out, 'Band power fraction', r.bandPowerFraction !== null ? r.bandPowerFraction * 100 : null, '%', 1);
  line(out, 'Frequency mean', r.stability.frequencyHzMean, 'Hz', 2);
  line(out, 'Frequency SD', r.stability.frequencyHzSd, 'Hz', 2);
  line(out, 'Frequency CV', r.stability.frequencyCvPct, '%', 1);
  line(out, 'Windows within 1 Hz of peak', r.stability.windowsWithin1HzOfPeakPct, '%', 0);
  line(out, 'Duration', r.durationS, 's', 1);
  line(out, 'Sampling rate', r.fs, 'Hz', 1);
  return out.join('\n');
}
