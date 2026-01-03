import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Timer,
  Footprints,
  Activity,
  ArrowRight,
  Calendar,
  GitCompare,
  Waves,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { recentAssessments } from '@/data/mockGaitData';

type AssessmentType = {
  id: string;
  title: string;
  description: string;
  icon: any;
  color: string;
  href: string;
  comingSoon?: boolean;
};

const assessmentTypes: AssessmentType[] = [
  {
    id: '6mwt',
    title: '6-Minute Walk Test',
    description:
      'Measure functional exercise capacity with a timed walking assessment. Supports multiple trials.',
    icon: Timer,
    color: 'bg-chart-1/10 text-chart-1',
    href: '/assessments/6mwt',
  },
  {
    id: 'tremor',
    title: 'Tremor Assessment',
    description:
      'Detect leg tremor using phone accelerometry. Identifies orthostatic tremor (13-18 Hz).',
    icon: Waves,
    color: 'bg-chart-4/10 text-chart-4',
    href: '/assessments/tremor',
  },
  {
    id: 'compare',
    title: 'Compare Assessments',
    description:
      'Overlay two assessment dates to visualize patient improvement or decline over time.',
    icon: GitCompare,
    color: 'bg-chart-3/10 text-chart-3',
    href: '/assessments/compare',
  },
  {
    id: 'gait',
    title: 'Full Gait Analysis',
    description: 'Record gait and view real-time corrected acceleration + spectral metrics.',
    icon: Footprints,
    color: 'bg-chart-2/10 text-chart-2',
    href: '/gait-recording',
  },
];

const AssessmentsPage = () => {
  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  };

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Assessments</h1>
          <p className="text-muted-foreground mt-1">
            Start a new assessment or view past results
          </p>
        </div>

        {/* Assessment Types */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {assessmentTypes.map((type) => (
            <Card
              key={type.id}
              className={cn(
                'p-5 transition-all animate-fade-in',
                type.comingSoon
                  ? 'opacity-60'
                  : 'hover:shadow-md hover:border-primary/30 cursor-pointer'
              )}
            >
              <div className="flex items-start justify-between mb-4">
                <div className={cn('h-12 w-12 rounded-xl flex items-center justify-center', type.color)}>
                  <type.icon className="h-6 w-6" />
                </div>
                {type.comingSoon && (
                  <Badge variant="secondary" className="text-xs">
                    Coming Soon
                  </Badge>
                )}
              </div>
              <h3 className="font-semibold text-foreground mb-2">{type.title}</h3>
              <p className="text-sm text-muted-foreground mb-4">{type.description}</p>
              {!type.comingSoon ? (
                <Link to={type.href}>
                  <Button className="w-full">
                    {type.id === 'compare' ? 'Compare Now' : 'Start Assessment'}
                    <ArrowRight className="h-4 w-4 ml-2" />
                  </Button>
                </Link>
              ) : (
                <Button className="w-full" disabled>
                  Coming Soon
                </Button>
              )}
            </Card>
          ))}
        </div>

        {/* Recent Assessments */}
        <div>
          <h2 className="text-lg font-semibold text-foreground mb-4">
            Recent Assessments
          </h2>
          <div className="space-y-3">
            {recentAssessments.map((assessment, index) => (
              <Card
                key={assessment.id}
                className="p-4 flex items-center gap-4 animate-fade-in"
              >
                <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Footprints className="h-5 w-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-foreground">
                      Gait Analysis #{recentAssessments.length - index}
                    </h3>
                    <Badge
                      variant="outline"
                      className={cn(
                        assessment.asymmetry <= 5
                          ? 'bg-status-normal-bg text-status-normal'
                          : 'bg-status-warning-bg text-status-warning'
                      )}
                    >
                      {assessment.asymmetry <= 5 ? 'Normal' : 'Warning'}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatDate(assessment.timestamp)}
                    </span>
                    <span>{assessment.speed.toFixed(2)} m/s</span>
                    <span>{assessment.cadence} steps/min</span>
                    {assessment.sixMinuteWalkDistance && (
                      <span>{assessment.sixMinuteWalkDistance}m 6MWT</span>
                    )}
                  </div>
                </div>
                <Button variant="outline" size="sm">
                  View Details
                </Button>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AssessmentsPage;
