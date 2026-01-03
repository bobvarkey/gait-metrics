import { useState, useEffect, useRef, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import {
  Play,
  Square,
  RotateCcw,
  Activity,
  Smartphone,
  Waves,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { toast } from 'sonner';
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, Legend } from 'recharts';
import { BandPowerTrendCard } from '@/components/gait/BandPowerTrendCard';
import {
  GravityFilter,
  ThreeAxisHighPassFilter,
  AccelerometerReading,
  GravityCorrectedReading,
  SpectrumPoint,
  calculateGaitMetricsFromAccel,
  detectPeaks,
  calculateStepVariability,
  computeMagnitudeSpectrum,
  computeBandPower,
  findDominantFrequency,
} from '@/utils/signalProcessing';

interface ChartDataPoint {
  time: number;
  rawX: number;
  rawY: number;
  rawZ: number;
  rawMag: number;
  corrX: number;
  corrY: number;
  corrZ: number;
  corrMag: number;
}

const MAX_CHART_POINTS = 200;
const SAMPLE_RATE = 60; // Hz

export default function GaitRecording() {
  const [isRecording, setIsRecording] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [hasMotionData, setHasMotionData] = useState(false);
  const [filterMethod, setFilterMethod] = useState<'complementary' | 'highpass'>('complementary');
  const [chartData, setChartData] = useState<ChartDataPoint[]>([]);
  const [rawReadings, setRawReadings] = useState<AccelerometerReading[]>([]);
  const [correctedReadings, setCorrectedReadings] = useState<GravityCorrectedReading[]>([]);
  const [stepCount, setStepCount] = useState(0);
  const [recordingTime, setRecordingTime] = useState(0);
  const [liveMetrics, setLiveMetrics] = useState({
    gravityX: 0,
    gravityY: 0,
    gravityZ: -9.81,
    currentMagnitude: 0,
    peakMagnitude: 0,
  });

  const [spectrum, setSpectrum] = useState<SpectrumPoint[]>([]);
  const [dominant, setDominant] = useState<SpectrumPoint | null>(null);

  const [gaitBandPower, setGaitBandPower] = useState(0);
  const [tremorBandPower, setTremorBandPower] = useState(0);
  const [gaitBandTrend, setGaitBandTrend] = useState<{ t: number; value: number }[]>([]);
  const [tremorBandTrend, setTremorBandTrend] = useState<{ t: number; value: number }[]>([]);

  const gravityFilterRef = useRef(new GravityFilter(0.95));
  const highPassFilterRef = useRef(new ThreeAxisHighPassFilter(0.3, SAMPLE_RATE));
  const correctedReadingsRef = useRef<GravityCorrectedReading[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const peakThresholdRef = useRef(0.8);
  const firstSampleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Check for motion sensor permission
  useEffect(() => {
    const supported = typeof window !== 'undefined' && ('DeviceMotionEvent' in window);
    if (!supported) {
      setHasPermission(false);
      return;
    }

    // iOS requires explicit permission; others typically do not.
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
    } catch (error) {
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

    // Apply gravity correction based on selected method
    let corrected: GravityCorrectedReading;
    if (filterMethod === 'complementary') {
      corrected = gravityFilterRef.current.removeGravity(reading);
      const gravity = gravityFilterRef.current.getGravity();
      setLiveMetrics(prev => ({
        ...prev,
        gravityX: gravity.x,
        gravityY: gravity.y,
        gravityZ: gravity.z,
      }));
    } else {
      corrected = highPassFilterRef.current.filter(reading);
    }

    // Update live metrics
    setLiveMetrics(prev => ({
      ...prev,
      currentMagnitude: corrected.magnitude,
      peakMagnitude: Math.max(prev.peakMagnitude, corrected.magnitude),
    }));

    // Store readings
    setRawReadings(prev => [...prev, reading]);
    setCorrectedReadings(prev => {
      const updated = [...prev, corrected];
      correctedReadingsRef.current = updated;

      // Detect steps from magnitude peaks
      if (updated.length > 20) {
        const magnitudes = updated.slice(-50).map(r => r.magnitude);
        const peaks = detectPeaks(magnitudes, peakThresholdRef.current, 15);
        // Count new peaks
        if (peaks.length > 0) {
          const lastPeakIndex = peaks[peaks.length - 1];
          if (lastPeakIndex > magnitudes.length - 5) {
            setStepCount(c => c + 1);
          }
        }
      }

      return updated;
    });

    // Update chart data
    const rawMag = Math.sqrt(reading.x ** 2 + reading.y ** 2 + reading.z ** 2);
    const timeSeconds = (timestamp - startTimeRef.current) / 1000;
    
    setChartData(prev => {
      const newPoint: ChartDataPoint = {
        time: timeSeconds,
        rawX: reading.x,
        rawY: reading.y,
        rawZ: reading.z,
        rawMag,
        corrX: corrected.x,
        corrY: corrected.y,
        corrZ: corrected.z,
        corrMag: corrected.magnitude,
      };
      
      const updated = [...prev, newPoint];
      return updated.slice(-MAX_CHART_POINTS);
    });
  }, [filterMethod]);

  const startRecording = async () => {
    if (hasPermission === null) {
      await requestPermission();
      return;
    }

    if (!hasPermission) {
      toast.error('Motion sensor not available');
      return;
    }

    // Reset state
    gravityFilterRef.current = new GravityFilter(0.95);
    highPassFilterRef.current = new ThreeAxisHighPassFilter(0.3, SAMPLE_RATE);
    correctedReadingsRef.current = [];
    setHasMotionData(false);
    setSpectrum([]);
    setDominant(null);
    setGaitBandPower(0);
    setTremorBandPower(0);
    setGaitBandTrend([]);
    setTremorBandTrend([]);
    setChartData([]);
    setRawReadings([]);
    setCorrectedReadings([]);
    setStepCount(0);
    setRecordingTime(0);
    setLiveMetrics({
      gravityX: 0,
      gravityY: 0,
      gravityZ: -9.81,
      currentMagnitude: 0,
      peakMagnitude: 0,
    });

    startTimeRef.current = Date.now();
    setIsRecording(true);

    // Start motion listener
    window.addEventListener('devicemotion', handleMotionEvent);

    // If we don't receive any events shortly after starting, warn the user.
    if (firstSampleTimeoutRef.current) clearTimeout(firstSampleTimeoutRef.current);
    firstSampleTimeoutRef.current = setTimeout(() => {
      toast.error('No motion data received. Try on a phone (sensors are often blocked on desktop browsers).');
    }, 2000);

    // Start timer
    timerRef.current = setInterval(() => {
      setRecordingTime(t => t + 1);
    }, 1000);

    toast.success('Recording started');
  };

  const stopRecording = () => {
    setIsRecording(false);
    window.removeEventListener('devicemotion', handleMotionEvent);

    if (firstSampleTimeoutRef.current) {
      clearTimeout(firstSampleTimeoutRef.current);
      firstSampleTimeoutRef.current = null;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Calculate final metrics
    if (correctedReadingsRef.current.length > 0) {
      const metrics = calculateGaitMetricsFromAccel(correctedReadingsRef.current);
      const magnitudes = correctedReadingsRef.current.map(r => r.magnitude);
      const peaks = detectPeaks(magnitudes, peakThresholdRef.current, 15);
      const stepMetrics = calculateStepVariability(peaks, SAMPLE_RATE);

      toast.success(`Recording complete: ${peaks.length} steps detected, CV: ${stepMetrics.stepTimeCV.toFixed(1)}%`);
      void metrics; // reserved for future UI cards
    } else {
      toast.error('No samples captured');
    }
  };

  const resetRecording = () => {
    if (firstSampleTimeoutRef.current) {
      clearTimeout(firstSampleTimeoutRef.current);
      firstSampleTimeoutRef.current = null;
    }
    correctedReadingsRef.current = [];
    setHasMotionData(false);
    setSpectrum([]);
    setDominant(null);
    setGaitBandPower(0);
    setTremorBandPower(0);
    setGaitBandTrend([]);
    setTremorBandTrend([]);
    setChartData([]);
    setRawReadings([]);
    setCorrectedReadings([]);
    setStepCount(0);
    setRecordingTime(0);
    setLiveMetrics({
      gravityX: 0,
      gravityY: 0,
      gravityZ: -9.81,
      currentMagnitude: 0,
      peakMagnitude: 0,
    });
  };

  // FFT spectral analysis + band power (run at a low cadence so UI stays smooth)
  useEffect(() => {
    if (!isRecording) return;

    const id = window.setInterval(() => {
      const mags = correctedReadingsRef.current.map(r => r.magnitude);
      const spec = computeMagnitudeSpectrum(mags, SAMPLE_RATE, {
        nfft: 256,
        window: 'hann',
        removeMean: true,
        maxHz: 10,
      });

      setSpectrum(spec);
      setDominant(findDominantFrequency(spec, { min: 0.5, max: 5 }));

      const gaitPower = computeBandPower(spec, { min: 0.5, max: 3 });
      const tremorPower = computeBandPower(spec, { min: 3, max: 8 });

      setGaitBandPower(gaitPower);
      setTremorBandPower(tremorPower);

      const t = (Date.now() - startTimeRef.current) / 1000;
      setGaitBandTrend(prev => [...prev, { t, value: gaitPower }].slice(-180));
      setTremorBandTrend(prev => [...prev, { t, value: tremorPower }].slice(-180));
    }, 1000);

    return () => window.clearInterval(id);
  }, [isRecording]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotionEvent);
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [handleMotionEvent]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Calculate cadence from step count and time
  const currentCadence = recordingTime > 10 ? Math.round((stepCount / recordingTime) * 60) : 0;

  const spectrumChartData = spectrum.map(p => ({
    frequency: Number(p.frequency.toFixed(2)),
    amplitude: p.amplitude,
  }));

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Waves className="h-6 w-6 text-primary" />
              Gait Recording
            </h1>
            <p className="text-muted-foreground">Real-time gravity-corrected acceleration visualization</p>
          </div>
          <div className="flex items-center gap-2">
            {hasPermission === true && hasMotionData && (
              <Badge variant="outline" className="gap-1">
                <CheckCircle2 className="h-3 w-3 text-status-normal" />
                Sensors Streaming
              </Badge>
            )}
            {hasPermission === true && !hasMotionData && (
              <Badge variant="outline" className="gap-1">
                <AlertCircle className="h-3 w-3 text-status-warning" />
                Waiting for sensor data
              </Badge>
            )}
            {hasPermission === false && (
              <Badge variant="destructive" className="gap-1">
                <AlertCircle className="h-3 w-3" />
                Sensors Unavailable
              </Badge>
            )}
          </div>
        </div>

        {/* Controls */}
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex-1 min-w-[200px]">
                <Label className="text-xs">Gravity Correction Method</Label>
                <Select 
                  value={filterMethod} 
                  onValueChange={(v) => setFilterMethod(v as any)}
                  disabled={isRecording}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="complementary">Complementary Filter (α=0.95)</SelectItem>
                    <SelectItem value="highpass">High-Pass Filter (0.3 Hz)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex gap-2">
                {!isRecording ? (
                  <Button onClick={startRecording} className="gap-2">
                    <Play className="h-4 w-4" />
                    Start Recording
                  </Button>
                ) : (
                  <Button onClick={stopRecording} variant="destructive" className="gap-2">
                    <Square className="h-4 w-4" />
                    Stop
                  </Button>
                )}
                <Button 
                  onClick={resetRecording} 
                  variant="outline" 
                  disabled={isRecording}
                  className="gap-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Recording Status */}
        {isRecording && (
          <Card className="border-primary/50 bg-primary/5">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="h-3 w-3 rounded-full bg-status-critical animate-pulse" />
                  <span className="font-medium">Recording...</span>
                  <span className="text-2xl font-mono">{formatTime(recordingTime)}</span>
                </div>
                <div className="flex items-center gap-6 text-sm">
                  <div>
                    <span className="text-muted-foreground">Steps: </span>
                    <span className="font-bold">{stepCount}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Cadence: </span>
                    <span className="font-bold">{currentCadence} steps/min</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Samples: </span>
                    <span className="font-bold">{rawReadings.length}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Band-power Trends */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <BandPowerTrendCard
            title="Gait band power"
            subtitle="0.5–3 Hz"
            value={gaitBandPower}
            unit="a.u."
            series={gaitBandTrend}
            stroke="hsl(var(--chart-1))"
          />
          <BandPowerTrendCard
            title="Tremor band power"
            subtitle="3–8 Hz"
            value={tremorBandPower}
            unit="a.u."
            series={tremorBandTrend}
            stroke="hsl(var(--chart-4))"
          />
        </div>

        {/* Live Metrics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Gravity Vector</div>
              <div className="text-sm font-mono mt-1">
                X: {liveMetrics.gravityX.toFixed(2)}
              </div>
              <div className="text-sm font-mono">
                Y: {liveMetrics.gravityY.toFixed(2)}
              </div>
              <div className="text-sm font-mono">
                Z: {liveMetrics.gravityZ.toFixed(2)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Current Magnitude</div>
              <div className="text-2xl font-bold mt-1">
                {liveMetrics.currentMagnitude.toFixed(2)}
              </div>
              <div className="text-xs text-muted-foreground">m/s²</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Peak Magnitude</div>
              <div className="text-2xl font-bold mt-1">
                {liveMetrics.peakMagnitude.toFixed(2)}
              </div>
              <div className="text-xs text-muted-foreground">m/s²</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Step Count</div>
              <div className="text-2xl font-bold mt-1">{stepCount}</div>
              <div className="text-xs text-muted-foreground">detected</div>
            </CardContent>
          </Card>
        </div>

        {/* Real-time Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Raw Acceleration */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Smartphone className="h-4 w-4" />
                Raw Acceleration (with gravity)
              </CardTitle>
              <CardDescription>Unfiltered sensor data including gravitational component</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <XAxis 
                      dataKey="time" 
                      tick={{ fontSize: 10 }} 
                      tickFormatter={(v) => `${v.toFixed(0)}s`}
                    />
                    <YAxis 
                      domain={[-15, 15]} 
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v) => `${v}`}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line type="monotone" dataKey="rawX" stroke="hsl(var(--chart-4))" dot={false} strokeWidth={1} name="X" />
                    <Line type="monotone" dataKey="rawY" stroke="hsl(var(--chart-2))" dot={false} strokeWidth={1} name="Y" />
                    <Line type="monotone" dataKey="rawZ" stroke="hsl(var(--chart-1))" dot={false} strokeWidth={1} name="Z" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Gravity-Corrected Acceleration */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="h-4 w-4" />
                Linear Acceleration (gravity removed)
              </CardTitle>
              <CardDescription>Filtered signal showing only movement acceleration</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <XAxis 
                      dataKey="time" 
                      tick={{ fontSize: 10 }} 
                      tickFormatter={(v) => `${v.toFixed(0)}s`}
                    />
                    <YAxis 
                      domain={[-5, 5]} 
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v) => `${v}`}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line type="monotone" dataKey="corrX" stroke="hsl(var(--chart-4))" dot={false} strokeWidth={1} name="X" />
                    <Line type="monotone" dataKey="corrY" stroke="hsl(var(--chart-2))" dot={false} strokeWidth={1} name="Y" />
                    <Line type="monotone" dataKey="corrZ" stroke="hsl(var(--chart-1))" dot={false} strokeWidth={1} name="Z" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Magnitude Comparison */}
          <Card className="lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <TrendingUp className="h-4 w-4" />
                Acceleration Magnitude Comparison
              </CardTitle>
              <CardDescription>Raw magnitude (includes ~9.81 m/s² gravity) vs corrected magnitude (movement only)</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <XAxis 
                      dataKey="time" 
                      tick={{ fontSize: 10 }} 
                      tickFormatter={(v) => `${v.toFixed(0)}s`}
                    />
                    <YAxis 
                      domain={[0, 15]} 
                      tick={{ fontSize: 10 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line 
                      type="monotone" 
                      dataKey="rawMag" 
                      stroke="hsl(var(--muted-foreground))" 
                      dot={false} 
                      strokeWidth={1} 
                      name="Raw (with gravity)" 
                      strokeDasharray="3 3"
                    />
                    <Line 
                      type="monotone" 
                      dataKey="corrMag" 
                      stroke="hsl(var(--primary))" 
                      dot={false} 
                      strokeWidth={2} 
                      name="Corrected (movement)" 
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Spectral Analysis */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4" />
                Spectral Analysis (FFT)
              </span>
              {dominant && (
                <Badge variant="outline" className="font-mono">
                  Dominant: {dominant.frequency.toFixed(2)} Hz
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Dominant frequency is searched in 0.5-5 Hz (typical gait cadence range).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {spectrumChartData.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Start recording to compute a live spectrum of the gravity-corrected acceleration magnitude.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <div className="px-3 py-2 rounded-md bg-muted/50">
                    <span className="text-muted-foreground">Window: </span>
                    <span className="font-medium">Hann</span>
                  </div>
                  <div className="px-3 py-2 rounded-md bg-muted/50">
                    <span className="text-muted-foreground">NFFT: </span>
                    <span className="font-medium">256</span>
                  </div>
                  <div className="px-3 py-2 rounded-md bg-muted/50">
                    <span className="text-muted-foreground">Band: </span>
                    <span className="font-medium">0-10 Hz</span>
                  </div>
                </div>

                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={spectrumChartData}>
                      <XAxis
                        dataKey="frequency"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v) => `${Number(v).toFixed(1)} Hz`}
                      />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <Line
                        type="monotone"
                        dataKey="amplitude"
                        stroke="hsl(var(--chart-3))"
                        dot={false}
                        strokeWidth={2}
                        name="Magnitude spectrum"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Method Info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Info className="h-4 w-4" />
              Gravity Correction Methods
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-4 text-sm">
              <div className="p-3 rounded-lg bg-muted/50">
                <h4 className="font-medium mb-1">Complementary Filter</h4>
                <p className="text-muted-foreground text-xs">
                  Uses exponential moving average (α=0.95) to estimate gravity vector, then subtracts it. 
                  Better for slow orientation changes. Standard in gait research for waist-mounted sensors.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-muted/50">
                <h4 className="font-medium mb-1">High-Pass Filter</h4>
                <p className="text-muted-foreground text-xs">
                  Butterworth high-pass filter (0.3 Hz cutoff) removes low-frequency gravity component.
                  More aggressive filtering, good for dynamic movements. May attenuate slow gait patterns.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
