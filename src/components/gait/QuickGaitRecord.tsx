import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Play, Square, Save, RotateCcw, Activity, AlertCircle, CheckCircle2, Footprints, Scale, RotateCw, Share2, Copy, Clock, BarChart3, TrendingUp, TrendingDown, Minus, AlertTriangle, ExternalLink, Target, ChevronDown, Volume2, Plus, Trash2, ArrowUp, ArrowDown, FileText, Download, Mail } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { analyzeStairClimbing, StairClimbMetrics } from '@/utils/stairDetection';
import { generateComprehensiveReport } from '@/utils/comprehensiveReport';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  GravityFilter,
  AccelerometerReading,
  GravityCorrectedReading,
  detectPeaks,
  calculateStepVariability,
  computeMagnitudeSpectrum,
  computeBandPower,
  findDominantFrequency,
  calculateRMS,
} from '@/utils/signalProcessing';
import { GaitSession, GaitSessionMetrics, BandPowerPoint } from '@/types/gaitSession';
import { useGaitSessions } from '@/hooks/useGaitSessions';
import { SensorTest } from './SensorTest';

const SAMPLE_RATE = 60;
// Improved step detection parameters for iPhone
const PEAK_THRESHOLD = 0.4; // Lower threshold for better sensitivity
const MIN_PEAK_DISTANCE = 20; // ~333ms min step interval at 60Hz
const ADAPTIVE_WINDOW = 30; // Samples for adaptive threshold calculation

interface QuickGaitRecordProps {
  onSessionSaved?: (sessionId: string) => void;
  patientId?: string;
  patientName?: string;
}

// Comprehensive live metrics interface
interface LiveMetricsState {
  // Basic
  cadence: number;
  speed: number;
  stepLength: number;
  strideLength: number;
  walkDistance: number;
  stepTimeVariability: number;
  
  // Symmetry & Coordination
  walkingAsymmetry: number;
  leftRightTimingDiff: number;
  phaseCoordinationIndex: number;
  
  // Stability & Balance
  verticalRMS: number;
  anteroposteriorRMS: number;
  mediolateralRMS: number;
  mediolateralSwayIndex: number;
  harmonicRatio: number;
  stepRegularity: number;
  
  // Turning (estimated from gyroscope-like patterns)
  turnDetected: boolean;
  estimatedTurnDuration: number;
  estimatedTurnVelocity: number;
  gaitInitiationDelay: number;
}

export function QuickGaitRecord({ onSessionSaved, patientId, patientName }: QuickGaitRecordProps) {
  const { addSession, sessions } = useGaitSessions();
  
  // Get previous sessions for this patient for trend comparison
  const previousSessions = sessions.filter(s => 
    patientId ? s.patientId === patientId : true
  ).slice(0, 5); // Last 5 sessions
  
  const lastSession = previousSessions[0];
  const avgPreviousMetrics = previousSessions.length > 0 ? {
    cadence: previousSessions.reduce((sum, s) => sum + (s.metrics?.cadence || 0), 0) / previousSessions.length,
    speed: previousSessions.reduce((sum, s) => sum + (s.metrics?.walkingSpeed || 0), 0) / previousSessions.length,
    stepLength: previousSessions.reduce((sum, s) => sum + (s.metrics?.stepLength || 0), 0) / previousSessions.length,
    walkingAsymmetry: previousSessions.reduce((sum, s) => sum + (s.metrics?.walkingAsymmetry || 0), 0) / previousSessions.length,
  } : null;
  
  const [isRecording, setIsRecording] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [hasMotionData, setHasMotionData] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [stepCount, setStepCount] = useState(0);
  const [canSave, setCanSave] = useState(false);
  const [metricsTab, setMetricsTab] = useState('basic');
  const [stepPulse, setStepPulse] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [isAnalysing, setIsAnalysing] = useState(false);
  const [analysisComplete, setAnalysisComplete] = useState(false);
  const [countdownActive, setCountdownActive] = useState(false);
  const [countdownValue, setCountdownValue] = useState(10);
  const [showCountdownOption, setShowCountdownOption] = useState(true);
  
  const RECOMMENDED_DURATION = 30; // seconds for reliable results
  
  // Target distance mode
  const [targetDistanceEnabled, setTargetDistanceEnabled] = useState(false);
  const [targetDistance, setTargetDistance] = useState(10); // meters
  const [targetSettingsOpen, setTargetSettingsOpen] = useState(false);
  const DEFAULT_PRESETS = [5, 10, 20, 50, 100];
  
  // Custom presets stored in localStorage
  interface CustomPreset {
    name: string;
    distance: number;
  }
  const [customPresets, setCustomPresets] = useLocalStorage<CustomPreset[]>('gaitmetrics_distance_presets', []);
  const [newPresetName, setNewPresetName] = useState('');
  const [showAddPreset, setShowAddPreset] = useState(false);
  
  // Voice guidance for distance milestones
  const [voiceGuidanceEnabled, setVoiceGuidanceEnabled] = useState(false);
  const lastAnnouncedMilestoneRef = useRef(0);
  
  // Stair detection results
  const [stairMetrics, setStairMetrics] = useState<StairClimbMetrics | null>(null);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  
  // Play beep sound for step feedback
  const playStepBeep = useCallback(() => {
    if (!audioEnabled) return;
    
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const ctx = audioContextRef.current;
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      oscillator.frequency.value = 880; // A5 note
      oscillator.type = 'sine';
      
      gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.05);
      
      oscillator.start(ctx.currentTime);
      oscillator.stop(ctx.currentTime + 0.05);
    } catch (e) {
      console.log('[GaitRecord] Audio playback failed:', e);
    }
  }, [audioEnabled]);

  // Play countdown beep (different tone)
  const playCountdownBeep = useCallback((isGo: boolean = false) => {
    if (!audioEnabled) return;
    
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const ctx = audioContextRef.current;
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      oscillator.frequency.value = isGo ? 1047 : 523; // C6 for GO, C5 for countdown
      oscillator.type = 'sine';
      
      gainNode.gain.setValueAtTime(0.15, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + (isGo ? 0.3 : 0.15));
      
      oscillator.start(ctx.currentTime);
      oscillator.stop(ctx.currentTime + (isGo ? 0.3 : 0.15));
    } catch (e) {
      console.log('[GaitRecord] Countdown beep failed:', e);
    }
  }, [audioEnabled]);

  // Track if target was already reached to play sound only once
  const targetReachedRef = useRef(false);
  
  // Play target reached sound (victory tone)
  const playTargetReachedSound = useCallback(() => {
    if (!audioEnabled) return;
    
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const ctx = audioContextRef.current;
      
      // Play a short victory melody: C6 -> E6 -> G6
      const notes = [1047, 1319, 1568]; // C6, E6, G6
      
      notes.forEach((freq, i) => {
        const oscillator = ctx.createOscillator();
        const gainNode = ctx.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(ctx.destination);
        
        oscillator.frequency.value = freq;
        oscillator.type = 'sine';
        
        const startTime = ctx.currentTime + (i * 0.12);
        gainNode.gain.setValueAtTime(0.12, startTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, startTime + 0.2);
        
        oscillator.start(startTime);
        oscillator.stop(startTime + 0.2);
      });
    } catch (e) {
      console.log('[GaitRecord] Target reached sound failed:', e);
    }
  }, [audioEnabled]);

  // Voice announcement using Web Speech API
  const announceMessage = useCallback((message: string) => {
    if (!voiceGuidanceEnabled || !('speechSynthesis' in window)) return;
    
    try {
      // Cancel any ongoing speech
      window.speechSynthesis.cancel();
      
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.rate = 1.1;
      utterance.pitch = 1.0;
      utterance.volume = 0.8;
      
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.log('[GaitRecord] Voice announcement failed:', e);
    }
  }, [voiceGuidanceEnabled]);

  // Check and announce distance milestones
  const checkDistanceMilestones = useCallback((currentDistance: number) => {
    if (!targetDistanceEnabled || !voiceGuidanceEnabled || targetDistance <= 0) return;
    
    const percentage = (currentDistance / targetDistance) * 100;
    const milestones = [25, 50, 75, 90];
    
    for (const milestone of milestones) {
      if (percentage >= milestone && lastAnnouncedMilestoneRef.current < milestone) {
        lastAnnouncedMilestoneRef.current = milestone;
        
        if (milestone === 25) {
          announceMessage("Quarter way there");
        } else if (milestone === 50) {
          announceMessage("Halfway there. Keep going!");
        } else if (milestone === 75) {
          announceMessage("Three quarters complete");
        } else if (milestone === 90) {
          announceMessage("Almost there! Just a little more.");
        }
        break;
      }
    }
    
    // Also announce at target reached
    if (percentage >= 100 && lastAnnouncedMilestoneRef.current < 100) {
      lastAnnouncedMilestoneRef.current = 100;
      announceMessage(`Target of ${targetDistance} meters reached! Well done!`);
    }
  }, [targetDistanceEnabled, voiceGuidanceEnabled, targetDistance, announceMessage]);

  // Custom preset management
  const addCustomPreset = () => {
    if (!newPresetName.trim()) {
      toast.error('Please enter a name for the preset');
      return;
    }
    
    const preset: CustomPreset = {
      name: newPresetName.trim(),
      distance: targetDistance,
    };
    
    setCustomPresets(prev => [...prev, preset]);
    setNewPresetName('');
    setShowAddPreset(false);
    toast.success(`Preset "${preset.name}" saved!`);
  };

  const deleteCustomPreset = (index: number) => {
    setCustomPresets(prev => prev.filter((_, i) => i !== index));
    toast.success('Preset deleted');
  };

  const selectCustomPreset = (preset: CustomPreset) => {
    setTargetDistance(preset.distance);
    toast.info(`Selected: ${preset.name} (${preset.distance}m)`);
  };
  
  const [liveMetrics, setLiveMetrics] = useState<LiveMetricsState>({
    cadence: 0,
    speed: 0,
    stepLength: 0,
    strideLength: 0,
    walkDistance: 0,
    stepTimeVariability: 0,
    walkingAsymmetry: 0,
    leftRightTimingDiff: 0,
    phaseCoordinationIndex: 0,
    verticalRMS: 0,
    anteroposteriorRMS: 0,
    mediolateralRMS: 0,
    mediolateralSwayIndex: 0,
    harmonicRatio: 0,
    stepRegularity: 0,
    turnDetected: false,
    estimatedTurnDuration: 0,
    estimatedTurnVelocity: 0,
    gaitInitiationDelay: 0,
  });
  
  const [gaitBandPower, setGaitBandPower] = useState(0);
  const [tremorBandPower, setTremorBandPower] = useState(0);
  
  const gravityFilterRef = useRef(new GravityFilter(0.95));
  const rawReadingsRef = useRef<AccelerometerReading[]>([]);
  const correctedReadingsRef = useRef<GravityCorrectedReading[]>([]);
  const gaitBandTrendRef = useRef<BandPowerPoint[]>([]);
  const tremorBandTrendRef = useRef<BandPowerPoint[]>([]);
  const peakIndicesRef = useRef<number[]>([]);
  const stepTimestampsRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analysisIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const firstSampleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gaitStartedRef = useRef<number | null>(null);

  useEffect(() => {
    const supported = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
    console.log('[GaitRecord] DeviceMotionEvent supported:', supported);
    
    if (!supported) {
      console.log('[GaitRecord] Motion sensors not supported on this device');
      setHasPermission(false);
      return;
    }
    
    // Check if iOS requires permission request
    if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
      console.log('[GaitRecord] iOS detected - permission request required');
      setHasPermission(null); // null means "needs to request"
    } else {
      console.log('[GaitRecord] Non-iOS device - motion available without permission');
      setHasPermission(true);
    }
  }, []);

  const requestPermission = async (): Promise<boolean> => {
    console.log('[GaitRecord] Requesting motion permission...');
    try {
      if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
        const permission = await (DeviceMotionEvent as any).requestPermission();
        console.log('[GaitRecord] Permission result:', permission);
        const granted = permission === 'granted';
        setHasPermission(granted);
        if (!granted) {
          toast.error('Motion sensor permission denied. Please allow access in Settings.');
        }
        return granted;
      }
      return true;
    } catch (error) {
      console.error('[GaitRecord] Permission request failed:', error);
      toast.error('Failed to request motion permission. Make sure you\'re using Safari on iOS.');
      setHasPermission(false);
      return false;
    }
  };

  // Use ref to track if we've received motion data to avoid stale closure
  const hasMotionDataRef = useRef(false);
  
  const handleMotionEvent = useCallback((event: DeviceMotionEvent) => {
    const accel = event.accelerationIncludingGravity;
    if (!accel || accel.x === null || accel.y === null || accel.z === null) {
      console.log('[GaitRecord] Received motion event but no valid acceleration data');
      return;
    }

    if (!hasMotionDataRef.current) {
      console.log('[GaitRecord] First motion data received:', { x: accel.x, y: accel.y, z: accel.z });
      hasMotionDataRef.current = true;
      setHasMotionData(true);
      if (firstSampleTimeoutRef.current) {
        clearTimeout(firstSampleTimeoutRef.current);
        firstSampleTimeoutRef.current = null;
      }
    }

    const timestamp = Date.now();
    const reading: AccelerometerReading = {
      x: accel.x,
      y: accel.y,
      z: accel.z,
      timestamp,
    };

    const corrected = gravityFilterRef.current.removeGravity(reading);
    
    rawReadingsRef.current.push(reading);
    correctedReadingsRef.current.push(corrected);

    // Improved step detection with adaptive thresholding for iPhone
    if (correctedReadingsRef.current.length > ADAPTIVE_WINDOW) {
      const recentMagnitudes = correctedReadingsRef.current.slice(-ADAPTIVE_WINDOW).map(r => r.magnitude);
      
      // Calculate adaptive threshold based on recent signal characteristics
      const mean = recentMagnitudes.reduce((s, v) => s + v, 0) / recentMagnitudes.length;
      const variance = recentMagnitudes.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / recentMagnitudes.length;
      const stdDev = Math.sqrt(variance);
      
      // Adaptive threshold: mean + 0.8 * stdDev, but clamp between reasonable bounds
      const adaptiveThreshold = Math.max(PEAK_THRESHOLD, Math.min(mean + 0.8 * stdDev, 2.0));
      
      // Use a larger sliding window for peak detection
      const magnitudes = correctedReadingsRef.current.slice(-60).map(r => r.magnitude);
      const peaks = detectPeaks(magnitudes, adaptiveThreshold, MIN_PEAK_DISTANCE);
      
      // Check if a new peak was detected in the last few samples
      if (peaks.length > 0) {
        const latestPeakLocalIdx = peaks[peaks.length - 1];
        const latestPeakGlobalIdx = correctedReadingsRef.current.length - 60 + latestPeakLocalIdx;
        
        // Only count if this is a new peak (not already recorded) and recent
        const isNewPeak = !peakIndicesRef.current.includes(latestPeakGlobalIdx) && 
                          latestPeakLocalIdx > magnitudes.length - 8;
        
        // Additional validation: check minimum time since last step
        const lastStepTime = stepTimestampsRef.current[stepTimestampsRef.current.length - 1] || 0;
        const minStepInterval = 300; // 300ms minimum between steps (max 200 steps/min)
        const timeSinceLastStep = timestamp - lastStepTime;
        
        if (isNewPeak && timeSinceLastStep > minStepInterval) {
          setStepCount(c => c + 1);
          peakIndicesRef.current.push(latestPeakGlobalIdx);
          stepTimestampsRef.current.push(timestamp);
          
          // Haptic feedback on step detection
          if (navigator.vibrate) {
            navigator.vibrate(20);
          }
          
          // Audio feedback (beep) for iOS and other devices
          playStepBeep();
          
          // Visual pulse animation
          setStepPulse(true);
          setTimeout(() => setStepPulse(false), 150);
          
          // Track gait initiation
          if (gaitStartedRef.current === null && peakIndicesRef.current.length === 1) {
            gaitStartedRef.current = timestamp - startTimeRef.current;
          }
        }
      }
    }
  }, [playStepBeep]);

  // Comprehensive analysis function - works with any amount of data
  const runAnalysis = useCallback(() => {
    const readings = correctedReadingsRef.current;
    if (readings.length < 10) return; // Minimum 10 samples (~0.17 seconds)

    const mags = readings.map(r => r.magnitude);
    const xData = readings.map(r => r.x);
    const yData = readings.map(r => r.y);
    const zData = readings.map(r => r.z);
    
    const spec = computeMagnitudeSpectrum(mags, SAMPLE_RATE, {
      nfft: 256,
      window: 'hann',
      removeMean: true,
      maxHz: 10,
    });

    const gaitPower = computeBandPower(spec, { min: 0.5, max: 3 });
    const tremorPower = computeBandPower(spec, { min: 3, max: 8 });
    setGaitBandPower(gaitPower);
    setTremorBandPower(tremorPower);

    const t = (Date.now() - startTimeRef.current) / 1000;
    gaitBandTrendRef.current.push({ t, value: gaitPower });
    tremorBandTrendRef.current.push({ t, value: tremorPower });

    // Basic metrics
    const stepMetrics = calculateStepVariability(peakIndicesRef.current, SAMPLE_RATE);
    const estimatedStepLength = 0.4 + (stepMetrics.cadence / 100) * 0.2;
    const speed = (stepMetrics.cadence / 60) * estimatedStepLength;
    const walkDistance = speed * t;
    
    // RMS calculations for stability
    const recentReadings = readings.slice(-100);
    const verticalRMS = calculateRMS(recentReadings.map(r => r.z));
    const anteroposteriorRMS = calculateRMS(recentReadings.map(r => r.y));
    const mediolateralRMS = calculateRMS(recentReadings.map(r => r.x));
    
    // Mediolateral sway index (normalized ML acceleration variance)
    const mlMean = recentReadings.reduce((s, r) => s + r.x, 0) / recentReadings.length;
    const mlVariance = recentReadings.reduce((s, r) => s + Math.pow(r.x - mlMean, 2), 0) / recentReadings.length;
    const mediolateralSwayIndex = Math.sqrt(mlVariance);
    
    // Harmonic ratio (gait smoothness) - ratio of even to odd harmonics
    let harmonicRatio = 0;
    if (spec.length > 10) {
      const fundamentalIdx = spec.findIndex(s => s.frequency > 1.5 && s.frequency < 2.5);
      if (fundamentalIdx > 0) {
        const evenHarmonics = spec.filter((_, i) => i % 2 === 0).reduce((s, p) => s + p.amplitude, 0);
        const oddHarmonics = spec.filter((_, i) => i % 2 === 1).reduce((s, p) => s + p.amplitude, 0);
        harmonicRatio = oddHarmonics > 0 ? evenHarmonics / oddHarmonics : 0;
      }
    }
    
    // Step regularity (autocorrelation at step interval)
    let stepRegularity = 0;
    if (mags.length > 60) {
      const recentMags = mags.slice(-120);
      const mean = recentMags.reduce((s, m) => s + m, 0) / recentMags.length;
      const centered = recentMags.map(m => m - mean);
      const variance = centered.reduce((s, m) => s + m * m, 0);
      
      // Autocorrelation at typical step lag (~30 samples at 60Hz = 0.5s)
      const lag = 30;
      if (centered.length > lag * 2) {
        let crossCorr = 0;
        for (let i = 0; i < centered.length - lag; i++) {
          crossCorr += centered[i] * centered[i + lag];
        }
        stepRegularity = variance > 0 ? Math.abs(crossCorr / variance) : 0;
      }
    }
    
    // Symmetry metrics
    let walkingAsymmetry = 0;
    let leftRightTimingDiff = 0;
    let phaseCoordinationIndex = 0;
    
    if (peakIndicesRef.current.length >= 6) {
      const recentPeaks = peakIndicesRef.current.slice(-10);
      const leftPeaks = recentPeaks.filter((_, i) => i % 2 === 0);
      const rightPeaks = recentPeaks.filter((_, i) => i % 2 === 1);
      
      // Amplitude asymmetry
      const leftAvg = leftPeaks.reduce((s, idx) => s + (mags[idx] || 0), 0) / leftPeaks.length;
      const rightAvg = rightPeaks.reduce((s, idx) => s + (mags[idx] || 0), 0) / rightPeaks.length;
      if (leftAvg + rightAvg > 0) {
        walkingAsymmetry = Math.abs(leftAvg - rightAvg) / ((leftAvg + rightAvg) / 2) * 100;
      }
      
      // Timing asymmetry
      if (stepTimestampsRef.current.length >= 6) {
        const timestamps = stepTimestampsRef.current.slice(-10);
        const leftIntervals: number[] = [];
        const rightIntervals: number[] = [];
        
        for (let i = 2; i < timestamps.length; i += 2) {
          leftIntervals.push(timestamps[i] - timestamps[i - 2]);
        }
        for (let i = 3; i < timestamps.length; i += 2) {
          rightIntervals.push(timestamps[i] - timestamps[i - 2]);
        }
        
        if (leftIntervals.length > 0 && rightIntervals.length > 0) {
          const leftMean = leftIntervals.reduce((s, i) => s + i, 0) / leftIntervals.length;
          const rightMean = rightIntervals.reduce((s, i) => s + i, 0) / rightIntervals.length;
          leftRightTimingDiff = Math.abs(leftMean - rightMean) / ((leftMean + rightMean) / 2) * 100;
        }
        
        // Phase coordination index
        const stepIntervals: number[] = [];
        for (let i = 1; i < timestamps.length; i++) {
          stepIntervals.push(timestamps[i] - timestamps[i - 1]);
        }
        if (stepIntervals.length >= 4) {
          const intervalMean = stepIntervals.reduce((s, i) => s + i, 0) / stepIntervals.length;
          const intervalSD = Math.sqrt(
            stepIntervals.reduce((s, i) => s + Math.pow(i - intervalMean, 2), 0) / stepIntervals.length
          );
          phaseCoordinationIndex = (intervalSD / intervalMean) * 100;
        }
      }
    }
    
    // Turn detection (from ML acceleration pattern changes)
    let turnDetected = false;
    let estimatedTurnDuration = 0;
    let estimatedTurnVelocity = 0;
    
    if (readings.length > 60) {
      const recentML = readings.slice(-60).map(r => r.x);
      const mlRange = Math.max(...recentML) - Math.min(...recentML);
      
      // High ML range suggests turning
      if (mlRange > 1.5) {
        turnDetected = true;
        estimatedTurnDuration = 1.0; // Approximate
        estimatedTurnVelocity = 90 / estimatedTurnDuration; // Rough estimate
      }
    }
    
    // Gait initiation delay
    const gaitInitiationDelay = gaitStartedRef.current !== null ? gaitStartedRef.current / 1000 : 0;

    setLiveMetrics({
      cadence: stepMetrics.cadence,
      speed,
      stepLength: estimatedStepLength,
      strideLength: estimatedStepLength * 2,
      walkDistance,
      stepTimeVariability: stepMetrics.stepTimeCV,
      walkingAsymmetry,
      leftRightTimingDiff,
      phaseCoordinationIndex,
      verticalRMS,
      anteroposteriorRMS,
      mediolateralRMS,
      mediolateralSwayIndex,
      harmonicRatio,
      stepRegularity,
      turnDetected,
      estimatedTurnDuration,
      estimatedTurnVelocity,
      gaitInitiationDelay,
    });
  }, []);

  // Start countdown before recording
  const startWithCountdown = async () => {
    console.log('[GaitRecord] Starting countdown...');
    
    // iOS requires permission request on user gesture
    if (hasPermission === null) {
      console.log('[GaitRecord] Requesting iOS permission...');
      const granted = await requestPermission();
      if (!granted) {
        console.log('[GaitRecord] Permission not granted, aborting');
        return;
      }
    }
    
    if (hasPermission === false) {
      toast.error('Motion sensor not available. Please enable motion access in your device settings.');
      return;
    }

    setCountdownActive(true);
    setCountdownValue(10);
    
    // Countdown sequence
    playCountdownBeep(false);
    
    const countdownInterval = setInterval(() => {
      setCountdownValue(prev => {
        if (prev <= 1) {
          clearInterval(countdownInterval);
          setCountdownActive(false);
          playCountdownBeep(true); // GO beep
          actualStartRecording();
          return 0;
        }
        playCountdownBeep(false);
        return prev - 1;
      });
    }, 1000);
  };

  const actualStartRecording = () => {
    // Reset all state
    console.log('[GaitRecord] Resetting state and starting...');
    gravityFilterRef.current = new GravityFilter(0.95);
    rawReadingsRef.current = [];
    correctedReadingsRef.current = [];
    gaitBandTrendRef.current = [];
    tremorBandTrendRef.current = [];
    peakIndicesRef.current = [];
    stepTimestampsRef.current = [];
    gaitStartedRef.current = null;
    hasMotionDataRef.current = false;
    setHasMotionData(false);
    setStepCount(0);
    setRecordingTime(0);
    setCanSave(false);
    setLiveMetrics({
      cadence: 0, speed: 0, stepLength: 0, strideLength: 0, walkDistance: 0,
      stepTimeVariability: 0, walkingAsymmetry: 0, leftRightTimingDiff: 0,
      phaseCoordinationIndex: 0, verticalRMS: 0, anteroposteriorRMS: 0,
      mediolateralRMS: 0, mediolateralSwayIndex: 0, harmonicRatio: 0,
      stepRegularity: 0, turnDetected: false, estimatedTurnDuration: 0,
      estimatedTurnVelocity: 0, gaitInitiationDelay: 0,
    });
    setGaitBandPower(0);
    setTremorBandPower(0);
    setAnalysisComplete(false);
    setTargetSettingsOpen(false); // Close settings when recording starts
    targetReachedRef.current = false; // Reset target reached flag
    lastAnnouncedMilestoneRef.current = 0; // Reset voice milestones
    setStairMetrics(null); // Reset stair metrics

    startTimeRef.current = Date.now();
    setIsRecording(true);

    // Add event listener
    console.log('[GaitRecord] Adding devicemotion event listener');
    window.addEventListener('devicemotion', handleMotionEvent);

    // Timeout warning if no data received
    firstSampleTimeoutRef.current = setTimeout(() => {
      console.log('[GaitRecord] No motion data received after 3 seconds');
      toast.error('No motion data detected. Ensure you\'re using a mobile device with motion sensors enabled.');
    }, 3000);

    timerRef.current = setInterval(() => {
      setRecordingTime(t => t + 1);
    }, 1000);

    analysisIntervalRef.current = setInterval(runAnalysis, 500);

    toast.success('Recording started - start walking!');
  };

  const startRecording = async () => {
    console.log('[GaitRecord] Starting recording, permission status:', hasPermission);
    
    // iOS requires permission request on user gesture
    if (hasPermission === null) {
      console.log('[GaitRecord] Requesting iOS permission...');
      const granted = await requestPermission();
      if (!granted) {
        console.log('[GaitRecord] Permission not granted, aborting');
        return;
      }
    }
    
    if (hasPermission === false) {
      toast.error('Motion sensor not available. Please enable motion access in your device settings.');
      return;
    }

    actualStartRecording();
  };

  const stopRecording = () => {
    setIsRecording(false);
    window.removeEventListener('devicemotion', handleMotionEvent);

    if (firstSampleTimeoutRef.current) {
      clearTimeout(firstSampleTimeoutRef.current);
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    if (analysisIntervalRef.current) {
      clearInterval(analysisIntervalRef.current);
    }

    // Allow saving with any amount of data (minimum 10 samples)
    if (correctedReadingsRef.current.length >= 10) {
      setCanSave(true);
      // Auto-analysis when recording stops
      setIsAnalysing(true);
      runAnalysis();
      
      // Run stair detection
      const stairAnalysis = analyzeStairClimbing(correctedReadingsRef.current, SAMPLE_RATE);
      if (stairAnalysis.hasStairClimbing) {
        setStairMetrics(stairAnalysis.metrics);
        toast.info(`Stair climbing detected: ${stairAnalysis.summary}`);
      } else {
        setStairMetrics(null);
      }
      
      setIsAnalysing(false);
      setAnalysisComplete(true);
      
      const duration = recordingTime;
      const durationText = duration < 60 
        ? `${duration} second${duration !== 1 ? 's' : ''}` 
        : `${Math.floor(duration / 60)} min ${duration % 60} sec`;
      
      if (duration < 30) {
        toast.warning(`Short recording: ${durationText} captured. Results may have limited accuracy.`);
      } else {
        toast.success(`Recording complete: ${stepCount} steps in ${durationText}`);
      }
    } else {
      toast.error('Recording too short - need at least a few samples');
    }
  };

  const saveSession = () => {
    const readings = correctedReadingsRef.current;
    const mags = readings.map(r => r.magnitude);
    const spec = computeMagnitudeSpectrum(mags, SAMPLE_RATE, {
      nfft: 256,
      window: 'hann',
      removeMean: true,
      maxHz: 10,
    });
    const dominant = findDominantFrequency(spec, { min: 0.5, max: 5 });

    const metrics: Partial<GaitSessionMetrics> = {
      cadence: liveMetrics.cadence,
      stepTimeVariability: liveMetrics.stepTimeVariability,
      walkingSpeed: liveMetrics.speed,
      stepLength: liveMetrics.stepLength,
      strideLength: liveMetrics.strideLength,
      walkDistance: liveMetrics.walkDistance,
      walkingAsymmetry: liveMetrics.walkingAsymmetry,
      leftRightTimingAsymmetry: liveMetrics.leftRightTimingDiff,
      phaseCoordinationIndex: liveMetrics.phaseCoordinationIndex,
      verticalRMS: liveMetrics.verticalRMS,
      anteroposteriorRMS: liveMetrics.anteroposteriorRMS,
      mediolateralRMS: liveMetrics.mediolateralRMS,
      mediolateralSwayIndex: liveMetrics.mediolateralSwayIndex,
      harmonicRatio: liveMetrics.harmonicRatio,
      stepRegularity: liveMetrics.stepRegularity,
      turnDuration: liveMetrics.estimatedTurnDuration,
      turnAngularVelocity: liveMetrics.estimatedTurnVelocity,
      gaitInitiationTime: liveMetrics.gaitInitiationDelay,
    };

    const sessionId = addSession({
      patientId,
      patientName,
      timestamp: new Date(startTimeRef.current),
      durationSeconds: recordingTime,
      type: 'quick',
      archived: false,
      rawReadings: rawReadingsRef.current,
      correctedReadings: readings,
      gaitBandTrend: gaitBandTrendRef.current,
      tremorBandTrend: tremorBandTrendRef.current,
      metrics,
      stepCount,
      peakIndices: peakIndicesRef.current,
      finalSpectrum: spec,
      dominantFrequency: dominant?.frequency,
    });

    toast.success('Session saved!');
    setCanSave(false);
    onSessionSaved?.(sessionId);
    
    setRecordingTime(0);
    setStepCount(0);
  };

  const resetRecording = () => {
    rawReadingsRef.current = [];
    correctedReadingsRef.current = [];
    gaitBandTrendRef.current = [];
    tremorBandTrendRef.current = [];
    peakIndicesRef.current = [];
    stepTimestampsRef.current = [];
    gaitStartedRef.current = null;
    setHasMotionData(false);
    setStepCount(0);
    setRecordingTime(0);
    setCanSave(false);
    setLiveMetrics({
      cadence: 0, speed: 0, stepLength: 0, strideLength: 0, walkDistance: 0,
      stepTimeVariability: 0, walkingAsymmetry: 0, leftRightTimingDiff: 0,
      phaseCoordinationIndex: 0, verticalRMS: 0, anteroposteriorRMS: 0,
      mediolateralRMS: 0, mediolateralSwayIndex: 0, harmonicRatio: 0,
      stepRegularity: 0, turnDetected: false, estimatedTurnDuration: 0,
      estimatedTurnVelocity: 0, gaitInitiationDelay: 0,
    });
    setGaitBandPower(0);
    setTremorBandPower(0);
    setAnalysisComplete(false);
    targetReachedRef.current = false;
    lastAnnouncedMilestoneRef.current = 0;
    setStairMetrics(null);
  };

  // Effect to play sound, notify, and announce voice milestones when target distance progress
  useEffect(() => {
    if (!isRecording || !targetDistanceEnabled) return;
    
    // Check voice milestones
    checkDistanceMilestones(liveMetrics.walkDistance);
    
    // Check target reached
    if (
      liveMetrics.walkDistance >= targetDistance && 
      !targetReachedRef.current
    ) {
      targetReachedRef.current = true;
      playTargetReachedSound();
      
      // Haptic feedback
      if (navigator.vibrate) {
        navigator.vibrate([100, 50, 100, 50, 100]);
      }
      
      toast.success(`🎯 Target of ${targetDistance}m reached!`, {
        description: `You can continue walking or stop the recording.`
      });
    }
  }, [isRecording, targetDistanceEnabled, liveMetrics.walkDistance, targetDistance, playTargetReachedSound, checkDistanceMilestones]);

  const formatTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTimeDetailed = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return mins > 0 ? `${mins} min ${secs} sec` : `${secs} sec`;
  };

  const generateShareableReport = () => {
    const report = {
      timestamp: new Date().toISOString(),
      testDuration: formatTimeDetailed(recordingTime),
      durationSeconds: recordingTime,
      patientName: patientName || 'Unknown',
      patientId: patientId || 'N/A',
      stepCount,
      metrics: {
        basic: {
          cadence: liveMetrics.cadence.toFixed(1),
          speed: liveMetrics.speed.toFixed(2),
          stepLength: liveMetrics.stepLength.toFixed(2),
          strideLength: liveMetrics.strideLength.toFixed(2),
          walkDistance: liveMetrics.walkDistance.toFixed(1),
          stepTimeVariability: liveMetrics.stepTimeVariability.toFixed(1),
        },
        symmetry: {
          walkingAsymmetry: liveMetrics.walkingAsymmetry.toFixed(1),
          leftRightTimingDiff: liveMetrics.leftRightTimingDiff.toFixed(1),
          phaseCoordinationIndex: liveMetrics.phaseCoordinationIndex.toFixed(1),
        },
        stability: {
          verticalRMS: liveMetrics.verticalRMS.toFixed(3),
          anteroposteriorRMS: liveMetrics.anteroposteriorRMS.toFixed(3),
          mediolateralRMS: liveMetrics.mediolateralRMS.toFixed(3),
          mediolateralSwayIndex: liveMetrics.mediolateralSwayIndex.toFixed(3),
          harmonicRatio: liveMetrics.harmonicRatio.toFixed(2),
          stepRegularity: liveMetrics.stepRegularity.toFixed(2),
        },
        turning: {
          turnDetected: liveMetrics.turnDetected,
          turnDuration: liveMetrics.estimatedTurnDuration.toFixed(2),
          turnVelocity: liveMetrics.estimatedTurnVelocity.toFixed(1),
          gaitInitiationDelay: (liveMetrics.gaitInitiationDelay * 1000).toFixed(0),
        },
        bandPower: {
          gait: gaitBandPower.toFixed(4),
          tremor: tremorBandPower.toFixed(4),
        },
        stairClimbing: stairMetrics ? {
          ascentSteps: stairMetrics.totalAscentSteps,
          ascentSpeed: stairMetrics.ascentSpeed.toFixed(2),
          descentSteps: stairMetrics.totalDescentSteps,
          descentSpeed: stairMetrics.descentSpeed.toFixed(2),
        } : null,
      }
    };
    return report;
  };

  const copyMetricsToClipboard = async () => {
    const report = generateShareableReport();
    const durationCaveat = report.durationSeconds < 30 
      ? '\n⚠️ NOTE: Short recording duration - results may have limited accuracy.\n' 
      : '';
    
    const text = `
GAIT ANALYSIS REPORT
====================
Patient: ${report.patientName} (${report.patientId})
Time: ${new Date(report.timestamp).toLocaleString()}
Test Duration: ${report.testDuration}
Steps: ${report.stepCount}
${durationCaveat}
BASIC METRICS
• Cadence: ${report.metrics.basic.cadence} steps/min
• Speed: ${report.metrics.basic.speed} m/s
• Step Length: ${report.metrics.basic.stepLength} m
• Stride Length: ${report.metrics.basic.strideLength} m
• Distance: ${report.metrics.basic.walkDistance} m
• Step CV: ${report.metrics.basic.stepTimeVariability}%

SYMMETRY
• Walking Asymmetry: ${report.metrics.symmetry.walkingAsymmetry}%
• L-R Timing Diff: ${report.metrics.symmetry.leftRightTimingDiff}%
• Phase Coordination: ${report.metrics.symmetry.phaseCoordinationIndex}%

STABILITY
• Vertical RMS: ${report.metrics.stability.verticalRMS} m/s²
• ML Sway Index: ${report.metrics.stability.mediolateralSwayIndex}
• Harmonic Ratio: ${report.metrics.stability.harmonicRatio}
• Step Regularity: ${report.metrics.stability.stepRegularity}

TURNING
• Turn Detected: ${report.metrics.turning.turnDetected ? 'Yes' : 'No'}
• Gait Init Delay: ${report.metrics.turning.gaitInitiationDelay} ms

BAND POWER
• Gait (0.5-3 Hz): ${report.metrics.bandPower.gait}
• Tremor (3-8 Hz): ${report.metrics.bandPower.tremor}
${report.metrics.stairClimbing ? `
STAIR CLIMBING
• Ascent: ${report.metrics.stairClimbing.ascentSteps} steps (${report.metrics.stairClimbing.ascentSpeed} steps/s)
• Descent: ${report.metrics.stairClimbing.descentSteps} steps (${report.metrics.stairClimbing.descentSpeed} steps/s)
` : ''}
`.trim();
    
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Metrics copied to clipboard!');
    } catch {
      toast.error('Failed to copy');
    }
  };

  const copyJsonToClipboard = async () => {
    const report = generateShareableReport();
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      toast.success('JSON data copied to clipboard!');
    } catch {
      toast.error('Failed to copy');
    }
  };

  // Generate and download CSV file
  const downloadCSV = () => {
    const report = generateShareableReport();
    
    // Create CSV content with headers and values
    const csvRows: string[] = [];
    
    // Header info
    csvRows.push('GAIT ANALYSIS REPORT');
    csvRows.push(`Patient,${report.patientName}`);
    csvRows.push(`Patient ID,${report.patientId}`);
    csvRows.push(`Date/Time,${new Date(report.timestamp).toLocaleString()}`);
    csvRows.push(`Duration,${report.testDuration}`);
    csvRows.push(`Total Steps,${report.stepCount}`);
    csvRows.push('');
    
    // Basic Metrics
    csvRows.push('BASIC METRICS');
    csvRows.push('Metric,Value,Unit');
    csvRows.push(`Cadence,${report.metrics.basic.cadence},steps/min`);
    csvRows.push(`Speed,${report.metrics.basic.speed},m/s`);
    csvRows.push(`Step Length,${report.metrics.basic.stepLength},m`);
    csvRows.push(`Stride Length,${report.metrics.basic.strideLength},m`);
    csvRows.push(`Distance,${report.metrics.basic.walkDistance},m`);
    csvRows.push(`Step Time Variability,${report.metrics.basic.stepTimeVariability},%`);
    csvRows.push('');
    
    // Symmetry Metrics
    csvRows.push('SYMMETRY METRICS');
    csvRows.push('Metric,Value,Unit');
    csvRows.push(`Walking Asymmetry,${report.metrics.symmetry.walkingAsymmetry},%`);
    csvRows.push(`L-R Timing Difference,${report.metrics.symmetry.leftRightTimingDiff},%`);
    csvRows.push(`Phase Coordination Index,${report.metrics.symmetry.phaseCoordinationIndex},%`);
    csvRows.push('');
    
    // Stability Metrics
    csvRows.push('STABILITY METRICS');
    csvRows.push('Metric,Value,Unit');
    csvRows.push(`Vertical RMS,${report.metrics.stability.verticalRMS},m/s²`);
    csvRows.push(`Anteroposterior RMS,${report.metrics.stability.anteroposteriorRMS},m/s²`);
    csvRows.push(`Mediolateral RMS,${report.metrics.stability.mediolateralRMS},m/s²`);
    csvRows.push(`Mediolateral Sway Index,${report.metrics.stability.mediolateralSwayIndex},`);
    csvRows.push(`Harmonic Ratio,${report.metrics.stability.harmonicRatio},`);
    csvRows.push(`Step Regularity,${report.metrics.stability.stepRegularity},`);
    csvRows.push('');
    
    // Turning Metrics
    csvRows.push('TURNING METRICS');
    csvRows.push('Metric,Value,Unit');
    csvRows.push(`Turn Detected,${report.metrics.turning.turnDetected ? 'Yes' : 'No'},`);
    csvRows.push(`Turn Duration,${report.metrics.turning.turnDuration},s`);
    csvRows.push(`Turn Velocity,${report.metrics.turning.turnVelocity},°/s`);
    csvRows.push(`Gait Initiation Delay,${report.metrics.turning.gaitInitiationDelay},ms`);
    csvRows.push('');
    
    // Band Power
    csvRows.push('BAND POWER');
    csvRows.push('Band,Value');
    csvRows.push(`Gait (0.5-3 Hz),${report.metrics.bandPower.gait}`);
    csvRows.push(`Tremor (3-8 Hz),${report.metrics.bandPower.tremor}`);
    
    // Stair Climbing (if detected)
    if (report.metrics.stairClimbing) {
      csvRows.push('');
      csvRows.push('STAIR CLIMBING');
      csvRows.push('Metric,Value,Unit');
      csvRows.push(`Ascent Steps,${report.metrics.stairClimbing.ascentSteps},steps`);
      csvRows.push(`Ascent Speed,${report.metrics.stairClimbing.ascentSpeed},steps/s`);
      csvRows.push(`Descent Steps,${report.metrics.stairClimbing.descentSteps},steps`);
      csvRows.push(`Descent Speed,${report.metrics.stairClimbing.descentSpeed},steps/s`);
    }
    
    // Raw accelerometer data summary
    if (correctedReadingsRef.current.length > 0) {
      csvRows.push('');
      csvRows.push('RAW DATA SUMMARY');
      csvRows.push(`Total Samples,${correctedReadingsRef.current.length}`);
      csvRows.push(`Sample Rate,${SAMPLE_RATE},Hz`);
    }
    
    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `gait_analysis_${report.patientName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    toast.success('CSV file downloaded!');
  };

  // Download raw accelerometer data as CSV
  const downloadRawDataCSV = () => {
    if (correctedReadingsRef.current.length === 0) {
      toast.error('No raw data available');
      return;
    }
    
    const csvRows: string[] = [];
    csvRows.push('Timestamp,X (m/s²),Y (m/s²),Z (m/s²),Magnitude (m/s²)');
    
    correctedReadingsRef.current.forEach(reading => {
      csvRows.push(`${reading.timestamp},${reading.x.toFixed(6)},${reading.y.toFixed(6)},${reading.z.toFixed(6)},${reading.magnitude.toFixed(6)}`);
    });
    
    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `gait_raw_data_${new Date().toISOString().split('T')[0]}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    toast.success('Raw data CSV downloaded!');
  };

  // Email state
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);

  // Share via email (opens email client)
  const shareViaEmail = () => {
    const report = generateShareableReport();
    const durationCaveat = report.durationSeconds < 30 
      ? '\n⚠️ NOTE: Short recording duration - results may have limited accuracy.\n' 
      : '';
    
    const subject = encodeURIComponent(`Gait Analysis Report - ${report.patientName} - ${new Date(report.timestamp).toLocaleDateString()}`);
    
    const body = encodeURIComponent(`
GAIT ANALYSIS REPORT
====================
Patient: ${report.patientName} (${report.patientId})
Time: ${new Date(report.timestamp).toLocaleString()}
Test Duration: ${report.testDuration}
Steps: ${report.stepCount}
${durationCaveat}
BASIC METRICS
• Cadence: ${report.metrics.basic.cadence} steps/min
• Speed: ${report.metrics.basic.speed} m/s
• Step Length: ${report.metrics.basic.stepLength} m
• Stride Length: ${report.metrics.basic.strideLength} m
• Distance: ${report.metrics.basic.walkDistance} m
• Step CV: ${report.metrics.basic.stepTimeVariability}%

SYMMETRY
• Walking Asymmetry: ${report.metrics.symmetry.walkingAsymmetry}%
• L-R Timing Diff: ${report.metrics.symmetry.leftRightTimingDiff}%
• Phase Coordination: ${report.metrics.symmetry.phaseCoordinationIndex}%

STABILITY
• Vertical RMS: ${report.metrics.stability.verticalRMS} m/s²
• ML Sway Index: ${report.metrics.stability.mediolateralSwayIndex}
• Harmonic Ratio: ${report.metrics.stability.harmonicRatio}
• Step Regularity: ${report.metrics.stability.stepRegularity}

TURNING
• Turn Detected: ${report.metrics.turning.turnDetected ? 'Yes' : 'No'}
• Gait Init Delay: ${report.metrics.turning.gaitInitiationDelay} ms

BAND POWER
• Gait (0.5-3 Hz): ${report.metrics.bandPower.gait}
• Tremor (3-8 Hz): ${report.metrics.bandPower.tremor}
${report.metrics.stairClimbing ? `
STAIR CLIMBING
• Ascent: ${report.metrics.stairClimbing.ascentSteps} steps (${report.metrics.stairClimbing.ascentSpeed} steps/s)
• Descent: ${report.metrics.stairClimbing.descentSteps} steps (${report.metrics.stairClimbing.descentSpeed} steps/s)
` : ''}
---
Generated by GaitMetrics
`.trim());
    
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    toast.success('Opening email client...');
  };

  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotionEvent);
      if (timerRef.current) clearInterval(timerRef.current);
      if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
    };
  }, [handleMotionEvent]);

  const MetricBox = ({ label, value, unit, highlight }: { label: string; value: number; unit: string; highlight?: boolean }) => (
    <div className={`p-2 rounded-lg ${highlight ? 'bg-primary/10 border border-primary/30' : 'bg-muted/50'}`}>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</div>
      <div className={`text-lg font-bold ${highlight ? 'text-primary' : ''}`}>
        {value.toFixed(unit === 'steps' || unit === 'steps/min' ? 0 : 2)}
      </div>
      <div className="text-[10px] text-muted-foreground">{unit}</div>
    </div>
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Quick Gait Recording
          </CardTitle>
          <div className="flex items-center gap-2">
            {hasPermission === true && hasMotionData && (
              <Badge variant="outline" className="gap-1 text-xs">
                <CheckCircle2 className="h-3 w-3 text-green-500" />
                Streaming
              </Badge>
            )}
            {hasPermission === true && !hasMotionData && isRecording && (
              <Badge variant="outline" className="gap-1 text-xs">
                <AlertCircle className="h-3 w-3 text-yellow-500" />
                Waiting...
              </Badge>
            )}
            {hasPermission === false && (
              <Badge variant="destructive" className="gap-1 text-xs">
                <AlertCircle className="h-3 w-3" />
                Unavailable
              </Badge>
            )}
            {liveMetrics.turnDetected && (
              <Badge className="gap-1 text-xs bg-purple-500">
                <RotateCw className="h-3 w-3" />
                Turn
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Target Distance Settings */}
        {!isRecording && !countdownActive && (
          <Collapsible open={targetSettingsOpen} onOpenChange={setTargetSettingsOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="w-full justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4" />
                  Target Distance Mode
                  {targetDistanceEnabled && (
                    <Badge variant="secondary" className="text-xs">
                      {targetDistance}m
                    </Badge>
                  )}
                </div>
                <ChevronDown className={`h-4 w-4 transition-transform ${targetSettingsOpen ? 'rotate-180' : ''}`} />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3 space-y-3">
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" />
                  <Label htmlFor="target-enabled" className="text-sm font-medium cursor-pointer">
                    Enable target distance
                  </Label>
                </div>
                <Switch
                  id="target-enabled"
                  checked={targetDistanceEnabled}
                  onCheckedChange={setTargetDistanceEnabled}
                />
              </div>
              
              {targetDistanceEnabled && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="target-distance" className="text-sm whitespace-nowrap">
                      Target:
                    </Label>
                    <Input
                      id="target-distance"
                      type="number"
                      min={1}
                      max={1000}
                      value={targetDistance}
                      onChange={(e) => setTargetDistance(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-20 h-8 text-sm"
                    />
                    <span className="text-sm text-muted-foreground">meters</span>
                  </div>
                  
                  {/* Default presets */}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Quick Select:</Label>
                    <div className="flex flex-wrap gap-2">
                      {DEFAULT_PRESETS.map((preset) => (
                        <Button
                          key={preset}
                          variant={targetDistance === preset ? "default" : "outline"}
                          size="sm"
                          onClick={() => setTargetDistance(preset)}
                          className="h-7 px-2 text-xs"
                        >
                          {preset}m
                        </Button>
                      ))}
                    </div>
                  </div>
                  
                  {/* Custom presets */}
                  {customPresets.length > 0 && (
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Saved Protocols:</Label>
                      <div className="flex flex-wrap gap-2">
                        {customPresets.map((preset, index) => (
                          <div key={index} className="flex items-center gap-1">
                            <Button
                              variant={targetDistance === preset.distance ? "default" : "secondary"}
                              size="sm"
                              onClick={() => selectCustomPreset(preset)}
                              className="h-7 px-2 text-xs"
                            >
                              {preset.name} ({preset.distance}m)
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => deleteCustomPreset(index)}
                              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {/* Add custom preset */}
                  {showAddPreset ? (
                    <div className="flex items-center gap-2 p-2 rounded-lg bg-muted/50">
                      <Input
                        type="text"
                        placeholder="Protocol name (e.g., Clinic Hallway)"
                        value={newPresetName}
                        onChange={(e) => setNewPresetName(e.target.value)}
                        className="h-8 text-sm flex-1"
                        onKeyDown={(e) => e.key === 'Enter' && addCustomPreset()}
                      />
                      <Button size="sm" onClick={addCustomPreset} className="h-8 px-2 text-xs">
                        Save
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setShowAddPreset(false)} className="h-8 px-2 text-xs">
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setShowAddPreset(true)}
                      className="h-7 gap-1 text-xs"
                    >
                      <Plus className="h-3 w-3" />
                      Save as Protocol
                    </Button>
                  )}
                  
                  {/* Voice guidance toggle */}
                  <div className="flex items-center justify-between p-2 rounded-lg bg-muted/30">
                    <div className="flex items-center gap-2">
                      <Volume2 className="h-4 w-4 text-muted-foreground" />
                      <Label htmlFor="voice-guidance" className="text-xs cursor-pointer">
                        Voice Guidance (announces milestones)
                      </Label>
                    </div>
                    <Switch
                      id="voice-guidance"
                      checked={voiceGuidanceEnabled}
                      onCheckedChange={setVoiceGuidanceEnabled}
                    />
                  </div>
                  {voiceGuidanceEnabled && (
                    <p className="text-[10px] text-muted-foreground">
                      Voice will announce at 25%, 50%, 75%, 90% and when target is reached.
                    </p>
                  )}
                  
                  <p className="text-xs text-muted-foreground">
                    Recording will continue until you reach the target distance or stop manually. 
                    Audio cue will play when target is reached.
                  </p>
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
        
        {/* Target Distance Progress (during recording) */}
        {isRecording && targetDistanceEnabled && (
          <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">Target Progress</span>
              </div>
              <Badge 
                variant={liveMetrics.walkDistance >= targetDistance ? "default" : "secondary"}
                className={liveMetrics.walkDistance >= targetDistance ? "bg-green-500" : ""}
              >
                {liveMetrics.walkDistance.toFixed(1)} / {targetDistance}m
              </Badge>
            </div>
            <Progress 
              value={Math.min(100, (liveMetrics.walkDistance / targetDistance) * 100)} 
              className="h-3"
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{Math.min(100, (liveMetrics.walkDistance / targetDistance) * 100).toFixed(0)}% complete</span>
              {liveMetrics.walkDistance < targetDistance && liveMetrics.speed > 0 && (
                <span>
                  ~{Math.ceil((targetDistance - liveMetrics.walkDistance) / liveMetrics.speed)}s remaining
                </span>
              )}
              {liveMetrics.walkDistance >= targetDistance && (
                <span className="text-green-600 dark:text-green-400 font-medium">
                  ✓ Target reached!
                </span>
              )}
            </div>
          </div>
        )}

        {/* iOS Permission Notice */}
        {hasPermission === null && (
          <div className="p-3 rounded-lg bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-5 w-5 text-yellow-600 dark:text-yellow-400 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
                  iOS Motion Permission Required
                </p>
                <p className="text-xs text-yellow-700 dark:text-yellow-300 mt-1">
                  Tap "Start" below to grant motion sensor access. This is required for gait analysis on iOS devices.
                </p>
              </div>
            </div>
          </div>
        )}
        
        {/* Countdown Overlay */}
        {countdownActive && (
          <div className="fixed inset-0 z-50 bg-background/95 flex items-center justify-center animate-fade-in">
            <div className="text-center space-y-4">
              <div className="text-8xl font-bold text-primary animate-scale-in">
                {countdownValue}
              </div>
              <p className="text-xl text-muted-foreground">Get ready to walk...</p>
              <p className="text-sm text-muted-foreground">Recording will start automatically</p>
            </div>
          </div>
        )}
        
        {/* Recording Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {!isRecording && !countdownActive ? (
            <>
              <Button onClick={startWithCountdown} size="sm" className="gap-2">
                <Play className="h-4 w-4" />
                {hasPermission === null ? 'Grant & Start (10s countdown)' : 'Start (10s)'}
              </Button>
              <Button onClick={startRecording} size="sm" variant="outline" className="gap-2">
                <Play className="h-4 w-4" />
                Start Now
              </Button>
            </>
          ) : isRecording ? (
            <Button onClick={stopRecording} size="sm" variant="destructive" className="gap-2">
              <Square className="h-4 w-4" />
              Stop
            </Button>
          ) : null}
          {canSave && (
            <Button onClick={saveSession} size="sm" variant="secondary" className="gap-2">
              <Save className="h-4 w-4" />
              Save
            </Button>
          )}
          <Button onClick={resetRecording} size="sm" variant="outline" disabled={isRecording || countdownActive} className="gap-2">
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
          
          {/* Sensor Test & Live Monitor */}
          <SensorTest />
          <Button asChild size="sm" variant="outline" className="gap-2">
            <Link to="/sensor-live">
              <ExternalLink className="h-4 w-4" />
              Live Monitor
            </Link>
          </Button>
          
          {/* Analyse Now Button */}
          <Button 
            onClick={() => {
              if (correctedReadingsRef.current.length >= 10) {
                setIsAnalysing(true);
                runAnalysis();
                setTimeout(() => {
                  setIsAnalysing(false);
                  setAnalysisComplete(true);
                  toast.success('Analysis complete!');
                }, 300);
              } else {
                toast.error('Not enough data to analyse');
              }
            }} 
            size="sm" 
            variant={analysisComplete ? "secondary" : "default"}
            disabled={isRecording || countdownActive || correctedReadingsRef.current.length < 10}
            className="gap-2"
          >
            <BarChart3 className={`h-4 w-4 ${isAnalysing ? 'animate-pulse' : ''}`} />
            {isAnalysing ? 'Analysing...' : analysisComplete ? 'Re-analyse' : 'Analyse Now'}
          </Button>
          
          {/* Share Metrics Dialog */}
          <Dialog>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" className="gap-2" disabled={stepCount === 0}>
                <Share2 className="h-4 w-4" />
                Share
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Share2 className="h-5 w-5" />
                  Share Live Metrics
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-muted/50 border">
                  <div className="flex items-center gap-2 mb-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">Test Duration</span>
                  </div>
                  <p className="text-2xl font-bold">{formatTimeDetailed(recordingTime)}</p>
                  <p className="text-sm text-muted-foreground mt-1">{stepCount} steps detected</p>
                </div>
                
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="p-2 rounded bg-muted/30">
                    <span className="text-muted-foreground">Cadence:</span>
                    <span className="ml-1 font-medium">{liveMetrics.cadence.toFixed(0)} spm</span>
                  </div>
                  <div className="p-2 rounded bg-muted/30">
                    <span className="text-muted-foreground">Speed:</span>
                    <span className="ml-1 font-medium">{liveMetrics.speed.toFixed(2)} m/s</span>
                  </div>
                  <div className="p-2 rounded bg-muted/30">
                    <span className="text-muted-foreground">Asymmetry:</span>
                    <span className="ml-1 font-medium">{liveMetrics.walkingAsymmetry.toFixed(1)}%</span>
                  </div>
                  <div className="p-2 rounded bg-muted/30">
                    <span className="text-muted-foreground">Stability:</span>
                    <span className="ml-1 font-medium">{liveMetrics.harmonicRatio.toFixed(2)}</span>
                  </div>
                </div>

                {/* Copy Options */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Copy to Clipboard</h4>
                  <div className="flex gap-2">
                    <Button onClick={copyMetricsToClipboard} className="flex-1 gap-2" size="sm">
                      <Copy className="h-4 w-4" />
                      Copy Report
                    </Button>
                    <Button onClick={copyJsonToClipboard} variant="outline" className="flex-1 gap-2" size="sm">
                      <Copy className="h-4 w-4" />
                      Copy JSON
                    </Button>
                  </div>
                </div>

                {/* Download Options */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Download Files</h4>
                  <div className="flex gap-2">
                    <Button onClick={downloadCSV} variant="outline" className="flex-1 gap-2" size="sm">
                      <Download className="h-4 w-4" />
                      Summary CSV
                    </Button>
                    <Button onClick={downloadRawDataCSV} variant="outline" className="flex-1 gap-2" size="sm">
                      <Download className="h-4 w-4" />
                      Raw Data CSV
                    </Button>
                  </div>
                </div>

                {/* Share via Email */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Share</h4>
                  <Button onClick={shareViaEmail} variant="outline" className="w-full gap-2" size="sm">
                    <Mail className="h-4 w-4" />
                    Share via Email
                  </Button>
                </div>
                
                <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                  <p className="text-xs text-blue-700 dark:text-blue-300 mb-2">
                    <strong>Remote Viewing:</strong> Share JSON with another device
                  </p>
                  <ol className="text-xs text-blue-600 dark:text-blue-400 space-y-1 list-decimal list-inside">
                    <li>Copy JSON above</li>
                    <li>Send via messaging app or email</li>
                    <li>Open <code className="bg-blue-100 dark:bg-blue-900 px-1 rounded">/viewer</code> on viewing device</li>
                    <li>Paste JSON to see dashboard</li>
                  </ol>
                </div>
              </div>
            </DialogContent>
          </Dialog>
          
          <div className="ml-auto flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAudioEnabled(!audioEnabled)}
              className="h-7 px-2 text-xs"
              title={audioEnabled ? 'Disable audio feedback' : 'Enable audio feedback'}
            >
              {audioEnabled ? '🔊' : '🔇'}
            </Button>
            <Badge 
              variant="secondary" 
              className={`text-sm font-mono transition-all duration-150 ${stepPulse ? 'scale-110 bg-primary text-primary-foreground' : ''}`}
            >
              {stepCount} steps
            </Badge>
            <div className="text-xl font-mono font-bold flex items-center gap-1">
              <Clock className="h-4 w-4 text-muted-foreground" />
              {formatTime(recordingTime)}
            </div>
          </div>
        </div>

        {/* Recording Progress with Recommended Duration */}
        {isRecording && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                <span className="text-sm text-muted-foreground">Recording...</span>
              </div>
              {recordingTime < RECOMMENDED_DURATION && (
                <span className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {RECOMMENDED_DURATION - recordingTime}s to recommended
                </span>
              )}
              {recordingTime >= RECOMMENDED_DURATION && (
                <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" />
                  Recommended duration reached
                </span>
              )}
            </div>
            
            {/* Progress bar with milestone markers */}
            <div className="relative">
              <Progress 
                value={Math.min((recordingTime / 180) * 100, 100)} 
                className={`h-2 ${recordingTime >= RECOMMENDED_DURATION ? '[&>div]:bg-green-500' : ''}`}
              />
              {/* 30-second milestone marker */}
              <div 
                className="absolute top-0 h-2 w-0.5 bg-amber-500"
                style={{ left: `${(RECOMMENDED_DURATION / 180) * 100}%` }}
                title="Recommended minimum (30s)"
              />
            </div>
            
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>0s</span>
              <span className={`${recordingTime >= RECOMMENDED_DURATION ? 'text-green-600 font-medium' : 'text-amber-600'}`}>
                30s (min)
              </span>
              <span>1 min</span>
              <span>2 min</span>
              <span>3 min</span>
            </div>
          </div>
        )}

        {/* Analysis Summary Card */}
        {analysisComplete && !isRecording && (
          <Card className="border-primary/30 bg-primary/5">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" />
                Analysis Summary
                <Badge variant="outline" className="ml-auto text-xs">
                  {recordingTime < 60 
                    ? `${recordingTime}s recorded` 
                    : `${Math.floor(recordingTime / 60)}m ${recordingTime % 60}s recorded`}
                </Badge>
              </CardTitle>
              {recordingTime < 30 && (
                <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-1">
                  <AlertTriangle className="h-3 w-3" />
                  Short recording - results may have limited accuracy
                </p>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Key Findings */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Key Findings</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {/* Cadence Assessment */}
                  <div className={`p-2 rounded-lg flex items-start gap-2 ${
                    liveMetrics.cadence >= 100 && liveMetrics.cadence <= 120 
                      ? 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800' 
                      : liveMetrics.cadence >= 80 && liveMetrics.cadence < 100
                      ? 'bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800'
                      : 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800'
                  }`}>
                    {liveMetrics.cadence >= 100 && liveMetrics.cadence <= 120 ? (
                      <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                    ) : liveMetrics.cadence >= 80 ? (
                      <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="text-xs font-medium">Cadence: {liveMetrics.cadence.toFixed(0)} steps/min</p>
                      <p className="text-[10px] text-muted-foreground">
                        {liveMetrics.cadence >= 100 && liveMetrics.cadence <= 120 
                          ? 'Normal range (100-120 spm)' 
                          : liveMetrics.cadence >= 80 
                          ? 'Below optimal, consider intervention'
                          : 'Significantly reduced cadence'}
                      </p>
                    </div>
                  </div>

                  {/* Symmetry Assessment */}
                  <div className={`p-2 rounded-lg flex items-start gap-2 ${
                    liveMetrics.walkingAsymmetry < 10 
                      ? 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800' 
                      : liveMetrics.walkingAsymmetry < 20
                      ? 'bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800'
                      : 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800'
                  }`}>
                    {liveMetrics.walkingAsymmetry < 10 ? (
                      <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                    ) : liveMetrics.walkingAsymmetry < 20 ? (
                      <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="text-xs font-medium">Symmetry: {liveMetrics.walkingAsymmetry.toFixed(1)}% asymmetry</p>
                      <p className="text-[10px] text-muted-foreground">
                        {liveMetrics.walkingAsymmetry < 10 
                          ? 'Good bilateral symmetry' 
                          : liveMetrics.walkingAsymmetry < 20 
                          ? 'Mild asymmetry detected'
                          : 'Significant asymmetry - evaluate gait pattern'}
                      </p>
                    </div>
                  </div>

                  {/* Stability Assessment */}
                  <div className={`p-2 rounded-lg flex items-start gap-2 ${
                    liveMetrics.stepRegularity > 0.6 
                      ? 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800' 
                      : liveMetrics.stepRegularity > 0.3
                      ? 'bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800'
                      : 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800'
                  }`}>
                    {liveMetrics.stepRegularity > 0.6 ? (
                      <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                    ) : liveMetrics.stepRegularity > 0.3 ? (
                      <AlertTriangle className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="text-xs font-medium">Regularity: {(liveMetrics.stepRegularity * 100).toFixed(0)}%</p>
                      <p className="text-[10px] text-muted-foreground">
                        {liveMetrics.stepRegularity > 0.6 
                          ? 'Consistent step pattern' 
                          : liveMetrics.stepRegularity > 0.3 
                          ? 'Moderate variability in steps'
                          : 'High step-to-step variability'}
                      </p>
                    </div>
                  </div>

                  {/* Speed Assessment */}
                  <div className={`p-2 rounded-lg flex items-start gap-2 ${
                    liveMetrics.speed >= 1.0 
                      ? 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800' 
                      : liveMetrics.speed >= 0.6
                      ? 'bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800'
                      : 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800'
                  }`}>
                    {liveMetrics.speed >= 1.0 ? (
                      <TrendingUp className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                    ) : liveMetrics.speed >= 0.6 ? (
                      <Minus className="h-4 w-4 text-yellow-600 mt-0.5 shrink-0" />
                    ) : (
                      <TrendingDown className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="text-xs font-medium">Speed: {liveMetrics.speed.toFixed(2)} m/s</p>
                      <p className="text-[10px] text-muted-foreground">
                        {liveMetrics.speed >= 1.0 
                          ? 'Normal walking speed' 
                          : liveMetrics.speed >= 0.6 
                          ? 'Reduced walking speed'
                          : 'Slow gait - fall risk indicator'}
                      </p>
                    </div>
                  </div>
                  </div>
                  
                  {/* Stair Climbing Analysis */}
                  {stairMetrics && (stairMetrics.totalAscentSteps > 0 || stairMetrics.totalDescentSteps > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
                      {stairMetrics.totalAscentSteps > 0 && (
                        <div className="p-2 rounded-lg flex items-start gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                          <ArrowUp className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-medium">Stair Ascent: {stairMetrics.totalAscentSteps} steps</p>
                            <p className="text-[10px] text-muted-foreground">
                              Speed: {stairMetrics.ascentSpeed.toFixed(2)} steps/s ({stairMetrics.ascentEvents.length} event{stairMetrics.ascentEvents.length !== 1 ? 's' : ''})
                            </p>
                          </div>
                        </div>
                      )}
                      {stairMetrics.totalDescentSteps > 0 && (
                        <div className="p-2 rounded-lg flex items-start gap-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                          <ArrowDown className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-medium">Stair Descent: {stairMetrics.totalDescentSteps} steps</p>
                            <p className="text-[10px] text-muted-foreground">
                              Speed: {stairMetrics.descentSpeed.toFixed(2)} steps/s ({stairMetrics.descentEvents.length} event{stairMetrics.descentEvents.length !== 1 ? 's' : ''})
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

              {/* Trend Comparison */}
              {avgPreviousMetrics && previousSessions.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Trend vs Previous {previousSessions.length} Session{previousSessions.length > 1 ? 's' : ''}
                  </h4>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {/* Cadence Trend */}
                    <div className="p-2 rounded-lg bg-muted/50 border">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Cadence</span>
                        {liveMetrics.cadence > avgPreviousMetrics.cadence * 1.05 ? (
                          <TrendingUp className="h-3 w-3 text-green-500" />
                        ) : liveMetrics.cadence < avgPreviousMetrics.cadence * 0.95 ? (
                          <TrendingDown className="h-3 w-3 text-red-500" />
                        ) : (
                          <Minus className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                      <p className="text-xs font-medium">
                        {liveMetrics.cadence.toFixed(0)} vs {avgPreviousMetrics.cadence.toFixed(0)}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {((liveMetrics.cadence - avgPreviousMetrics.cadence) / avgPreviousMetrics.cadence * 100).toFixed(1)}% change
                      </p>
                    </div>

                    {/* Speed Trend */}
                    <div className="p-2 rounded-lg bg-muted/50 border">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Speed</span>
                        {liveMetrics.speed > avgPreviousMetrics.speed * 1.05 ? (
                          <TrendingUp className="h-3 w-3 text-green-500" />
                        ) : liveMetrics.speed < avgPreviousMetrics.speed * 0.95 ? (
                          <TrendingDown className="h-3 w-3 text-red-500" />
                        ) : (
                          <Minus className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                      <p className="text-xs font-medium">
                        {liveMetrics.speed.toFixed(2)} vs {avgPreviousMetrics.speed.toFixed(2)} m/s
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {avgPreviousMetrics.speed > 0 ? ((liveMetrics.speed - avgPreviousMetrics.speed) / avgPreviousMetrics.speed * 100).toFixed(1) : '0'}% change
                      </p>
                    </div>

                    {/* Step Length Trend */}
                    <div className="p-2 rounded-lg bg-muted/50 border">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Step Length</span>
                        {liveMetrics.stepLength > avgPreviousMetrics.stepLength * 1.05 ? (
                          <TrendingUp className="h-3 w-3 text-green-500" />
                        ) : liveMetrics.stepLength < avgPreviousMetrics.stepLength * 0.95 ? (
                          <TrendingDown className="h-3 w-3 text-red-500" />
                        ) : (
                          <Minus className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                      <p className="text-xs font-medium">
                        {liveMetrics.stepLength.toFixed(2)} vs {avgPreviousMetrics.stepLength.toFixed(2)} m
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {avgPreviousMetrics.stepLength > 0 ? ((liveMetrics.stepLength - avgPreviousMetrics.stepLength) / avgPreviousMetrics.stepLength * 100).toFixed(1) : '0'}% change
                      </p>
                    </div>

                    {/* Asymmetry Trend (lower is better) */}
                    <div className="p-2 rounded-lg bg-muted/50 border">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Asymmetry</span>
                        {liveMetrics.walkingAsymmetry < avgPreviousMetrics.walkingAsymmetry * 0.95 ? (
                          <TrendingUp className="h-3 w-3 text-green-500" />
                        ) : liveMetrics.walkingAsymmetry > avgPreviousMetrics.walkingAsymmetry * 1.05 ? (
                          <TrendingDown className="h-3 w-3 text-red-500" />
                        ) : (
                          <Minus className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                      <p className="text-xs font-medium">
                        {liveMetrics.walkingAsymmetry.toFixed(1)} vs {avgPreviousMetrics.walkingAsymmetry.toFixed(1)}%
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {avgPreviousMetrics.walkingAsymmetry > 0 ? ((liveMetrics.walkingAsymmetry - avgPreviousMetrics.walkingAsymmetry) / avgPreviousMetrics.walkingAsymmetry * 100).toFixed(1) : '0'}% change
                      </p>
                    </div>
                  </div>
                  {lastSession && (
                    <p className="text-[10px] text-muted-foreground">
                      Last session: {new Date(lastSession.timestamp).toLocaleDateString()}
                    </p>
                  )}
                </div>
              )}

              {/* Recommendations */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Recommendations</h4>
                <div className="p-3 rounded-lg bg-muted/50 space-y-1.5">
                  {liveMetrics.speed < 0.6 && (
                    <p className="text-xs flex items-start gap-2">
                      <span className="text-primary">•</span>
                      Consider balance and strength training to improve walking speed
                    </p>
                  )}
                  {liveMetrics.walkingAsymmetry >= 15 && (
                    <p className="text-xs flex items-start gap-2">
                      <span className="text-primary">•</span>
                      Evaluate for underlying musculoskeletal or neurological causes of asymmetry
                    </p>
                  )}
                  {liveMetrics.stepRegularity < 0.4 && (
                    <p className="text-xs flex items-start gap-2">
                      <span className="text-primary">•</span>
                      Rhythmic auditory cueing may help improve step regularity
                    </p>
                  )}
                  {liveMetrics.cadence < 90 && (
                    <p className="text-xs flex items-start gap-2">
                      <span className="text-primary">•</span>
                      Metronome-paced walking exercises may help increase cadence
                    </p>
                  )}
                  {liveMetrics.mediolateralSwayIndex > 0.3 && (
                    <p className="text-xs flex items-start gap-2">
                      <span className="text-primary">•</span>
                      Elevated lateral sway detected - assess balance and consider assistive devices
                    </p>
                  )}
                  {liveMetrics.speed >= 1.0 && liveMetrics.walkingAsymmetry < 10 && liveMetrics.stepRegularity > 0.6 && (
                    <p className="text-xs flex items-start gap-2 text-green-700 dark:text-green-400">
                      <CheckCircle2 className="h-3 w-3 mt-0.5 shrink-0" />
                      Gait parameters within normal limits. Continue current activity level.
                    </p>
                  )}
                  {stepCount < 20 && (
                    <p className="text-xs flex items-start gap-2 text-muted-foreground">
                      <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                      Limited data collected. Longer recording recommended for more accurate analysis.
                    </p>
                  )}
                </div>
              </div>
              
              {/* Generate Comprehensive Report Button */}
              <div className="pt-2 border-t">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => {
                    // Create a temporary session for the report
                    const tempSession: GaitSession = {
                      id: `quick-${Date.now()}`,
                      patientId: patientId || 'unknown',
                      patientName: patientName || 'Unknown Patient',
                      timestamp: new Date(startTimeRef.current),
                      durationSeconds: recordingTime,
                      type: 'quick',
                      archived: false,
                      rawReadings: rawReadingsRef.current,
                      correctedReadings: correctedReadingsRef.current,
                      gaitBandTrend: gaitBandTrendRef.current,
                      tremorBandTrend: tremorBandTrendRef.current,
                      metrics: {
                        cadence: liveMetrics.cadence,
                        stepTimeVariability: liveMetrics.stepTimeVariability,
                        walkingSpeed: liveMetrics.speed,
                        stepLength: liveMetrics.stepLength,
                        strideLength: liveMetrics.strideLength,
                        walkDistance: liveMetrics.walkDistance,
                        walkingAsymmetry: liveMetrics.walkingAsymmetry,
                        leftRightTimingAsymmetry: liveMetrics.leftRightTimingDiff,
                        phaseCoordinationIndex: liveMetrics.phaseCoordinationIndex,
                        verticalRMS: liveMetrics.verticalRMS,
                        anteroposteriorRMS: liveMetrics.anteroposteriorRMS,
                        mediolateralRMS: liveMetrics.mediolateralRMS,
                        mediolateralSwayIndex: liveMetrics.mediolateralSwayIndex,
                        harmonicRatio: liveMetrics.harmonicRatio,
                        stepRegularity: liveMetrics.stepRegularity,
                      },
                      stepCount,
                      peakIndices: peakIndicesRef.current,
                      finalSpectrum: [],
                    };
                    
                    generateComprehensiveReport({
                      patient: {
                        id: patientId || 'unknown',
                        name: patientName || 'Unknown Patient',
                        age: 0,
                        height: 170,
                        riskLevel: 'normal',
                      },
                      sessions: [tempSession],
                      stairMetrics: stairMetrics || undefined,
                      generatedAt: new Date(),
                    });
                    
                    toast.success('Comprehensive report generated!');
                  }}
                >
                  <FileText className="h-4 w-4" />
                  Download Comprehensive PDF Report
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <Tabs value={metricsTab} onValueChange={setMetricsTab} className="w-full">
          <TabsList className="grid w-full grid-cols-4 h-8">
            <TabsTrigger value="basic" className="text-xs gap-1">
              <Footprints className="h-3 w-3" />
              Basic
            </TabsTrigger>
            <TabsTrigger value="symmetry" className="text-xs gap-1">
              <Activity className="h-3 w-3" />
              Symmetry
            </TabsTrigger>
            <TabsTrigger value="stability" className="text-xs gap-1">
              <Scale className="h-3 w-3" />
              Stability
            </TabsTrigger>
            <TabsTrigger value="turning" className="text-xs gap-1">
              <RotateCw className="h-3 w-3" />
              Turning
            </TabsTrigger>
          </TabsList>

          <TabsContent value="basic" className="mt-3">
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              <MetricBox label="Cadence" value={liveMetrics.cadence} unit="steps/min" highlight />
              <MetricBox label="Speed" value={liveMetrics.speed} unit="m/s" highlight />
              <MetricBox label="Step Length" value={liveMetrics.stepLength} unit="m" />
              <MetricBox label="Stride" value={liveMetrics.strideLength} unit="m" />
              <MetricBox label="Distance" value={liveMetrics.walkDistance} unit="m" />
              <MetricBox label="Step CV" value={liveMetrics.stepTimeVariability} unit="%" />
            </div>
          </TabsContent>

          <TabsContent value="symmetry" className="mt-3">
            <div className="grid grid-cols-3 gap-2">
              <MetricBox label="Walking Asymmetry" value={liveMetrics.walkingAsymmetry} unit="%" highlight />
              <MetricBox label="L-R Timing Diff" value={liveMetrics.leftRightTimingDiff} unit="%" />
              <MetricBox label="Phase Coord Index" value={liveMetrics.phaseCoordinationIndex} unit="%" />
            </div>
          </TabsContent>

          <TabsContent value="stability" className="mt-3">
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              <MetricBox label="Vertical RMS" value={liveMetrics.verticalRMS} unit="m/s²" highlight />
              <MetricBox label="ML Sway Index" value={liveMetrics.mediolateralSwayIndex} unit="" highlight />
              <MetricBox label="Harmonic Ratio" value={liveMetrics.harmonicRatio} unit="" />
              <MetricBox label="AP RMS" value={liveMetrics.anteroposteriorRMS} unit="m/s²" />
              <MetricBox label="ML RMS" value={liveMetrics.mediolateralRMS} unit="m/s²" />
              <MetricBox label="Step Regularity" value={liveMetrics.stepRegularity} unit="" />
            </div>
          </TabsContent>

          <TabsContent value="turning" className="mt-3">
            <div className="grid grid-cols-3 gap-2">
              <MetricBox label="Turn Duration" value={liveMetrics.estimatedTurnDuration} unit="s" highlight={liveMetrics.turnDetected} />
              <MetricBox label="Turn Velocity" value={liveMetrics.estimatedTurnVelocity} unit="°/s" />
              <MetricBox label="Gait Init Delay" value={liveMetrics.gaitInitiationDelay * 1000} unit="ms" />
            </div>
            {liveMetrics.turnDetected && (
              <div className="mt-2 p-2 rounded bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800">
                <p className="text-xs text-purple-700 dark:text-purple-300">Turn detected in recent movement</p>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Band Power */}
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg border">
            <div className="text-[10px] text-muted-foreground">Gait Band (0.5-3 Hz)</div>
            <div className="text-lg font-bold text-primary">{gaitBandPower.toFixed(3)}</div>
          </div>
          <div className="p-2 rounded-lg border">
            <div className="text-[10px] text-muted-foreground">Tremor Band (3-8 Hz)</div>
            <div className="text-lg font-bold text-orange-500">{tremorBandPower.toFixed(3)}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
