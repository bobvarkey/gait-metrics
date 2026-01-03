import { TrendDataPoint } from '@/types/gait';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { cn } from '@/lib/utils';

interface TrendChartProps {
  data: TrendDataPoint[];
  title: string;
  color?: string;
  unit?: string;
  normalRange?: { min: number; max: number };
  className?: string;
}

export function TrendChart({
  data,
  title,
  color = 'hsl(199, 89%, 48%)',
  unit = '',
  normalRange,
  className,
}: TrendChartProps) {
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
  };

  const formatValue = (value: number) => {
    if (unit === '%' || unit === '%CV') return `${value.toFixed(1)}${unit}`;
    if (unit === '' && value <= 1) return `${(value * 100).toFixed(0)}%`;
    return `${value.toFixed(2)}${unit ? ' ' + unit : ''}`;
  };

  return (
    <div className={cn('bg-card rounded-xl border border-border p-5 animate-fade-in', className)}>
      <h3 className="text-sm font-medium text-foreground mb-4">{title}</h3>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="date"
              tickFormatter={formatDate}
              tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              axisLine={{ stroke: 'hsl(var(--border))' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              axisLine={false}
              tickLine={false}
              width={40}
              tickFormatter={(val) => formatValue(val)}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'hsl(var(--card))',
                border: '1px solid hsl(var(--border))',
                borderRadius: '8px',
                fontSize: '12px',
              }}
              labelFormatter={formatDate}
              formatter={(value: number) => [formatValue(value), title]}
            />
            {normalRange && (
              <>
                <ReferenceLine
                  y={normalRange.min}
                  stroke="hsl(var(--status-normal))"
                  strokeDasharray="4 4"
                  strokeOpacity={0.5}
                />
                <ReferenceLine
                  y={normalRange.max}
                  stroke="hsl(var(--status-normal))"
                  strokeDasharray="4 4"
                  strokeOpacity={0.5}
                />
              </>
            )}
            <Line
              type="monotone"
              dataKey="value"
              stroke={color}
              strokeWidth={2.5}
              dot={{ fill: color, strokeWidth: 0, r: 4 }}
              activeDot={{ r: 6, stroke: color, strokeWidth: 2, fill: 'hsl(var(--card))' }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
