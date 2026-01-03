import { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
  ChevronRight,
  Hash,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { Trial } from '@/types/assessment';

type TestPhase = 'ready' | 'running' | 'paused' | 'trial-complete' | 'completed';

interface TrialResults {
  totalDistance: number;
  averageSpeed: number;
  estimatedSteps: number;
  percentOfExpected: number;
  status: 'excellent' | 'good' | 'moderate' | 'low';
}

const SixMinuteWalkTest = () => {
  const { toast } = useToast();
  const [numberOfTrials, setNumberOfTrials] = useState<string>('1');
  const [testDurationSeconds, setTestDurationSeconds] = useState(360);
  const [currentTrial, setCurrentTrial] = useState(1);
  const [completedTrials, setCompletedTrials] = useState<Trial[]>([]);
  const [phase, setPhase] = useState<TestPhase>('ready');
  const [timeRemaining, setTimeRemaining] = useState(360);
  const [distance, setDistance] = useState<string>('');
  const [lapDistances, setLapDistances] = useState<number[]>([]);
  const [averagedResults, setAveragedResults] = useState<TrialResults | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const duration = testDurationSeconds;
  const expectedDistance = 450 * (duration / 360);
  const totalTrials = parseInt(numberOfTrials);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const progressPercent = duration > 0 ? ((duration - timeRemaining) / duration) * 100 : 0;

  const startTest = useCallback(() => {
    setPhase('running');
    intervalRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(intervalRef.current!);
          setPhase('trial-complete');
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
          setPhase('trial-complete');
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
    setPhase('trial-complete');
  }, []);

  const resetTest = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
    setPhase('ready');
    setTimeRemaining(duration);
    setDistance('');
    setLapDistances([]);
    setCurrentTrial(1);
    setCompletedTrials([]);
    setAveragedResults(null);
  }, [duration]);

  const addLap = useCallback(() => {
    const dist = parseFloat(distance);
    if (!isNaN(dist) && dist > 0) {
      setLapDistances((prev) => [...prev, dist]);
      setDistance('');
    }
  }, [distance]);

  const completeTrial = useCallback(() => {
    const totalDist =
      lapDistances.reduce((sum, d) => sum + d, 0) + (parseFloat(distance) || 0);
    const timeElapsed = duration - timeRemaining;

    const trial: Trial = {
      id: `trial-${currentTrial}`,
      trialNumber: currentTrial,
      distance: totalDist,
      timeElapsed: timeElapsed > 0 ? timeElapsed : duration,
      averageSpeed: timeElapsed > 0 ? totalDist / timeElapsed : totalDist / duration,
      lapDistances: [...lapDistances],
      completedAt: new Date(),
    };

    const updatedTrials = [...completedTrials, trial];
    setCompletedTrials(updatedTrials);

    if (currentTrial < totalTrials) {
      // More trials to go
      setCurrentTrial((prev) => prev + 1);
      setTimeRemaining(duration);
      setDistance('');
      setLapDistances([]);
      setPhase('ready');
      toast({
        title: `Trial ${currentTrial} Complete`,
        description: `Distance: ${totalDist.toFixed(0)}m. ${
          totalTrials - currentTrial
        } trial(s) remaining.`,
      });
    } else {
      // All trials complete - calculate average
      calculateAverageResults(updatedTrials);
      setPhase('completed');
    }
  }, [lapDistances, distance, timeRemaining, currentTrial, totalTrials, completedTrials, toast, duration]);

  const calculateAverageResults = (trials: Trial[]) => {
    const avgDistance = trials.reduce((sum, t) => sum + t.distance, 0) / trials.length;
    const avgSpeed = trials.reduce((sum, t) => sum + t.averageSpeed, 0) / trials.length;
    const estSteps = Math.round(avgDistance / 0.6);
    const percentExp = expectedDistance > 0 ? Math.round((avgDistance / expectedDistance) * 100) : 0;

    const scale = duration / 360;
    const excellentThreshold = 450 * scale;
    const goodThreshold = 400 * scale;
    const moderateThreshold = 300 * scale;

    let status: TrialResults['status'] = 'low';
    if (avgDistance >= excellentThreshold) status = 'excellent';
    else if (avgDistance >= goodThreshold) status = 'good';
    else if (avgDistance >= moderateThreshold) status = 'moderate';

    setAveragedResults({
      totalDistance: avgDistance,
      averageSpeed: avgSpeed,
      estimatedSteps: estSteps,
      percentOfExpected: percentExp,
      status,
    });
  };

  const saveResults = useCallback(() => {
    toast({
      title: 'Results Saved',
      description: `${totalTrials} trial(s) with averaged distance of ${averagedResults?.totalDistance.toFixed(0)}m recorded.`,
    });
  }, [totalTrials, averagedResults, toast]);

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

  const currentDistance = lapDistances.reduce((s, d) => s + d, 0) + (parseFloat(distance) || 0);

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">
              {Math.round(testDurationSeconds / 60)}-Minute Walk Test
            </h1>
            <p className="text-muted-foreground mt-1">
              Measure functional exercise capacity
            </p>
          </div>
          {phase !== 'ready' && (
            <Button variant="outline" onClick={resetTest}>
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset All
            </Button>
          )}
        </div>

        {/* Trial Configuration */}
        {phase === 'ready' && currentTrial === 1 && (
          <Card className="p-6 animate-fade-in">
            <h3 className="text-sm font-medium text-muted-foreground mb-3">Test Configuration</h3>
            <div className="flex flex-col md:flex-row md:items-end gap-4">
              <div className="flex-1 max-w-xs">
                <label className="text-sm font-medium mb-2 block">Test Duration</label>
                <Select
                  value={String(testDurationSeconds)}
                  onValueChange={(v) => {
                    const next = parseInt(v);
                    setTestDurationSeconds(next);
                    setTimeRemaining(next);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="120">2 Minutes</SelectItem>
                    <SelectItem value="180">3 Minutes</SelectItem>
                    <SelectItem value="360">6 Minutes</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex-1 max-w-xs">
                <label className="text-sm font-medium mb-2 block">Number of Trials</label>
                <Select value={numberOfTrials} onValueChange={setNumberOfTrials}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 Trial (Single)</SelectItem>
                    <SelectItem value="2">2 Trials (Average)</SelectItem>
                    <SelectItem value="3">3 Trials (Average)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="md:pt-6">
                <Badge variant="secondary" className="text-sm">
                  <Hash className="h-3 w-3 mr-1" />
                  Results will be {totalTrials > 1 ? 'averaged' : 'from single trial'}
                </Badge>
              </div>
            </div>
          </Card>
        )}

        {/* Trial Progress Indicator */}
        {totalTrials > 1 && (
          <div className="flex items-center gap-2">
            {Array.from({ length: totalTrials }).map((_, idx) => (
              <div key={idx} className="flex items-center">
                <div
                  className={cn(
                    'h-8 w-8 rounded-full flex items-center justify-center text-sm font-medium',
                    idx + 1 < currentTrial
                      ? 'bg-status-normal text-white'
                      : idx + 1 === currentTrial
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  )}
                >
                  {idx + 1 < currentTrial ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    idx + 1
                  )}
                </div>
                {idx < totalTrials - 1 && (
                  <ChevronRight className="h-4 w-4 text-muted-foreground mx-1" />
                )}
              </div>
            ))}
            <span className="ml-3 text-sm text-muted-foreground">
              Trial {currentTrial} of {totalTrials}
            </span>
          </div>
        )}

        {/* Timer Card */}
        <Card className="p-8 text-center animate-fade-in">
          <div className="mb-6">
            <div
              className={cn(
                'inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium mb-4',
                phase === 'ready' && 'bg-muted text-muted-foreground',
                phase === 'running' && 'bg-primary/10 text-primary',
                phase === 'paused' && 'bg-status-warning-bg text-status-warning',
                (phase === 'trial-complete' || phase === 'completed') && 'bg-status-normal-bg text-status-normal'
              )}
            >
              {phase === 'ready' && `Ready for Trial ${currentTrial}`}
              {phase === 'running' && (
                <>
                  <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                  Trial {currentTrial} in Progress
                </>
              )}
              {phase === 'paused' && 'Paused'}
              {phase === 'trial-complete' && (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Trial {currentTrial} Complete
                </>
              )}
              {phase === 'completed' && (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  All Trials Complete
                </>
              )}
            </div>
          </div>

          {/* Timer Display */}
          {phase !== 'completed' && (
            <>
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
                  <span>{formatTime(Math.floor(testDurationSeconds / 2))}</span>
                  <span>{formatTime(testDurationSeconds)}</span>
                </div>
                <Progress value={progressPercent} className="h-2" />
              </div>

              {/* Controls */}
              <div className="flex items-center justify-center gap-4">
                {phase === 'ready' && (
                  <Button size="lg" onClick={startTest} className="px-8">
                    <Play className="h-5 w-5 mr-2" />
                    Start Trial {currentTrial}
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
                      End Trial
                    </Button>
                  </>
                )}
                {phase === 'trial-complete' && (
                  <Button size="lg" onClick={completeTrial} className="px-8">
                    <CheckCircle2 className="h-5 w-5 mr-2" />
                    {currentTrial < totalTrials ? `Complete & Start Trial ${currentTrial + 1}` : 'Complete Test'}
                  </Button>
                )}
              </div>
            </>
          )}
        </Card>

        {/* Distance Input */}
        {(phase === 'running' || phase === 'paused' || phase === 'trial-complete') && (
          <Card className="p-6 animate-fade-in">
            <h3 className="text-lg font-semibold mb-4">Distance Tracking - Trial {currentTrial}</h3>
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
              {phase !== 'trial-complete' && (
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
                <span className="text-muted-foreground">Trial {currentTrial} Total:</span>
                <span className="text-2xl font-bold">{currentDistance.toFixed(0)}m</span>
              </div>
            </div>
          </Card>
        )}

        {/* Completed Trials Summary */}
        {completedTrials.length > 0 && (
          <Card className="p-6 animate-fade-in">
            <h3 className="text-lg font-semibold mb-4">Completed Trials</h3>
            <div className="space-y-3">
              {completedTrials.map((trial) => (
                <div
                  key={trial.id}
                  className="flex items-center justify-between p-3 bg-muted/30 rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-status-normal flex items-center justify-center">
                      <CheckCircle2 className="h-4 w-4 text-white" />
                    </div>
                    <span className="font-medium">Trial {trial.trialNumber}</span>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{trial.distance.toFixed(0)}m</p>
                    <p className="text-xs text-muted-foreground">
                      {trial.averageSpeed.toFixed(2)} m/s
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Final Results Card */}
        {phase === 'completed' && averagedResults && (
          <Card className="p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-semibold">
                {totalTrials > 1 ? 'Averaged Results' : 'Test Results'}
              </h3>
              <Badge className={cn('capitalize', statusStyles[averagedResults.status])}>
                {averagedResults.status}
              </Badge>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <Footprints className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{averagedResults.totalDistance.toFixed(0)}</p>
                <p className="text-xs text-muted-foreground">
                  {totalTrials > 1 ? 'avg meters' : 'meters'}
                </p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <TrendingUp className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{averagedResults.averageSpeed.toFixed(2)}</p>
                <p className="text-xs text-muted-foreground">m/s avg</p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <Timer className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{averagedResults.estimatedSteps}</p>
                <p className="text-xs text-muted-foreground">est. steps</p>
              </div>
              <div className="text-center p-4 bg-muted/30 rounded-lg">
                <CheckCircle2 className="h-6 w-6 mx-auto text-primary mb-2" />
                <p className="text-2xl font-bold">{averagedResults.percentOfExpected}%</p>
                <p className="text-xs text-muted-foreground">of expected</p>
              </div>
            </div>

            {/* Clinical Interpretation */}
            <div
              className={cn(
                'p-4 rounded-lg flex items-start gap-3',
                averagedResults.status === 'excellent' || averagedResults.status === 'good'
                  ? 'bg-status-normal-bg'
                  : averagedResults.status === 'moderate'
                  ? 'bg-status-warning-bg'
                  : 'bg-status-critical-bg'
              )}
            >
              {averagedResults.status === 'excellent' || averagedResults.status === 'good' ? (
                <CheckCircle2 className="h-5 w-5 text-status-normal mt-0.5" />
              ) : (
                <AlertTriangle
                  className={cn(
                    'h-5 w-5 mt-0.5',
                    averagedResults.status === 'moderate' ? 'text-status-warning' : 'text-status-critical'
                  )}
                />
              )}
              <div>
                <p className="font-medium">
                  {averagedResults.status === 'excellent' && 'Excellent functional capacity'}
                  {averagedResults.status === 'good' && 'Good functional capacity'}
                  {averagedResults.status === 'moderate' && 'Moderate functional limitation'}
                  {averagedResults.status === 'low' && 'Significant functional limitation'}
                </p>
                <p className="text-sm mt-1 opacity-80">
                  {totalTrials > 1 &&
                    `Based on ${totalTrials} trials averaged. `}
                  {averagedResults.totalDistance >= 400
                    ? 'Walking distance indicates good mobility and exercise tolerance.'
                    : averagedResults.totalDistance >= 300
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
