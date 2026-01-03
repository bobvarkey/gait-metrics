import { DashboardLayout } from '@/components/layout/DashboardLayout';

const ReportsPage = () => {
  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl font-semibold text-foreground mb-6">Reports</h1>
        <p className="text-muted-foreground">Clinical report generation coming soon.</p>
      </div>
    </DashboardLayout>
  );
};

export default ReportsPage;
