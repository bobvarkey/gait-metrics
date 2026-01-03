import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PatientHeader } from '@/components/gait/PatientHeader';
import { MetricCard } from '@/components/gait/MetricCard';
import { TrendChart } from '@/components/gait/TrendChart';
import { GaitSummary } from '@/components/gait/GaitSummary';
import { SixMinuteWalkCard } from '@/components/gait/SixMinuteWalkCard';
import {
  currentPatient,
  latestGaitReport,
  gaitMetrics,
  gaitTrends,
  recentAssessments,
} from '@/data/mockGaitData';

const Index = () => {
  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Patient Info Header */}
        <PatientHeader patient={currentPatient} />

        {/* Metrics Grid */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Current Metrics</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {gaitMetrics.map((metric) => (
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
      </div>
    </DashboardLayout>
  );
};

export default Index;
