import { useState, useMemo } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { FreeLivingMetrics, DailyWalkingData, CircadianRhythmData } from '@/types/freeLiving';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Clock,
  Footprints,
  BarChart3,
  Calendar,
  Sun,
  Moon,
  Zap,
  Target,
  AlertTriangle,
  CheckCircle2,
  Info
} from 'lucide-react';
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Cell
} from 'recharts';

// Generate mock data for demonstration
const generateMockData = (): FreeLivingMetrics => {
  const dailyData: DailyWalkingData[] = [];
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 13);

  for (let i = 0; i < 14; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i);
    const baseSteps = 4000 + Math.random() * 4000;
    const bouts = Math.floor(8 + Math.random() * 12);
    
    dailyData.push({
      date: date.toISOString().split('T')[0],
      totalSteps: Math.round(baseSteps),
      totalDistance: Math.round(baseSteps * 0.7),
      activeMinutes: Math.round(baseSteps / 100),
      walkingBouts: Array.from({ length: bouts }, (_, j) => ({
        id: `bout-${i}-${j}`,
        startTime: `${8 + Math.floor(Math.random() * 12)}:${Math.floor(Math.random() * 60).toString().padStart(2, '0')}`,
        endTime: '',
        duration: Math.round(60 + Math.random() * 600),
        steps: Math.round(50 + Math.random() * 500),
        distance: Math.round(30 + Math.random() * 400),
        averageSpeed: 0.8 + Math.random() * 0.4,
      })),
      averageSpeed: 0.85 + Math.random() * 0.3,
      averageCadence: 95 + Math.random() * 20,
      longestBoutDuration: Math.round(5 + Math.random() * 20),
      fragmentationIndex: 0.3 + Math.random() * 0.4,
    });
  }

  const circadianPattern: CircadianRhythmData[] = Array.from({ length: 24 }, (_, hour) => {
    let activity = 10;
    if (hour >= 7 && hour <= 9) activity = 40 + Math.random() * 30;
    else if (hour >= 10 && hour <= 12) activity = 50 + Math.random() * 30;
    else if (hour >= 14 && hour <= 17) activity = 45 + Math.random() * 35;
    else if (hour >= 18 && hour <= 20) activity = 35 + Math.random() * 25;
    else if (hour >= 6) activity = 15 + Math.random() * 20;

    return {
      hourOfDay: hour,
      averageActivity: Math.round(activity),
      walkingProbability: activity / 100,
    };
  });

  return {
    id: `flm-${Date.now()}`,
    patientId: 'p-001',
    dateRange: {
      start: startDate,
      end: new Date(),
    },
    dailyData,
    weeklyAverages: {
      steps: Math.round(dailyData.reduce((sum, d) => sum + d.totalSteps, 0) / 14),
      distance: Math.round(dailyData.reduce((sum, d) => sum + d.totalDistance, 0) / 14),
      activeMinutes: Math.round(dailyData.reduce((sum, d) => sum + d.activeMinutes, 0) / 14),
      fragmentationIndex: dailyData.reduce((sum, d) => sum + d.fragmentationIndex, 0) / 14,
      walkingConsistencyScore: 65 + Math.random() * 25,
    },
    circadianPattern,
    trends: {
      stepsChange: -5 + Math.random() * 15,
      speedChange: -3 + Math.random() * 8,
      consistencyChange: -2 + Math.random() * 10,
    },
    createdAt: new Date(),
  };
};

export default function FreeLivingDashboard() {
  const [metricsData] = useLocalStorage<FreeLivingMetrics | null>('gaitmetrics_freeliving', generateMockData());
  const [timeRange, setTimeRange] = useState('14d');

  const data = metricsData || generateMockData();

  const formatHour = (hour: number) => {
    if (hour === 0) return '12 AM';
    if (hour === 12) return '12 PM';
    return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
  };

  const getFragmentationLevel = (index: number) => {
    if (index < 0.3) return { label: 'Low', color: 'bg-[hsl(var(--status-normal))]' };
    if (index < 0.5) return { label: 'Moderate', color: 'bg-[hsl(var(--status-warning))]' };
    return { label: 'High', color: 'bg-destructive' };
  };

  const getConsistencyLevel = (score: number) => {
    if (score >= 80) return { label: 'Excellent', color: 'text-[hsl(var(--status-normal))]' };
    if (score >= 60) return { label: 'Good', color: 'text-[hsl(var(--status-normal))]' };
    if (score >= 40) return { label: 'Fair', color: 'text-[hsl(var(--status-warning))]' };
    return { label: 'Poor', color: 'text-destructive' };
  };

  const fragLevel = getFragmentationLevel(data.weeklyAverages.fragmentationIndex);
  const consistLevel = getConsistencyLevel(data.weeklyAverages.walkingConsistencyScore);

  // Prepare chart data
  const stepsChartData = data.dailyData.map(d => ({
    date: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    steps: d.totalSteps,
    goal: 6000,
  }));

  const fragmentationChartData = data.dailyData.map(d => ({
    date: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    value: Math.round(d.fragmentationIndex * 100),
  }));

  const circadianChartData = data.circadianPattern.map(c => ({
    hour: formatHour(c.hourOfDay),
    activity: c.averageActivity,
  }));

  const boutDistribution = useMemo(() => {
    const distribution = { short: 0, medium: 0, long: 0 };
    data.dailyData.forEach(day => {
      day.walkingBouts.forEach(bout => {
        if (bout.duration < 120) distribution.short++;
        else if (bout.duration < 600) distribution.medium++;
        else distribution.long++;
      });
    });
    return [
      { name: '< 2 min', value: distribution.short, fill: 'hsl(var(--chart-1))' },
      { name: '2-10 min', value: distribution.medium, fill: 'hsl(var(--chart-2))' },
      { name: '> 10 min', value: distribution.long, fill: 'hsl(var(--chart-3))' },
    ];
  }, [data]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Activity className="h-6 w-6 text-primary" />
              Free-Living Gait Monitoring
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Passive monitoring of daily walking patterns and activity
            </p>
          </div>
          <div className="flex gap-2">
            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="14d">Last 14 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline">
              <Calendar className="h-4 w-4 mr-2" />
              Custom Range
            </Button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Daily Avg. Steps</p>
                  <p className="text-3xl font-bold mt-1">{data.weeklyAverages.steps.toLocaleString()}</p>
                  <div className="flex items-center gap-1 mt-2">
                    {data.trends.stepsChange >= 0 ? (
                      <TrendingUp className="h-4 w-4 text-[hsl(var(--status-normal))]" />
                    ) : (
                      <TrendingDown className="h-4 w-4 text-destructive" />
                    )}
                    <span className={`text-sm ${data.trends.stepsChange >= 0 ? 'text-[hsl(var(--status-normal))]' : 'text-destructive'}`}>
                      {data.trends.stepsChange >= 0 ? '+' : ''}{data.trends.stepsChange.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <Footprints className="h-8 w-8 text-primary/50" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Active Minutes</p>
                  <p className="text-3xl font-bold mt-1">{data.weeklyAverages.activeMinutes}</p>
                  <p className="text-sm text-muted-foreground mt-2">per day average</p>
                </div>
                <Clock className="h-8 w-8 text-primary/50" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Consistency Score</p>
                  <p className="text-3xl font-bold mt-1">{data.weeklyAverages.walkingConsistencyScore.toFixed(0)}</p>
                  <p className={`text-sm font-medium mt-2 ${consistLevel.color}`}>
                    {consistLevel.label}
                  </p>
                </div>
                <Target className="h-8 w-8 text-primary/50" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Fragmentation</p>
                  <p className="text-3xl font-bold mt-1">{(data.weeklyAverages.fragmentationIndex * 100).toFixed(0)}%</p>
                  <Badge className={`mt-2 ${fragLevel.color}`}>
                    {fragLevel.label}
                  </Badge>
                </div>
                <Zap className="h-8 w-8 text-primary/50" />
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="circadian">Circadian Rhythm</TabsTrigger>
            <TabsTrigger value="fragmentation">Fragmentation Analysis</TabsTrigger>
            <TabsTrigger value="bouts">Walking Bouts</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Daily Steps Chart */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Daily Steps</CardTitle>
                  <CardDescription>Steps compared to goal (6,000)</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stepsChartData}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="date" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: 'hsl(var(--card))', 
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px'
                          }}
                        />
                        <Bar dataKey="steps" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                        <Line type="monotone" dataKey="goal" stroke="hsl(var(--destructive))" strokeDasharray="5 5" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              {/* Walking Speed Trend */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Walking Speed Trend</CardTitle>
                  <CardDescription>Average daily walking speed (m/s)</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.dailyData.map(d => ({
                        date: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                        speed: d.averageSpeed.toFixed(2),
                      }))}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="date" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis domain={[0.6, 1.2]} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: 'hsl(var(--card))', 
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px'
                          }}
                        />
                        <Line 
                          type="monotone" 
                          dataKey="speed" 
                          stroke="hsl(var(--chart-2))" 
                          strokeWidth={2}
                          dot={{ fill: 'hsl(var(--chart-2))' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Clinical Insights */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Info className="h-5 w-5 text-primary" />
                  Clinical Insights
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-muted/50">
                    <div className="flex items-start gap-3">
                      {data.weeklyAverages.steps >= 5000 ? (
                        <CheckCircle2 className="h-5 w-5 text-[hsl(var(--status-normal))] mt-0.5" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-warning))] mt-0.5" />
                      )}
                      <div>
                        <p className="font-medium text-foreground">Activity Level</p>
                        <p className="text-sm text-muted-foreground mt-1">
                          {data.weeklyAverages.steps >= 5000 
                            ? 'Meeting minimum activity recommendations'
                            : 'Below recommended daily activity levels'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-muted/50">
                    <div className="flex items-start gap-3">
                      {data.weeklyAverages.fragmentationIndex < 0.5 ? (
                        <CheckCircle2 className="h-5 w-5 text-[hsl(var(--status-normal))] mt-0.5" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-warning))] mt-0.5" />
                      )}
                      <div>
                        <p className="font-medium text-foreground">Walking Pattern</p>
                        <p className="text-sm text-muted-foreground mt-1">
                          {data.weeklyAverages.fragmentationIndex < 0.5
                            ? 'Healthy sustained walking bouts observed'
                            : 'Fragmented walking pattern - consider longer walks'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-muted/50">
                    <div className="flex items-start gap-3">
                      <Info className="h-5 w-5 text-primary mt-0.5" />
                      <div>
                        <p className="font-medium text-foreground">Speed Trend</p>
                        <p className="text-sm text-muted-foreground mt-1">
                          {data.trends.speedChange >= 0 
                            ? `Walking speed improved by ${data.trends.speedChange.toFixed(1)}%`
                            : `Walking speed declined by ${Math.abs(data.trends.speedChange).toFixed(1)}%`}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="circadian" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Sun className="h-5 w-5 text-[hsl(var(--status-warning))]" />
                    24-Hour Activity Pattern
                  </CardTitle>
                  <CardDescription>Average activity level by hour of day</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-80">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={circadianChartData}>
                        <defs>
                          <linearGradient id="activityGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis 
                          dataKey="hour" 
                          className="text-xs" 
                          tick={{ fill: 'hsl(var(--muted-foreground))' }}
                          interval={2}
                        />
                        <YAxis className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: 'hsl(var(--card))', 
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px'
                          }}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="activity" 
                          stroke="hsl(var(--primary))" 
                          fill="url(#activityGradient)"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Peak Activity Times</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    { label: 'Morning Peak', time: '9-10 AM', icon: Sun, activity: 72 },
                    { label: 'Midday Peak', time: '11 AM-12 PM', icon: Sun, activity: 68 },
                    { label: 'Afternoon Peak', time: '3-5 PM', icon: Sun, activity: 65 },
                    { label: 'Evening', time: '6-8 PM', icon: Moon, activity: 45 },
                  ].map((period, i) => (
                    <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-3">
                        <period.icon className="h-5 w-5 text-primary" />
                        <div>
                          <p className="font-medium text-sm">{period.label}</p>
                          <p className="text-xs text-muted-foreground">{period.time}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{period.activity}%</p>
                        <p className="text-xs text-muted-foreground">activity</p>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            <Card className="bg-accent/30">
              <CardContent className="py-4">
                <div className="flex items-start gap-3">
                  <Info className="h-5 w-5 text-primary mt-0.5" />
                  <div>
                    <p className="font-medium text-foreground">Circadian Rhythm Assessment</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Patient shows a healthy circadian pattern with peak activity in mid-morning hours. 
                      Evening activity decline is within normal range. Consider encouraging more afternoon activity 
                      to maintain functional capacity.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="fragmentation" className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Daily Fragmentation Index</CardTitle>
                  <CardDescription>Higher values indicate more fragmented walking patterns</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={fragmentationChartData}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="date" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis domain={[0, 100]} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: 'hsl(var(--card))', 
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px'
                          }}
                        />
                        <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                          {fragmentationChartData.map((entry, index) => (
                            <Cell 
                              key={index}
                              fill={entry.value < 30 
                                ? 'hsl(var(--status-normal))' 
                                : entry.value < 50 
                                  ? 'hsl(var(--status-warning))'
                                  : 'hsl(var(--destructive))'
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Walking Bout Duration Distribution</CardTitle>
                  <CardDescription>Classification of walking episodes by duration</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={boutDistribution} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis type="number" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                        <YAxis type="category" dataKey="name" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} width={80} />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: 'hsl(var(--card))', 
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px'
                          }}
                        />
                        <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                          {boutDistribution.map((entry, index) => (
                            <Cell key={index} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Understanding Fragmentation Index</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-[hsl(var(--status-normal-bg))]">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-4 h-4 rounded-full bg-[hsl(var(--status-normal))]" />
                      <span className="font-medium text-[hsl(var(--status-normal))]">Low (0-30%)</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Healthy pattern with sustained walking bouts. Indicates good endurance and mobility.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-[hsl(var(--status-warning-bg))]">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-4 h-4 rounded-full bg-[hsl(var(--status-warning))]" />
                      <span className="font-medium text-[hsl(var(--status-warning))]">Moderate (30-50%)</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Some fragmentation present. May indicate early fatigue or mobility limitations.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-destructive/10">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-4 h-4 rounded-full bg-destructive" />
                      <span className="font-medium text-destructive">High (50%+)</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Highly fragmented walking. Associated with frailty, fall risk, and deconditioning.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="bouts" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Recent Walking Bouts</CardTitle>
                <CardDescription>Detailed breakdown of walking episodes from the past 24 hours</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {data.dailyData[data.dailyData.length - 1]?.walkingBouts.slice(0, 10).map((bout, i) => (
                    <div key={bout.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                      <div className="flex items-center gap-4">
                        <div className="text-center min-w-[60px]">
                          <p className="font-mono text-sm font-medium">{bout.startTime}</p>
                        </div>
                        <div>
                          <p className="font-medium text-sm">
                            {Math.floor(bout.duration / 60)} min {bout.duration % 60} sec
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {bout.steps} steps • {bout.distance}m
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-medium text-sm">{bout.averageSpeed.toFixed(2)} m/s</p>
                        <Badge variant="outline" className="text-xs">
                          {bout.duration < 120 ? 'Short' : bout.duration < 600 ? 'Medium' : 'Long'}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
