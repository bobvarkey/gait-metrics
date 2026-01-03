import { CheckCircle2, AlertTriangle, XCircle, Minus } from 'lucide-react';

interface MetricRowProps {
  label: string;
  value: string | number;
  unit?: string;
  referenceRange?: string;
  status?: 'normal' | 'warning' | 'critical' | 'info';
  interpretation?: string;
}

export function MetricRow({ 
  label, 
  value, 
  unit = '', 
  referenceRange, 
  status = 'info',
  interpretation 
}: MetricRowProps) {
  const statusStyles = {
    normal: 'text-[hsl(var(--status-normal))]',
    warning: 'text-[hsl(var(--status-warning))]',
    critical: 'text-[hsl(var(--status-critical))]',
    info: 'text-muted-foreground',
  };

  const StatusIcon = {
    normal: CheckCircle2,
    warning: AlertTriangle,
    critical: XCircle,
    info: Minus,
  }[status];

  return (
    <div className="flex items-center justify-between py-2 border-b border-border/50 last:border-0">
      <div className="flex-1">
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-foreground">
          {typeof value === 'number' ? value.toFixed(2) : value} {unit}
        </span>
        {referenceRange && (
          <span className="text-xs text-muted-foreground hidden sm:inline">
            ({referenceRange})
          </span>
        )}
        {interpretation && (
          <div className={`flex items-center gap-1 ${statusStyles[status]}`}>
            <StatusIcon className="h-4 w-4" />
            <span className="text-xs font-medium">{interpretation}</span>
          </div>
        )}
      </div>
    </div>
  );
}
