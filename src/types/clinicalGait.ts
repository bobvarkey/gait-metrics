// Comprehensive Clinical Gait Assessment Types

export interface PatientTestDetails {
  patientId: string;
  patientName: string;
  age: number;
  sex: 'male' | 'female' | 'other';
  height: number; // cm
  weight?: number; // kg
  deviceUsed: string;
  phonePlacement: 'front_pocket' | 'belt_case' | 'waist' | 'hand';
  orientation: 'unrestricted' | 'fixed';
  attachment: 'passive' | 'fixed';
  footwear: 'barefoot' | 'shoes' | 'slippers';
  assistiveDevice: 'none' | 'cane' | 'walker' | 'wheelchair';
  testDate: Date;
  environment: string;
  testType: 'natural_walk' | 'timed_walk' | '6_minute_walk';
  stepsAnalyzed: number;
}

// Primary Spatiotemporal Gait Metrics
export interface SpatiotemporalMetrics {
  walkingSpeed: number; // m/s
  cadence: number; // steps/min
  meanStepLength: number; // m
  strideLength: number; // m (2 × step length)
  strideTime: number; // seconds (60 / cadence)
  sixMinuteWalkDistance?: number; // m
}

// Variability & Rhythm Metrics
export interface VariabilityMetrics {
  stepTimeVariabilityCV: number; // %
  stepLengthVariabilityCV: number; // %
  cadenceDrift: 'absent' | 'present';
  cadenceDriftValue?: number;
}

// Symmetry & Coordination Metrics
export interface SymmetryMetrics {
  walkingAsymmetry: number; // %
  leftRightTimingDifference: number; // ms
  phaseCoordinationIndex: number; // lower is better
  symmetryInterpretation: 'symmetric' | 'mild_asymmetry' | 'significant_asymmetry';
}

// Stability & Balance Proxies
export interface StabilityMetrics {
  verticalTrunkRMS: number;
  mediolateralSwayIndex: number;
  gaitSmoothness: number; // Harmonic Ratio
  verticalInterpretation: 'normal' | 'elevated';
  swayInterpretation: 'normal' | 'increased';
  smoothnessInterpretation: 'preserved' | 'reduced';
}

// Turning & Transitions
export interface TurningMetrics {
  turnDuration?: number; // seconds
  stepsPerTurn?: number;
  turnAngularVelocity?: number; // °/s
  gaitInitiationDelay?: number; // ms
}

// Fatigue Effects (for walks ≥2 minutes)
export interface FatigueMetrics {
  speedDecline: boolean;
  speedDeclinePercent?: number;
  stepLengthShortening: boolean;
  stepLengthShorteningPercent?: number;
  variabilityIncrease: boolean;
  variabilityIncreasePercent?: number;
}

// Clinical Interpretation
export type GaitPattern = 
  | 'within_normal_limits'
  | 'mild_impairment'
  | 'moderate_impairment'
  | 'severe_impairment';

export type AbnormalFeature = 
  | 'reduced_speed'
  | 'increased_variability'
  | 'asymmetry'
  | 'balance_instability'
  | 'fatigue_deterioration';

export type SuggestedPattern = 
  | 'normal_aging'
  | 'sensory_ataxia'
  | 'parkinsonian'
  | 'hemiparetic'
  | 'deconditioning_frailty'
  | 'other';

export interface ClinicalInterpretation {
  overallPattern: GaitPattern;
  abnormalFeatures: AbnormalFeature[];
  suggestedPattern: SuggestedPattern;
  suggestedPatternOther?: string;
  fallRiskScore: number; // 0-100
  frailtyGaitScore: number; // 0-100
  notes?: string;
}

// Longitudinal Comparison
export interface LongitudinalComparison {
  priorAssessmentId?: string;
  priorDate?: Date;
  speedChange?: 'improved' | 'declined' | 'stable';
  speedChangePercent?: number;
  variabilityChange?: 'improved' | 'declined' | 'stable';
  variabilityChangePercent?: number;
  asymmetryChange?: 'improved' | 'declined' | 'stable';
  asymmetryChangePercent?: number;
}

// Reference ranges for healthy adults
export const REFERENCE_RANGES = {
  walkingSpeed: { min: 1.0, max: 1.4, unit: 'm/s' },
  cadence: { min: 100, max: 120, unit: 'steps/min' },
  stepLength: { min: 0.60, max: 0.75, unit: 'm' },
  stepTimeVariabilityCV: { max: 3.5, unit: '%' },
  stepLengthVariabilityCV: { max: 4.0, unit: '%' },
  walkingAsymmetry: { max: 5, unit: '%' },
  leftRightTimingDiff: { max: 20, unit: 'ms' },
  harmonicRatio: { min: 2.5, unit: '' },
  mediolateralSway: { max: 0.3, unit: 'g' },
};

// Complete Clinical Gait Assessment
export interface ClinicalGaitAssessment {
  id: string;
  patientDetails: PatientTestDetails;
  spatiotemporal: SpatiotemporalMetrics;
  variability: VariabilityMetrics;
  symmetry: SymmetryMetrics;
  stability: StabilityMetrics;
  turning?: TurningMetrics;
  fatigue?: FatigueMetrics;
  interpretation: ClinicalInterpretation;
  longitudinal?: LongitudinalComparison;
  createdAt: Date;
  updatedAt: Date;
}

// 6MWT Normative Percentile Data
export interface SixMWTNormative {
  age: number;
  sex: 'male' | 'female';
  percentile5: number;
  percentile25: number;
  percentile50: number;
  percentile75: number;
  percentile95: number;
}

export const SIX_MWT_NORMATIVE_DATA: SixMWTNormative[] = [
  { age: 60, sex: 'male', percentile5: 380, percentile25: 450, percentile50: 520, percentile75: 580, percentile95: 650 },
  { age: 60, sex: 'female', percentile5: 350, percentile25: 420, percentile50: 490, percentile75: 550, percentile95: 620 },
  { age: 70, sex: 'male', percentile5: 340, percentile25: 410, percentile50: 480, percentile75: 540, percentile95: 610 },
  { age: 70, sex: 'female', percentile5: 310, percentile25: 380, percentile50: 450, percentile75: 510, percentile95: 580 },
  { age: 80, sex: 'male', percentile5: 300, percentile25: 370, percentile50: 440, percentile75: 500, percentile95: 570 },
  { age: 80, sex: 'female', percentile5: 270, percentile25: 340, percentile50: 410, percentile75: 470, percentile95: 540 },
];

// Fall Risk Stratification
export type FallRiskLevel = 'low' | 'moderate' | 'high' | 'very_high';

export interface FallRiskAssessment {
  level: FallRiskLevel;
  score: number; // 0-100
  factors: string[];
  recommendations: string[];
}
