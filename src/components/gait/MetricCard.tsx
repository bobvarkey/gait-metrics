import { GaitMetric, GaitStatus } from '@/types/gait';
import { TrendingUp, TrendingDown, Minus, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface MetricCardProps {
  metric: GaitMetric;
  className?: string;
}

const statusStyles: Record<GaitStatus, string> = {
  normal: 'border-l-status-normal',
  warning: 'border-l-status-warning',
  critical: 'border-l-status-critical',
};

const statusBadgeStyles: Record<GaitStatus, string> = {
  normal: 'bg-status-normal-bg text-status-normal',
  warning: 'bg-status-warning-bg text-status-warning',
  critical: 'bg-status-critical-bg text-status-critical',
};

const trendIcons = {
  up: TrendingUp,
  down: TrendingDown,
  stable: Minus,
};

export function MetricCard({ metric, className }: MetricCardProps) {
  const TrendIcon = metric.trend ? trendIcons[metric.trend] : null;

  const formatValue = (value: number, unit: string) => {
    if (unit === 'm/s' || unit === 'm') {
      return value.toFixed(2);
    }
    if (unit === '' && value <= 1) {
      return (value * 100).toFixed(0) + '%';
    }
    return value.toFixed(1);
  };

  return (
    <div
      className={cn(
        'metric-card border-l-4 animate-fade-in',
        statusStyles[metric.status],
        className
      )}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">
            {metric.name}
          </h3>
          {metric.description && (
            <Tooltip>
              <TooltipTrigger>
                <Info className="h-3.5 w-3.5 text-muted-foreground/60" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[200px]">
                <p className="text-xs">{metric.description}</p>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <span
          className={cn(
            'text-xs font-medium px-2 py-0.5 rounded-full capitalize',
            statusBadgeStyles[metric.status]
          )}
        >
          {metric.status}
        </span>
      </div>

      <div className="flex items-end justify-between">
        <div className="flex items-baseline gap-1.5">
          <span className="text-3xl font-semibold tracking-tight text-foreground">
            {formatValue(metric.value, metric.unit)}
          </span>
          {metric.unit && metric.unit !== '' && (
            <span className="text-sm text-muted-foreground">{metric.unit}</span>
          )}
        </div>

        {TrendIcon && (
          <div
            className={cn(
              'flex items-center gap-1 text-xs',
              metric.trend === 'up' && 'text-status-normal',
              metric.trend === 'down' && 'text-status-critical',
              metric.trend === 'stable' && 'text-muted-foreground'
            )}
          >
            <TrendIcon className="h-4 w-4" />
            <span className="capitalize">{metric.trend}</span>
          </div>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-border/50">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Normal range</span>
          <span>
            {metric.normalRange.min}–{metric.normalRange.max} {metric.unit}
          </span>
        </div>
      </div>
    </div>
  );
}
