import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Activity, 
  Footprints, 
  Scale, 
  RotateCw, 
  Clock, 
  User, 
  ClipboardPaste,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Minus
} from 'lucide-react';
import { toast } from 'sonner';
import { DashboardLayout } from '@/components/layout/DashboardLayout';

interface SharedMetrics {
  timestamp: string;
  testDuration: string;
  durationSeconds: number;
  patientName: string;
  patientId: string;
  stepCount: number;
  metrics: {
    basic: {
      cadence: string;
      speed: string;
      stepLength: string;
      strideLength: string;
      walkDistance: string;
      stepTimeVariability: string;
    };
    symmetry: {
      walkingAsymmetry: string;
      leftRightTimingDiff: string;
      phaseCoordinationIndex: string;
    };
    stability: {
      verticalRMS: string;
      anteroposteriorRMS: string;
      mediolateralRMS: string;
      mediolateralSwayIndex: string;
      harmonicRatio: string;
      stepRegularity: string;
    };
    turning: {
      turnDetected: boolean;
      turnDuration: string;
      turnVelocity: string;
      gaitInitiationDelay: string;
    };
    bandPower: {
      gait: string;
      tremor: string;
    };
  };
}

interface NormalRange {
  min: number;
  max: number;
  unit: string;
}

const normalRanges: Record<string, NormalRange> = {
  cadence: { min: 100, max: 120, unit: 'steps/min' },
  speed: { min: 1.0, max: 1.4, unit: 'm/s' },
  stepLength: { min: 0.6, max: 0.8, unit: 'm' },
  strideLength: { min: 1.2, max: 1.6, unit: 'm' },
  stepTimeVariability: { min: 0, max: 5, unit: '%' },
  walkingAsymmetry: { min: 0, max: 10, unit: '%' },
  leftRightTimingDiff: { min: 0, max: 8, unit: '%' },
  phaseCoordinationIndex: { min: 0, max: 10, unit: '%' },
  harmonicRatio: { min: 1.5, max: 3.0, unit: '' },
  stepRegularity: { min: 0.6, max: 1.0, unit: '' },
};

function getStatus(value: number, range?: NormalRange): 'normal' | 'warning' | 'abnormal' {
  if (!range) return 'normal';
  if (value >= range.min && value <= range.max) return 'normal';
  const deviation = value < range.min 
    ? (range.min - value) / range.min 
    : (value - range.max) / range.max;
  return deviation > 0.3 ? 'abnormal' : 'warning';
}

function StatusIcon({ status }: { status: 'normal' | 'warning' | 'abnormal' }) {
  if (status === 'normal') return <CheckCircle2 className="h-4 w-4 text-green-500" />;
  if (status === 'warning') return <AlertCircle className="h-4 w-4 text-yellow-500" />;
  return <AlertCircle className="h-4 w-4 text-red-500" />;
}

function MetricCard({ 
  label, 
  value, 
  unit, 
  rangeKey,
  highlight 
}: { 
  label: string; 
  value: string; 
  unit: string; 
  rangeKey?: string;
  highlight?: boolean;
}) {
  const numValue = parseFloat(value);
  const range = rangeKey ? normalRanges[rangeKey] : undefined;
  const status = getStatus(numValue, range);
  
  return (
    <div className={`p-3 rounded-lg border ${
      highlight ? 'bg-primary/5 border-primary/30' : 'bg-card'
    } ${status === 'abnormal' ? 'border-red-300 dark:border-red-800' : ''}`}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-muted-foreground uppercase tracking-wide">{label}</span>
        {range && <StatusIcon status={status} />}
      </div>
      <div className={`text-xl font-bold ${
        status === 'abnormal' ? 'text-red-600 dark:text-red-400' : 
        status === 'warning' ? 'text-yellow-600 dark:text-yellow-400' : ''
      }`}>
        {value}
      </div>
      <div className="text-xs text-muted-foreground">{unit}</div>
      {range && (
        <div className="text-[10px] text-muted-foreground mt-1">
          Normal: {range.min}-{range.max} {range.unit}
        </div>
      )}
    </div>
  );
}

export default function MetricsViewer() {
  const [jsonInput, setJsonInput] = useState('');
  const [metrics, setMetrics] = useState<SharedMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parseMetrics = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (!parsed.metrics || !parsed.timestamp) {
        throw new Error('Invalid metrics format');
      }
      setMetrics(parsed);
      setError(null);
      toast.success('Metrics loaded successfully!');
    } catch (e) {
      setError('Invalid JSON format. Please paste valid metrics data.');
      toast.error('Failed to parse metrics');
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setJsonInput(text);
      // Auto-parse if it looks like JSON
      if (text.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(text);
          if (parsed.metrics && parsed.timestamp) {
            setMetrics(parsed);
            setError(null);
            toast.success('Metrics loaded from clipboard!');
          }
        } catch {
          // Not valid JSON, just set the text
        }
      }
    } catch {
      toast.error('Failed to read clipboard');
    }
  };

  const clearMetrics = () => {
    setMetrics(null);
    setJsonInput('');
    setError(null);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Metrics Viewer</h1>
            <p className="text-muted-foreground">
              Paste shared gait metrics JSON to view the analysis dashboard
            </p>
          </div>
          {metrics && (
            <Button variant="outline" onClick={clearMetrics}>
              Clear & Load New
            </Button>
          )}
        </div>

        {!metrics ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardPaste className="h-5 w-5" />
                Load Shared Metrics
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Button onClick={pasteFromClipboard} className="gap-2">
                  <ClipboardPaste className="h-4 w-4" />
                  Paste from Clipboard
                </Button>
              </div>
              
              <div className="relative">
                <Textarea
                  placeholder='Paste JSON metrics here (e.g., {"timestamp": "...", "metrics": {...}})'
                  value={jsonInput}
                  onChange={(e) => setJsonInput(e.target.value)}
                  className="min-h-[200px] font-mono text-sm"
                />
              </div>
              
              {error && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
                  {error}
                </div>
              )}
              
              <Button onClick={parseMetrics} disabled={!jsonInput.trim()} className="w-full">
                Load Metrics
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {/* Header Info */}
            <Card>
              <CardContent className="pt-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <User className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Patient</p>
                      <p className="font-semibold">{metrics.patientName}</p>
                      <p className="text-xs text-muted-foreground">{metrics.patientId}</p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-500/10">
                      <Clock className="h-5 w-5 text-blue-500" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Test Duration</p>
                      <p className="font-semibold text-xl">{metrics.testDuration}</p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-green-500/10">
                      <Footprints className="h-5 w-5 text-green-500" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Steps</p>
                      <p className="font-semibold text-xl">{metrics.stepCount}</p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-purple-500/10">
                      <Activity className="h-5 w-5 text-purple-500" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Recorded</p>
                      <p className="font-semibold text-sm">
                        {new Date(metrics.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Metrics Dashboard */}
            <Tabs defaultValue="basic" className="w-full">
              <TabsList className="grid w-full grid-cols-5">
                <TabsTrigger value="basic" className="gap-1">
                  <Footprints className="h-4 w-4" />
                  <span className="hidden sm:inline">Basic</span>
                </TabsTrigger>
                <TabsTrigger value="symmetry" className="gap-1">
                  <Activity className="h-4 w-4" />
                  <span className="hidden sm:inline">Symmetry</span>
                </TabsTrigger>
                <TabsTrigger value="stability" className="gap-1">
                  <Scale className="h-4 w-4" />
                  <span className="hidden sm:inline">Stability</span>
                </TabsTrigger>
                <TabsTrigger value="turning" className="gap-1">
                  <RotateCw className="h-4 w-4" />
                  <span className="hidden sm:inline">Turning</span>
                </TabsTrigger>
                <TabsTrigger value="summary" className="gap-1">
                  <TrendingUp className="h-4 w-4" />
                  <span className="hidden sm:inline">Summary</span>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="basic" className="mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Spatiotemporal Metrics</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                      <MetricCard 
                        label="Cadence" 
                        value={metrics.metrics.basic.cadence} 
                        unit="steps/min" 
                        rangeKey="cadence"
                        highlight 
                      />
                      <MetricCard 
                        label="Speed" 
                        value={metrics.metrics.basic.speed} 
                        unit="m/s" 
                        rangeKey="speed"
                        highlight 
                      />
                      <MetricCard 
                        label="Step Length" 
                        value={metrics.metrics.basic.stepLength} 
                        unit="m" 
                        rangeKey="stepLength"
                      />
                      <MetricCard 
                        label="Stride Length" 
                        value={metrics.metrics.basic.strideLength} 
                        unit="m" 
                        rangeKey="strideLength"
                      />
                      <MetricCard 
                        label="Distance" 
                        value={metrics.metrics.basic.walkDistance} 
                        unit="m" 
                      />
                      <MetricCard 
                        label="Step CV" 
                        value={metrics.metrics.basic.stepTimeVariability} 
                        unit="%" 
                        rangeKey="stepTimeVariability"
                      />
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="symmetry" className="mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Symmetry & Coordination</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <MetricCard 
                        label="Walking Asymmetry" 
                        value={metrics.metrics.symmetry.walkingAsymmetry} 
                        unit="%" 
                        rangeKey="walkingAsymmetry"
                        highlight 
                      />
                      <MetricCard 
                        label="L-R Timing Difference" 
                        value={metrics.metrics.symmetry.leftRightTimingDiff} 
                        unit="%" 
                        rangeKey="leftRightTimingDiff"
                      />
                      <MetricCard 
                        label="Phase Coordination Index" 
                        value={metrics.metrics.symmetry.phaseCoordinationIndex} 
                        unit="%" 
                        rangeKey="phaseCoordinationIndex"
                      />
                    </div>
                    <div className="mt-4 p-3 rounded-lg bg-muted/50">
                      <p className="text-sm text-muted-foreground">
                        <strong>Clinical Note:</strong> Asymmetry values above 10% may indicate compensatory gait patterns 
                        or underlying musculoskeletal/neurological conditions.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="stability" className="mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Stability & Balance</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                      <MetricCard 
                        label="Vertical RMS" 
                        value={metrics.metrics.stability.verticalRMS} 
                        unit="m/s²" 
                        highlight 
                      />
                      <MetricCard 
                        label="AP RMS" 
                        value={metrics.metrics.stability.anteroposteriorRMS} 
                        unit="m/s²" 
                      />
                      <MetricCard 
                        label="ML RMS" 
                        value={metrics.metrics.stability.mediolateralRMS} 
                        unit="m/s²" 
                      />
                      <MetricCard 
                        label="ML Sway Index" 
                        value={metrics.metrics.stability.mediolateralSwayIndex} 
                        unit="" 
                        highlight 
                      />
                      <MetricCard 
                        label="Harmonic Ratio" 
                        value={metrics.metrics.stability.harmonicRatio} 
                        unit="" 
                        rangeKey="harmonicRatio"
                      />
                      <MetricCard 
                        label="Step Regularity" 
                        value={metrics.metrics.stability.stepRegularity} 
                        unit="" 
                        rangeKey="stepRegularity"
                      />
                    </div>
                    <div className="mt-4 p-3 rounded-lg bg-muted/50">
                      <p className="text-sm text-muted-foreground">
                        <strong>Clinical Note:</strong> Higher harmonic ratio indicates smoother gait. 
                        Elevated ML sway may indicate balance deficits and fall risk.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="turning" className="mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Turning & Transitions</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="p-4 rounded-lg border bg-card">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-sm text-muted-foreground">Turn Detected</span>
                          <Badge variant={metrics.metrics.turning.turnDetected ? 'default' : 'secondary'}>
                            {metrics.metrics.turning.turnDetected ? 'Yes' : 'No'}
                          </Badge>
                        </div>
                        {metrics.metrics.turning.turnDetected && (
                          <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                            <div>
                              <span className="text-muted-foreground">Duration:</span>
                              <span className="ml-1 font-medium">{metrics.metrics.turning.turnDuration}s</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Velocity:</span>
                              <span className="ml-1 font-medium">{metrics.metrics.turning.turnVelocity}°/s</span>
                            </div>
                          </div>
                        )}
                      </div>
                      <MetricCard 
                        label="Gait Initiation Delay" 
                        value={metrics.metrics.turning.gaitInitiationDelay} 
                        unit="ms" 
                        highlight 
                      />
                      <div className="p-4 rounded-lg border bg-card">
                        <div className="text-sm text-muted-foreground mb-2">Band Power</div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="text-xs text-muted-foreground">Gait (0.5-3Hz)</span>
                            <p className="font-bold text-primary">{metrics.metrics.bandPower.gait}</p>
                          </div>
                          <div>
                            <span className="text-xs text-muted-foreground">Tremor (3-8Hz)</span>
                            <p className="font-bold text-orange-500">{metrics.metrics.bandPower.tremor}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="summary" className="mt-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Clinical Summary</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Key Findings */}
                      <div className="p-4 rounded-lg border bg-card">
                        <h3 className="font-semibold mb-3 flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-green-500" />
                          Key Findings
                        </h3>
                        <ul className="space-y-2 text-sm">
                          <li className="flex items-start gap-2">
                            <Minus className="h-4 w-4 mt-0.5 text-muted-foreground" />
                            <span>
                              Cadence: {metrics.metrics.basic.cadence} steps/min 
                              {parseFloat(metrics.metrics.basic.cadence) >= 100 ? ' (normal)' : ' (below normal)'}
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Minus className="h-4 w-4 mt-0.5 text-muted-foreground" />
                            <span>
                              Walking speed: {metrics.metrics.basic.speed} m/s
                              {parseFloat(metrics.metrics.basic.speed) >= 1.0 ? ' (functional)' : ' (reduced)'}
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Minus className="h-4 w-4 mt-0.5 text-muted-foreground" />
                            <span>
                              Asymmetry: {metrics.metrics.symmetry.walkingAsymmetry}%
                              {parseFloat(metrics.metrics.symmetry.walkingAsymmetry) <= 10 ? ' (acceptable)' : ' (elevated)'}
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <Minus className="h-4 w-4 mt-0.5 text-muted-foreground" />
                            <span>
                              Test completed: {metrics.stepCount} steps in {metrics.testDuration}
                            </span>
                          </li>
                        </ul>
                      </div>

                      {/* Risk Assessment */}
                      <div className="p-4 rounded-lg border bg-card">
                        <h3 className="font-semibold mb-3 flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 text-yellow-500" />
                          Risk Indicators
                        </h3>
                        <ul className="space-y-2 text-sm">
                          {parseFloat(metrics.metrics.stability.mediolateralSwayIndex) > 0.5 && (
                            <li className="flex items-start gap-2 text-yellow-700 dark:text-yellow-400">
                              <TrendingUp className="h-4 w-4 mt-0.5" />
                              <span>Elevated mediolateral sway - monitor for fall risk</span>
                            </li>
                          )}
                          {parseFloat(metrics.metrics.symmetry.walkingAsymmetry) > 15 && (
                            <li className="flex items-start gap-2 text-yellow-700 dark:text-yellow-400">
                              <TrendingUp className="h-4 w-4 mt-0.5" />
                              <span>High walking asymmetry - evaluate for compensatory patterns</span>
                            </li>
                          )}
                          {parseFloat(metrics.metrics.basic.speed) < 0.8 && (
                            <li className="flex items-start gap-2 text-red-700 dark:text-red-400">
                              <TrendingDown className="h-4 w-4 mt-0.5" />
                              <span>Reduced gait speed - associated with increased fall risk</span>
                            </li>
                          )}
                          {parseFloat(metrics.metrics.bandPower.tremor) > 0.1 && (
                            <li className="flex items-start gap-2 text-yellow-700 dark:text-yellow-400">
                              <Activity className="h-4 w-4 mt-0.5" />
                              <span>Tremor band activity detected - evaluate for movement disorders</span>
                            </li>
                          )}
                          {parseFloat(metrics.metrics.stability.mediolateralSwayIndex) <= 0.5 &&
                           parseFloat(metrics.metrics.symmetry.walkingAsymmetry) <= 15 &&
                           parseFloat(metrics.metrics.basic.speed) >= 0.8 && (
                            <li className="flex items-start gap-2 text-green-700 dark:text-green-400">
                              <CheckCircle2 className="h-4 w-4 mt-0.5" />
                              <span>No significant risk indicators detected</span>
                            </li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="p-4 rounded-lg bg-muted/50 border">
                      <p className="text-xs text-muted-foreground">
                        <strong>Disclaimer:</strong> This analysis is for clinical decision support only. 
                        All findings should be interpreted in the context of the patient's complete clinical picture 
                        and verified by qualified healthcare professionals.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
