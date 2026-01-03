import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type Point = { t: number; value: number };

interface BandPowerTrendCardProps {
  title: string;
  subtitle?: string;
  value: number;
  unit?: string;
  series: Point[];
  stroke?: string;
}

export function BandPowerTrendCard({
  title,
  subtitle,
  value,
  unit = '',
  series,
  stroke = 'hsl(var(--primary))',
}: BandPowerTrendCardProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-end justify-between">
          <div className="text-3xl font-semibold tracking-tight text-foreground">
            {Number.isFinite(value) ? value.toFixed(3) : '—'}
            {unit ? <span className="ml-2 text-sm font-normal text-muted-foreground">{unit}</span> : null}
          </div>
        </div>
        <div className="h-[120px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis
                dataKey="t"
                tick={false}
                axisLine={false}
                tickLine={false}
              />
              <YAxis tick={false} axisLine={false} tickLine={false} width={10} />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                labelFormatter={(label) => `${Number(label).toFixed(2)}s`}
                formatter={(v: number) => [Number(v).toFixed(4), title]}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={stroke}
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
