import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Play, Square, Save, RotateCcw, Activity, AlertCircle, CheckCircle2 } from 'lucide-react';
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

const SAMPLE_RATE = 60;
const PEAK_THRESHOLD = 0.8;
const MIN_PEAK_DISTANCE = 15;

interface QuickGaitRecordProps {
  onSessionSaved?: (sessionId: string) => void;
  patientId?: string;
  patientName?: string;
}

export function QuickGaitRecord({ onSessionSaved, patientId, patientName }: QuickGaitRecordProps) {
  const { addSession } = useGaitSessions();
  
  const [isRecording, setIsRecording] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [hasMotionData, setHasMotionData] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [stepCount, setStepCount] = useState(0);
  const [canSave, setCanSave] = useState(false);
  
  const [liveMetrics, setLiveMetrics] = useState({
    cadence: 0,
    speed: 0,
    verticalRMS: 0,
    asymmetry: 0,
  });
  
  const [gaitBandPower, setGaitBandPower] = useState(0);
  const [tremorBandPower, setTremorBandPower] = useState(0);
  
  const gravityFilterRef = useRef(new GravityFilter(0.95));
  const rawReadingsRef = useRef<AccelerometerReading[]>([]);
  const correctedReadingsRef = useRef<GravityCorrectedReading[]>([]);
  const gaitBandTrendRef = useRef<BandPowerPoint[]>([]);
  const tremorBandTrendRef = useRef<BandPowerPoint[]>([]);
  const peakIndicesRef = useRef<number[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analysisIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const firstSampleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supported = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
    if (!supported) {
      setHasPermission(false);
      return;
    }
    if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
      setHasPermission(null);
    } else {
      setHasPermission(true);
    }
  }, []);

  const requestPermission = async () => {
    try {
      if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
        const permission = await (DeviceMotionEvent as any).requestPermission();
        setHasPermission(permission === 'granted');
        if (permission !== 'granted') {
          toast.error('Motion sensor permission denied');
        }
      }
    } catch {
      toast.error('Failed to request motion permission');
      setHasPermission(false);
    }
  };

  const handleMotionEvent = useCallback((event: DeviceMotionEvent) => {
    const accel = event.accelerationIncludingGravity;
    if (!accel || accel.x === null || accel.y === null || accel.z === null) return;

    if (!hasMotionData) {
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

    // Detect steps
    if (correctedReadingsRef.current.length > 20) {
      const magnitudes = correctedReadingsRef.current.slice(-50).map(r => r.magnitude);
      const peaks = detectPeaks(magnitudes, PEAK_THRESHOLD, MIN_PEAK_DISTANCE);
      if (peaks.length > 0 && peaks[peaks.length - 1] > magnitudes.length - 5) {
        setStepCount(c => c + 1);
        peakIndicesRef.current.push(correctedReadingsRef.current.length - 1);
      }
    }
  }, [hasMotionData]);

  const runAnalysis = useCallback(() => {
    const readings = correctedReadingsRef.current;
    if (readings.length < 50) return;

    const mags = readings.map(r => r.magnitude);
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

    // Calculate live metrics
    const stepMetrics = calculateStepVariability(peakIndicesRef.current, SAMPLE_RATE);
    const verticalRMS = calculateRMS(readings.slice(-100).map(r => r.z));
    const mlRMS = calculateRMS(readings.slice(-100).map(r => r.x));
    
    // Estimate walking speed from cadence and step length (simplified)
    const estimatedStepLength = 0.4 + (stepMetrics.cadence / 100) * 0.2; // rough estimate
    const speed = (stepMetrics.cadence / 60) * estimatedStepLength;
    
    // Asymmetry from alternating peak amplitudes
    let asymmetry = 0;
    if (peakIndicesRef.current.length >= 4) {
      const recentPeaks = peakIndicesRef.current.slice(-10);
      const leftPeaks = recentPeaks.filter((_, i) => i % 2 === 0);
      const rightPeaks = recentPeaks.filter((_, i) => i % 2 === 1);
      const leftAvg = leftPeaks.length > 0 
        ? leftPeaks.reduce((s, idx) => s + mags[idx] || 0, 0) / leftPeaks.length 
        : 0;
      const rightAvg = rightPeaks.length > 0 
        ? rightPeaks.reduce((s, idx) => s + mags[idx] || 0, 0) / rightPeaks.length 
        : 0;
      if (leftAvg + rightAvg > 0) {
        asymmetry = Math.abs(leftAvg - rightAvg) / ((leftAvg + rightAvg) / 2) * 100;
      }
    }

    setLiveMetrics({
      cadence: stepMetrics.cadence,
      speed,
      verticalRMS,
      asymmetry,
    });
  }, []);

  const startRecording = async () => {
    if (hasPermission === null) {
      await requestPermission();
      return;
    }
    if (!hasPermission) {
      toast.error('Motion sensor not available');
      return;
    }

    // Reset
    gravityFilterRef.current = new GravityFilter(0.95);
    rawReadingsRef.current = [];
    correctedReadingsRef.current = [];
    gaitBandTrendRef.current = [];
    tremorBandTrendRef.current = [];
    peakIndicesRef.current = [];
    setHasMotionData(false);
    setStepCount(0);
    setRecordingTime(0);
    setCanSave(false);
    setLiveMetrics({ cadence: 0, speed: 0, verticalRMS: 0, asymmetry: 0 });
    setGaitBandPower(0);
    setTremorBandPower(0);

    startTimeRef.current = Date.now();
    setIsRecording(true);

    window.addEventListener('devicemotion', handleMotionEvent);

    firstSampleTimeoutRef.current = setTimeout(() => {
      toast.error('No motion data. Try on a mobile device.');
    }, 2000);

    timerRef.current = setInterval(() => {
      setRecordingTime(t => t + 1);
    }, 1000);

    analysisIntervalRef.current = setInterval(runAnalysis, 1000);

    toast.success('Recording started');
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

    if (correctedReadingsRef.current.length > 50) {
      setCanSave(true);
      runAnalysis();
      toast.success(`Recording complete: ${stepCount} steps`);
    } else {
      toast.error('Not enough data captured');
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
    const stepMetrics = calculateStepVariability(peakIndicesRef.current, SAMPLE_RATE);

    const metrics: Partial<GaitSessionMetrics> = {
      cadence: stepMetrics.cadence,
      stepTimeVariability: stepMetrics.stepTimeCV,
      walkingSpeed: liveMetrics.speed,
      walkingAsymmetry: liveMetrics.asymmetry,
      verticalRMS: calculateRMS(readings.map(r => r.z)),
      anteroposteriorRMS: calculateRMS(readings.map(r => r.y)),
      mediolateralRMS: calculateRMS(readings.map(r => r.x)),
      walkDistance: liveMetrics.speed * recordingTime,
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
    
    // Reset for next recording
    setRecordingTime(0);
    setStepCount(0);
    setLiveMetrics({ cadence: 0, speed: 0, verticalRMS: 0, asymmetry: 0 });
  };

  const resetRecording = () => {
    rawReadingsRef.current = [];
    correctedReadingsRef.current = [];
    gaitBandTrendRef.current = [];
    tremorBandTrendRef.current = [];
    peakIndicesRef.current = [];
    setHasMotionData(false);
    setStepCount(0);
    setRecordingTime(0);
    setCanSave(false);
    setLiveMetrics({ cadence: 0, speed: 0, verticalRMS: 0, asymmetry: 0 });
    setGaitBandPower(0);
    setTremorBandPower(0);
  };

  const formatTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotionEvent);
      if (timerRef.current) clearInterval(timerRef.current);
      if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
    };
  }, [handleMotionEvent]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Quick Gait Recording
          </CardTitle>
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
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Recording Controls */}
        <div className="flex items-center gap-2">
          {!isRecording ? (
            <Button onClick={startRecording} size="sm" className="gap-2">
              <Play className="h-4 w-4" />
              Start
            </Button>
          ) : (
            <Button onClick={stopRecording} size="sm" variant="destructive" className="gap-2">
              <Square className="h-4 w-4" />
              Stop
            </Button>
          )}
          {canSave && (
            <Button onClick={saveSession} size="sm" variant="secondary" className="gap-2">
              <Save className="h-4 w-4" />
              Save Session
            </Button>
          )}
          <Button
            onClick={resetRecording}
            size="sm"
            variant="outline"
            disabled={isRecording}
            className="gap-2"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
          <div className="ml-auto text-xl font-mono font-bold">
            {formatTime(recordingTime)}
          </div>
        </div>

        {/* Recording Progress */}
        {isRecording && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-sm text-muted-foreground">Recording...</span>
            </div>
            <Progress value={(recordingTime / 180) * 100} className="h-1" />
            <p className="text-xs text-muted-foreground">Target: 1-3 minutes</p>
          </div>
        )}

        {/* Live Metrics Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg bg-muted/50">
            <div className="text-xs text-muted-foreground">Steps</div>
            <div className="text-xl font-bold">{stepCount}</div>
          </div>
          <div className="p-3 rounded-lg bg-muted/50">
            <div className="text-xs text-muted-foreground">Cadence</div>
            <div className="text-xl font-bold">{liveMetrics.cadence.toFixed(0)}</div>
            <div className="text-xs text-muted-foreground">steps/min</div>
          </div>
          <div className="p-3 rounded-lg bg-muted/50">
            <div className="text-xs text-muted-foreground">Est. Speed</div>
            <div className="text-xl font-bold">{liveMetrics.speed.toFixed(2)}</div>
            <div className="text-xs text-muted-foreground">m/s</div>
          </div>
          <div className="p-3 rounded-lg bg-muted/50">
            <div className="text-xs text-muted-foreground">Asymmetry</div>
            <div className="text-xl font-bold">{liveMetrics.asymmetry.toFixed(1)}</div>
            <div className="text-xs text-muted-foreground">%</div>
          </div>
        </div>

        {/* Band Power */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 rounded-lg border">
            <div className="text-xs text-muted-foreground">Gait Band (0.5-3 Hz)</div>
            <div className="text-lg font-bold text-primary">{gaitBandPower.toFixed(3)}</div>
          </div>
          <div className="p-3 rounded-lg border">
            <div className="text-xs text-muted-foreground">Tremor Band (3-8 Hz)</div>
            <div className="text-lg font-bold text-orange-500">{tremorBandPower.toFixed(3)}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
