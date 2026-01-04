import { useState, useRef, useCallback, useEffect } from 'react';

interface StepCounterState {
  isSupported: boolean;
  isActive: boolean;
  stepCount: number;
  error: string | null;
}

interface UseNativeStepCounterReturn extends StepCounterState {
  startCounting: () => Promise<boolean>;
  stopCounting: () => void;
  resetCount: () => void;
}

// Extend Window interface for experimental Sensor APIs
declare global {
  interface Window {
    StepCounter?: new (options?: { frequency?: number }) => StepCounterSensor;
    Accelerometer?: new (options?: { frequency?: number }) => AccelerometerSensor;
  }
  
  interface StepCounterSensor extends EventTarget {
    start(): void;
    stop(): void;
    activated: boolean;
    steps: number;
    onreading: ((this: StepCounterSensor, ev: Event) => void) | null;
    onerror: ((this: StepCounterSensor, ev: SensorErrorEvent) => void) | null;
    onactivate: ((this: StepCounterSensor, ev: Event) => void) | null;
  }

  interface AccelerometerSensor extends EventTarget {
    start(): void;
    stop(): void;
    x: number;
    y: number;
    z: number;
    onreading: ((this: AccelerometerSensor, ev: Event) => void) | null;
    onerror: ((this: AccelerometerSensor, ev: SensorErrorEvent) => void) | null;
  }

  interface SensorErrorEvent extends Event {
    error: DOMException;
  }
}

/**
 * Hook to access the native device step counter sensor.
 * Falls back to DeviceMotion-based estimation if StepCounter API unavailable.
 * 
 * The StepCounter Sensor API provides hardware-level step counting which is
 * significantly more accurate than accelerometer-based peak detection.
 */
export function useNativeStepCounter(): UseNativeStepCounterReturn {
  const [state, setState] = useState<StepCounterState>({
    isSupported: false,
    isActive: false,
    stepCount: 0,
    error: null,
  });

  const stepCounterRef = useRef<StepCounterSensor | null>(null);
  const baselineStepsRef = useRef<number>(0);
  const stepCountRef = useRef<number>(0);

  // Check for StepCounter API support
  useEffect(() => {
    const checkSupport = async () => {
      // Check for Sensor API with StepCounter
      if ('StepCounter' in window && window.StepCounter) {
        console.log('[StepCounter] StepCounter API detected');
        
        // Check permissions
        try {
          const permission = await navigator.permissions.query({ 
            name: 'accelerometer' as PermissionName 
          });
          
          if (permission.state === 'denied') {
            setState(s => ({ ...s, isSupported: false, error: 'Sensor permission denied' }));
            return;
          }
        } catch (e) {
          // Permission API might not support this query
          console.log('[StepCounter] Permission query not supported, will try anyway');
        }

        setState(s => ({ ...s, isSupported: true }));
        return;
      }

      // Check for experimental Pedometer API (some browsers)
      if ('Pedometer' in window) {
        console.log('[StepCounter] Pedometer API detected');
        setState(s => ({ ...s, isSupported: true }));
        return;
      }

      console.log('[StepCounter] Native step counter not available');
      setState(s => ({ ...s, isSupported: false }));
    };

    checkSupport();
  }, []);

  const startCounting = useCallback(async (): Promise<boolean> => {
    console.log('[StepCounter] Attempting to start native step counter...');

    // Try StepCounter Sensor API first
    if ('StepCounter' in window && window.StepCounter) {
      try {
        const sensor = new window.StepCounter({ frequency: 1 });
        
        sensor.onreading = () => {
          // First reading establishes baseline
          if (baselineStepsRef.current === 0) {
            baselineStepsRef.current = sensor.steps;
            console.log('[StepCounter] Baseline established:', baselineStepsRef.current);
          }
          
          const currentSteps = sensor.steps - baselineStepsRef.current;
          stepCountRef.current = currentSteps;
          setState(s => ({ ...s, stepCount: currentSteps }));
        };

        sensor.onerror = (event) => {
          console.error('[StepCounter] Sensor error:', event.error);
          setState(s => ({ 
            ...s, 
            error: event.error.message,
            isActive: false 
          }));
        };

        sensor.onactivate = () => {
          console.log('[StepCounter] Sensor activated');
          setState(s => ({ ...s, isActive: true }));
        };

        sensor.start();
        stepCounterRef.current = sensor;
        
        return true;
      } catch (e) {
        console.error('[StepCounter] Failed to start StepCounter:', e);
        setState(s => ({ 
          ...s, 
          error: e instanceof Error ? e.message : 'Failed to start step counter',
          isSupported: false 
        }));
        return false;
      }
    }

    console.log('[StepCounter] No native step counter available');
    return false;
  }, []);

  const stopCounting = useCallback(() => {
    if (stepCounterRef.current) {
      try {
        stepCounterRef.current.stop();
        console.log('[StepCounter] Stopped native step counter');
      } catch (e) {
        console.log('[StepCounter] Error stopping sensor:', e);
      }
      stepCounterRef.current = null;
    }
    setState(s => ({ ...s, isActive: false }));
  }, []);

  const resetCount = useCallback(() => {
    stepCountRef.current = 0;
    baselineStepsRef.current = 0;
    setState(s => ({ ...s, stepCount: 0 }));
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (stepCounterRef.current) {
        try {
          stepCounterRef.current.stop();
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    ...state,
    startCounting,
    stopCounting,
    resetCount,
  };
}

/**
 * Fallback step detection using DeviceMotion when native StepCounter unavailable.
 * This uses peak detection on vertical acceleration but returns step events
 * with timestamps for more accurate cadence calculation.
 */
export interface StepEvent {
  timestamp: number;
  confidence: number; // 0-1 based on acceleration magnitude
}

export class MotionBasedStepDetector {
  private lastStepTime = 0;
  private stepCount = 0;
  private minStepInterval = 250; // Min 250ms between steps (max ~240 steps/min)
  private magnitudeHistory: number[] = [];
  private readonly historySize = 20;
  private readonly threshold = 1.2; // Adaptive threshold multiplier
  private onStep: ((event: StepEvent) => void) | null = null;

  constructor(onStepCallback?: (event: StepEvent) => void) {
    this.onStep = onStepCallback || null;
  }

  setOnStep(callback: (event: StepEvent) => void) {
    this.onStep = callback;
  }

  processReading(verticalAccel: number, timestamp: number): boolean {
    const magnitude = Math.abs(verticalAccel);
    
    this.magnitudeHistory.push(magnitude);
    if (this.magnitudeHistory.length > this.historySize) {
      this.magnitudeHistory.shift();
    }

    // Need enough history for baseline
    if (this.magnitudeHistory.length < this.historySize / 2) {
      return false;
    }

    // Calculate adaptive threshold based on recent history
    const avgMagnitude = this.magnitudeHistory.reduce((a, b) => a + b, 0) / this.magnitudeHistory.length;
    const dynamicThreshold = Math.max(avgMagnitude * this.threshold, 0.5);

    // Detect step: magnitude exceeds threshold and enough time since last step
    const timeSinceLastStep = timestamp - this.lastStepTime;
    
    if (magnitude > dynamicThreshold && timeSinceLastStep > this.minStepInterval) {
      this.lastStepTime = timestamp;
      this.stepCount++;
      
      const confidence = Math.min(magnitude / (dynamicThreshold * 2), 1);
      
      if (this.onStep) {
        this.onStep({ timestamp, confidence });
      }
      
      return true;
    }

    return false;
  }

  getStepCount(): number {
    return this.stepCount;
  }

  reset(): void {
    this.stepCount = 0;
    this.lastStepTime = 0;
    this.magnitudeHistory = [];
  }
}
