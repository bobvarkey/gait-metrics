import { AccelerometerReading, GravityCorrectedReading, SpectrumPoint } from '@/utils/signalProcessing';

export interface BandPowerPoint {
  t: number;
  value: number;
}

export interface GaitSessionMetrics {
  // Spatiotemporal
  walkingSpeed: number; // m/s
  stepLength: number; // m
  strideLength: number; // m
  cadence: number; // steps/min
  stepTimeVariability: number; // CV %
  strideLengthVariability: number; // CV %
  walkingAsymmetry: number; // %
  walkDistance: number; // m (for timed walk)
  
  // Stability & Steadiness
  verticalRMS: number;
  anteroposteriorRMS: number;
  mediolateralRMS: number;
  harmonicRatio: number;
  stepRegularity: number;
  strideRegularity: number;
  
  // Balance & Postural Control
  mediolateralSwayIndex: number;
  stepWidthSurrogate: number;
  
  // Symmetry & Coordination
  leftRightTimingAsymmetry: number;
  leftRightLengthAsymmetry: number;
  phaseCoordinationIndex: number;
  
  // Fatigue (for longer walks)
  speedDecay: number; // % change
  cadenceDrift: number; // % change
  strideShortening: number; // % change
  variabilitySlope: number;
  
  // Turning
  turnDuration: number; // s
  turnAngularVelocity: number; // deg/s
  stepsPerTurn: number;
  turnSmoothness: number;
  gaitInitiationTime: number; // s
  startHesitation: number;
  stopStability: number;
}

export interface GaitSession {
  id: string;
  patientId?: string;
  patientName?: string;
  timestamp: Date;
  durationSeconds: number;
  type: 'quick' | 'walk-test' | 'free-living' | 'full-analysis';
  archived: boolean;
  
  // Raw sensor data (compressed for storage)
  rawReadings: AccelerometerReading[];
  correctedReadings: GravityCorrectedReading[];
  
  // Band power trends
  gaitBandTrend: BandPowerPoint[];
  tremorBandTrend: BandPowerPoint[];
  
  // Computed metrics
  metrics: Partial<GaitSessionMetrics>;
  
  // Step detection
  stepCount: number;
  peakIndices: number[];
  
  // Spectrum at end of recording
  finalSpectrum?: SpectrumPoint[];
  dominantFrequency?: number;
  
  notes?: string;
}

export interface FreeLivingData {
  id: string;
  startDate: Date;
  endDate?: Date;
  archived: boolean;
  sessions: GaitSession[];
  dailySummaries: {
    date: string;
    totalSteps: number;
    totalDistance: number;
    avgSpeed: number;
    avgCadence: number;
    avgAsymmetry: number;
  }[];
}
