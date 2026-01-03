import { GaitReport } from '@/types/gait';
import { Timer, TrendingUp, Target } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

interface SixMinuteWalkCardProps {
  report: GaitReport;
  previousDistance?: number;
}

export function SixMinuteWalkCard({ report, previousDistance }: SixMinuteWalkCardProps) {
  const distance = report.sixMinuteWalkDistance || 0;
  const expectedDistance = 450; // Rough expected for age 70+
  const percentOfExpected = Math.min((distance / expectedDistance) * 100, 100);
  
  const improvement = previousDistance 
    ? ((distance - previousDistance) / previousDistance * 100).toFixed(1)
    : null;

  const getStatus = () => {
    if (distance >= 400) return { label: 'Good', color: 'text-status-normal' };
    if (distance >= 300) return { label: 'Moderate', color: 'text-status-warning' };
    return { label: 'Low', color: 'text-status-critical' };
  };

  const status = getStatus();

  return (
    <div className="bg-card rounded-xl border border-border p-5 animate-fade-in">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center">
            <Timer className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-medium text-foreground">6-Minute Walk Test</h3>
            <p className="text-xs text-muted-foreground">Functional capacity indicator</p>
          </div>
        </div>
        <span className={cn('text-sm font-medium', status.color)}>{status.label}</span>
      </div>

      <div className="flex items-end gap-2 mb-4">
        <span className="text-4xl font-bold tracking-tight">{distance}</span>
        <span className="text-lg text-muted-foreground mb-1">meters</span>
        {improvement && (
          <span className={cn(
            'ml-auto flex items-center gap-1 text-sm font-medium',
            parseFloat(improvement) >= 0 ? 'text-status-normal' : 'text-status-critical'
          )}>
            <TrendingUp className="h-4 w-4" />
            {parseFloat(improvement) >= 0 ? '+' : ''}{improvement}%
          </span>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Progress to expected ({expectedDistance}m)</span>
          <span>{percentOfExpected.toFixed(0)}%</span>
        </div>
        <Progress value={percentOfExpected} className="h-2" />
      </div>

      <div className="mt-4 pt-4 border-t border-border/50 grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-muted-foreground">Avg Speed</p>
          <p className="text-sm font-medium">{(distance / 360).toFixed(2)} m/s</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Est. Steps</p>
          <p className="text-sm font-medium">{Math.round(distance / 0.6)}</p>
        </div>
      </div>
    </div>
  );
}
