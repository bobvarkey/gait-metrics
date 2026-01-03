import { GaitReport } from '@/types/gait';
import { Footprints, Timer, Target, AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';

interface GaitSummaryProps {
  report: GaitReport;
}

export function GaitSummary({ report }: GaitSummaryProps) {
  const overallScore = Math.round(
    ((report.steadinessScore * 40) +
      (Math.min(report.speed / 1.2, 1) * 30) +
      ((1 - report.asymmetry / 20) * 30)) 
  );

  const getScoreStatus = (score: number) => {
    if (score >= 80) return { label: 'Excellent', color: 'text-status-normal', bg: 'bg-status-normal' };
    if (score >= 60) return { label: 'Good', color: 'text-status-warning', bg: 'bg-status-warning' };
    return { label: 'Needs Attention', color: 'text-status-critical', bg: 'bg-status-critical' };
  };

  const scoreStatus = getScoreStatus(overallScore);

  const insights = [
    {
      icon: report.asymmetry > 5 ? AlertTriangle : CheckCircle2,
      text: report.asymmetry > 5 
        ? `Asymmetry of ${report.asymmetry.toFixed(1)}% detected - consider physical therapy evaluation`
        : 'Gait symmetry within normal limits',
      status: report.asymmetry > 5 ? 'warning' : 'normal',
    },
    {
      icon: report.speed >= 0.8 ? CheckCircle2 : AlertTriangle,
      text: report.speed >= 0.8
        ? `Walking speed of ${report.speed.toFixed(2)} m/s indicates good mobility`
        : `Walking speed below 0.8 m/s may indicate mobility concerns`,
      status: report.speed >= 0.8 ? 'normal' : 'warning',
    },
    {
      icon: report.steadinessScore >= 0.7 ? CheckCircle2 : AlertTriangle,
      text: report.steadinessScore >= 0.7
        ? 'Stability measures are within expected range'
        : 'Reduced stability detected - fall risk assessment recommended',
      status: report.steadinessScore >= 0.7 ? 'normal' : 'critical',
    },
  ];

  return (
    <div className="bg-card rounded-xl border border-border p-6 animate-fade-in">
      <h3 className="text-lg font-semibold text-foreground mb-5">Gait Analysis Summary</h3>
      
      {/* Overall Score */}
      <div className="flex items-center gap-6 mb-6 p-4 bg-muted/30 rounded-lg">
        <div className="relative">
          <svg className="w-24 h-24 -rotate-90">
            <circle
              cx="48"
              cy="48"
              r="40"
              fill="none"
              stroke="hsl(var(--muted))"
              strokeWidth="8"
            />
            <circle
              cx="48"
              cy="48"
              r="40"
              fill="none"
              stroke={overallScore >= 80 ? 'hsl(var(--status-normal))' : overallScore >= 60 ? 'hsl(var(--status-warning))' : 'hsl(var(--status-critical))'}
              strokeWidth="8"
              strokeDasharray={`${overallScore * 2.51} 251`}
              strokeLinecap="round"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-2xl font-bold">{overallScore}</span>
          </div>
        </div>
        <div>
          <p className={cn('text-lg font-semibold', scoreStatus.color)}>{scoreStatus.label}</p>
          <p className="text-sm text-muted-foreground mt-1">
            Overall gait health score based on speed, stability, and symmetry
          </p>
        </div>
      </div>

      {/* Key Metrics Quick View */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="text-center p-3 bg-muted/20 rounded-lg">
          <Footprints className="h-5 w-5 mx-auto text-primary mb-1" />
          <p className="text-lg font-semibold">{report.cadence}</p>
          <p className="text-xs text-muted-foreground">steps/min</p>
        </div>
        <div className="text-center p-3 bg-muted/20 rounded-lg">
          <Timer className="h-5 w-5 mx-auto text-primary mb-1" />
          <p className="text-lg font-semibold">{(report.meanStepLength * 100).toFixed(0)}</p>
          <p className="text-xs text-muted-foreground">cm/step</p>
        </div>
        <div className="text-center p-3 bg-muted/20 rounded-lg">
          <Target className="h-5 w-5 mx-auto text-primary mb-1" />
          <p className="text-lg font-semibold">{report.sixMinuteWalkDistance || '—'}</p>
          <p className="text-xs text-muted-foreground">6MWT (m)</p>
        </div>
      </div>

      {/* Clinical Insights */}
      <div className="space-y-3">
        <h4 className="text-sm font-medium text-muted-foreground">Clinical Insights</h4>
        {insights.map((insight, index) => (
          <div
            key={index}
            className={cn(
              'flex items-start gap-3 p-3 rounded-lg text-sm',
              insight.status === 'normal' && 'bg-status-normal-bg',
              insight.status === 'warning' && 'bg-status-warning-bg',
              insight.status === 'critical' && 'bg-status-critical-bg'
            )}
          >
            <insight.icon
              className={cn(
                'h-4 w-4 mt-0.5 flex-shrink-0',
                insight.status === 'normal' && 'text-status-normal',
                insight.status === 'warning' && 'text-status-warning',
                insight.status === 'critical' && 'text-status-critical'
              )}
            />
            <span className="text-foreground">{insight.text}</span>
          </div>
        ))}
      </div>

      <button className="w-full mt-5 flex items-center justify-center gap-2 text-sm font-medium text-primary hover:text-primary/80 transition-colors">
        Generate Full Report
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}
