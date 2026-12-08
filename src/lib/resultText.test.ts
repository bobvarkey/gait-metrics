import { describe, expect, it } from 'vitest';
import { parseGaitJson, parseTremorJson, parseMot } from './gaitData';
import { gaitText, motText, phoneTremorText, tremorRunText } from './resultText';
import { analyseTremorSignal, TremorRecordingResult } from './spectrum';

const noJunk = (t: string) => {
  expect(t).not.toMatch(/[*#`]|https?:|tok_|N\/A|Interpretation|\n\n|^\s|\s$/);
  for (const l of t.split('\n').slice(1)) expect(l).toMatch(/^[^:]+: \S/);
};

describe('gaitText', () => {
  const run = parseGaitJson({
    metrics: {
      gait_speed_m_s: 0.8539,
      cadence_steps_min: 84.62,
      step_length_cm_mean: null,
      speed_drop: { drop_m_s: -0.0997, drop_pct: -12.36 },
      symmetry: { step_time_s: { left: 0.7229, right: 0.6986, symmetry_index_pct: 3.42 } },
    },
    kinematics: { angles_3d_deg: { knee_flexion_L: { min: 2.26, max: 66.4, range: 64.1 } } },
  });
  const t = gaitText(run);

  it('writes the test name then "<Item>: <value>" lines with units', () => {
    const lines = t.split('\n');
    expect(lines[0]).toBe('Gait analysis');
    expect(lines).toContain('Gait speed: 0.85 m/s');
    expect(lines).toContain('Cadence: 85 steps/min');
    expect(lines).toContain('Speed drop: -0.10 m/s');
    expect(lines).toContain('Speed drop: -12.4 %');
    expect(lines).toContain('Step time left: 0.72 s');
    expect(lines).toContain('Step time symmetry index: 3.4 %');
    expect(lines).toContain('Knee flexion left range: 64.1 °');
    noJunk(t);
  });

  it('leaves out fields that are not in the file', () => {
    expect(t).not.toMatch(/Step length:|toe clearance|step width|foot progression/i);
  });
});

describe('tremorRunText', () => {
  it('labels hands and skips errors and null values', () => {
    const run = parseTremorJson({
      hands: {
        L: { unit: 'cm', dominant_frequency_hz: 5.0004, rms_displacement: 0.1988, band_power_fraction: 0.996, frequency_stability: { frequency_hz_sd: 0.0012 } },
        R: { error: 'only 3 frames' },
      },
      left_right: { frequency_difference_hz: null, rms_symmetry_index_pct: 57.5 },
    });
    const t = tremorRunText(run);
    expect(t.split('\n')).toEqual([
      'Tremor analysis',
      'Left Dominant frequency: 5.00 Hz',
      'Left RMS displacement: 0.199 cm',
      'Left Band power fraction: 99.6 %',
      'Left Frequency SD: 0.00 Hz',
      'RMS symmetry index: 57.5 %',
    ]);
    noJunk(t);
  });
});

describe('motText', () => {
  it('summarises angle columns', () => {
    const t = motText(parseMot('endheader\ntime knee_angle_r\n0 10\n1 30\n'));
    expect(t.split('\n')).toEqual(['Joint angles', 'Knee angle right min: 10.0 °', 'Knee angle right max: 30.0 °', 'Knee angle right range: 20.0 °']);
  });
});

describe('phoneTremorText', () => {
  const fs = 60;
  const x = Array.from({ length: 1800 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 6 * i) / fs));
  const base = analyseTremorSignal([x, x.map(() => 0), x.map(() => 0)], fs);
  if ('error' in base) throw new Error(base.error);
  const res: TremorRecordingResult = { ...base, jitterPct: 1, trace: { t: [], x: [], y: [], z: [] } };

  it('has numbers only: no tremor type, confidence or interpretation', () => {
    const t = phoneTremorText(res);
    const lines = t.split('\n');
    expect(lines[0]).toBe('Tremor assessment');
    expect(lines.some((l) => /^Dominant frequency: 6\.\d\d Hz$/.test(l))).toBe(true);
    expect(lines.some((l) => /^RMS amplitude: 0\.14\d m\/s²$/.test(l))).toBe(true);
    expect(lines).toContain('Duration: 30.0 s');
    expect(lines).toContain('Sampling rate: 60.0 Hz');
    expect(t).not.toMatch(/parkinson|essential|orthostatic|physiological|confidence|detected|type/i);
    noJunk(t);
  });

  it('omits the frequency when there is no in-band peak', () => {
    const t = phoneTremorText({ ...res, dominantFrequencyHz: null });
    expect(t).not.toMatch(/Dominant frequency/);
  });
});
