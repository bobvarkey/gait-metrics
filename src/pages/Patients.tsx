import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Search,
  Plus,
  User,
  Calendar,
  Ruler,
  Activity,
  MoreHorizontal,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Patient, GaitStatus } from '@/types/gait';
import { useToast } from '@/hooks/use-toast';

const initialPatients: Patient[] = [
  {
    id: 'p-001',
    name: 'Eleanor Mitchell',
    age: 72,
    height: 165,
    weight: 68,
    lastAssessment: new Date(),
    riskLevel: 'warning',
  },
  {
    id: 'p-002',
    name: 'Robert Chen',
    age: 68,
    height: 175,
    weight: 78,
    lastAssessment: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    riskLevel: 'normal',
  },
  {
    id: 'p-003',
    name: 'Margaret Thompson',
    age: 81,
    height: 158,
    weight: 62,
    lastAssessment: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    riskLevel: 'critical',
  },
  {
    id: 'p-004',
    name: 'James Wilson',
    age: 75,
    height: 180,
    weight: 85,
    lastAssessment: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
    riskLevel: 'normal',
  },
  {
    id: 'p-005',
    name: 'Patricia Davis',
    age: 69,
    height: 162,
    weight: 70,
    riskLevel: 'warning',
  },
];

const riskStyles: Record<GaitStatus, string> = {
  normal: 'bg-status-normal-bg text-status-normal border-status-normal/20',
  warning: 'bg-status-warning-bg text-status-warning border-status-warning/20',
  critical: 'bg-status-critical-bg text-status-critical border-status-critical/20',
};

const PatientsPage = () => {
  const { toast } = useToast();
  const [patients, setPatients] = useState<Patient[]>(initialPatients);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [newPatient, setNewPatient] = useState({
    name: '',
    age: '',
    height: '',
    weight: '',
  });

  const filteredPatients = patients.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatDate = (date?: Date) => {
    if (!date) return 'No assessment';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  };

  const handleAddPatient = () => {
    if (!newPatient.name || !newPatient.age || !newPatient.height) {
      toast({
        title: 'Missing Information',
        description: 'Please fill in all required fields.',
        variant: 'destructive',
      });
      return;
    }

    const patient: Patient = {
      id: `p-${Date.now()}`,
      name: newPatient.name.trim(),
      age: parseInt(newPatient.age),
      height: parseInt(newPatient.height),
      weight: newPatient.weight ? parseInt(newPatient.weight) : undefined,
      riskLevel: 'normal',
    };

    setPatients((prev) => [patient, ...prev]);
    setNewPatient({ name: '', age: '', height: '', weight: '' });
    setIsDialogOpen(false);
    toast({
      title: 'Patient Added',
      description: `${patient.name} has been added successfully.`,
    });
  };

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">Patients</h1>
            <p className="text-muted-foreground mt-1">
              Manage patient records and assessments
            </p>
          </div>
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Add Patient
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add New Patient</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 mt-4">
                <div>
                  <Label htmlFor="name">Full Name *</Label>
                  <Input
                    id="name"
                    placeholder="Enter patient name"
                    value={newPatient.name}
                    onChange={(e) =>
                      setNewPatient((p) => ({ ...p, name: e.target.value }))
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="age">Age *</Label>
                    <Input
                      id="age"
                      type="number"
                      placeholder="Years"
                      value={newPatient.age}
                      onChange={(e) =>
                        setNewPatient((p) => ({ ...p, age: e.target.value }))
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="height">Height (cm) *</Label>
                    <Input
                      id="height"
                      type="number"
                      placeholder="cm"
                      value={newPatient.height}
                      onChange={(e) =>
                        setNewPatient((p) => ({ ...p, height: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="weight">Weight (kg)</Label>
                  <Input
                    id="weight"
                    type="number"
                    placeholder="kg (optional)"
                    value={newPatient.weight}
                    onChange={(e) =>
                      setNewPatient((p) => ({ ...p, weight: e.target.value }))
                    }
                  />
                </div>
                <Button onClick={handleAddPatient} className="w-full">
                  Add Patient
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search patients by name..."
            className="pl-10 max-w-md"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4">
            <p className="text-sm text-muted-foreground">Total Patients</p>
            <p className="text-2xl font-bold mt-1">{patients.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-sm text-muted-foreground">Low Risk</p>
            <p className="text-2xl font-bold mt-1 text-status-normal">
              {patients.filter((p) => p.riskLevel === 'normal').length}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm text-muted-foreground">Moderate Risk</p>
            <p className="text-2xl font-bold mt-1 text-status-warning">
              {patients.filter((p) => p.riskLevel === 'warning').length}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-sm text-muted-foreground">High Risk</p>
            <p className="text-2xl font-bold mt-1 text-status-critical">
              {patients.filter((p) => p.riskLevel === 'critical').length}
            </p>
          </Card>
        </div>

        {/* Patient List */}
        <div className="space-y-3">
          {filteredPatients.length === 0 ? (
            <Card className="p-8 text-center">
              <User className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
              <p className="text-muted-foreground">No patients found</p>
            </Card>
          ) : (
            filteredPatients.map((patient) => (
              <Card
                key={patient.id}
                className="p-4 hover:shadow-md transition-shadow cursor-pointer animate-fade-in"
              >
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <User className="h-6 w-6 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3">
                      <h3 className="font-medium text-foreground truncate">
                        {patient.name}
                      </h3>
                      <Badge
                        variant="outline"
                        className={cn('capitalize flex-shrink-0', riskStyles[patient.riskLevel])}
                      >
                        <Activity className="h-3 w-3 mr-1" />
                        {patient.riskLevel}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {patient.age} yrs
                      </span>
                      <span className="flex items-center gap-1">
                        <Ruler className="h-3.5 w-3.5" />
                        {patient.height} cm
                      </span>
                      {patient.weight && <span>{patient.weight} kg</span>}
                    </div>
                  </div>
                  <div className="text-right hidden sm:block">
                    <p className="text-xs text-muted-foreground">Last Assessment</p>
                    <p className="text-sm font-medium">{formatDate(patient.lastAssessment)}</p>
                  </div>
                  <Button variant="ghost" size="icon" className="flex-shrink-0">
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </Button>
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default PatientsPage;
