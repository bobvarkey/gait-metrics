import { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { HoverTip } from '@/components/ui/hover-tip';
import { Check, Copy, Download, Play, RotateCcw, Smartphone, Square, Waves } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { TremorReading } from '@/types/assessment';
import { analyseMotionSamples, TremorRecordingResult } from '@/lib/spectrum';
import { phoneTremorText } from '@/lib/resultText';
import { copyToClipboard, downloadText } from '@/lib/download';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type RecordingPhase = 'ready' | 'countdown' | 'recording' | 'analyzing' | 'completed';

const RECORDING_DURATION = 30; // seconds

const PLACEMENT_TIP =
  'Place the phone firmly against the thigh while standing. Stand still for the 30 second recording, legs straight and weight evenly distributed.';

const TIPS = {
  frequency:
    'Frequency of the maximum of the summed x, y and z Welch power spectrum (linearly detrended, Hann window of 4 s, 50 % overlap) inside the 2-15 Hz band that is a true local maximum, refined by parabolic interpolation on log power. Empty when there is no in-band peak.',
  rms: 'Square root of the summed x, y and z Welch power spectral density integrated over the band (equals the root-mean-square of the in-band acceleration). Gravity and slow drift are removed by the detrend.',
  band: 'Power inside the band divided by the total power above 0 Hz (detrended spectrum).',
  stability:
    'The recording is split into 4 s windows with 50 % overlap; each window\'s dominant in-band frequency is found. Reported: SD and coefficient of variation of those frequencies, and the share of windows within ±1 Hz of the whole-recording dominant frequency.',
  rate: 'Median interval between motion-sensor samples. The samples are resampled to this uniform rate before the spectrum is computed. The recording is rejected below 31 Hz because the 15 Hz band edge could not be measured.',
};

const axisTick = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const tooltipStyle = {
  backgroundColor: 'hsl(var(--card))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 8,
  fontSize: 12,
};

function Row({ label, tip, value }: { label: string; tip?: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 border-b border-border/60 last:border-0">
      <span className="text-sm text-muted-foreground">
        <HoverTip tip={tip}>{label}</HoverTip>
      </span>
      <span className="text-sm font-medium tabular-nums text-right">{value}</span>
    </div>
  );
}

const TremorAssessment = () => {
  const { toast } = useToast();
  const [phase, setPhase] = useState<RecordingPhase>('ready');
  const [countdown, setCountdown] = useState(3);
  const [timeRemaining, setTimeRemaining] = useState(RECORDING_DURATION);
  const [result, setResult] = useState<TremorRecordingResult | null>(null);
  const [hasMotionPermission, setHasMotionPermission] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);

  const recordingRef = useRef<boolean>(false);
  const readingsRef = useRef<TremorReading[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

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

    readingsRef.current.push({
      timestamp: performance.now(),
      x,
      y,
      z,
      magnitude: Math.sqrt(x * x + y * y + z * z),
    });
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

    window.addEventListener('devicemotion', handleMotionEvent);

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
    const res = analyseMotionSamples(data.map((r) => ({ t: r.timestamp / 1000, x: r.x, y: r.y, z: r.z })));
    if ('error' in res) {
      setPhase('ready');
      toast({ title: 'Recording rejected', description: res.error, variant: 'destructive' });
      return;
    }
    setResult(res);
    setPhase('completed');
  };

  const stopRecording = useCallback(() => {
    recordingRef.current = false;
    window.removeEventListener('devicemotion', handleMotionEvent);

    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    setPhase('analyzing');
    setTimeout(() => analyzeReadings(readingsRef.current), 300);
  }, [handleMotionEvent]);

  useEffect(
    () => () => {
      recordingRef.current = false;
      window.removeEventListener('devicemotion', handleMotionEvent);
      if (intervalRef.current) clearInterval(intervalRef.current);
    },
    [handleMotionEvent],
  );

  const resetAssessment = () => {
    setPhase('ready');
    setTimeRemaining(RECORDING_DURATION);
    setResult(null);
    readingsRef.current = [];
  };

  const progressPercent = ((RECORDING_DURATION - timeRemaining) / RECORDING_DURATION) * 100;

  const spectrumData = result
    ? result.freqs.map((f, k) => ({ f, p: result.psd[k] })).filter((d) => d.f <= 25)
    : [];
  const traceData = result
    ? result.trace.t
        .map((t, i) => ({ t, x: result.trace.x[i], y: result.trace.y[i], z: result.trace.z[i] }))
        .filter((_, i) => i % 2 === 0)
    : [];

  const text = () => (result ? phoneTremorText(result) : '');
  const copy = async () => {
    if (await copyToClipboard(text())) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-foreground">Tremor Assessment</h1>
          <div className="flex flex-wrap items-center gap-2">
            {phase === 'completed' && result && (
              <>
                <Button variant="outline" size="sm" onClick={copy}>
                  {copied ? <Check className="h-4 w-4 mr-2" /> : <Copy className="h-4 w-4 mr-2" />}
                  Copy
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadText('tremor-results.txt', text() + '\n')}>
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </>
            )}
            {phase !== 'ready' && phase !== 'countdown' && (
              <Button variant="outline" size="sm" onClick={resetAssessment}>
                <RotateCcw className="h-4 w-4 mr-2" />
                Reset
              </Button>
            )}
          </div>
        </div>

        {phase !== 'completed' && (
          <Card className="p-8 text-center animate-fade-in">
            <div className="mb-6">
              <div
                className={cn(
                  'inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium',
                  phase === 'ready' && 'bg-muted text-muted-foreground',
                  phase === 'countdown' && 'bg-status-warning-bg text-status-warning',
                  phase === 'recording' && 'bg-status-critical-bg text-status-critical',
                  phase === 'analyzing' && 'bg-primary/10 text-primary',
                )}
              >
                {phase === 'ready' && <HoverTip tip={PLACEMENT_TIP}>Ready</HoverTip>}
                {phase === 'countdown' && `Starting in ${countdown}...`}
                {phase === 'recording' && (
                  <>
                    <span className="h-2 w-2 rounded-full bg-status-critical animate-pulse" />
                    Recording
                  </>
                )}
                {phase === 'analyzing' && 'Analyzing...'}
              </div>
            </div>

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
              <div className="relative w-48 h-48 mx-auto mb-8">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 192 192">
                  <circle cx="96" cy="96" r="88" fill="none" stroke="hsl(var(--muted))" strokeWidth="8" />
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
            )}

            {phase === 'analyzing' && (
              <div className="w-48 h-48 mx-auto mb-8 flex items-center justify-center">
                <div className="relative">
                  <div className="w-24 h-24 border-4 border-primary/30 rounded-full" />
                  <div className="absolute top-0 left-0 w-24 h-24 border-4 border-t-primary rounded-full animate-spin" />
                </div>
              </div>
            )}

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
        )}

        {phase === 'completed' && result && (
          <>
            <Card className="px-4 py-2 animate-fade-in">
              <Row
                label="Dominant frequency"
                tip={TIPS.frequency}
                value={result.dominantFrequencyHz !== null ? `${result.dominantFrequencyHz.toFixed(2)} Hz` : '—'}
              />
              <Row label="RMS amplitude" tip={TIPS.rms} value={`${result.rms.toFixed(3)} m/s²`} />
              {result.bandPowerFraction !== null && (
                <Row label="Band power fraction" tip={TIPS.band} value={`${(result.bandPowerFraction * 100).toFixed(1)} %`} />
              )}
              {result.stability.frequencyHzSd !== null && (
                <Row label="Frequency SD" tip={TIPS.stability} value={`${result.stability.frequencyHzSd.toFixed(2)} Hz`} />
              )}
              {result.stability.frequencyCvPct !== null && (
                <Row label="Frequency CV" tip={TIPS.stability} value={`${result.stability.frequencyCvPct.toFixed(1)} %`} />
              )}
              {result.stability.windowsWithin1HzOfPeakPct !== null && (
                <Row
                  label="Windows within 1 Hz of peak"
                  tip={TIPS.stability}
                  value={`${result.stability.windowsWithin1HzOfPeakPct.toFixed(0)} %`}
                />
              )}
              <Row label="Duration" value={`${result.durationS.toFixed(1)} s`} />
              <Row label="Sampling rate" tip={TIPS.rate} value={`${result.fs.toFixed(1)} Hz`} />
              {result.warnings.map((w) => (
                <p key={w} className="py-2 text-xs text-muted-foreground border-t border-border/60">
                  {w}
                </p>
              ))}
            </Card>

            <Card className="p-4 animate-fade-in">
              <p className="text-sm text-muted-foreground mb-2">Spectrum</p>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={spectrumData} margin={{ left: -8, right: 8, top: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="f" type="number" domain={[0, 25]} tick={axisTick} unit=" Hz" tickFormatter={(v: number) => v.toFixed(0)} />
                    <YAxis tick={axisTick} tickFormatter={(v: number) => v.toExponential(0)} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(v: number) => `${v.toFixed(2)} Hz`} formatter={(v: unknown) => (typeof v === 'number' ? v.toExponential(2) : String(v))} />
                    {result.dominantFrequencyHz !== null && (
                      <ReferenceLine x={result.dominantFrequencyHz} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                    )}
                    <Line dataKey="p" name="Power" stroke="hsl(var(--primary))" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-4 animate-fade-in">
              <p className="text-sm text-muted-foreground mb-2">Acceleration</p>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={traceData} margin={{ left: -8, right: 8, top: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={axisTick} unit=" s" tickFormatter={(v: number) => v.toFixed(0)} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(v: number) => `${v.toFixed(2)} s`} formatter={(v: unknown) => (typeof v === 'number' ? v.toFixed(3) : String(v))} />
                    <Line dataKey="x" name="x" stroke="hsl(var(--chart-1))" dot={false} strokeWidth={1} isAnimationActive={false} />
                    <Line dataKey="y" name="y" stroke="hsl(var(--chart-3))" dot={false} strokeWidth={1} isAnimationActive={false} />
                    <Line dataKey="z" name="z" stroke="hsl(var(--chart-4))" dot={false} strokeWidth={1} isAnimationActive={false} />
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
