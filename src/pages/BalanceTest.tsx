import { useState, useEffect, useRef, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Play,
  Square,
  RotateCcw,
  Eye,
  EyeOff,
  Scale,
  AlertCircle,
  CheckCircle2,
  Save,
  FileText,
} from 'lucide-react';
import { toast } from 'sonner';
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, ReferenceLine } from 'recharts';
import {
  GravityFilter,
  AccelerometerReading,
  GravityCorrectedReading,
  calculateRMS,
} from '@/utils/signalProcessing';
import { useLocalStorage } from '@/hooks/useLocalStorage';

interface SwayDataPoint {
  t: number;
  ml: number; // mediolateral
  ap: number; // anteroposterior
}

interface BalanceTestResult {
  id: string;
  timestamp: Date;
  condition: 'eyes-open' | 'eyes-closed';
  durationSeconds: number;
  swayArea: number; // cm²
  swayVelocity: number; // cm/s
  mlRMS: number;
  apRMS: number;
  meanML: number;
  meanAP: number;
  pathLength: number; // total path length cm
  rawData: SwayDataPoint[];
}

interface RombergResult {
  id: string;
  timestamp: Date;
  eyesOpenResult: BalanceTestResult;
  eyesClosedResult: BalanceTestResult;
  rombergRatio: number;
  interpretation: string;
}

const TEST_DURATION = 30; // seconds
const SAMPLE_RATE = 60;
const ACCEL_TO_CM = 100; // rough conversion factor

export default function BalanceTest() {
  const [activeCondition, setActiveCondition] = useState<'eyes-open' | 'eyes-closed'>('eyes-open');
  const [isRecording, setIsRecording] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [hasMotionData, setHasMotionData] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);

  const [swayData, setSwayData] = useState<SwayDataPoint[]>([]);
  const [liveMetrics, setLiveMetrics] = useState({
    mlRMS: 0,
    apRMS: 0,
    swayVelocity: 0,
  });

  const [eyesOpenResult, setEyesOpenResult] = useState<BalanceTestResult | null>(null);
  const [eyesClosedResult, setEyesClosedResult] = useState<BalanceTestResult | null>(null);
  const [rombergResult, setRombergResult] = useState<RombergResult | null>(null);

  const [savedResults, setSavedResults] = useLocalStorage<RombergResult[]>('gaitmetrics_balance_tests', []);

  const gravityFilterRef = useRef(new GravityFilter(0.98));
  const correctedReadingsRef = useRef<GravityCorrectedReading[]>([]);
  const swayDataRef = useRef<SwayDataPoint[]>([]);
  const startTimeRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    }

    const timestamp = Date.now();
    const reading: AccelerometerReading = {
      x: accel.x,
      y: accel.y,
      z: accel.z,
      timestamp,
    };

    const corrected = gravityFilterRef.current.removeGravity(reading);
    correctedReadingsRef.current.push(corrected);

    const t = (timestamp - startTimeRef.current) / 1000;
    const ml = corrected.x * ACCEL_TO_CM; // mediolateral
    const ap = corrected.y * ACCEL_TO_CM; // anteroposterior

    const point: SwayDataPoint = { t, ml, ap };
    swayDataRef.current.push(point);

    setSwayData(prev => [...prev, point].slice(-300));

    // Calculate live metrics
    if (correctedReadingsRef.current.length > 20) {
      const recent = correctedReadingsRef.current.slice(-60);
      const mlValues = recent.map(r => r.x);
      const apValues = recent.map(r => r.y);
      
      const mlRMS = calculateRMS(mlValues) * ACCEL_TO_CM;
      const apRMS = calculateRMS(apValues) * ACCEL_TO_CM;

      // Calculate velocity from path length
      let pathLength = 0;
      const recentSway = swayDataRef.current.slice(-60);
      for (let i = 1; i < recentSway.length; i++) {
        const dx = recentSway[i].ml - recentSway[i - 1].ml;
        const dy = recentSway[i].ap - recentSway[i - 1].ap;
        pathLength += Math.sqrt(dx * dx + dy * dy);
      }
      const velocity = recentSway.length > 1 
        ? pathLength / (recentSway[recentSway.length - 1].t - recentSway[0].t) 
        : 0;

      setLiveMetrics({ mlRMS, apRMS, swayVelocity: velocity });
    }
  }, [hasMotionData]);

  const startTest = async () => {
    if (hasPermission === null) {
      await requestPermission();
      return;
    }
    if (!hasPermission) {
      toast.error('Motion sensor not available');
      return;
    }

    // Start countdown
    setCountdown(3);
    countdownRef.current = setInterval(() => {
      setCountdown(prev => {
        if (prev === null || prev <= 1) {
          if (countdownRef.current) clearInterval(countdownRef.current);
          beginRecording();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const beginRecording = () => {
    gravityFilterRef.current = new GravityFilter(0.98);
    correctedReadingsRef.current = [];
    swayDataRef.current = [];
    setHasMotionData(false);
    setSwayData([]);
    setRecordingTime(0);
    setLiveMetrics({ mlRMS: 0, apRMS: 0, swayVelocity: 0 });

    startTimeRef.current = Date.now();
    setIsRecording(true);

    window.addEventListener('devicemotion', handleMotionEvent);

    timerRef.current = setInterval(() => {
      setRecordingTime(t => {
        if (t >= TEST_DURATION - 1) {
          stopTest();
          return TEST_DURATION;
        }
        return t + 1;
      });
    }, 1000);

    toast.success(`${activeCondition === 'eyes-open' ? 'Eyes Open' : 'Eyes Closed'} test started. Stand still!`);
  };

  const stopTest = () => {
    setIsRecording(false);
    window.removeEventListener('devicemotion', handleMotionEvent);

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (swayDataRef.current.length < 50) {
      toast.error('Not enough data captured');
      return;
    }

    // Calculate final metrics
    const data = swayDataRef.current;
    const mlValues = data.map(d => d.ml);
    const apValues = data.map(d => d.ap);

    const mlRMS = calculateRMS(mlValues);
    const apRMS = calculateRMS(apValues);
    const meanML = mlValues.reduce((a, b) => a + b, 0) / mlValues.length;
    const meanAP = apValues.reduce((a, b) => a + b, 0) / apValues.length;

    // Calculate path length
    let pathLength = 0;
    for (let i = 1; i < data.length; i++) {
      const dx = data[i].ml - data[i - 1].ml;
      const dy = data[i].ap - data[i - 1].ap;
      pathLength += Math.sqrt(dx * dx + dy * dy);
    }

    // Calculate sway area (95% confidence ellipse approximation)
    const mlRange = Math.max(...mlValues) - Math.min(...mlValues);
    const apRange = Math.max(...apValues) - Math.min(...apValues);
    const swayArea = Math.PI * (mlRange / 2) * (apRange / 2);

    const swayVelocity = pathLength / TEST_DURATION;

    const result: BalanceTestResult = {
      id: `balance-${Date.now()}`,
      timestamp: new Date(),
      condition: activeCondition,
      durationSeconds: TEST_DURATION,
      swayArea,
      swayVelocity,
      mlRMS,
      apRMS,
      meanML,
      meanAP,
      pathLength,
      rawData: data,
    };

    if (activeCondition === 'eyes-open') {
      setEyesOpenResult(result);
      toast.success('Eyes Open test complete! Now do Eyes Closed test.');
      setActiveCondition('eyes-closed');
    } else {
      setEyesClosedResult(result);
      toast.success('Eyes Closed test complete!');
    }
  };

  const calculateRomberg = () => {
    if (!eyesOpenResult || !eyesClosedResult) {
      toast.error('Complete both tests first');
      return;
    }

    // Romberg ratio = Eyes Closed sway / Eyes Open sway
    const rombergRatio = eyesClosedResult.swayArea / eyesOpenResult.swayArea;

    let interpretation = '';
    if (rombergRatio < 1.5) {
      interpretation = 'Normal vestibular function. Minimal increase in sway with eyes closed.';
    } else if (rombergRatio < 2.5) {
      interpretation = 'Mild vestibular dysfunction. Moderate reliance on visual input for balance.';
    } else if (rombergRatio < 4) {
      interpretation = 'Moderate vestibular dysfunction. Significant increase in sway without visual input.';
    } else {
      interpretation = 'Severe vestibular dysfunction. High reliance on visual input. Consider referral.';
    }

    const result: RombergResult = {
      id: `romberg-${Date.now()}`,
      timestamp: new Date(),
      eyesOpenResult,
      eyesClosedResult,
      rombergRatio,
      interpretation,
    };

    setRombergResult(result);
    toast.success('Romberg ratio calculated!');
  };

  const saveResults = () => {
    if (!rombergResult) {
      toast.error('Calculate Romberg ratio first');
      return;
    }

    setSavedResults(prev => [rombergResult, ...prev]);
    toast.success('Results saved!');
  };

  const resetTest = () => {
    setEyesOpenResult(null);
    setEyesClosedResult(null);
    setRombergResult(null);
    setSwayData([]);
    setRecordingTime(0);
    setActiveCondition('eyes-open');
    setLiveMetrics({ mlRMS: 0, apRMS: 0, swayVelocity: 0 });
  };

  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotionEvent);
      if (timerRef.current) clearInterval(timerRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, [handleMotionEvent]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Scale className="h-6 w-6 text-primary" />
              Balance Test
            </h1>
            <p className="text-muted-foreground">
              Quiet standing tests for postural sway and Romberg ratio assessment
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hasPermission === true && hasMotionData && (
              <Badge variant="outline" className="gap-1">
                <CheckCircle2 className="h-3 w-3 text-green-500" />
                Sensors Active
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

        {/* Test Tabs */}
        <Tabs value={activeCondition} onValueChange={(v) => setActiveCondition(v as any)}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="eyes-open" className="gap-2" disabled={isRecording}>
              <Eye className="h-4 w-4" />
              Eyes Open
              {eyesOpenResult && <CheckCircle2 className="h-3 w-3 text-green-500 ml-1" />}
            </TabsTrigger>
            <TabsTrigger value="eyes-closed" className="gap-2" disabled={isRecording}>
              <EyeOff className="h-4 w-4" />
              Eyes Closed
              {eyesClosedResult && <CheckCircle2 className="h-3 w-3 text-green-500 ml-1" />}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="eyes-open" className="mt-4 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Eyes Open Test</CardTitle>
                <CardDescription>
                  Stand still with feet together, arms at sides, looking straight ahead for 30 seconds.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Controls */}
                <div className="flex items-center gap-3">
                  {countdown !== null ? (
                    <div className="text-4xl font-bold text-primary animate-pulse">
                      {countdown}
                    </div>
                  ) : !isRecording ? (
                    <Button onClick={startTest} className="gap-2" disabled={eyesOpenResult !== null}>
                      <Play className="h-4 w-4" />
                      {eyesOpenResult ? 'Completed' : 'Start Test'}
                    </Button>
                  ) : (
                    <Button onClick={stopTest} variant="destructive" className="gap-2">
                      <Square className="h-4 w-4" />
                      Stop Early
                    </Button>
                  )}
                  <div className="text-xl font-mono">
                    {recordingTime}s / {TEST_DURATION}s
                  </div>
                </div>

                {isRecording && (
                  <Progress value={(recordingTime / TEST_DURATION) * 100} />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="eyes-closed" className="mt-4 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Eyes Closed Test</CardTitle>
                <CardDescription>
                  Same position as before, but with eyes closed. Have someone nearby for safety.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-3">
                  {countdown !== null ? (
                    <div className="text-4xl font-bold text-primary animate-pulse">
                      {countdown}
                    </div>
                  ) : !isRecording ? (
                    <Button 
                      onClick={startTest} 
                      className="gap-2" 
                      disabled={eyesClosedResult !== null || !eyesOpenResult}
                    >
                      <Play className="h-4 w-4" />
                      {eyesClosedResult ? 'Completed' : 'Start Test'}
                    </Button>
                  ) : (
                    <Button onClick={stopTest} variant="destructive" className="gap-2">
                      <Square className="h-4 w-4" />
                      Stop Early
                    </Button>
                  )}
                  <div className="text-xl font-mono">
                    {recordingTime}s / {TEST_DURATION}s
                  </div>
                </div>

                {!eyesOpenResult && (
                  <p className="text-sm text-amber-600">
                    Complete Eyes Open test first.
                  </p>
                )}

                {isRecording && (
                  <Progress value={(recordingTime / TEST_DURATION) * 100} />
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Live Sway Visualization */}
        {(isRecording || swayData.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Sway Trajectory (ML vs AP)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-[250px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={swayData.slice(-200)}>
                      <XAxis 
                        dataKey="ml" 
                        domain={[-5, 5]} 
                        tick={{ fontSize: 10 }}
                        label={{ value: 'ML (cm)', position: 'bottom', fontSize: 10 }}
                      />
                      <YAxis 
                        dataKey="ap" 
                        domain={[-5, 5]} 
                        tick={{ fontSize: 10 }}
                        label={{ value: 'AP (cm)', angle: -90, position: 'left', fontSize: 10 }}
                      />
                      <ReferenceLine x={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" />
                      <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" />
                      <Line 
                        type="monotone" 
                        dataKey="ap" 
                        stroke="hsl(var(--primary))" 
                        dot={false} 
                        strokeWidth={1.5}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Live Metrics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-4">
                  <div className="p-3 rounded-lg bg-muted/50 text-center">
                    <div className="text-xs text-muted-foreground">ML RMS</div>
                    <div className="text-2xl font-bold">{liveMetrics.mlRMS.toFixed(2)}</div>
                    <div className="text-xs text-muted-foreground">cm</div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/50 text-center">
                    <div className="text-xs text-muted-foreground">AP RMS</div>
                    <div className="text-2xl font-bold">{liveMetrics.apRMS.toFixed(2)}</div>
                    <div className="text-xs text-muted-foreground">cm</div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/50 text-center">
                    <div className="text-xs text-muted-foreground">Sway Velocity</div>
                    <div className="text-2xl font-bold">{liveMetrics.swayVelocity.toFixed(2)}</div>
                    <div className="text-xs text-muted-foreground">cm/s</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Results Summary */}
        {(eyesOpenResult || eyesClosedResult) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Test Results</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Eyes Open Results */}
                {eyesOpenResult && (
                  <div className="p-4 rounded-lg border bg-green-50 dark:bg-green-950/20">
                    <div className="flex items-center gap-2 mb-3">
                      <Eye className="h-4 w-4" />
                      <span className="font-medium">Eyes Open</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>Sway Area: <strong>{eyesOpenResult.swayArea.toFixed(2)} cm²</strong></div>
                      <div>Sway Velocity: <strong>{eyesOpenResult.swayVelocity.toFixed(2)} cm/s</strong></div>
                      <div>ML RMS: <strong>{eyesOpenResult.mlRMS.toFixed(2)} cm</strong></div>
                      <div>AP RMS: <strong>{eyesOpenResult.apRMS.toFixed(2)} cm</strong></div>
                      <div>Path Length: <strong>{eyesOpenResult.pathLength.toFixed(1)} cm</strong></div>
                    </div>
                  </div>
                )}

                {/* Eyes Closed Results */}
                {eyesClosedResult && (
                  <div className="p-4 rounded-lg border bg-purple-50 dark:bg-purple-950/20">
                    <div className="flex items-center gap-2 mb-3">
                      <EyeOff className="h-4 w-4" />
                      <span className="font-medium">Eyes Closed</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>Sway Area: <strong>{eyesClosedResult.swayArea.toFixed(2)} cm²</strong></div>
                      <div>Sway Velocity: <strong>{eyesClosedResult.swayVelocity.toFixed(2)} cm/s</strong></div>
                      <div>ML RMS: <strong>{eyesClosedResult.mlRMS.toFixed(2)} cm</strong></div>
                      <div>AP RMS: <strong>{eyesClosedResult.apRMS.toFixed(2)} cm</strong></div>
                      <div>Path Length: <strong>{eyesClosedResult.pathLength.toFixed(1)} cm</strong></div>
                    </div>
                  </div>
                )}
              </div>

              {/* Romberg Calculation */}
              {eyesOpenResult && eyesClosedResult && (
                <div className="flex flex-col items-center gap-4 pt-4 border-t">
                  {!rombergResult ? (
                    <Button onClick={calculateRomberg} size="lg" className="gap-2">
                      <Scale className="h-4 w-4" />
                      Calculate Romberg Ratio
                    </Button>
                  ) : (
                    <div className="w-full p-4 rounded-lg border-2 border-primary bg-primary/5">
                      <div className="text-center mb-4">
                        <div className="text-sm text-muted-foreground">Romberg Ratio</div>
                        <div className="text-4xl font-bold text-primary">
                          {rombergResult.rombergRatio.toFixed(2)}
                        </div>
                      </div>
                      <p className="text-sm text-center">{rombergResult.interpretation}</p>
                      <div className="flex justify-center gap-2 mt-4">
                        <Button onClick={saveResults} variant="secondary" className="gap-2">
                          <Save className="h-4 w-4" />
                          Save Results
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <Button onClick={resetTest} variant="outline" className="gap-2">
                  <RotateCcw className="h-4 w-4" />
                  Start New Test
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Reference Information */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Romberg Test Interpretation</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-4 gap-3 text-sm">
              <div className="p-3 rounded-lg bg-green-50 dark:bg-green-950/30">
                <div className="font-medium text-green-800 dark:text-green-200">&lt; 1.5</div>
                <div className="text-xs text-green-700 dark:text-green-300">Normal</div>
              </div>
              <div className="p-3 rounded-lg bg-yellow-50 dark:bg-yellow-950/30">
                <div className="font-medium text-yellow-800 dark:text-yellow-200">1.5 – 2.5</div>
                <div className="text-xs text-yellow-700 dark:text-yellow-300">Mild Dysfunction</div>
              </div>
              <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-950/30">
                <div className="font-medium text-orange-800 dark:text-orange-200">2.5 – 4.0</div>
                <div className="text-xs text-orange-700 dark:text-orange-300">Moderate Dysfunction</div>
              </div>
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30">
                <div className="font-medium text-red-800 dark:text-red-200">&gt; 4.0</div>
                <div className="text-xs text-red-700 dark:text-red-300">Severe Dysfunction</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
