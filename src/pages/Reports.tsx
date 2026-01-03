import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  FileText,
  Download,
  Calendar,
  User,
  Clock,
  Eye,
  Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { generateGaitReportPDF } from '@/utils/pdfReport';
import {
  currentPatient,
  latestGaitReport,
  gaitMetrics,
  recentAssessments,
} from '@/data/mockGaitData';
import { useToast } from '@/hooks/use-toast';

interface ReportItem {
  id: string;
  patientName: string;
  date: Date;
  type: 'full' | 'summary' | '6mwt';
  status: 'completed' | 'pending';
}

const reportHistory: ReportItem[] = [
  {
    id: 'r-001',
    patientName: 'Eleanor Mitchell',
    date: new Date(),
    type: 'full',
    status: 'completed',
  },
  {
    id: 'r-002',
    patientName: 'Eleanor Mitchell',
    date: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    type: 'full',
    status: 'completed',
  },
  {
    id: 'r-003',
    patientName: 'Robert Chen',
    date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    type: '6mwt',
    status: 'completed',
  },
  {
    id: 'r-004',
    patientName: 'Margaret Thompson',
    date: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    type: 'summary',
    status: 'completed',
  },
];

const typeLabels = {
  full: 'Full Gait Analysis',
  summary: 'Summary Report',
  '6mwt': '6-Minute Walk Test',
};

const ReportsPage = () => {
  const { toast } = useToast();
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerateReport = async () => {
    setIsGenerating(true);

    // Simulate a brief delay for UX
    await new Promise((resolve) => setTimeout(resolve, 800));

    try {
      generateGaitReportPDF({
        patient: currentPatient,
        report: latestGaitReport,
        metrics: gaitMetrics,
      });

      toast({
        title: 'Report Generated',
        description: 'Your PDF report has been downloaded.',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to generate report. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  };

  const formatTime = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Reports</h1>
          <p className="text-muted-foreground mt-1">
            Generate and download clinical gait analysis reports
          </p>
        </div>

        {/* Quick Generate Card */}
        <Card className="p-6 bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20 animate-fade-in">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <FileText className="h-6 w-6 text-primary" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  Generate Full Report
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Create a comprehensive PDF report for{' '}
                  <span className="font-medium text-foreground">
                    {currentPatient.name}
                  </span>{' '}
                  with all current metrics, trends, and clinical insights.
                </p>
              </div>
            </div>
            <Button
              size="lg"
              onClick={handleGenerateReport}
              disabled={isGenerating}
              className="shrink-0"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4 mr-2" />
                  Download PDF
                </>
              )}
            </Button>
          </div>
        </Card>

        {/* Report Options */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 hover:shadow-md transition-shadow cursor-pointer">
            <div className="flex items-center gap-3 mb-3">
              <div className="h-10 w-10 rounded-lg bg-chart-1/10 flex items-center justify-center">
                <FileText className="h-5 w-5 text-chart-1" />
              </div>
              <h3 className="font-medium">Full Analysis</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Complete gait metrics, trends, 6MWT results, and clinical
              recommendations.
            </p>
          </Card>

          <Card className="p-5 hover:shadow-md transition-shadow cursor-pointer">
            <div className="flex items-center gap-3 mb-3">
              <div className="h-10 w-10 rounded-lg bg-chart-2/10 flex items-center justify-center">
                <FileText className="h-5 w-5 text-chart-2" />
              </div>
              <h3 className="font-medium">Progress Summary</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Week-over-week comparison with improvement tracking and goals.
            </p>
          </Card>

          <Card className="p-5 hover:shadow-md transition-shadow cursor-pointer">
            <div className="flex items-center gap-3 mb-3">
              <div className="h-10 w-10 rounded-lg bg-chart-3/10 flex items-center justify-center">
                <FileText className="h-5 w-5 text-chart-3" />
              </div>
              <h3 className="font-medium">6MWT Report</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Dedicated 6-Minute Walk Test results with functional capacity
              analysis.
            </p>
          </Card>
        </div>

        {/* Report History */}
        <div>
          <h2 className="text-lg font-semibold text-foreground mb-4">
            Report History
          </h2>
          <div className="space-y-3">
            {reportHistory.map((report) => (
              <Card
                key={report.id}
                className="p-4 flex items-center gap-4 animate-fade-in"
              >
                <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                  <FileText className="h-5 w-5 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-foreground truncate">
                      {typeLabels[report.type]}
                    </h3>
                    <Badge variant="secondary" className="text-xs">
                      {report.type.toUpperCase()}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <User className="h-3.5 w-3.5" />
                      {report.patientName}
                    </span>
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatDate(report.date)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTime(report.date)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="icon">
                    <Eye className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon">
                    <Download className="h-4 w-4" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default ReportsPage;
