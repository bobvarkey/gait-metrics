export type GaitStatus = 'normal' | 'warning' | 'critical';

export interface GaitMetric {
  id: string;
  name: string;
  value: number;
  unit: string;
  status: GaitStatus;
  normalRange: { min: number; max: number };
  trend?: 'up' | 'down' | 'stable';
  description?: string;
}

export interface GaitReport {
  id: string;
  patientId: string;
  timestamp: Date;
  speed: number; // m/s
  cadence: number; // steps/min
  meanStepLength: number; // meters
  stepVariabilityCV: number; // coefficient of variation
  asymmetry: number; // percentage
  steadinessScore: number; // 0-1
  sixMinuteWalkDistance?: number; // meters
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  height: number; // cm
  weight?: number; // kg
  lastAssessment?: Date;
  riskLevel: GaitStatus;
}

export interface TrendDataPoint {
  date: string;
  value: number;
}

export interface GaitTrends {
  speed: TrendDataPoint[];
  cadence: TrendDataPoint[];
  asymmetry: TrendDataPoint[];
  stability: TrendDataPoint[];
}
