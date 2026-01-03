import { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Activity,
  Play,
  Square,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Smartphone,
  Waves,
  Info,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { TremorReading, TremorAnalysis } from '@/types/assessment';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

type RecordingPhase = 'ready' | 'countdown' | 'recording' | 'analyzing' | 'completed';

const RECORDING_DURATION = 30; // seconds
const SAMPLE_RATE = 60; // Hz

const TremorAssessment = () => {
  const { toast } = useToast();
  const [phase, setPhase] = useState<RecordingPhase>('ready');
  const [countdown, setCountdown] = useState(3);
  const [timeRemaining, setTimeRemaining] = useState(RECORDING_DURATION);
  const [readings, setReadings] = useState<TremorReading[]>([]);
  const [analysis, setAnalysis] = useState<TremorAnalysis | null>(null);
  const [hasMotionPermission, setHasMotionPermission] = useState<boolean | null>(null);

  const recordingRef = useRef<boolean>(false);
  const readingsRef = useRef<TremorReading[]>([]);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Check if DeviceMotion is available
  useEffect(() => {
    if ('DeviceMotionEvent' in window) {
      // @ts-ignore - requestPermission is not in TypeScript types
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        // iOS 13+ requires permission
        setHasMotionPermission(null);
      } else {
        setHasMotionPermission(true);
      }
    } else {
      setHasMotionPermission(false);
    }
  }, []);

  const requestMotionPermission = async () => {
    try {
      // @ts-ignore
      const permission = await DeviceMotionEvent.requestPermission();
      setHasMotionPermission(permission === 'granted');
      if (permission !== 'granted') {
        toast({
          title: 'Permission Denied',
          description: 'Motion sensor access is required for tremor detection.',
          variant: 'destructive',
        });
      }
    } catch (error) {
      console.error('Error requesting motion permission:', error);
      setHasMotionPermission(false);
    }
  };

  const handleMotionEvent = useCallback((event: DeviceMotionEvent) => {
    if (!recordingRef.current) return;

    const acceleration = event.accelerationIncludingGravity;
    if (!acceleration) return;

    const x = acceleration.x || 0;
    const y = acceleration.y || 0;
    const z = acceleration.z || 0;
    const magnitude = Math.sqrt(x * x + y * y + z * z);

    const reading: TremorReading = {
      timestamp: Date.now(),
      x,
      y,
      z,
      magnitude,
    };

    readingsRef.current.push(reading);
  }, []);

  const startRecording = async () => {
    // Request permission if needed (iOS)
    if (hasMotionPermission === null) {
      await requestMotionPermission();
      return;
    }

    if (!hasMotionPermission) {
      toast({
        title: 'Motion Not Available',
        description: 'Your device does not support motion sensors.',
        variant: 'destructive',
      });
      return;
    }

    // Start countdown
    setPhase('countdown');
    setCountdown(3);

    let count = 3;
    const countdownInterval = setInterval(() => {
      count--;
      setCountdown(count);
      if (count === 0) {
        clearInterval(countdownInterval);
        beginRecording();
      }
    }, 1000);
  };

  const beginRecording = () => {
    setPhase('recording');
    setTimeRemaining(RECORDING_DURATION);
    readingsRef.current = [];
    recordingRef.current = true;

    // Add motion listener
    window.addEventListener('devicemotion', handleMotionEvent);

    // Timer for recording duration
    intervalRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          stopRecording();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const stopRecording = useCallback(() => {
    recordingRef.current = false;
    window.removeEventListener('devicemotion', handleMotionEvent);

    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    setReadings([...readingsRef.current]);
    setPhase('analyzing');

    // Analyze the data
    setTimeout(() => {
      analyzeReadings(readingsRef.current);
    }, 1000);
  }, [handleMotionEvent]);

  const analyzeReadings = (data: TremorReading[]) => {
    if (data.length === 0) {
      setPhase('ready');
      toast({
        title: 'No Data',
        description: 'No motion data was recorded. Please try again.',
        variant: 'destructive',
      });
      return;
    }

    // Calculate statistics
    const magnitudes = data.map((r) => r.magnitude);
    const avgMagnitude = magnitudes.reduce((a, b) => a + b, 0) / magnitudes.length;
    const peakMagnitude = Math.max(...magnitudes);

    // Simple frequency estimation using zero crossings
    const detrended = magnitudes.map((m) => m - avgMagnitude);
    let zeroCrossings = 0;
    for (let i = 1; i < detrended.length; i++) {
      if ((detrended[i] >= 0 && detrended[i - 1] < 0) || (detrended[i] < 0 && detrended[i - 1] >= 0)) {
        zeroCrossings++;
      }
    }

    const durationSeconds = (data[data.length - 1].timestamp - data[0].timestamp) / 1000;
    const dominantFrequency = zeroCrossings / (2 * durationSeconds);

    // Determine tremor type based on frequency
    let tremorType: TremorAnalysis['tremorType'] = 'none';
    let tremorDetected = false;
    let confidenceScore = 0;

    // Calculate variance for tremor detection
    const variance = magnitudes.reduce((sum, m) => sum + Math.pow(m - avgMagnitude, 2), 0) / magnitudes.length;
    const stdDev = Math.sqrt(variance);

    if (stdDev > 0.5) {
      tremorDetected = true;

      if (dominantFrequency >= 13 && dominantFrequency <= 18) {
        tremorType = 'orthostatic';
        confidenceScore = 0.85;
      } else if (dominantFrequency >= 4 && dominantFrequency <= 6) {
        tremorType = 'parkinsonian';
        confidenceScore = 0.75;
      } else if (dominantFrequency >= 8 && dominantFrequency <= 12) {
        tremorType = 'essential';
        confidenceScore = 0.7;
      } else if (dominantFrequency >= 6 && dominantFrequency <= 10) {
        tremorType = 'physiological';
        confidenceScore = 0.6;
      }
    }

    const result: TremorAnalysis = {
      id: `tr-${Date.now()}`,
      patientId: 'p-001',
      readings: data,
      duration: durationSeconds,
      dominantFrequency,
      peakAmplitude: peakMagnitude,
      averageAmplitude: avgMagnitude,
      tremorDetected,
      tremorType,
      confidenceScore,
      timestamp: new Date(),
    };

    setAnalysis(result);
    setPhase('completed');
  };

  const resetAssessment = () => {
    setPhase('ready');
    setTimeRemaining(RECORDING_DURATION);
    setReadings([]);
    setAnalysis(null);
    readingsRef.current = [];
  };

  const progressPercent = ((RECORDING_DURATION - timeRemaining) / RECORDING_DURATION) * 100;

  // Prepare chart data (downsample for display)
  const chartData = readings
    .filter((_, idx) => idx % 3 === 0)
    .slice(-200)
    .map((r, idx) => ({
      time: idx,
      magnitude: r.magnitude - 9.8, // Remove gravity
      x: r.x,
      y: r.y,
      z: r.z,
    }));

  const tremorTypeLabels = {
    none: 'No Tremor Detected',
    physiological: 'Physiological Tremor',
    orthostatic: 'Orthostatic Tremor',
    parkinsonian: 'Parkinsonian Tremor',
    essential: 'Essential Tremor',
  };

  const tremorTypeDescriptions = {
    none: 'No significant tremor activity was detected during the recording.',
    physiological: 'Normal physiological tremor (6-10 Hz) - typically not clinically significant.',
    orthostatic: 'Characteristic high-frequency tremor (13-18 Hz) associated with orthostatic tremor syndrome.',
    parkinsonian: 'Low-frequency tremor (4-6 Hz) that may be associated with Parkinson disease.',
    essential: 'Mid-frequency tremor (8-12 Hz) consistent with essential tremor patterns.',
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">Tremor Assessment</h1>
            <p className="text-muted-foreground mt-1">
              Leg tremor detection using accelerometry
            </p>
          </div>
          {phase !== 'ready' && phase !== 'countdown' && (
            <Button variant="outline" onClick={resetAssessment}>
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset
            </Button>
          )}
        </div>

        {/* Instructions */}
        {phase === 'ready' && (
          <Card className="p-6 bg-accent/30 border-accent animate-fade-in">
            <div className="flex items-start gap-4">
              <Info className="h-5 w-5 text-primary mt-0.5" />
              <div>
                <h3 className="font-medium text-foreground">Instructions</h3>
                <ol className="mt-2 space-y-2 text-sm text-muted-foreground list-decimal list-inside">
                  <li>Place your phone firmly against your thigh while standing</li>
                  <li>Stand still for the duration of the test (30 seconds)</li>
                  <li>Keep your legs straight and weight evenly distributed</li>
                  <li>Try to remain as still as possible during recording</li>
                </ol>
              </div>
            </div>
          </Card>
        )}

        {/* Recording Card */}
        <Card className="p-8 text-center animate-fade-in">
          {/* Status Badge */}
          <div className="mb-6">
            <div
              className={cn(
                'inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium',
                phase === 'ready' && 'bg-muted text-muted-foreground',
                phase === 'countdown' && 'bg-status-warning-bg text-status-warning',
                phase === 'recording' && 'bg-status-critical-bg text-status-critical',
                phase === 'analyzing' && 'bg-primary/10 text-primary',
                phase === 'completed' && 'bg-status-normal-bg text-status-normal'
              )}
            >
              {phase === 'ready' && 'Ready to Record'}
              {phase === 'countdown' && `Starting in ${countdown}...`}
              {phase === 'recording' && (
                <>
                  <span className="h-2 w-2 rounded-full bg-status-critical animate-pulse" />
                  Recording
                </>
              )}
              {phase === 'analyzing' && 'Analyzing...'}
              {phase === 'completed' && (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Analysis Complete
                </>
              )}
            </div>
          </div>

          {/* Main Visual */}
          {(phase === 'ready' || phase === 'countdown') && (
            <div className="relative w-48 h-48 mx-auto mb-8">
              <div className="w-full h-full rounded-full bg-muted/50 flex items-center justify-center">
                {phase === 'countdown' ? (
                  <span className="text-6xl font-bold text-primary">{countdown}</span>
                ) : (
                  <Smartphone className="h-20 w-20 text-muted-foreground" />
                )}
              </div>
            </div>
          )}

          {phase === 'recording' && (
            <>
              <div className="relative w-48 h-48 mx-auto mb-8">
                <svg className="w-full h-full -rotate-90">
                  <circle
                    cx="96"
                    cy="96"
                    r="88"
                    fill="none"
                    stroke="hsl(var(--muted))"
                    strokeWidth="8"
                  />
                  <circle
                    cx="96"
                    cy="96"
                    r="88"
                    fill="none"
                    stroke="hsl(var(--status-critical))"
                    strokeWidth="8"
                    strokeDasharray={`${progressPercent * 5.53} 553`}
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <Waves className="h-8 w-8 text-status-critical mb-2 animate-pulse" />
                  <span className="text-4xl font-bold">{timeRemaining}s</span>
                </div>
              </div>

              {/* Live Waveform */}
              {chartData.length > 0 && (
                <div className="h-32 mb-6">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <Line
                        type="monotone"
                        dataKey="magnitude"
                        stroke="hsl(var(--status-critical))"
                        strokeWidth={1.5}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          )}

          {phase === 'analyzing' && (
            <div className="w-48 h-48 mx-auto mb-8 flex items-center justify-center">
              <div className="relative">
                <div className="w-24 h-24 border-4 border-primary/30 rounded-full" />
                <div className="absolute top-0 left-0 w-24 h-24 border-4 border-t-primary rounded-full animate-spin" />
              </div>
            </div>
          )}

          {/* Controls */}
          {phase === 'ready' && (
            <Button size="lg" onClick={startRecording} className="px-8">
              <Play className="h-5 w-5 mr-2" />
              Start Recording
            </Button>
          )}

          {phase === 'recording' && (
            <Button size="lg" variant="destructive" onClick={stopRecording}>
              <Square className="h-5 w-5 mr-2" />
              Stop Early
            </Button>
          )}
        </Card>

        {/* Results */}
        {phase === 'completed' && analysis && (
          <>
            <Card className="p-6 animate-fade-in">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-semibold">Analysis Results</h3>
                <Badge
                  className={cn(
                    analysis.tremorDetected
                      ? analysis.tremorType === 'orthostatic'
                        ? 'bg-status-warning-bg text-status-warning'
                        : 'bg-status-critical-bg text-status-critical'
                      : 'bg-status-normal-bg text-status-normal'
                  )}
                >
                  {analysis.tremorDetected ? 'Tremor Detected' : 'No Tremor'}
                </Badge>
              </div>

              {/* Main Finding */}
              <div
                className={cn(
                  'p-4 rounded-lg mb-6',
                  analysis.tremorType === 'orthostatic'
                    ? 'bg-status-warning-bg'
                    : analysis.tremorDetected
                    ? 'bg-status-critical-bg'
                    : 'bg-status-normal-bg'
                )}
              >
                <div className="flex items-start gap-3">
                  {analysis.tremorDetected ? (
                    <AlertTriangle
                      className={cn(
                        'h-5 w-5 mt-0.5',
                        analysis.tremorType === 'orthostatic'
                          ? 'text-status-warning'
                          : 'text-status-critical'
                      )}
                    />
                  ) : (
                    <CheckCircle2 className="h-5 w-5 text-status-normal mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold">{tremorTypeLabels[analysis.tremorType]}</p>
                    <p className="text-sm mt-1 opacity-80">
                      {tremorTypeDescriptions[analysis.tremorType]}
                    </p>
                  </div>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="text-center p-4 bg-muted/30 rounded-lg">
                  <Activity className="h-5 w-5 mx-auto text-primary mb-2" />
                  <p className="text-xl font-bold">{analysis.dominantFrequency.toFixed(1)}</p>
                  <p className="text-xs text-muted-foreground">Hz (Frequency)</p>
                </div>
                <div className="text-center p-4 bg-muted/30 rounded-lg">
                  <Waves className="h-5 w-5 mx-auto text-primary mb-2" />
                  <p className="text-xl font-bold">{analysis.peakAmplitude.toFixed(2)}</p>
                  <p className="text-xs text-muted-foreground">Peak Amplitude</p>
                </div>
                <div className="text-center p-4 bg-muted/30 rounded-lg">
                  <Activity className="h-5 w-5 mx-auto text-primary mb-2" />
                  <p className="text-xl font-bold">{(analysis.confidenceScore * 100).toFixed(0)}%</p>
                  <p className="text-xs text-muted-foreground">Confidence</p>
                </div>
                <div className="text-center p-4 bg-muted/30 rounded-lg">
                  <Activity className="h-5 w-5 mx-auto text-primary mb-2" />
                  <p className="text-xl font-bold">{analysis.duration.toFixed(1)}s</p>
                  <p className="text-xs text-muted-foreground">Duration</p>
                </div>
              </div>

              {/* Frequency Reference */}
              <div className="p-4 bg-muted/20 rounded-lg">
                <h4 className="text-sm font-medium mb-3">Frequency Reference Guide</h4>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Parkinsonian: 4-6 Hz</span>
                    <Progress
                      value={analysis.dominantFrequency >= 4 && analysis.dominantFrequency <= 6 ? 100 : 0}
                      className="w-20 h-2"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Physiological: 6-10 Hz</span>
                    <Progress
                      value={analysis.dominantFrequency >= 6 && analysis.dominantFrequency <= 10 ? 100 : 0}
                      className="w-20 h-2"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Essential: 8-12 Hz</span>
                    <Progress
                      value={analysis.dominantFrequency >= 8 && analysis.dominantFrequency <= 12 ? 100 : 0}
                      className="w-20 h-2"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Orthostatic: 13-18 Hz</span>
                    <Progress
                      value={analysis.dominantFrequency >= 13 && analysis.dominantFrequency <= 18 ? 100 : 0}
                      className="w-20 h-2"
                    />
                  </div>
                </div>
              </div>
            </Card>

            {/* Waveform Chart */}
            <Card className="p-6 animate-fade-in">
              <h3 className="text-lg font-semibold mb-4">Recorded Waveform</h3>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 11 }}
                      label={{ value: 'Samples', position: 'bottom', fontSize: 11 }}
                    />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '8px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="magnitude"
                      stroke="hsl(var(--primary))"
                      strokeWidth={1.5}
                      dot={false}
                      name="Magnitude"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </>
        )}
      </div>
    </DashboardLayout>
  );
};

export default TremorAssessment;
