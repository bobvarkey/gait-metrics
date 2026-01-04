import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PatientHeader } from '@/components/gait/PatientHeader';
import { MetricCard } from '@/components/gait/MetricCard';
import { TrendChart } from '@/components/gait/TrendChart';
import { GaitSummary } from '@/components/gait/GaitSummary';
import { SixMinuteWalkCard } from '@/components/gait/SixMinuteWalkCard';
import { QuickGaitRecord } from '@/components/gait/QuickGaitRecord';
import { SessionPicker } from '@/components/gait/SessionPicker';
import { GaitMetricsPanel } from '@/components/gait/GaitMetricsPanel';
import { BandPowerTrendCard } from '@/components/gait/BandPowerTrendCard';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Activity, BarChart3, Clock, Archive, Footprints, TrendingUp } from 'lucide-react';
import {
  currentPatient,
  latestGaitReport,
  gaitMetrics,
  gaitTrends,
  recentAssessments,
} from '@/data/mockGaitData';
import { GaitSession } from '@/types/gaitSession';
import { useGaitSessions, useFreeLivingData } from '@/hooks/useGaitSessions';

const Index = () => {
  const [selectedSession, setSelectedSession] = useState<GaitSession | null>(null);
  const { sessions, getActiveSessions } = useGaitSessions();
  const { data: freeLivingData, archiveStudy, startNewStudy, getActiveStudies } = useFreeLivingData();
  const [activeTab, setActiveTab] = useState('record');

  const activeSessions = getActiveSessions();
  const activeStudies = getActiveStudies();

  const handleSessionSaved = (sessionId: string) => {
    const newSession = sessions.find(s => s.id === sessionId);
    if (newSession) {
      setSelectedSession(newSession);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Patient Info Header */}
        <PatientHeader patient={currentPatient} />

        {/* Main Tabs: Record vs Analysis vs Free-Living */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="record" className="gap-2">
              <Activity className="h-4 w-4" />
              Record & Analyze
            </TabsTrigger>
            <TabsTrigger value="history" className="gap-2">
              <Clock className="h-4 w-4" />
              Session History
            </TabsTrigger>
            <TabsTrigger value="trends" className="gap-2">
              <TrendingUp className="h-4 w-4" />
              Trends & Reports
            </TabsTrigger>
          </TabsList>

          {/* Record & Analyze Tab */}
          <TabsContent value="record" className="space-y-6 mt-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Quick Recording */}
              <QuickGaitRecord
                onSessionSaved={handleSessionSaved}
                patientId={currentPatient.id}
                patientName={currentPatient.name}
              />

              {/* Session Picker */}
              <SessionPicker
                onSessionSelect={setSelectedSession}
                selectedSessionId={selectedSession?.id}
              />
            </div>

            {/* Comprehensive Metrics Panel */}
            <GaitMetricsPanel session={selectedSession} />

            {/* Band Power Trends from Selected Session */}
            {selectedSession && selectedSession.gaitBandTrend.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <BandPowerTrendCard
                  title="Gait Band Power"
                  subtitle="0.5–3 Hz"
                  value={
                    selectedSession.gaitBandTrend[selectedSession.gaitBandTrend.length - 1]?.value ||
                    0
                  }
                  unit="a.u."
                  series={selectedSession.gaitBandTrend}
                  stroke="hsl(var(--chart-1))"
                />
                <BandPowerTrendCard
                  title="Tremor Band Power"
                  subtitle="3–8 Hz"
                  value={
                    selectedSession.tremorBandTrend[selectedSession.tremorBandTrend.length - 1]
                      ?.value || 0
                  }
                  unit="a.u."
                  series={selectedSession.tremorBandTrend}
                  stroke="hsl(var(--chart-4))"
                />
              </div>
            )}

            {/* Free-Living Data Management */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2">
                      <Footprints className="h-4 w-4 text-primary" />
                      Free-Living Gait Monitoring
                    </CardTitle>
                    <CardDescription>
                      Capture and archive continuous gait data during studies
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeStudies.length > 0 ? (
                      <>
                        <Badge variant="outline" className="text-xs">
                          {activeStudies.length} active study
                        </Badge>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (activeStudies[0]) {
                              archiveStudy(activeStudies[0].id);
                            }
                          }}
                        >
                          <Archive className="h-3 w-3 mr-1" />
                          Archive Current
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" onClick={() => startNewStudy(currentPatient.id)}>
                        Start New Study
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {activeStudies.length === 0 ? (
                  <div className="text-center py-4 text-muted-foreground text-sm">
                    No active free-living study. Start one to begin continuous monitoring.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activeStudies.map(study => (
                      <div
                        key={study.id}
                        className="flex items-center justify-between p-3 rounded-lg border"
                      >
                        <div>
                          <div className="font-medium text-sm">
                            Started: {new Date(study.startDate).toLocaleDateString()}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {study.sessions.length} sessions recorded
                          </div>
                        </div>
                        <Badge>Active</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Session History Tab */}
          <TabsContent value="history" className="space-y-6 mt-6">
            <SessionPicker
              onSessionSelect={setSelectedSession}
              selectedSessionId={selectedSession?.id}
            />

            {selectedSession && <GaitMetricsPanel session={selectedSession} />}
          </TabsContent>

          {/* Trends & Reports Tab */}
          <TabsContent value="trends" className="space-y-6 mt-6">
            {/* Current Metrics from Mock Data */}
            <section>
              <h2 className="text-lg font-semibold text-foreground mb-4">Current Metrics</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {gaitMetrics.map(metric => (
                  <MetricCard key={metric.id} metric={metric} />
                ))}
              </div>
            </section>

            {/* Charts and Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Trend Charts */}
              <div className="lg:col-span-2 space-y-4">
                <h2 className="text-lg font-semibold text-foreground">Trends Over Time</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TrendChart
                    data={gaitTrends.speed}
                    title="Walking Speed"
                    color="hsl(199, 89%, 48%)"
                    unit="m/s"
                    normalRange={{ min: 0.8, max: 1.4 }}
                  />
                  <TrendChart
                    data={gaitTrends.cadence}
                    title="Cadence"
                    color="hsl(172, 66%, 50%)"
                    unit="steps/min"
                    normalRange={{ min: 100, max: 130 }}
                  />
                  <TrendChart
                    data={gaitTrends.asymmetry}
                    title="Asymmetry"
                    color="hsl(38, 92%, 50%)"
                    unit="%"
                    normalRange={{ min: 0, max: 5 }}
                  />
                  <TrendChart
                    data={gaitTrends.stability}
                    title="Stability Score"
                    color="hsl(262, 52%, 56%)"
                    normalRange={{ min: 0.7, max: 1.0 }}
                  />
                </div>
              </div>

              {/* Summary Panel */}
              <div className="space-y-4">
                <h2 className="text-lg font-semibold text-foreground">Analysis</h2>
                <GaitSummary report={latestGaitReport} />
                <SixMinuteWalkCard
                  report={latestGaitReport}
                  previousDistance={recentAssessments[1]?.sixMinuteWalkDistance}
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
};

export default Index;
