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
