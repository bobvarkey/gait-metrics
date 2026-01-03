// Signal Processing Utilities for Gait Analysis
// Includes gravity correction, filtering, and orientation-invariant metrics

export interface AccelerometerReading {
  x: number;
  y: number;
  z: number;
  timestamp: number;
}

export interface GravityCorrectedReading {
  x: number;
  y: number;
  z: number;
  magnitude: number;
  timestamp: number;
}

export interface GravityEstimate {
  x: number;
  y: number;
  z: number;
}

/**
 * Complementary Filter for Gravity Estimation
 * Combines low-pass filtered accelerometer data to estimate gravity vector
 * Alpha controls the filter responsiveness (0.8-0.98 typical)
 */
export class GravityFilter {
  private gravity: GravityEstimate = { x: 0, y: 0, z: -9.81 };
  private alpha: number;
  private initialized: boolean = false;

  constructor(alpha: number = 0.95) {
    this.alpha = alpha;
  }

  /**
   * Update gravity estimate with new accelerometer reading
   * Uses exponential moving average (low-pass filter)
   */
  update(reading: AccelerometerReading): GravityEstimate {
    if (!this.initialized) {
      // Initialize with first reading (assuming device is relatively still)
      this.gravity = { x: reading.x, y: reading.y, z: reading.z };
      this.initialized = true;
    } else {
      // Low-pass filter: gravity changes slowly
      this.gravity.x = this.alpha * this.gravity.x + (1 - this.alpha) * reading.x;
      this.gravity.y = this.alpha * this.gravity.y + (1 - this.alpha) * reading.y;
      this.gravity.z = this.alpha * this.gravity.z + (1 - this.alpha) * reading.z;
    }
    return { ...this.gravity };
  }

  /**
   * Remove gravity from accelerometer reading to get linear acceleration
   */
  removeGravity(reading: AccelerometerReading): GravityCorrectedReading {
    const gravity = this.update(reading);
    
    const linearX = reading.x - gravity.x;
    const linearY = reading.y - gravity.y;
    const linearZ = reading.z - gravity.z;
    
    // Calculate magnitude (orientation-invariant)
    const magnitude = Math.sqrt(linearX ** 2 + linearY ** 2 + linearZ ** 2);
    
    return {
      x: linearX,
      y: linearY,
      z: linearZ,
      magnitude,
      timestamp: reading.timestamp,
    };
  }

  reset(): void {
    this.gravity = { x: 0, y: 0, z: -9.81 };
    this.initialized = false;
  }

  getGravity(): GravityEstimate {
    return { ...this.gravity };
  }
}

/**
 * High-Pass Butterworth Filter for Gravity Removal
 * More aggressive gravity removal, good for dynamic movements
 */
export class HighPassFilter {
  private prevInput: number = 0;
  private prevOutput: number = 0;
  private alpha: number;

  constructor(cutoffFrequency: number = 0.3, sampleRate: number = 100) {
    // Calculate alpha based on cutoff frequency and sample rate
    const dt = 1 / sampleRate;
    const rc = 1 / (2 * Math.PI * cutoffFrequency);
    this.alpha = rc / (rc + dt);
  }

  filter(input: number): number {
    // High-pass filter: output = alpha * (prevOutput + input - prevInput)
    const output = this.alpha * (this.prevOutput + input - this.prevInput);
    this.prevInput = input;
    this.prevOutput = output;
    return output;
  }

  reset(): void {
    this.prevInput = 0;
    this.prevOutput = 0;
  }
}

/**
 * 3-Axis High-Pass Filter for complete gravity removal
 */
export class ThreeAxisHighPassFilter {
  private xFilter: HighPassFilter;
  private yFilter: HighPassFilter;
  private zFilter: HighPassFilter;

  constructor(cutoffFrequency: number = 0.3, sampleRate: number = 100) {
    this.xFilter = new HighPassFilter(cutoffFrequency, sampleRate);
    this.yFilter = new HighPassFilter(cutoffFrequency, sampleRate);
    this.zFilter = new HighPassFilter(cutoffFrequency, sampleRate);
  }

  filter(reading: AccelerometerReading): GravityCorrectedReading {
    const x = this.xFilter.filter(reading.x);
    const y = this.yFilter.filter(reading.y);
    const z = this.zFilter.filter(reading.z);
    const magnitude = Math.sqrt(x ** 2 + y ** 2 + z ** 2);

    return {
      x,
      y,
      z,
      magnitude,
      timestamp: reading.timestamp,
    };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
    this.zFilter.reset();
  }
}

/**
 * Calculate RMS (Root Mean Square) - orientation-invariant metric
 */
export function calculateRMS(values: number[]): number {
  if (values.length === 0) return 0;
  const sumSquares = values.reduce((sum, val) => sum + val ** 2, 0);
  return Math.sqrt(sumSquares / values.length);
}

/**
 * Calculate acceleration magnitude from 3-axis readings
 * This is inherently orientation-invariant
 */
export function calculateMagnitude(x: number, y: number, z: number): number {
  return Math.sqrt(x ** 2 + y ** 2 + z ** 2);
}

/**
 * Calculate magnitude for array of readings
 */
export function calculateMagnitudes(readings: AccelerometerReading[]): number[] {
  return readings.map(r => calculateMagnitude(r.x, r.y, r.z));
}

/**
 * Process raw accelerometer data with gravity correction
 * Returns linear acceleration (gravity removed) with magnitude
 */
export function processAccelerometerData(
  readings: AccelerometerReading[],
  method: 'complementary' | 'highpass' = 'complementary',
  options?: { alpha?: number; cutoffFrequency?: number; sampleRate?: number }
): GravityCorrectedReading[] {
  if (method === 'complementary') {
    const filter = new GravityFilter(options?.alpha ?? 0.95);
    return readings.map(reading => filter.removeGravity(reading));
  } else {
    const filter = new ThreeAxisHighPassFilter(
      options?.cutoffFrequency ?? 0.3,
      options?.sampleRate ?? 100
    );
    return readings.map(reading => filter.filter(reading));
  }
}

/**
 * Calculate step detection metrics from gravity-corrected data
 */
export function calculateGaitMetricsFromAccel(
  correctedReadings: GravityCorrectedReading[]
): {
  verticalRMS: number;
  horizontalRMS: number;
  magnitudeRMS: number;
  peakAcceleration: number;
  meanMagnitude: number;
} {
  if (correctedReadings.length === 0) {
    return {
      verticalRMS: 0,
      horizontalRMS: 0,
      magnitudeRMS: 0,
      peakAcceleration: 0,
      meanMagnitude: 0,
    };
  }

  // Assuming Z is vertical (gravity direction)
  const verticalRMS = calculateRMS(correctedReadings.map(r => r.z));
  
  // Horizontal plane RMS (X and Y combined)
  const horizontalRMS = calculateRMS(
    correctedReadings.map(r => Math.sqrt(r.x ** 2 + r.y ** 2))
  );
  
  // Magnitude RMS (orientation-invariant)
  const magnitudeRMS = calculateRMS(correctedReadings.map(r => r.magnitude));
  
  // Peak acceleration
  const peakAcceleration = Math.max(...correctedReadings.map(r => r.magnitude));
  
  // Mean magnitude
  const meanMagnitude = correctedReadings.reduce((sum, r) => sum + r.magnitude, 0) / correctedReadings.length;

  return {
    verticalRMS,
    horizontalRMS,
    magnitudeRMS,
    peakAcceleration,
    meanMagnitude,
  };
}

/**
 * Detect peaks in acceleration magnitude for step counting
 */
export function detectPeaks(
  values: number[],
  threshold: number = 0.5,
  minDistance: number = 10
): number[] {
  const peaks: number[] = [];
  
  for (let i = 1; i < values.length - 1; i++) {
    // Check if this is a local maximum above threshold
    if (
      values[i] > values[i - 1] &&
      values[i] > values[i + 1] &&
      values[i] > threshold
    ) {
      // Check minimum distance from last peak
      if (peaks.length === 0 || i - peaks[peaks.length - 1] >= minDistance) {
        peaks.push(i);
      }
    }
  }
  
  return peaks;
}

/**
 * Calculate step timing variability from peak indices
 */
export function calculateStepVariability(
  peakIndices: number[],
  sampleRate: number = 100
): {
  meanStepTime: number;
  stepTimeCV: number;
  cadence: number;
} {
  if (peakIndices.length < 2) {
    return { meanStepTime: 0, stepTimeCV: 0, cadence: 0 };
  }

  // Calculate inter-step intervals
  const intervals: number[] = [];
  for (let i = 1; i < peakIndices.length; i++) {
    const intervalSamples = peakIndices[i] - peakIndices[i - 1];
    const intervalSeconds = intervalSamples / sampleRate;
    intervals.push(intervalSeconds);
  }

  // Mean step time
  const meanStepTime = intervals.reduce((a, b) => a + b, 0) / intervals.length;

  // Standard deviation
  const variance = intervals.reduce((sum, val) => sum + (val - meanStepTime) ** 2, 0) / intervals.length;
  const stdDev = Math.sqrt(variance);

  // Coefficient of variation (%)
  const stepTimeCV = meanStepTime > 0 ? (stdDev / meanStepTime) * 100 : 0;

  // Cadence (steps per minute)
  const cadence = meanStepTime > 0 ? 60 / meanStepTime : 0;

  return { meanStepTime, stepTimeCV, cadence };
}

/**
 * Low-pass filter for smoothing data
 */
export function lowPassFilter(values: number[], alpha: number = 0.2): number[] {
  if (values.length === 0) return [];
  
  const filtered: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    filtered.push(alpha * values[i] + (1 - alpha) * filtered[i - 1]);
  }
  return filtered;
}

/**
 * Moving average filter
 */
export function movingAverage(values: number[], windowSize: number = 5): number[] {
  if (values.length < windowSize) return values;
  
  const result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(values.length, i + Math.ceil(windowSize / 2));
    const window = values.slice(start, end);
    result.push(window.reduce((a, b) => a + b, 0) / window.length);
  }
  return result;
}
