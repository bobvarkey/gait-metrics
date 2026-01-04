import {
  GravityCorrectedReading,
  detectPeaks,
  calculateRMS,
  lowPassFilter,
} from './signalProcessing';

export interface StairClimbEvent {
  startTime: number;
  endTime: number;
  direction: 'ascending' | 'descending';
  stepCount: number;
  duration: number; // seconds
  speed: number; // steps per second
  verticalRMS: number;
  peakAcceleration: number;
}

export interface StairClimbMetrics {
  ascentSpeed: number; // steps/s
  descentSpeed: number; // steps/s
  ascentEvents: StairClimbEvent[];
  descentEvents: StairClimbEvent[];
  totalAscentSteps: number;
  totalDescentSteps: number;
}

const STAIR_THRESHOLD = 1.5; // m/s² vertical acceleration threshold
const MIN_STAIR_STEPS = 3;
const MIN_STEP_INTERVAL = 0.3; // seconds
const MAX_STEP_INTERVAL = 1.5; // seconds

/**
 * Detect stair climbing events from accelerometer data.
 * Uses vertical acceleration patterns to identify ascending vs descending.
 * 
 * Ascending stairs: Strong upward acceleration followed by impact
 * Descending stairs: Impact first, then upward deceleration
 */
export function detectStairClimbing(
  readings: GravityCorrectedReading[],
  sampleRate: number = 60
): StairClimbMetrics {
  if (readings.length < sampleRate * 2) {
    return {
      ascentSpeed: 0,
      descentSpeed: 0,
      ascentEvents: [],
      descentEvents: [],
      totalAscentSteps: 0,
      totalDescentSteps: 0,
    };
  }

  // Extract vertical (z) component - assuming phone at waist, z is vertical
  const verticalAccel = readings.map(r => r.z);
  
  // Smooth the signal
  const smoothed = lowPassFilter(verticalAccel, 0.3);
  
  // Detect peaks (step impacts)
  const peakIndices = detectPeaks(smoothed.map(Math.abs), STAIR_THRESHOLD, Math.floor(MIN_STEP_INTERVAL * sampleRate));
  
  if (peakIndices.length < MIN_STAIR_STEPS) {
    return {
      ascentSpeed: 0,
      descentSpeed: 0,
      ascentEvents: [],
      descentEvents: [],
      totalAscentSteps: 0,
      totalDescentSteps: 0,
    };
  }

  const events: StairClimbEvent[] = [];
  let currentEventStart = 0;
  let currentSteps: number[] = [];
  let currentDirection: 'ascending' | 'descending' | null = null;

  for (let i = 0; i < peakIndices.length; i++) {
    const peakIdx = peakIndices[i];
    const peakValue = smoothed[peakIdx];
    
    // Determine direction based on acceleration pattern
    // Positive peak followed by negative = ascending (push up, then land)
    // Negative peak followed by positive = descending (fall, then catch)
    let direction: 'ascending' | 'descending';
    
    // Look at the pattern around the peak
    const windowBefore = smoothed.slice(Math.max(0, peakIdx - 10), peakIdx);
    const windowAfter = smoothed.slice(peakIdx, Math.min(smoothed.length, peakIdx + 10));
    
    const beforeTrend = windowBefore.length > 2 
      ? windowBefore[windowBefore.length - 1] - windowBefore[0] 
      : 0;
    const afterTrend = windowAfter.length > 2 
      ? windowAfter[windowAfter.length - 1] - windowAfter[0] 
      : 0;
    
    // Ascending: acceleration builds up then impacts (positive before, negative after)
    // Descending: impact first then recovery (sharp negative then positive)
    if (beforeTrend > 0 && afterTrend < 0) {
      direction = 'ascending';
    } else if (beforeTrend < 0 || peakValue < 0) {
      direction = 'descending';
    } else {
      direction = Math.abs(peakValue) > 2 ? 'ascending' : 'descending';
    }

    // Check if this continues current event or starts new one
    if (currentDirection === null) {
      currentDirection = direction;
      currentEventStart = peakIdx;
      currentSteps = [peakIdx];
    } else if (direction === currentDirection) {
      // Check interval
      const lastStep = currentSteps[currentSteps.length - 1];
      const interval = (peakIdx - lastStep) / sampleRate;
      
      if (interval <= MAX_STEP_INTERVAL) {
        currentSteps.push(peakIdx);
      } else {
        // End current event, start new one
        if (currentSteps.length >= MIN_STAIR_STEPS) {
          events.push(createStairEvent(
            readings,
            currentEventStart,
            currentSteps[currentSteps.length - 1],
            currentDirection,
            currentSteps.length,
            sampleRate
          ));
        }
        currentDirection = direction;
        currentEventStart = peakIdx;
        currentSteps = [peakIdx];
      }
    } else {
      // Direction changed - end current event
      if (currentSteps.length >= MIN_STAIR_STEPS) {
        events.push(createStairEvent(
          readings,
          currentEventStart,
          currentSteps[currentSteps.length - 1],
          currentDirection,
          currentSteps.length,
          sampleRate
        ));
      }
      currentDirection = direction;
      currentEventStart = peakIdx;
      currentSteps = [peakIdx];
    }
  }

  // Don't forget the last event
  if (currentSteps.length >= MIN_STAIR_STEPS && currentDirection) {
    events.push(createStairEvent(
      readings,
      currentEventStart,
      currentSteps[currentSteps.length - 1],
      currentDirection,
      currentSteps.length,
      sampleRate
    ));
  }

  // Separate events by direction
  const ascentEvents = events.filter(e => e.direction === 'ascending');
  const descentEvents = events.filter(e => e.direction === 'descending');

  // Calculate average speeds
  const totalAscentSteps = ascentEvents.reduce((sum, e) => sum + e.stepCount, 0);
  const totalAscentDuration = ascentEvents.reduce((sum, e) => sum + e.duration, 0);
  const ascentSpeed = totalAscentDuration > 0 ? totalAscentSteps / totalAscentDuration : 0;

  const totalDescentSteps = descentEvents.reduce((sum, e) => sum + e.stepCount, 0);
  const totalDescentDuration = descentEvents.reduce((sum, e) => sum + e.duration, 0);
  const descentSpeed = totalDescentDuration > 0 ? totalDescentSteps / totalDescentDuration : 0;

  return {
    ascentSpeed,
    descentSpeed,
    ascentEvents,
    descentEvents,
    totalAscentSteps,
    totalDescentSteps,
  };
}

function createStairEvent(
  readings: GravityCorrectedReading[],
  startIdx: number,
  endIdx: number,
  direction: 'ascending' | 'descending',
  stepCount: number,
  sampleRate: number
): StairClimbEvent {
  const segment = readings.slice(startIdx, endIdx + 1);
  const duration = (endIdx - startIdx) / sampleRate;
  
  return {
    startTime: readings[startIdx].timestamp,
    endTime: readings[endIdx].timestamp,
    direction,
    stepCount,
    duration,
    speed: stepCount / duration,
    verticalRMS: calculateRMS(segment.map(r => r.z)),
    peakAcceleration: Math.max(...segment.map(r => r.magnitude)),
  };
}

/**
 * Analyze a recording for stair climbing and return summary metrics
 */
export function analyzeStairClimbing(
  readings: GravityCorrectedReading[],
  sampleRate: number = 60
): {
  hasStairClimbing: boolean;
  metrics: StairClimbMetrics;
  summary: string;
} {
  const metrics = detectStairClimbing(readings, sampleRate);
  
  const hasStairClimbing = metrics.ascentEvents.length > 0 || metrics.descentEvents.length > 0;
  
  let summary = '';
  if (!hasStairClimbing) {
    summary = 'No stair climbing detected in this recording.';
  } else {
    const parts: string[] = [];
    if (metrics.ascentEvents.length > 0) {
      parts.push(`${metrics.totalAscentSteps} stairs ascended (${metrics.ascentSpeed.toFixed(1)} steps/s)`);
    }
    if (metrics.descentEvents.length > 0) {
      parts.push(`${metrics.totalDescentSteps} stairs descended (${metrics.descentSpeed.toFixed(1)} steps/s)`);
    }
    summary = parts.join(', ');
  }
  
  return { hasStairClimbing, metrics, summary };
}
