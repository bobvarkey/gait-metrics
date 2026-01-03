// Free-Living Gait Metrics Types

export interface DailyWalkingData {
  date: string;
  totalSteps: number;
  totalDistance: number; // meters
  activeMinutes: number;
  walkingBouts: WalkingBout[];
  averageSpeed: number; // m/s
  averageCadence: number; // steps/min
  longestBoutDuration: number; // minutes
  fragmentationIndex: number; // 0-1, higher = more fragmented
}

export interface WalkingBout {
  id: string;
  startTime: string; // ISO time
  endTime: string;
  duration: number; // seconds
  steps: number;
  distance: number; // meters
  averageSpeed: number;
}

export interface CircadianRhythmData {
  hourOfDay: number; // 0-23
  averageActivity: number; // relative activity level 0-100
  walkingProbability: number; // 0-1
}

export interface FreeLivingMetrics {
  id: string;
  patientId: string;
  dateRange: {
    start: Date;
    end: Date;
  };
  dailyData: DailyWalkingData[];
  weeklyAverages: {
    steps: number;
    distance: number;
    activeMinutes: number;
    fragmentationIndex: number;
    walkingConsistencyScore: number; // 0-100
  };
  circadianPattern: CircadianRhythmData[];
  trends: {
    stepsChange: number; // percentage
    speedChange: number;
    consistencyChange: number;
  };
  createdAt: Date;
}

// OpenCap Video Kinematics Types
export interface JointAngle {
  timestamp: number; // ms
  hip: { left: number; right: number };
  knee: { left: number; right: number };
  ankle: { left: number; right: number };
}

export interface KinematicsFrame {
  frameNumber: number;
  timestamp: number;
  joints: {
    hipFlexion: { left: number; right: number };
    hipAbduction: { left: number; right: number };
    kneeFlexion: { left: number; right: number };
    ankleFlexion: { left: number; right: number };
  };
  pelvis: {
    tilt: number;
    obliquity: number;
    rotation: number;
  };
  trunk: {
    lean: number;
    rotation: number;
  };
}

export interface GaitCycleMetrics {
  cycleNumber: number;
  duration: number; // ms
  phases: {
    stance: number; // percentage
    swing: number;
    doubleSupport: number;
    singleSupport: number;
  };
  peakAngles: {
    hipFlexion: { left: number; right: number };
    hipExtension: { left: number; right: number };
    kneeFlexion: { left: number; right: number };
    ankleFlexion: { left: number; right: number };
    anklePlantarflexion: { left: number; right: number };
  };
  toeClearance: { left: number; right: number }; // cm
  stepWidth: number; // cm
  footProgressionAngle: { left: number; right: number }; // degrees
}

export interface OpenCapAnalysis {
  id: string;
  patientId: string;
  videoFile?: string;
  duration: number; // seconds
  framesAnalyzed: number;
  samplingRate: number; // Hz
  frames: KinematicsFrame[];
  gaitCycles: GaitCycleMetrics[];
  summary: {
    averageToeClearance: { left: number; right: number };
    peakHipFlexion: { left: number; right: number };
    peakKneeFlexion: { left: number; right: number };
    ankleRangeOfMotion: { left: number; right: number };
    pelvicTiltRange: number;
    trunkLeanRange: number;
    stepWidthAverage: number;
    asymmetryIndex: number; // 0-100
  };
  qualityScore: number; // 0-100
  timestamp: Date;
}
