import { DashboardLayout } from '@/components/layout/DashboardLayout';

const PatientsPage = () => {
  return (
    <DashboardLayout>
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl font-semibold text-foreground mb-6">Patients</h1>
        <p className="text-muted-foreground">Patient management coming soon.</p>
      </div>
    </DashboardLayout>
  );
};

export default PatientsPage;
