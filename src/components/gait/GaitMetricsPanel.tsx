import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import {
  Activity,
  Footprints,
  BarChart3,
  Scale,
  Timer,
  RotateCw,
  TrendingDown,
  AlertTriangle,
} from 'lucide-react';
import { GaitSession, GaitSessionMetrics } from '@/types/gaitSession';

interface GaitMetricsPanelProps {
  session?: GaitSession | null;
  liveMetrics?: Partial<GaitSessionMetrics>;
}

interface MetricDisplayProps {
  label: string;
  value: number | undefined;
  unit: string;
  normalRange?: { min: number; max: number };
  higherIsBetter?: boolean;
  precision?: number;
  fallRiskMarker?: boolean;
}

function MetricDisplay({
  label,
  value,
  unit,
  normalRange,
  higherIsBetter = true,
  precision = 2,
  fallRiskMarker,
}: MetricDisplayProps) {
  let status: 'normal' | 'warning' | 'critical' = 'normal';
  
  if (value !== undefined && normalRange) {
    if (value < normalRange.min) {
      status = higherIsBetter ? 'warning' : 'normal';
    } else if (value > normalRange.max) {
      status = higherIsBetter ? 'normal' : 'warning';
    }
  }

  const statusColors = {
    normal: 'text-green-600',
    warning: 'text-yellow-600',
    critical: 'text-red-600',
  };

  return (
    <div className="p-3 rounded-lg bg-muted/50 space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        {fallRiskMarker && (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
            <AlertTriangle className="h-2.5 w-2.5 mr-0.5" />
            Fall Risk
          </Badge>
        )}
      </div>
      <div className="flex items-baseline gap-1">
        <span className={`text-xl font-bold ${value !== undefined ? statusColors[status] : 'text-muted-foreground'}`}>
          {value !== undefined ? value.toFixed(precision) : '—'}
        </span>
        <span className="text-xs text-muted-foreground">{unit}</span>
      </div>
      {normalRange && (
        <div className="text-[10px] text-muted-foreground">
          Normal: {normalRange.min}–{normalRange.max} {unit}
        </div>
      )}
    </div>
  );
}

export function GaitMetricsPanel({ session, liveMetrics }: GaitMetricsPanelProps) {
  const metrics = session?.metrics || liveMetrics || {};

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-primary" />
          Comprehensive Gait Analysis
        </CardTitle>
        <CardDescription>
          {session
            ? `Session from ${new Date(session.timestamp).toLocaleString()}`
            : 'Live metrics'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="spatiotemporal" className="w-full">
          <TabsList className="grid w-full grid-cols-3 lg:grid-cols-6 h-auto">
            <TabsTrigger value="spatiotemporal" className="text-xs">
              <Footprints className="h-3 w-3 mr-1" />
              Basic
            </TabsTrigger>
            <TabsTrigger value="stability" className="text-xs">
              <Activity className="h-3 w-3 mr-1" />
              Stability
            </TabsTrigger>
            <TabsTrigger value="balance" className="text-xs">
              <Scale className="h-3 w-3 mr-1" />
              Balance
            </TabsTrigger>
            <TabsTrigger value="symmetry" className="text-xs">
              <BarChart3 className="h-3 w-3 mr-1" />
              Symmetry
            </TabsTrigger>
            <TabsTrigger value="fatigue" className="text-xs">
              <TrendingDown className="h-3 w-3 mr-1" />
              Fatigue
            </TabsTrigger>
            <TabsTrigger value="turning" className="text-xs">
              <RotateCw className="h-3 w-3 mr-1" />
              Turning
            </TabsTrigger>
          </TabsList>

          {/* Spatiotemporal */}
          <TabsContent value="spatiotemporal" className="mt-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <MetricDisplay
                label="Walking Speed"
                value={metrics.walkingSpeed}
                unit="m/s"
                normalRange={{ min: 0.8, max: 1.4 }}
                precision={2}
              />
              <MetricDisplay
                label="Step Length"
                value={metrics.stepLength}
                unit="m"
                normalRange={{ min: 0.5, max: 0.8 }}
                precision={2}
              />
              <MetricDisplay
                label="Stride Length"
                value={metrics.strideLength}
                unit="m"
                normalRange={{ min: 1.0, max: 1.6 }}
                precision={2}
              />
              <MetricDisplay
                label="Cadence"
                value={metrics.cadence}
                unit="steps/min"
                normalRange={{ min: 100, max: 130 }}
                precision={0}
              />
              <MetricDisplay
                label="Step Time Variability"
                value={metrics.stepTimeVariability}
                unit="%CV"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Stride Length Variability"
                value={metrics.strideLengthVariability}
                unit="%CV"
                normalRange={{ min: 0, max: 3 }}
                higherIsBetter={false}
                precision={1}
                fallRiskMarker
              />
              <MetricDisplay
                label="Walking Asymmetry"
                value={metrics.walkingAsymmetry}
                unit="%"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Walk Distance"
                value={metrics.walkDistance}
                unit="m"
                precision={0}
              />
            </div>
          </TabsContent>

          {/* Stability & Balance Proxies */}
          <TabsContent value="stability" className="mt-4">
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium mb-2">Trunk Acceleration (While Walking)</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <MetricDisplay
                    label="Vertical Trunk RMS"
                    value={metrics.verticalRMS}
                    unit="m/s²"
                    normalRange={{ min: 0.1, max: 0.5 }}
                    higherIsBetter={false}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Mediolateral Sway Index"
                    value={metrics.mediolateralSwayIndex}
                    unit=""
                    normalRange={{ min: 0, max: 0.3 }}
                    higherIsBetter={false}
                    precision={2}
                    fallRiskMarker
                  />
                  <MetricDisplay
                    label="Gait Smoothness (HR)"
                    value={metrics.harmonicRatio}
                    unit=""
                    normalRange={{ min: 1.5, max: 3.0 }}
                    precision={2}
                  />
                </div>
              </div>
              <div>
                <h4 className="text-sm font-medium mb-2">Additional Stability Metrics</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <MetricDisplay
                    label="Anteroposterior RMS"
                    value={metrics.anteroposteriorRMS}
                    unit="m/s²"
                    normalRange={{ min: 0.1, max: 0.4 }}
                    higherIsBetter={false}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Mediolateral RMS"
                    value={metrics.mediolateralRMS}
                    unit="m/s²"
                    normalRange={{ min: 0.05, max: 0.25 }}
                    higherIsBetter={false}
                    precision={2}
                    fallRiskMarker
                  />
                  <MetricDisplay
                    label="Step Regularity"
                    value={metrics.stepRegularity}
                    unit=""
                    normalRange={{ min: 0.6, max: 1.0 }}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Stride Regularity"
                    value={metrics.strideRegularity}
                    unit=""
                    normalRange={{ min: 0.7, max: 1.0 }}
                    precision={2}
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Balance */}
          <TabsContent value="balance" className="mt-4">
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium mb-2">While Walking</h4>
                <div className="grid grid-cols-2 gap-3">
                  <MetricDisplay
                    label="Mediolateral Sway Index"
                    value={metrics.mediolateralSwayIndex}
                    unit=""
                    normalRange={{ min: 0, max: 0.3 }}
                    higherIsBetter={false}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Step Width Surrogate"
                    value={metrics.stepWidthSurrogate}
                    unit="m"
                    normalRange={{ min: 0.05, max: 0.15 }}
                    precision={2}
                  />
                </div>
              </div>
              <div className="p-4 rounded-lg border bg-muted/20">
                <h4 className="text-sm font-medium mb-2">Standing Tests (requires dedicated test)</h4>
                <p className="text-xs text-muted-foreground mb-3">
                  These metrics require a separate standing balance test:
                </p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li>• Quiet-standing sway area</li>
                  <li>• Postural sway velocity</li>
                  <li>• Romberg ratio (eyes open vs closed)</li>
                </ul>
              </div>
            </div>
          </TabsContent>

          {/* Symmetry & Coordination */}
          <TabsContent value="symmetry" className="mt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <MetricDisplay
                label="Walking Asymmetry"
                value={metrics.walkingAsymmetry}
                unit="%"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="L-R Timing Difference"
                value={metrics.leftRightTimingAsymmetry}
                unit="%"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="L-R Length Asymmetry"
                value={metrics.leftRightLengthAsymmetry}
                unit="%"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Phase Coordination Index"
                value={metrics.phaseCoordinationIndex}
                unit="%"
                normalRange={{ min: 0, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
            </div>
            <div className="mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
              <p className="text-xs text-amber-800 dark:text-amber-200">
                <strong>Clinical Note:</strong> Asymmetry metrics can detect early signs of stroke, hemiparesis, and gait decompensation.
              </p>
            </div>
          </TabsContent>

          {/* Fatigue */}
          <TabsContent value="fatigue" className="mt-4">
            <div className="grid grid-cols-2 gap-3">
              <MetricDisplay
                label="Speed Decay"
                value={metrics.speedDecay}
                unit="%"
                normalRange={{ min: -10, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Cadence Drift"
                value={metrics.cadenceDrift}
                unit="%"
                normalRange={{ min: -10, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Stride Shortening"
                value={metrics.strideShortening}
                unit="%"
                normalRange={{ min: -10, max: 5 }}
                higherIsBetter={false}
                precision={1}
              />
              <MetricDisplay
                label="Variability Slope"
                value={metrics.variabilitySlope}
                unit="%/min"
                normalRange={{ min: -1, max: 1 }}
                higherIsBetter={false}
                precision={2}
              />
            </div>
            <div className="mt-4 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
              <p className="text-xs text-blue-800 dark:text-blue-200">
                <strong>Clinical Note:</strong> Fatigue metrics are valuable for MS, myopathies, cardiopulmonary disease, and frailty assessment. Best measured during 2–6 minute walks.
              </p>
            </div>
          </TabsContent>

          {/* Turning */}
          <TabsContent value="turning" className="mt-4">
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium mb-2">Turn Metrics</h4>
                <div className="grid grid-cols-2 gap-3">
                  <MetricDisplay
                    label="Turn Duration"
                    value={metrics.turnDuration}
                    unit="s"
                    normalRange={{ min: 0.5, max: 2.0 }}
                    higherIsBetter={false}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Turn Angular Velocity"
                    value={metrics.turnAngularVelocity}
                    unit="°/s"
                    normalRange={{ min: 90, max: 200 }}
                    precision={0}
                  />
                  <MetricDisplay
                    label="Steps Per Turn"
                    value={metrics.stepsPerTurn}
                    unit=""
                    normalRange={{ min: 2, max: 5 }}
                    higherIsBetter={false}
                    precision={1}
                  />
                  <MetricDisplay
                    label="Turn Smoothness"
                    value={metrics.turnSmoothness}
                    unit=""
                    normalRange={{ min: 0.7, max: 1.0 }}
                    precision={2}
                  />
                </div>
              </div>
              <div>
                <h4 className="text-sm font-medium mb-2">Transitions</h4>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <MetricDisplay
                    label="Gait Initiation Delay"
                    value={metrics.gaitInitiationTime !== undefined ? metrics.gaitInitiationTime * 1000 : undefined}
                    unit="ms"
                    normalRange={{ min: 200, max: 1000 }}
                    higherIsBetter={false}
                    precision={0}
                  />
                  <MetricDisplay
                    label="Start Hesitation"
                    value={metrics.startHesitation}
                    unit=""
                    normalRange={{ min: 0, max: 0.3 }}
                    higherIsBetter={false}
                    precision={2}
                  />
                  <MetricDisplay
                    label="Stop Stability"
                    value={metrics.stopStability}
                    unit=""
                    normalRange={{ min: 0.7, max: 1.0 }}
                    precision={2}
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800">
                <p className="text-xs text-purple-800 dark:text-purple-200">
                  <strong>Clinical Note:</strong> Turning metrics are often more sensitive indicators of gait impairment than straight walking analysis.
                </p>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
