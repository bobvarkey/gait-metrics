import { describe, expect, it } from 'vitest';
import { ParseError, minMaxRange, parseFile, parseGaitJson, parseMot, parseTremorJson } from './gaitData';

const pct = Array.from({ length: 5 }, (_, i) => i * 25);
const gaitJson = {
  tool: 'gait-pose 0.2.0',
  input: { fps: 24, clip_start_s: 0, clip_end_s: 8.8 },
  calibration: { method: 'subject_height' },
  metrics: {
    gait_speed_m_s: 0.85,
    cadence_steps_min: 84.6,
    speed_drop: { drop_m_s: -0.1, drop_pct: -12.4 },
    symmetry: { step_length_cm: { left: 57, right: 64, symmetry_index_pct: 11.7 } },
    joint_angles: { knee_flexion_L_deg: { min: 0, max: 63, range: 63 } },
  },
  quality: { pose_detected_fraction: 0.8 },
  definitions: { gait_speed_m_s: 'Forward hip-centre displacement ...', bad: 3 },
  kinematics: {
    angles_3d_deg: { knee_flexion_L: { min: 2, max: 66, range: 64, mean: 27, sd: 19, frames: 154 } },
    angles_2d_deg: { knee_flexion_L: { min: -4, max: 65, range: 69.6 } },
    curves: {
      '3D world': {
        percent: pct,
        L: { mean: { knee_flexion: [1, 2, 3, 4, 5] }, sd: { knee_flexion: [0.1, 0.1, 0.1, 0.1, 0.1] } },
        R: { mean: { knee_flexion: [2, 3, 4, 5, 6] } },
      },
      '2D image plane': { percent: pct, L: { mean: { knee_flexion: [1, 2] } }, R: { mean: {} } },
    },
    definitions: { knee_flexion: 'Knee angle ...' },
    gait_cycles: { '3D world': { L: { n_cycles: 3 } } },
  },
};

describe('parseGaitJson', () => {
  const run = parseGaitJson(gaitJson, 'a.json');

  it('keeps metrics and run info', () => {
    expect(run.kind).toBe('gait');
    expect(run.metrics.gait_speed_m_s).toBe(0.85);
    expect(run.input?.fps).toBe(24);
    expect(run.calibrationMethod).toBe('subject_height');
  });

  it('reads 3D and 2D angle statistics in that order', () => {
    expect(run.angleSets.map((s) => s.label)).toEqual(['3D', '2D']);
    expect(run.angleSets[0].angles.knee_flexion_L.range).toBe(64);
    expect(run.angleSets[1].angles.knee_flexion_L.mean).toBeNull();
  });

  it('keeps well-formed gait-cycle curves only', () => {
    expect(run.curveSets.map((c) => c.label)).toEqual(['3D']);
    expect(run.curveSets[0].curves.L.sd?.knee_flexion).toHaveLength(5);
    expect(run.curveSets[0].curves.R.sd).toBeUndefined();
  });

  it('keeps string definitions only, from both blocks', () => {
    expect(Object.keys(run.definitions).sort()).toEqual(['gait_speed_m_s', 'knee_flexion']);
  });

  it('falls back to metrics.joint_angles for older (v0.1) files', () => {
    const old = parseGaitJson({ metrics: gaitJson.metrics, kinematics: null });
    expect(old.angleSets).toHaveLength(1);
    expect(old.angleSets[0].angles.knee_flexion_L_deg.max).toBe(63);
    expect(old.curveSets).toEqual([]);
  });

  it('does not invent fields that are missing', () => {
    const r = parseGaitJson({ metrics: { gait_speed_m_s: 1 } });
    expect(r.metrics.step_width_cm).toBeUndefined();
    expect(r.angleSets).toEqual([]);
  });

  it('rejects files that are not gait-pose output', () => {
    expect(() => parseGaitJson({ foo: 1 })).toThrow(ParseError);
    expect(() => parseGaitJson([1, 2])).toThrow(ParseError);
    expect(() => parseGaitJson(null)).toThrow(ParseError);
  });
});

const tremorJson = {
  tool: 'gait-pose 0.2.0 tremor',
  task: 'postural',
  hands: {
    L: {
      unit: 'cm',
      dominant_frequency_hz: 5,
      rms_displacement: 0.2,
      amplitude_peak_to_peak: 0.56,
      band_power_fraction: 0.99,
      frequency_stability: { windows: 5, frequency_hz_sd: 0.001, windows_within_1hz_of_peak_pct: 100 },
      window_frequencies: [{ t_s: 2, hz: 5.0 }, { t_s: 4, hz: null }],
    },
    R: { error: 'only 10 usable frames' },
  },
  left_right: { frequency_difference_hz: -3, rms_ratio_left_right: 1.8, rms_symmetry_index_pct: 57 },
  definitions: { dominant_frequency_hz: 'Frequency of the maximum ...' },
};

describe('parseTremorJson', () => {
  it('parses hands, errors and left/right', () => {
    const r = parseTremorJson(tremorJson);
    expect(r.hands.map((h) => h.side)).toEqual(['L', 'R']);
    expect(r.hands[0].dominant_frequency_hz).toBe(5);
    expect(r.hands[0].window_frequencies?.[1].hz).toBeNull();
    expect(r.hands[1].error).toMatch(/usable frames/);
    expect(r.leftRight?.rms_ratio_left_right).toBe(1.8);
    expect(r.task).toBe('postural');
  });

  it('rejects non-tremor files', () => {
    expect(() => parseTremorJson({ metrics: {} })).toThrow(ParseError);
    expect(() => parseTremorJson({ hands: {} })).toThrow(ParseError);
  });
});

const mot = (deg = 'yes') =>
  [
    'walk',
    'version=1',
    'nRows=3',
    'nColumns=4',
    `inDegrees=${deg}`,
    'endheader',
    'time\thip_flexion_r\tknee_angle_r\tpelvis_tx',
    '0.0\tnan\t1.0\t5',
    '0.1\t10.0\t20.0\t6',
    '0.2\t-5.0\t30.0\t7',
    '',
  ].join('\n');

describe('parseMot', () => {
  it('parses columns, keeps NaN and drops translations', () => {
    const r = parseMot(mot());
    expect(r.time).toEqual([0, 0.1, 0.2]);
    expect(Object.keys(r.columns)).toEqual(['hip_flexion_r', 'knee_angle_r']);
    expect(Number.isNaN(r.columns.hip_flexion_r[0])).toBe(true);
    expect(r.columns.knee_angle_r).toEqual([1, 20, 30]);
  });

  it('converts radians to degrees when inDegrees=no', () => {
    const r = parseMot(mot('no'));
    expect(r.columns.knee_angle_r[0]).toBeCloseTo(57.2958, 3);
  });

  it('rejects files without a header or time column', () => {
    expect(() => parseMot('a b c')).toThrow(ParseError);
    expect(() => parseMot('endheader\nx y\n1 2\n')).toThrow(ParseError);
    expect(() => parseMot('endheader\ntime a\n')).toThrow(ParseError);
  });
});

describe('minMaxRange', () => {
  it('ignores NaN', () => {
    expect(minMaxRange([NaN, 1, 5, -2])).toEqual({ min: -2, max: 5, range: 7 });
    expect(minMaxRange([NaN, NaN])).toBeNull();
  });
});

describe('parseFile', () => {
  it('routes by extension and content', async () => {
    expect((await parseFile(new File([JSON.stringify(gaitJson)], 'g.json'))).kind).toBe('gait');
    expect((await parseFile(new File([JSON.stringify(tremorJson)], 't.json'))).kind).toBe('tremor');
    expect((await parseFile(new File([mot()], 'm.mot'))).kind).toBe('mot');
  });

  it('reports unreadable files', async () => {
    await expect(parseFile(new File(['{'], 'x.json'))).rejects.toThrow(/valid JSON/);
    await expect(parseFile(new File(['x'], 'x.trc'))).rejects.toThrow(ParseError);
  });
});
