import { GaitReport, GaitMetric } from '@/types/gait';

export interface Trial {
  id: string;
  trialNumber: number;
  distance: number;
  timeElapsed: number; // seconds
  averageSpeed: number;
  lapDistances: number[];
  completedAt: Date;
}

export interface AssessmentWithTrials {
  id: string;
  patientId: string;
  type: 'gait' | '6mwt' | 'tremor';
  trials: Trial[];
  averagedResults: {
    distance: number;
    speed: number;
    steps: number;
  };
  timestamp: Date;
}

export interface TremorReading {
  timestamp: number;
  x: number;
  y: number;
  z: number;
  magnitude: number;
}

export interface ComparisonData {
  metric: string;
  baseline: number;
  current: number;
  change: number;
  changePercent: number;
  improved: boolean;
  unit: string;
}
