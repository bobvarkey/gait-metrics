import { Patient } from '@/types/gait';
import { User, Calendar, Ruler, Activity } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface PatientHeaderProps {
  patient: Patient;
}

const riskStyles = {
  normal: 'bg-status-normal-bg text-status-normal border-status-normal/20',
  warning: 'bg-status-warning-bg text-status-warning border-status-warning/20',
  critical: 'bg-status-critical-bg text-status-critical border-status-critical/20',
};

export function PatientHeader({ patient }: PatientHeaderProps) {
  const formatDate = (date?: Date) => {
    if (!date) return 'No assessment';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  return (
    <div className="bg-card rounded-xl border border-border p-6 animate-fade-in">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center">
            <User className="h-7 w-7 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-foreground">{patient.name}</h1>
            <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {patient.age} years
              </span>
              <span className="flex items-center gap-1">
                <Ruler className="h-3.5 w-3.5" />
                {patient.height} cm
              </span>
              {patient.weight && (
                <span>{patient.weight} kg</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Last Assessment</p>
            <p className="text-sm font-medium">{formatDate(patient.lastAssessment)}</p>
          </div>
          <Badge 
            variant="outline" 
            className={cn('px-3 py-1 font-medium capitalize', riskStyles[patient.riskLevel])}
          >
            <Activity className="h-3 w-3 mr-1" />
            {patient.riskLevel} Risk
          </Badge>
          <Button size="sm" className="ml-2">
            New Assessment
          </Button>
        </div>
      </div>
    </div>
  );
}
