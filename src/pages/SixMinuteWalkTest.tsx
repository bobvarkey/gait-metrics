import { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Timer,
  Footprints,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Save,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';

type TestPhase = 'ready' | 'running' | 'paused' | 'completed';

interface TestResults {
  totalDistance: number;
  averageSpeed: number;
  estimatedSteps: number;
  percentOfExpected: number;
  status: 'excellent' | 'good' | 'moderate' | 'low';
}

const SixMinuteWalkTest = () => {
  const { toast } = useToast();
  const [phase, setPhase] = useState<TestPhase>('ready');
  const [timeRemaining, setTimeRemaining] = useState(360); // 6 minutes in seconds
  const [distance, setDistance] = useState<string>('');
  const [lapDistances, setLapDistances] = useState<number[]>([]);
  const [results, setResults] = useState<TestResults | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const expectedDistance = 450; // Expected for age 70+

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const progressPercent = ((360 - timeRemaining) / 360) * 100;

  const startTest = useCallback(() => {
    setPhase('running');
    intervalRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(intervalRef.current!);
          setPhase('completed');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const pauseTest = useCallback(() => {
    setPhase('paused');
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
  }, []);

  const resumeTest = useCallback(() => {
    setPhase('running');
    intervalRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(intervalRef.current!);
          setPhase('completed');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const stopTest = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
    setPhase('completed');
  }, []);

  const resetTest = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
    setPhase('ready');
    setTimeRemaining(360);
    setDistance('');
    setLapDistances([]);
    setResults(null);
  }, []);

  const addLap = useCallback(() => {
    const dist = parseFloat(distance);
    if (!isNaN(dist) && dist > 0) {
      setLapDistances((prev) => [...prev, dist]);
      setDistance('');
    }
  }, [distance]);

  const calculateResults = useCallback(() => {
    const totalDist = lapDistances.reduce((sum, d) => sum + d, 0) + (parseFloat(distance) || 0);
    const timeElapsed = 360 - timeRemaining;
    const avgSpeed = timeElapsed > 0 ? totalDist / timeElapsed : 0;
    const estSteps = Math.round(totalDist / 0.6);
    const percentExp = Math.round((totalDist / expectedDistance) * 100);

    let status: TestResults['status'] = 'low';
    if (totalDist >= 450) status = 'excellent';
    else if (totalDist >= 400) status = 'good';
    else if (totalDist >= 300) status = 'moderate';

    const calculatedResults: TestResults = {
      totalDistance: totalDist,
      averageSpeed: avgSpeed,
      estimatedSteps: estSteps,
      percentOfExpected: percentExp,
      status,
    };

    setResults(calculatedResults);
    return calculatedResults;
  }, [lapDistances, distance, timeRemaining]);

  const saveResults = useCallback(() => {
    const res = results || calculateResults();
    toast({
      title: 'Results Saved',
      description: `6MWT distance of ${res.totalDistance.toFixed(0)}m recorded successfully.`,
    });
  }, [results, calculateResults, toast]);

  useEffect(() => {
    if (phase === 'completed' && !results) {
      calculateResults();
    }
  }, [phase, results, calculateResults]);

  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const statusStyles = {
    excellent: 'bg-status-normal-bg text-status-normal',
    good: 'bg-status-normal-bg text-status-normal',
    moderate: 'bg-status-warning-bg text-status-warning',
    low: 'bg-status-critical-bg text-status-critical',
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">6-Minute Walk Test</h1>
            <p className="text-muted-foreground mt-1">
              Measure functional exercise capacity
            </p>
          </div>
          {phase !== 'ready' && (
            <Button variant="outline" onClick={resetTest}>
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset
            </Button>
          )}
        </div>

        {/* Timer Card */}
        <Card className="p-8 text-center animate-fade-in">
          <div className="mb-6">
            <div
              className={cn(
                'inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium mb-4',
                phase === 'ready' && 'bg-muted text-muted-foreground',
                phase === 'running' && 'bg-primary/10 text-primary',
                phase === 'paused' && 'bg-status-warning-bg text-status-warning',
                phase === 'completed' && 'bg-status-normal-bg text-status-normal'
              )}
            >
              {phase === 'ready' && 'Ready to Start'}
              {phase === 'running' && (
                <>
                  <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                  Test in Progress
                </>
              )}
              {phase === 'paused' && 'Paused'}
              {phase === 'completed' && (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Completed
                </>
              )}
            </div>
          </div>

          {/* Timer Display */}
          <div className="relative w-64 h-64 mx-auto mb-8">
            <svg className="w-full h-full -rotate-90">
              <circle
                cx="128"
                cy="128"
                r="120"
                fill="none"
                stroke="hsl(var(--muted))"
                strokeWidth="12"
              />
              <circle
                cx="128"
                cy="128"
                r="120"
                fill="none"
                stroke="hsl(var(--primary))"
                strokeWidth="12"
                strokeDasharray={`${progressPercent * 7.54} 754`}
                strokeLinecap="round"
                className="transition-all duration-1000"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <Timer className="h-8 w-8 text-muted-foreground mb-2" />
              <span className="text-5xl font-bold tracking-tight">
                {formatTime(timeRemaining)}
              </span>
              <span className="text-sm text-muted-foreground mt-1">remaining</span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="max-w-md mx-auto mb-8">
            <div className="flex justify-between text-xs text-muted-foreground mb-2">
              <span>0:00</span>
              <span>3:00</span>
              <span>6:00</span>
            </div>
            <Progress value={progressPercent} className="h-2" />
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-4">
            {phase === 'ready' && (
              <Button size="lg" onClick={startTest} className="px-8">
                <Play className="h-5 w-5 mr-2" />
                Start Test
              </Button>
            )}
            {phase === 'running' && (
              <>
                <Button size="lg" variant="outline" onClick={pauseTest}>
                  <Pause className="h-5 w-5 mr-2" />
                  Pause
                </Button>
                <Button size="lg" variant="destructive" onClick={stopTest}>
                  <Square className="h-5 w-5 mr-2" />
                  Stop
                </Button>
              </>
            )}
            {phase === 'paused' && (
              <>
                <Button size="lg" onClick={resumeTest} className="px-8">
                  <Play className="h-5 w-5 mr-2" />
                  Resume
                </Button>
                <Button size="lg" variant="destructive" onClick={stopTest}>
                  <Square className="h-5 w-5 mr-2" />
                  End Test
                </Button>
              </>
            )}
          </div>
        </Card>

        {/* Distance Input */}
        {(phase === 'running' || phase === 'paused' || phase === 'completed') && (
          <Card className="p-6 animate-fade-in">
            <h3 className="text-lg font-semibold mb-4">Distance Tracking</h3>
            <div className="flex gap-3">
              <div className="flex-1">
                <Input
                  type="number"
                  placeholder="Enter distance walked (meters)"
                  value={distance}
                  onChange={(e) => setDistance(e.target.value)}
                  className="text-lg"
                />
              </div>
              {phase !== 'completed' && (
                <Button onClick={addLap} disabled={!distance}>
                  Add Lap
                </Button>
              )}
            </div>

            {lapDistances.length > 0 && (
              <div className="mt-4">
                <p className="text-sm text-muted-foreground mb-2">Recorded Laps:</p>
                <div className="flex flex-wrap gap-2">
                  {lapDistances.map((d, i) => (
                    <Badge key={i} variant="secondary" className="text-sm">
                      Lap {i + 1}: {d}m
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 p-4 bg-muted/30 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Running Total:</span>
                <span className="text-2xl font-bold">
                  {(lapDistances.reduce((s, d) => s + d, 0) + (parseFloat(distance) || 0)).toFixed(0)}m
                </span>
              </div>
            </div>
          </Card>
        )}

        {/* Results Card */}
        {phase === 'completed' && results && (
          <Card className="p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-semibold">Test Results</h3>
              <Badge className={cn('capitalize', statusStyles[results.status])}>
                {results.status}
              </Badge>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <Footprints className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{results.totalDistance.toFixed(0)}</p>
                <p className="text-xs text-muted-foreground">meters</p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <TrendingUp className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{results.averageSpeed.toFixed(2)}</p>
                <p className="text-xs text-muted-foreground">m/s avg</p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <Timer className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{results.estimatedSteps}</p>
                <p className="text-xs text-muted-foreground">est. steps</p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <CheckCircle2 className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{results.percentOfExpected}%</p>
                <p className="text-xs text-muted-foreground">of expected</p>
              </div>
            </div>

            {/* Clinical Interpretation */}
            <div
              className={cn(
                'p-4 rounded-lg flex items-start gap-3',
                results.status === 'excellent' || results.status === 'good'
                  ? 'bg-status-normal-bg'
                  : results.status === 'moderate'
                  ? 'bg-status-warning-bg'
                  : 'bg-status-critical-bg'
              )}
            >
              {results.status === 'excellent' || results.status === 'good' ? (
                <CheckCircle2 className="h-5 w-5 text-status-normal mt-0.5" />
              ) : (
                <AlertTriangle
                  className={cn(
                    'h-5 w-5 mt-0.5',
                    results.status === 'moderate' ? 'text-status-warning' : 'text-status-critical'
                  )}
                />
              )}
              <div>
                <p className="font-medium">
                  {results.status === 'excellent' && 'Excellent functional capacity'}
                  {results.status === 'good' && 'Good functional capacity'}
                  {results.status === 'moderate' && 'Moderate functional limitation'}
                  {results.status === 'low' && 'Significant functional limitation'}
                </p>
                <p className="text-sm mt-1 opacity-80">
                  {results.totalDistance >= 400
                    ? 'Walking distance indicates good mobility and exercise tolerance.'
                    : results.totalDistance >= 300
                    ? 'Consider physical therapy evaluation to improve walking endurance.'
                    : 'Recommend comprehensive mobility and fall risk assessment.'}
                </p>
              </div>
            </div>

            <Button onClick={saveResults} className="w-full mt-6">
              <Save className="h-4 w-4 mr-2" />
              Save Results
            </Button>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
};

export default SixMinuteWalkTest;
