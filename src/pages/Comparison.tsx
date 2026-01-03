import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ArrowUp,
  ArrowDown,
  Minus,
  Calendar,
  TrendingUp,
  TrendingDown,
  BarChart3,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts';
import { cn } from '@/lib/utils';
import { ComparisonData } from '@/types/assessment';
import { recentAssessments } from '@/data/mockGaitData';

// Mock comparison data
const generateComparisonData = (baselineIdx: number, currentIdx: number): ComparisonData[] => {
  const baseline = recentAssessments[baselineIdx];
  const current = recentAssessments[currentIdx];

  const metrics: ComparisonData[] = [
    {
      metric: 'Walking Speed',
      baseline: baseline.speed,
      current: current.speed,
      change: current.speed - baseline.speed,
      changePercent: ((current.speed - baseline.speed) / baseline.speed) * 100,
      improved: current.speed > baseline.speed,
      unit: 'm/s',
    },
    {
      metric: 'Cadence',
      baseline: baseline.cadence,
      current: current.cadence,
      change: current.cadence - baseline.cadence,
      changePercent: ((current.cadence - baseline.cadence) / baseline.cadence) * 100,
      improved: current.cadence > baseline.cadence,
      unit: 'steps/min',
    },
    {
      metric: 'Step Length',
      baseline: baseline.meanStepLength * 100,
      current: current.meanStepLength * 100,
      change: (current.meanStepLength - baseline.meanStepLength) * 100,
      changePercent: ((current.meanStepLength - baseline.meanStepLength) / baseline.meanStepLength) * 100,
      improved: current.meanStepLength > baseline.meanStepLength,
      unit: 'cm',
    },
    {
      metric: 'Asymmetry',
      baseline: baseline.asymmetry,
      current: current.asymmetry,
      change: current.asymmetry - baseline.asymmetry,
      changePercent: ((current.asymmetry - baseline.asymmetry) / baseline.asymmetry) * 100,
      improved: current.asymmetry < baseline.asymmetry, // Lower is better
      unit: '%',
    },
    {
      metric: 'Stability',
      baseline: baseline.steadinessScore * 100,
      current: current.steadinessScore * 100,
      change: (current.steadinessScore - baseline.steadinessScore) * 100,
      changePercent: ((current.steadinessScore - baseline.steadinessScore) / baseline.steadinessScore) * 100,
      improved: current.steadinessScore > baseline.steadinessScore,
      unit: '%',
    },
    {
      metric: '6MWT Distance',
      baseline: baseline.sixMinuteWalkDistance || 0,
      current: current.sixMinuteWalkDistance || 0,
      change: (current.sixMinuteWalkDistance || 0) - (baseline.sixMinuteWalkDistance || 0),
      changePercent: baseline.sixMinuteWalkDistance
        ? (((current.sixMinuteWalkDistance || 0) - baseline.sixMinuteWalkDistance) / baseline.sixMinuteWalkDistance) * 100
        : 0,
      improved: (current.sixMinuteWalkDistance || 0) > (baseline.sixMinuteWalkDistance || 0),
      unit: 'm',
    },
  ];

  return metrics;
};

const ComparisonPage = () => {
  const [baselineIdx, setBaselineIdx] = useState<string>('2');
  const [currentIdx, setCurrentIdx] = useState<string>('0');

  const comparisonData = generateComparisonData(
    parseInt(baselineIdx),
    parseInt(currentIdx)
  );

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  };

  const barChartData = comparisonData.map((d) => ({
    name: d.metric,
    Baseline: d.baseline,
    Current: d.current,
  }));

  const radarData = comparisonData.map((d) => ({
    metric: d.metric.split(' ')[0],
    baseline: d.metric === 'Asymmetry' ? 100 - d.baseline : d.baseline,
    current: d.metric === 'Asymmetry' ? 100 - d.current : d.current,
    fullMark: d.metric === 'Asymmetry' ? 100 : Math.max(d.baseline, d.current) * 1.2,
  }));

  const overallImprovement = comparisonData.filter((d) => d.improved).length;
  const overallDecline = comparisonData.filter((d) => !d.improved && d.change !== 0).length;

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Assessment Comparison</h1>
          <p className="text-muted-foreground mt-1">
            Compare two assessments to track patient progress over time
          </p>
        </div>

        {/* Date Selection */}
        <Card className="p-6 animate-fade-in">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="text-sm font-medium text-muted-foreground mb-2 block">
                Baseline Assessment
              </label>
              <Select value={baselineIdx} onValueChange={setBaselineIdx}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {recentAssessments.map((a, idx) => (
                    <SelectItem key={a.id} value={idx.toString()}>
                      <span className="flex items-center gap-2">
                        <Calendar className="h-4 w-4" />
                        {formatDate(a.timestamp)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium text-muted-foreground mb-2 block">
                Current Assessment
              </label>
              <Select value={currentIdx} onValueChange={setCurrentIdx}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {recentAssessments.map((a, idx) => (
                    <SelectItem key={a.id} value={idx.toString()}>
                      <span className="flex items-center gap-2">
                        <Calendar className="h-4 w-4" />
                        {formatDate(a.timestamp)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </Card>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-status-normal-bg flex items-center justify-center">
                <TrendingUp className="h-6 w-6 text-status-normal" />
              </div>
              <div>
                <p className="text-2xl font-bold text-status-normal">{overallImprovement}</p>
                <p className="text-sm text-muted-foreground">Metrics Improved</p>
              </div>
            </div>
          </Card>
          <Card className="p-5 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-status-critical-bg flex items-center justify-center">
                <TrendingDown className="h-6 w-6 text-status-critical" />
              </div>
              <div>
                <p className="text-2xl font-bold text-status-critical">{overallDecline}</p>
                <p className="text-sm text-muted-foreground">Metrics Declined</p>
              </div>
            </div>
          </Card>
          <Card className="p-5 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center">
                <BarChart3 className="h-6 w-6 text-muted-foreground" />
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {comparisonData.length - overallImprovement - overallDecline}
                </p>
                <p className="text-sm text-muted-foreground">No Change</p>
              </div>
            </div>
          </Card>
        </div>

        {/* Detailed Comparison Table */}
        <Card className="p-6 animate-fade-in">
          <h3 className="text-lg font-semibold mb-4">Metric Comparison</h3>
          <div className="space-y-3">
            {comparisonData.map((data) => (
              <div
                key={data.metric}
                className="flex items-center gap-4 p-4 bg-muted/30 rounded-lg"
              >
                <div className="flex-1">
                  <p className="font-medium text-foreground">{data.metric}</p>
                  <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                    <span>
                      Baseline: {data.baseline.toFixed(1)} {data.unit}
                    </span>
                    <span>→</span>
                    <span>
                      Current: {data.current.toFixed(1)} {data.unit}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={cn(
                      'flex items-center gap-1 font-semibold',
                      data.improved
                        ? 'text-status-normal'
                        : data.change === 0
                        ? 'text-muted-foreground'
                        : 'text-status-critical'
                    )}
                  >
                    {data.change > 0 ? (
                      <ArrowUp className="h-4 w-4" />
                    ) : data.change < 0 ? (
                      <ArrowDown className="h-4 w-4" />
                    ) : (
                      <Minus className="h-4 w-4" />
                    )}
                    {Math.abs(data.changePercent).toFixed(1)}%
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      'mt-1',
                      data.improved
                        ? 'bg-status-normal-bg text-status-normal'
                        : data.change === 0
                        ? 'bg-muted text-muted-foreground'
                        : 'bg-status-critical-bg text-status-critical'
                    )}
                  >
                    {data.improved ? 'Improved' : data.change === 0 ? 'No Change' : 'Declined'}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Bar Chart */}
          <Card className="p-6 animate-fade-in">
            <h3 className="text-lg font-semibold mb-4">Side-by-Side Comparison</h3>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barChartData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis
                    dataKey="name"
                    type="category"
                    tick={{ fontSize: 11 }}
                    width={80}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px',
                    }}
                  />
                  <Legend />
                  <Bar dataKey="Baseline" fill="hsl(var(--muted-foreground))" radius={4} />
                  <Bar dataKey="Current" fill="hsl(var(--primary))" radius={4} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Radar Chart */}
          <Card className="p-6 animate-fade-in">
            <h3 className="text-lg font-semibold mb-4">Performance Radar</h3>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="hsl(var(--border))" />
                  <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11 }} />
                  <PolarRadiusAxis tick={{ fontSize: 10 }} />
                  <Radar
                    name="Baseline"
                    dataKey="baseline"
                    stroke="hsl(var(--muted-foreground))"
                    fill="hsl(var(--muted-foreground))"
                    fillOpacity={0.3}
                  />
                  <Radar
                    name="Current"
                    dataKey="current"
                    stroke="hsl(var(--primary))"
                    fill="hsl(var(--primary))"
                    fillOpacity={0.3}
                  />
                  <Legend />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default ComparisonPage;
