import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  ReferenceLine,
  Area,
  AreaChart,
  ComposedChart,
  Bar,
} from 'recharts';
import { Activity, Footprints } from 'lucide-react';
import { GaitSession } from '@/types/gaitSession';

interface GaitStripProps {
  session: GaitSession;
}

interface StripData {
  t: number;
  stepEvent: number | null;
  strideLength: number;
  mlSway: number;
  speed: number;
  leftStep: boolean;
  rightStep: boolean;
}

export function GaitStrip({ session }: GaitStripProps) {
  const stripData = useMemo(() => {
    if (!session.correctedReadings || session.correctedReadings.length === 0) {
      return [];
    }

    const readings = session.correctedReadings;
    const peaks = session.peakIndices || [];
    const startTime = readings[0]?.timestamp || 0;
    const sampleRate = 60;

    // Downsample for visualization (every 10th sample ~= 6Hz display)
    const downsampleFactor = 10;
    const data: StripData[] = [];

    // Calculate running metrics
    let cumulativeSteps = 0;
    let lastPeakIdx = 0;

    for (let i = 0; i < readings.length; i += downsampleFactor) {
      const reading = readings[i];
      const t = (reading.timestamp - startTime) / 1000; // seconds

      // Check for step events in this window
      const stepsInWindow = peaks.filter(
        p => p >= i - downsampleFactor && p < i + downsampleFactor
      );
      const hasStep = stepsInWindow.length > 0;
      
      // Alternate left/right based on step count
      const isLeftStep = hasStep && cumulativeSteps % 2 === 0;
      const isRightStep = hasStep && cumulativeSteps % 2 === 1;
      if (hasStep) cumulativeSteps++;

      // Estimate stride length from step intervals
      let strideLength = 0.65; // default
      if (peaks.length > 1) {
        const nearestPeakIdx = peaks.findIndex(p => p >= i);
        if (nearestPeakIdx > 0) {
          const interval = (peaks[nearestPeakIdx] - peaks[nearestPeakIdx - 1]) / sampleRate;
          // Rough estimate: stride length ≈ 0.4 + cadence factor
          const instantCadence = 60 / interval;
          strideLength = 0.4 + (instantCadence / 150) * 0.4;
        }
      }

      // Mediolateral sway (x-axis acceleration, smoothed)
      const windowStart = Math.max(0, i - 30);
      const windowEnd = Math.min(readings.length, i + 30);
      const mlWindow = readings.slice(windowStart, windowEnd).map(r => r.x);
      const mlSway = Math.sqrt(
        mlWindow.reduce((sum, x) => sum + x * x, 0) / mlWindow.length
      );

      // Instantaneous speed estimate
      const mag = reading.magnitude;
      // Simple speed proxy from acceleration magnitude
      const speed = 0.5 + mag * 0.3;

      data.push({
        t: parseFloat(t.toFixed(1)),
        stepEvent: hasStep ? (isLeftStep ? 1 : -1) : null,
        strideLength,
        mlSway,
        speed,
        leftStep: isLeftStep,
        rightStep: isRightStep,
      });
    }

    return data;
  }, [session]);

  if (stripData.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Gait Strip
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-muted-foreground text-sm">
            No sensor data available for visualization
          </div>
        </CardContent>
      </Card>
    );
  }

  // Calculate summary stats
  const avgSpeed = stripData.reduce((s, d) => s + d.speed, 0) / stripData.length;
  const avgStride = stripData.reduce((s, d) => s + d.strideLength, 0) / stripData.length;
  const avgSway = stripData.reduce((s, d) => s + d.mlSway, 0) / stripData.length;
  const totalSteps = session.stepCount || 0;
  const duration = session.durationSeconds;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Footprints className="h-4 w-4 text-primary" />
            Composite Gait Strip
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {totalSteps} steps
            </Badge>
            <Badge variant="outline" className="text-xs">
              {duration}s
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-1 p-3">
        {/* Summary Row */}
        <div className="grid grid-cols-4 gap-2 mb-3 text-center">
          <div className="p-2 rounded bg-muted/50">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">Avg Speed</div>
            <div className="text-lg font-bold text-primary">{avgSpeed.toFixed(2)}</div>
            <div className="text-[10px] text-muted-foreground">m/s</div>
          </div>
          <div className="p-2 rounded bg-muted/50">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">Avg Stride</div>
            <div className="text-lg font-bold text-chart-2">{avgStride.toFixed(2)}</div>
            <div className="text-[10px] text-muted-foreground">m</div>
          </div>
          <div className="p-2 rounded bg-muted/50">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">ML Sway</div>
            <div className="text-lg font-bold text-chart-4">{avgSway.toFixed(3)}</div>
            <div className="text-[10px] text-muted-foreground">m/s²</div>
          </div>
          <div className="p-2 rounded bg-muted/50">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">Cadence</div>
            <div className="text-lg font-bold text-chart-5">{((totalSteps / duration) * 60).toFixed(0)}</div>
            <div className="text-[10px] text-muted-foreground">steps/min</div>
          </div>
        </div>

        {/* Strip Charts */}
        <div className="space-y-0 border rounded-lg overflow-hidden">
          {/* 1. Step Timeline */}
          <div className="border-b bg-muted/20 px-2 py-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Step Timeline
              </span>
              <div className="flex items-center gap-2 text-[9px]">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-blue-500" /> L
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-orange-500" /> R
                </span>
              </div>
            </div>
          </div>
          <div className="h-12 px-1">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={stripData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="t" hide />
                <YAxis domain={[-1.5, 1.5]} hide />
                <ReferenceLine y={0} stroke="hsl(var(--border))" strokeDasharray="2 2" />
                {stripData
                  .filter(d => d.leftStep)
                  .map((d, i) => (
                    <ReferenceLine
                      key={`l-${i}`}
                      x={d.t}
                      stroke="hsl(217, 91%, 60%)"
                      strokeWidth={2}
                    />
                  ))}
                {stripData
                  .filter(d => d.rightStep)
                  .map((d, i) => (
                    <ReferenceLine
                      key={`r-${i}`}
                      x={d.t}
                      stroke="hsl(24, 95%, 53%)"
                      strokeWidth={2}
                    />
                  ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* 2. Stride Length Trace */}
          <div className="border-t border-b bg-muted/20 px-2 py-1">
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Stride Length
            </span>
          </div>
          <div className="h-16 px-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stripData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="strideGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--chart-2))" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(var(--chart-2))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" hide />
                <YAxis domain={[0.4, 1.0]} hide />
                <ReferenceLine y={0.65} stroke="hsl(var(--border))" strokeDasharray="2 2" />
                <Area
                  type="monotone"
                  dataKey="strideLength"
                  stroke="hsl(var(--chart-2))"
                  strokeWidth={1.5}
                  fill="url(#strideGrad)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* 3. Mediolateral Sway */}
          <div className="border-t border-b bg-muted/20 px-2 py-1">
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Mediolateral Sway
            </span>
          </div>
          <div className="h-16 px-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stripData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="swayGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--chart-4))" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(var(--chart-4))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" hide />
                <YAxis domain={['auto', 'auto']} hide />
                <Area
                  type="monotone"
                  dataKey="mlSway"
                  stroke="hsl(var(--chart-4))"
                  strokeWidth={1.5}
                  fill="url(#swayGrad)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* 4. Speed Trend */}
          <div className="border-t border-b bg-muted/20 px-2 py-1">
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Speed Trend
            </span>
          </div>
          <div className="h-16 px-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stripData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="speedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" hide />
                <YAxis domain={['auto', 'auto']} hide />
                <ReferenceLine y={avgSpeed} stroke="hsl(var(--border))" strokeDasharray="2 2" />
                <Area
                  type="monotone"
                  dataKey="speed"
                  stroke="hsl(var(--primary))"
                  strokeWidth={1.5}
                  fill="url(#speedGrad)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Time Axis */}
          <div className="border-t bg-muted/10 px-2 py-1 flex justify-between text-[9px] text-muted-foreground">
            <span>0s</span>
            <span>{(duration / 4).toFixed(0)}s</span>
            <span>{(duration / 2).toFixed(0)}s</span>
            <span>{((duration * 3) / 4).toFixed(0)}s</span>
            <span>{duration}s</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
