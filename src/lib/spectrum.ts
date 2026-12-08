// Spectral tremor analysis for uniformly sampled signals.
// Mirrors the definitions of the pose-gait tremor command (pose-gait/src/gait_pose/tremor.py,
// filters.py): linear detrend, Hann-windowed Welch PSD (50 % overlap, density scaling),
// dominant frequency = true local maximum inside the band refined by parabolic interpolation
// on log power, RMS = sqrt of the in-band power, band power fraction, and windowed stability.

export const DEFAULT_BAND: [number, number] = [2, 15];
export const DEFAULT_WINDOW_S = 4;

export function detrendLinear(x: ArrayLike<number>): number[] {
  const n = x.length;
  const out = new Array<number>(n);
  if (n === 0) return out;
  if (n < 2) {
    out[0] = 0;
    return out;
  }
  let st = 0, sx = 0, stt = 0, stx = 0;
  for (let i = 0; i < n; i++) {
    st += i;
    sx += x[i];
    stt += i * i;
    stx += i * x[i];
  }
  const den = n * stt - st * st;
  const slope = den !== 0 ? (n * stx - st * sx) / den : 0;
  const icpt = (sx - slope * st) / n;
  for (let i = 0; i < n; i++) out[i] = x[i] - (slope * i + icpt);
  return out;
}

export function hann(n: number): number[] {
  // periodic Hann (as scipy's default 'hann' with sym=False)
  const w = new Array<number>(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** In-place iterative radix-2 FFT. Length must be a power of two. */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n & (n - 1)) throw new Error('FFT length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** |DFT|^2 at the n/2+1 frequencies k*fs/n for any length n (no zero-padding of the data):
 *  a radix-2 FFT when n is a power of two, otherwise an exact Bluestein transform. */
function powerSpectrum(seg: number[]): Float64Array {
  const n = seg.length;
  const nb = Math.floor(n / 2) + 1;
  const out = new Float64Array(nb);
  if ((n & (n - 1)) === 0) {
    const re = Float64Array.from(seg);
    const im = new Float64Array(n);
    fftInPlace(re, im);
    for (let k = 0; k < nb; k++) out[k] = re[k] * re[k] + im[k] * im[k];
    return out;
  }
  // Bluestein: exact DFT of arbitrary length with power-of-two FFTs
  const m = nextPow2(2 * n - 1);
  const wr = new Float64Array(n), wi = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const ang = (Math.PI * ((k * k) % (2 * n))) / n;
    wr[k] = Math.cos(ang);
    wi[k] = -Math.sin(ang);
  }
  const ar = new Float64Array(m), ai = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    ar[k] = seg[k] * wr[k];
    ai[k] = seg[k] * wi[k];
  }
  const br = new Float64Array(m), bi = new Float64Array(m);
  br[0] = wr[0];
  bi[0] = -wi[0];
  for (let k = 1; k < n; k++) {
    br[k] = br[m - k] = wr[k];
    bi[k] = bi[m - k] = -wi[k];
  }
  fftInPlace(ar, ai);
  fftInPlace(br, bi);
  const cr = new Float64Array(m), ci = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    // product, conjugated so that a forward FFT performs the inverse transform
    cr[k] = ar[k] * br[k] - ai[k] * bi[k];
    ci[k] = -(ar[k] * bi[k] + ai[k] * br[k]);
  }
  fftInPlace(cr, ci);
  for (let k = 0; k < nb; k++) {
    const yr = cr[k] / m;
    const yi = -ci[k] / m;
    const xr = yr * wr[k] - yi * wi[k];
    const xi = yr * wi[k] + yi * wr[k];
    out[k] = xr * xr + xi * xi;
  }
  return out;
}

export function rfftFreqs(n: number, fs: number): number[] {
  const nb = Math.floor(n / 2) + 1;
  return Array.from({ length: nb }, (_, k) => (k * fs) / n);
}

/** One-sided Welch PSD (Hann, per-segment mean removal, density scaling, 50 % overlap by default).
 *  The integral of the PSD over frequency equals the signal variance. */
export function welch(x: ArrayLike<number>, fs: number, nperseg: number, overlap = 0.5): { freqs: number[]; psd: number[] } {
  const n = x.length;
  const nseg = Math.min(Math.floor(nperseg), n);
  if (nseg < 4) throw new Error('signal too short for a spectrum');
  const step = Math.max(1, Math.round(nseg * (1 - overlap)));
  const win = hann(nseg);
  let wss = 0;
  for (const w of win) wss += w * w;
  const scale = 1 / (fs * wss);
  const nb = Math.floor(nseg / 2) + 1;
  const acc = new Float64Array(nb);
  let count = 0;
  for (let s = 0; s + nseg <= n; s += step) {
    let mean = 0;
    for (let i = 0; i < nseg; i++) mean += x[s + i];
    mean /= nseg;
    const seg = new Array<number>(nseg);
    for (let i = 0; i < nseg; i++) seg[i] = (x[s + i] - mean) * win[i];
    const p = powerSpectrum(seg);
    for (let k = 0; k < nb; k++) {
      let v = p[k] * scale;
      if (nseg % 2 === 0 ? k > 0 && k < nb - 1 : k > 0) v *= 2;
      acc[k] += v;
    }
    count++;
  }
  return { freqs: rfftFreqs(nseg, fs), psd: Array.from(acc, (v) => v / count) };
}

export function bandPower(freqs: number[], psd: number[], lo: number, hi: number): number {
  let s = 0, c = 0;
  for (let k = 0; k < freqs.length; k++) {
    if (freqs[k] >= lo && freqs[k] <= hi) {
      s += psd[k];
      c++;
    }
  }
  if (c < 1) return 0;
  const df = freqs.length > 1 ? freqs[1] - freqs[0] : 1;
  return s * df;
}

/** Frequency of the PSD maximum inside [lo, hi]. With localMax only true local maxima count
 *  (higher than both neighbouring bins). Refined by parabolic interpolation on log power. */
export function peakFrequency(freqs: number[], psd: number[], lo: number, hi: number, localMax = true): number | null {
  let best = -1;
  let anyPositive = false;
  for (let k = 0; k < freqs.length; k++) {
    if (freqs[k] < lo || freqs[k] > hi || !Number.isFinite(psd[k])) continue;
    if (psd[k] > 0) anyPositive = true;
    if (localMax && !(k > 0 && k < freqs.length - 1 && psd[k] > psd[k - 1] && psd[k] > psd[k + 1])) continue;
    if (best < 0 || psd[k] > psd[best]) best = k;
  }
  if (best < 0 || !anyPositive || psd[best] <= 0) return null;
  const k = best;
  if (k > 0 && k < freqs.length - 1) {
    const a = Math.log(psd[k - 1] + 1e-300);
    const b = Math.log(psd[k] + 1e-300);
    const c = Math.log(psd[k + 1] + 1e-300);
    const den = a - 2 * b + c;
    let off = den !== 0 ? (0.5 * (a - c)) / den : 0;
    off = Math.max(-0.5, Math.min(0.5, off));
    return freqs[k] + off * (freqs[1] - freqs[0]);
  }
  return freqs[k];
}

export interface SampleRateInfo {
  fs: number | null;
  medianDt: number | null;
  jitterPct: number | null;
  maxGapS: number | null;
  duration: number;
  error?: string;
}

/** Sample rate from timestamps (seconds): median interval, interval jitter (robust SD / median) and longest gap. */
export function checkSampleRate(t: ArrayLike<number>, minFs = 31): SampleRateInfo {
  const n = t.length;
  if (n < 3) return { fs: null, medianDt: null, jitterPct: null, maxGapS: null, duration: 0, error: 'too few samples' };
  const dts: number[] = [];
  for (let i = 1; i < n; i++) {
    const d = t[i] - t[i - 1];
    if (d > 0) dts.push(d);
  }
  if (dts.length < 2) return { fs: null, medianDt: null, jitterPct: null, maxGapS: null, duration: 0, error: 'timestamps do not advance' };
  const sorted = [...dts].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const dev = sorted.map((d) => Math.abs(d - med)).sort((a, b) => a - b);
  const mad = dev[Math.floor(dev.length / 2)];
  const fs = 1 / med;
  const info: SampleRateInfo = {
    fs,
    medianDt: med,
    jitterPct: ((1.4826 * mad) / med) * 100,
    maxGapS: sorted[sorted.length - 1],
    duration: t[n - 1] - t[0],
  };
  if (fs < minFs) {
    info.error = `sampling rate ${fs.toFixed(1)} Hz is below ${minFs} Hz, so the 15 Hz upper band edge cannot be measured`;
  }
  return info;
}

/** Linear-interpolate irregular samples (t seconds, v) on a uniform grid at fs. */
export function resampleUniform(t: ArrayLike<number>, v: ArrayLike<number>, fs: number): { t: number[]; v: number[] } {
  const n = t.length;
  const t0 = t[0];
  const count = Math.floor((t[n - 1] - t0) * fs) + 1;
  const outT = new Array<number>(count);
  const outV = new Array<number>(count);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const ti = t0 + i / fs;
    while (j < n - 2 && t[j + 1] < ti) j++;
    const dt = t[j + 1] - t[j];
    const f = dt > 0 ? Math.min(1, Math.max(0, (ti - t[j]) / dt)) : 0;
    outT[i] = i / fs;
    outV[i] = v[j] + f * (v[j + 1] - v[j]);
  }
  return { t: outT, v: outV };
}

export interface TremorStability {
  windows: number;
  windowS: number;
  frequencyHzMean: number | null;
  frequencyHzSd: number | null;
  frequencyCvPct: number | null;
  windowsWithin1HzOfPeakPct: number | null;
}

export interface TremorSpectrumResult {
  bandHz: [number, number];
  fs: number;
  durationS: number;
  frequencyResolutionHz: number;
  dominantFrequencyHz: number | null;
  rms: number;
  bandPowerFraction: number | null;
  stability: TremorStability;
  freqs: number[];
  psd: number[];
  warnings: string[];
}

export interface TremorSpectrumError {
  error: string;
  warnings: string[];
}

/** Per-window dominant in-band frequency (Hann periodogram of each 50 %-overlap window). */
export function windowPeaks(axes: number[][], fs: number, nwin: number, lo: number, hi: number): (number | null)[] {
  const n = axes[0].length;
  const step = Math.max(1, Math.floor(nwin / 2));
  const win = hann(nwin);
  let wss = 0;
  for (const w of win) wss += w * w;
  const freqs = rfftFreqs(nwin, fs);
  const out: (number | null)[] = [];
  for (let s = 0; s + nwin <= n; s += step) {
    const p = new Array<number>(freqs.length).fill(0);
    for (const ax of axes) {
      let mean = 0;
      for (let i = 0; i < nwin; i++) mean += ax[s + i];
      mean /= nwin;
      const seg = new Array<number>(nwin);
      for (let i = 0; i < nwin; i++) seg[i] = (ax[s + i] - mean) * win[i];
      const ps = powerSpectrum(seg);
      for (let k = 0; k < p.length; k++) p[k] += ps[k];
    }
    out.push(peakFrequency(freqs, p, lo, hi, true));
  }
  return out;
}

/** Tremor spectrum of a uniformly sampled multi-axis signal (all axes the same length, same units).
 *  Each axis is linearly detrended; the PSD is the sum of the axes' Welch PSDs. */
export function analyseTremorSignal(
  axes: number[][],
  fs: number,
  opts: { band?: [number, number]; windowS?: number } = {},
): TremorSpectrumResult | TremorSpectrumError {
  const warnings: string[] = [];
  const [lo, hiRequested] = opts.band ?? DEFAULT_BAND;
  let hi = hiRequested;
  const windowS = opts.windowS ?? DEFAULT_WINDOW_S;
  const nyq = fs / 2;
  if (hi >= 0.9 * nyq) {
    const newHi = 0.9 * nyq;
    warnings.push(
      `Upper band edge ${hi} Hz is at or above 90 % of the Nyquist frequency (${nyq.toFixed(2)} Hz at ${fs.toFixed(2)} Hz); analysis band limited to ${newHi.toFixed(2)} Hz.`,
    );
    hi = newHi;
  }
  if (lo >= hi) return { error: `analysis band ${lo}-${hi.toFixed(2)} Hz is empty at ${fs.toFixed(2)} Hz`, warnings };
  const n = axes[0]?.length ?? 0;
  const nwin = Math.round(windowS * fs);
  if (n < Math.max(16, nwin)) {
    return { error: `only ${n} samples (${(n / fs).toFixed(1)} s); need at least ${windowS} s`, warnings };
  }
  const d = axes.map((a) => detrendLinear(a));
  let freqs: number[] = [];
  let psd: number[] = [];
  for (const ax of d) {
    const w = welch(ax, fs, nwin);
    freqs = w.freqs;
    psd = psd.length ? psd.map((v, k) => v + w.psd[k]) : w.psd;
  }
  const peak = peakFrequency(freqs, psd, lo, hi, true);
  const total = bandPower(freqs, psd, freqs.length > 1 ? freqs[1] : 0, freqs[freqs.length - 1]);
  const bandP = bandPower(freqs, psd, lo, hi);
  const wf = windowPeaks(d, fs, nwin, lo, hi);
  const wv = wf.filter((f): f is number => f !== null);
  const mean = wv.length ? wv.reduce((a, b) => a + b, 0) / wv.length : null;
  const sd =
    wv.length > 1 && mean !== null ? Math.sqrt(wv.reduce((a, b) => a + (b - mean) ** 2, 0) / (wv.length - 1)) : null;
  const stability: TremorStability = {
    windows: wf.length,
    windowS,
    frequencyHzMean: mean,
    frequencyHzSd: sd,
    frequencyCvPct: sd !== null && mean ? (sd / mean) * 100 : null,
    windowsWithin1HzOfPeakPct:
      wv.length && peak !== null ? (wv.filter((f) => Math.abs(f - peak) <= 1).length / wv.length) * 100 : null,
  };
  if (wf.length < 2) warnings.push(`Fewer than two analysis windows: frequency stability needs at least ${1.5 * windowS} s.`);
  if (peak !== null && peak > 0.8 * nyq) {
    warnings.push(`Dominant frequency ${peak.toFixed(2)} Hz is close to the Nyquist frequency (${nyq.toFixed(2)} Hz).`);
  }
  return {
    bandHz: [lo, hi],
    fs,
    durationS: n / fs,
    frequencyResolutionHz: freqs.length > 1 ? freqs[1] - freqs[0] : 0,
    dominantFrequencyHz: peak,
    rms: Math.sqrt(bandP),
    bandPowerFraction: total > 0 ? bandP / total : null,
    stability,
    freqs,
    psd,
    warnings,
  };
}

export interface MotionSample {
  /** seconds */
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface TremorRecordingResult extends TremorSpectrumResult {
  jitterPct: number | null;
  /** detrended, uniformly resampled axes (x, y, z) */
  trace: { t: number[]; x: number[]; y: number[]; z: number[] };
}

/** Sample-rate check, uniform resampling and spectrum for raw accelerometer samples. */
export function analyseMotionSamples(
  samples: MotionSample[],
  opts: { band?: [number, number]; windowS?: number } = {},
): TremorRecordingResult | TremorSpectrumError {
  const t = samples.map((s) => s.t);
  const sr = checkSampleRate(t);
  if (sr.error || sr.fs === null) return { error: sr.error ?? 'sample rate unavailable', warnings: [] };
  const rx = resampleUniform(t, samples.map((s) => s.x), sr.fs);
  const ry = resampleUniform(t, samples.map((s) => s.y), sr.fs);
  const rz = resampleUniform(t, samples.map((s) => s.z), sr.fs);
  const res = analyseTremorSignal([rx.v, ry.v, rz.v], sr.fs, opts);
  if ('error' in res) return res;
  if (sr.maxGapS !== null && sr.maxGapS > 0.25) {
    res.warnings.push(`Longest gap between samples ${sr.maxGapS.toFixed(2)} s; gaps were linearly interpolated.`);
  }
  return {
    ...res,
    jitterPct: sr.jitterPct,
    trace: { t: rx.t, x: detrendLinear(rx.v), y: detrendLinear(ry.v), z: detrendLinear(rz.v) },
  };
}
