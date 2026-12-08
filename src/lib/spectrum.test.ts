import { describe, expect, it } from 'vitest';
import {
  analyseMotionSamples,
  analyseTremorSignal,
  bandPower,
  checkSampleRate,
  detrendLinear,
  peakFrequency,
  resampleUniform,
  welch,
} from './spectrum';

const sine = (n: number, fs: number, f: number, a = 1, ph = 0) =>
  Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * f * (i / fs) + ph));

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// reference Welch PSD using a direct O(n^2) DFT
function naiveWelch(x: number[], fs: number, nseg: number) {
  const step = Math.round(nseg * 0.5);
  const win = Array.from({ length: nseg }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nseg));
  const wss = win.reduce((a, w) => a + w * w, 0);
  const nb = Math.floor(nseg / 2) + 1;
  const acc = new Array(nb).fill(0);
  let cnt = 0;
  for (let s = 0; s + nseg <= x.length; s += step) {
    const seg = x.slice(s, s + nseg);
    const mean = seg.reduce((a, b) => a + b, 0) / nseg;
    for (let k = 0; k < nb; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < nseg; i++) {
        const v = (seg[i] - mean) * win[i];
        re += v * Math.cos((2 * Math.PI * k * i) / nseg);
        im -= v * Math.sin((2 * Math.PI * k * i) / nseg);
      }
      let p = (re * re + im * im) / (fs * wss);
      if (nseg % 2 === 0 ? k > 0 && k < nb - 1 : k > 0) p *= 2;
      acc[k] += p;
    }
    cnt++;
  }
  return acc.map((v) => v / cnt);
}

describe('detrendLinear', () => {
  it('removes a ramp and offset', () => {
    const x = Array.from({ length: 50 }, (_, i) => 3 + 0.5 * i);
    detrendLinear(x).forEach((v) => expect(Math.abs(v)).toBeLessThan(1e-9));
  });
});

describe('welch', () => {
  it.each([64, 240, 100])('matches a direct DFT for segment length %i', (nseg) => {
    const rnd = lcg(7);
    const x = Array.from({ length: 600 }, (_, i) => Math.sin(i * 0.37) + rnd() - 0.5);
    const { psd } = welch(x, 60, nseg);
    const ref = naiveWelch(x, 60, nseg);
    expect(psd.length).toBe(ref.length);
    psd.forEach((v, k) => expect(v).toBeCloseTo(ref[k], 8));
  });

  it('integrates to the signal variance', () => {
    const x = sine(1800, 60, 6, 2);
    const { freqs, psd } = welch(x, 60, 240);
    const total = bandPower(freqs, psd, 0, 30);
    expect(total).toBeCloseTo(2, 1); // variance of A sin = A^2 / 2
  });

  it('rejects signals that are too short', () => {
    expect(() => welch([1, 2, 3], 60, 240)).toThrow();
  });
});

describe('peakFrequency', () => {
  it('refines between bins', () => {
    const fs = 60;
    const { freqs, psd } = welch(sine(1800, fs, 6.1), fs, 240);
    const f = peakFrequency(freqs, psd, 2, 15)!;
    expect(Math.abs(f - 6.1)).toBeLessThan(0.03);
  });

  it('ignores a spectrum that only falls off from below the band', () => {
    const freqs = [0, 1, 2, 3, 4, 5];
    const psd = [10, 8, 6, 4, 2, 1];
    expect(peakFrequency(freqs, psd, 2, 5, true)).toBeNull();
    expect(peakFrequency(freqs, psd, 2, 5, false)).not.toBeNull();
  });
});

describe('analyseTremorSignal', () => {
  const fs = 60;

  it('finds frequency, RMS and band power of a sine', () => {
    const r = analyseTremorSignal([sine(1800, fs, 6, 1), new Array(1800).fill(0), new Array(1800).fill(0)], fs);
    if ('error' in r) throw new Error(r.error);
    expect(Math.abs(r.dominantFrequencyHz! - 6)).toBeLessThan(0.02);
    expect(r.rms).toBeGreaterThan(0.68);
    expect(r.rms).toBeLessThan(0.73); // 1/sqrt(2)
    expect(r.bandPowerFraction!).toBeGreaterThan(0.99);
    expect(r.stability.frequencyHzSd!).toBeLessThan(0.05);
    expect(r.stability.windowsWithin1HzOfPeakPct).toBe(100);
    expect(r.stability.windows).toBe(14); // (1800 - 240) / 120 + 1
    expect(r.frequencyResolutionHz).toBeCloseTo(0.25, 6);
    expect(r.bandHz).toEqual([2, 15]);
    expect(r.warnings).toEqual([]);
  });

  it('sums the axes: RMS grows with a second axis', () => {
    const one = analyseTremorSignal([sine(1800, fs, 6, 1), new Array(1800).fill(0)], fs);
    const two = analyseTremorSignal([sine(1800, fs, 6, 1), sine(1800, fs, 6, 1)], fs);
    if ('error' in one || 'error' in two) throw new Error('unexpected');
    expect(two.rms / one.rms).toBeCloseTo(Math.SQRT2, 2);
  });

  it('is not fooled by a constant offset, a drift or slow movement', () => {
    const n = 1800;
    const x = sine(n, fs, 5, 0.3).map((v, i) => v + 9.8 + 0.002 * i + 2 * Math.sin((2 * Math.PI * 0.4 * i) / fs));
    const r = analyseTremorSignal([x], fs);
    if ('error' in r) throw new Error(r.error);
    expect(Math.abs(r.dominantFrequencyHz! - 5)).toBeLessThan(0.05);
    expect(r.bandPowerFraction!).toBeLessThan(0.5); // the slow movement carries most of the total power
  });

  it('picks the stronger of two tones', () => {
    const x = sine(1800, fs, 5, 1).map((v, i) => v + 0.5 * Math.sin((2 * Math.PI * 9 * i) / fs));
    const r = analyseTremorSignal([x], fs);
    if ('error' in r) throw new Error(r.error);
    expect(Math.abs(r.dominantFrequencyHz! - 5)).toBeLessThan(0.05);
  });

  it('reports less stable frequency for a drifting tremor', () => {
    const n = 1800;
    let ph = 0;
    const x = Array.from({ length: n }, (_, i) => {
      ph += (2 * Math.PI * (4 + (6 * i) / n)) / fs; // 4 -> 10 Hz
      return Math.sin(ph);
    });
    const r = analyseTremorSignal([x], fs);
    if ('error' in r) throw new Error(r.error);
    expect(r.stability.frequencyHzSd!).toBeGreaterThan(1);
    expect(r.stability.windowsWithin1HzOfPeakPct!).toBeLessThan(60);
  });

  it('limits the band at 90 % of Nyquist with a warning', () => {
    const r = analyseTremorSignal([sine(900, 32, 6)], 32);
    if ('error' in r) throw new Error(r.error);
    expect(r.bandHz[1]).toBeCloseTo(14.4, 6);
    expect(r.warnings.join(' ')).toMatch(/Nyquist/);
  });

  it('errors when the band is empty or the recording too short', () => {
    expect('error' in analyseTremorSignal([sine(900, 3, 1)], 3)).toBe(true);
    const short = analyseTremorSignal([sine(100, fs, 6)], fs);
    expect('error' in short && short.error).toMatch(/need at least 4 s/);
  });

  it('returns no dominant frequency for a flat signal', () => {
    const r = analyseTremorSignal([new Array(1800).fill(1)], fs);
    if ('error' in r) throw new Error(r.error);
    expect(r.dominantFrequencyHz).toBeNull();
    expect(r.rms).toBe(0);
  });
});

describe('checkSampleRate', () => {
  it('reads the median rate and ignores a late sample', () => {
    const t = Array.from({ length: 100 }, (_, i) => i / 60);
    t[50] += 0.004;
    const r = checkSampleRate(t);
    expect(r.fs!).toBeCloseTo(60, 0);
    expect(r.error).toBeUndefined();
    expect(r.duration).toBeCloseTo(99 / 60, 6);
  });

  it('rejects rates below 31 Hz', () => {
    const t = Array.from({ length: 100 }, (_, i) => i / 25);
    expect(checkSampleRate(t).error).toMatch(/below 31 Hz/);
  });

  it('rejects timestamps that do not advance', () => {
    expect(checkSampleRate([1, 1, 1, 1]).error).toBeDefined();
    expect(checkSampleRate([1, 2]).error).toBeDefined();
  });
});

describe('resampleUniform', () => {
  it('interpolates linearly', () => {
    const r = resampleUniform([0, 1, 2], [0, 10, 0], 2);
    expect(r.t).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(r.v).toEqual([0, 5, 10, 5, 0]);
  });
});

describe('analyseMotionSamples', () => {
  it('recovers a 6 Hz tremor from jittery timestamps', () => {
    const rnd = lcg(3);
    const samples = Array.from({ length: 1800 }, (_, i) => {
      const t = i / 60 + (rnd() - 0.5) * 0.006;
      return { t, x: 9.81 + 0.2 * Math.sin(2 * Math.PI * 6 * t), y: 0.1, z: 0.05 * Math.sin(2 * Math.PI * 6 * t) };
    });
    const r = analyseMotionSamples(samples);
    if ('error' in r) throw new Error(r.error);
    expect(Math.abs(r.dominantFrequencyHz! - 6)).toBeLessThan(0.05);
    expect(r.rms).toBeGreaterThan(0.13);
    expect(r.rms).toBeLessThan(0.16); // sqrt(0.2^2 + 0.05^2) / sqrt(2) = 0.146
    expect(r.fs).toBeCloseTo(60, 0);
    expect(r.trace.t.length).toBeGreaterThan(1700);
  });

  it('rejects a slow sensor', () => {
    const samples = Array.from({ length: 750 }, (_, i) => ({ t: i / 25, x: Math.sin(i), y: 0, z: 0 }));
    const r = analyseMotionSamples(samples);
    expect('error' in r && r.error).toMatch(/below 31 Hz/);
  });

  it('warns about a long gap', () => {
    const samples: { t: number; x: number; y: number; z: number }[] = [];
    for (let i = 0; i < 1800; i++) {
      if (i >= 600 && i < 630) continue; // 0.5 s dropout
      samples.push({ t: i / 60, x: Math.sin((2 * Math.PI * 6 * i) / 60), y: 0, z: 0 });
    }
    const r = analyseMotionSamples(samples);
    if ('error' in r) throw new Error(r.error);
    expect(r.warnings.join(' ')).toMatch(/gap/);
  });
});

describe('agreement with the pose-gait tremor definitions', () => {
  it('reproduces the Python analyse_hand numbers for the same two-axis signal', () => {
    // Reference values computed with pose-gait/src/gait_pose (filters.welch, peak_frequency, band_power, _window_peaks)
    // for these signals at 60 Hz, 30 s, band 2-15 Hz, 4 s windows.
    const fs = 60, n = 1800;
    const x = Array.from({ length: n }, (_, i) => {
      const t = i / fs;
      return 0.8 * Math.sin(2 * Math.PI * 5.3 * t + 0.4) + 0.3 * Math.sin(2 * Math.PI * 9.1 * t) + 0.5 * Math.sin(2 * Math.PI * 0.7 * t) + 0.002 * i;
    });
    const y = Array.from({ length: n }, (_, i) => {
      const t = i / fs;
      return 0.4 * Math.sin(2 * Math.PI * 5.3 * t + 1.0) + 0.2 * Math.cos(2 * Math.PI * 3.1 * t);
    });
    const r = analyseTremorSignal([x, y], fs);
    if ('error' in r) throw new Error(r.error);
    expect(r.dominantFrequencyHz!).toBeCloseTo(5.30346827861941, 6);
    expect(r.rms).toBeCloseTo(0.6819091733577521, 6);
    expect(r.bandPowerFraction!).toBeCloseTo(0.7882394126429917, 6);
    expect(r.stability.frequencyHzMean!).toBeCloseTo(5.303468279330252, 6);
    expect(r.stability.frequencyHzSd!).toBeLessThan(1e-4);
    expect(r.stability.windowsWithin1HzOfPeakPct).toBe(100);
    expect(r.stability.windows).toBe(14);
  });
});
