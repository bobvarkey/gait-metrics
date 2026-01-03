import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SectionHeader } from '@/components/clinical/SectionHeader';
import { MetricRow } from '@/components/clinical/MetricRow';
import { CheckboxItem } from '@/components/clinical/CheckboxItem';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { 
  ClinicalGaitAssessment, 
  REFERENCE_RANGES,
  SIX_MWT_NORMATIVE_DATA,
  GaitPattern,
  SuggestedPattern,
  AbnormalFeature
} from '@/types/clinicalGait';
import { 
  FileText, 
  Download, 
  User, 
  Activity, 
  TrendingUp, 
  AlertTriangle,
  BarChart3,
  Clock,
  Footprints,
  Scale,
  RotateCcw,
  Zap,
  ClipboardList,
  History,
  Info
} from 'lucide-react';
import { toast } from 'sonner';
import { generateClinicalReportPDF } from '@/utils/clinicalReportPDF';

export default function ClinicalReport() {
  const [assessments, setAssessments] = useLocalStorage<ClinicalGaitAssessment[]>('gaitmetrics_clinical_reports', []);
  const [activeTab, setActiveTab] = useState('new');
  
  // Form state for new assessment
  const [patientDetails, setPatientDetails] = useState({
    patientName: '',
    age: 65,
    sex: 'male' as 'male' | 'female' | 'other',
    height: 170,
    weight: 70,
    phonePlacement: 'front_pocket' as 'front_pocket' | 'belt_case' | 'waist' | 'hand',
    orientation: 'unrestricted' as 'unrestricted' | 'fixed',
    attachment: 'passive' as 'passive' | 'fixed',
    footwear: 'shoes' as const,
    assistiveDevice: 'none' as const,
    testType: 'natural_walk' as const,
    stepsAnalyzed: 30,
  });

  // Metric values - would come from device/HealthKit in real app
  const [metrics, setMetrics] = useState({
    walkingSpeed: 0.92,
    cadence: 108,
    meanStepLength: 0.58,
    sixMinuteWalkDistance: 380,
    stepTimeVariabilityCV: 3.2,
    stepLengthVariabilityCV: 4.1,
    walkingAsymmetry: 7.2,
    leftRightTimingDifference: 25,
    phaseCoordinationIndex: 0.15,
    verticalTrunkRMS: 0.28,
    mediolateralSwayIndex: 0.22,
    gaitSmoothness: 2.8,
    turnDuration: 2.1,
    stepsPerTurn: 4,
    turnAngularVelocity: 85,
    gaitInitiationDelay: 450,
    speedDecline: false,
    stepLengthShortening: false,
    variabilityIncrease: false,
  });

  // Clinical interpretation
  const [interpretation, setInterpretation] = useState({
    overallPattern: 'mild_impairment' as GaitPattern,
    abnormalFeatures: ['reduced_speed', 'asymmetry'] as AbnormalFeature[],
    suggestedPattern: 'normal_aging' as SuggestedPattern,
    notes: '',
  });

  // Calculate derived metrics
  const strideLength = metrics.meanStepLength * 2;
  const strideTime = 60 / metrics.cadence;

  // Determine metric statuses
  const getSpeedStatus = () => {
    if (metrics.walkingSpeed >= REFERENCE_RANGES.walkingSpeed.min) return 'normal';
    if (metrics.walkingSpeed >= 0.8) return 'warning';
    return 'critical';
  };

  const getAsymmetryStatus = () => {
    if (metrics.walkingAsymmetry <= REFERENCE_RANGES.walkingAsymmetry.max) return 'normal';
    if (metrics.walkingAsymmetry <= 10) return 'warning';
    return 'critical';
  };

  const getVariabilityStatus = () => {
    if (metrics.stepTimeVariabilityCV <= REFERENCE_RANGES.stepTimeVariabilityCV.max) return 'normal';
    if (metrics.stepTimeVariabilityCV <= 5) return 'warning';
    return 'critical';
  };

  const getSymmetryInterpretation = () => {
    if (metrics.walkingAsymmetry <= 5) return 'Symmetric gait';
    if (metrics.walkingAsymmetry <= 10) return 'Mild asymmetry';
    return 'Significant asymmetry';
  };

  // Calculate fall risk score
  const calculateFallRiskScore = () => {
    let score = 0;
    if (metrics.walkingSpeed < 0.8) score += 25;
    else if (metrics.walkingSpeed < 1.0) score += 10;
    
    if (metrics.stepTimeVariabilityCV > 5) score += 20;
    else if (metrics.stepTimeVariabilityCV > 3.5) score += 10;
    
    if (metrics.walkingAsymmetry > 10) score += 20;
    else if (metrics.walkingAsymmetry > 5) score += 10;
    
    if (metrics.mediolateralSwayIndex > 0.3) score += 20;
    else if (metrics.mediolateralSwayIndex > 0.25) score += 10;
    
    if (metrics.gaitSmoothness < 2.5) score += 15;
    
    return Math.min(score, 100);
  };

  // Get 6MWT percentile
  const get6MWTPercentile = () => {
    const ageGroup = patientDetails.age >= 75 ? 80 : patientDetails.age >= 65 ? 70 : 60;
    const normative = SIX_MWT_NORMATIVE_DATA.find(
      n => n.age === ageGroup && n.sex === patientDetails.sex
    );
    if (!normative || !metrics.sixMinuteWalkDistance) return null;
    
    const distance = metrics.sixMinuteWalkDistance;
    if (distance >= normative.percentile95) return '>95th';
    if (distance >= normative.percentile75) return '75th-95th';
    if (distance >= normative.percentile50) return '50th-75th';
    if (distance >= normative.percentile25) return '25th-50th';
    if (distance >= normative.percentile5) return '5th-25th';
    return '<5th';
  };

  const handleSaveAssessment = () => {
    const newAssessment: ClinicalGaitAssessment = {
      id: `cga-${Date.now()}`,
      patientDetails: {
        patientId: `p-${Date.now()}`,
        patientName: patientDetails.patientName || 'Anonymous Patient',
        age: patientDetails.age,
        sex: patientDetails.sex,
        height: patientDetails.height,
        weight: patientDetails.weight,
        deviceUsed: 'iPhone',
        phonePlacement: patientDetails.phonePlacement,
        orientation: patientDetails.orientation,
        attachment: patientDetails.attachment,
        footwear: patientDetails.footwear,
        assistiveDevice: patientDetails.assistiveDevice,
        testDate: new Date(),
        environment: 'Flat, unobstructed surface',
        testType: patientDetails.testType,
        stepsAnalyzed: patientDetails.stepsAnalyzed,
      },
      spatiotemporal: {
        walkingSpeed: metrics.walkingSpeed,
        cadence: metrics.cadence,
        meanStepLength: metrics.meanStepLength,
        strideLength,
        strideTime,
        sixMinuteWalkDistance: metrics.sixMinuteWalkDistance,
      },
      variability: {
        stepTimeVariabilityCV: metrics.stepTimeVariabilityCV,
        stepLengthVariabilityCV: metrics.stepLengthVariabilityCV,
        cadenceDrift: metrics.variabilityIncrease ? 'present' : 'absent',
      },
      symmetry: {
        walkingAsymmetry: metrics.walkingAsymmetry,
        leftRightTimingDifference: metrics.leftRightTimingDifference,
        phaseCoordinationIndex: metrics.phaseCoordinationIndex,
        symmetryInterpretation: metrics.walkingAsymmetry <= 5 
          ? 'symmetric' 
          : metrics.walkingAsymmetry <= 10 
            ? 'mild_asymmetry' 
            : 'significant_asymmetry',
      },
      stability: {
        verticalTrunkRMS: metrics.verticalTrunkRMS,
        mediolateralSwayIndex: metrics.mediolateralSwayIndex,
        gaitSmoothness: metrics.gaitSmoothness,
        verticalInterpretation: metrics.verticalTrunkRMS > 0.35 ? 'elevated' : 'normal',
        swayInterpretation: metrics.mediolateralSwayIndex > 0.3 ? 'increased' : 'normal',
        smoothnessInterpretation: metrics.gaitSmoothness >= 2.5 ? 'preserved' : 'reduced',
      },
      turning: {
        turnDuration: metrics.turnDuration,
        stepsPerTurn: metrics.stepsPerTurn,
        turnAngularVelocity: metrics.turnAngularVelocity,
        gaitInitiationDelay: metrics.gaitInitiationDelay,
      },
      fatigue: {
        speedDecline: metrics.speedDecline,
        stepLengthShortening: metrics.stepLengthShortening,
        variabilityIncrease: metrics.variabilityIncrease,
      },
      interpretation: {
        ...interpretation,
        fallRiskScore: calculateFallRiskScore(),
        frailtyGaitScore: Math.round((1 - metrics.walkingSpeed / 1.2) * 50 + metrics.stepTimeVariabilityCV * 5),
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    setAssessments(prev => [newAssessment, ...prev]);
    toast.success('Assessment saved successfully');
    setActiveTab('history');
  };

  const handleExportPDF = (assessment?: ClinicalGaitAssessment) => {
    const dataToExport = assessment || {
      id: 'preview',
      patientDetails: {
        patientId: 'preview',
        patientName: patientDetails.patientName || 'Preview Patient',
        age: patientDetails.age,
        sex: patientDetails.sex,
        height: patientDetails.height,
        weight: patientDetails.weight,
        deviceUsed: 'iPhone',
        phonePlacement: patientDetails.phonePlacement,
        orientation: patientDetails.orientation,
        attachment: patientDetails.attachment,
        footwear: patientDetails.footwear,
        assistiveDevice: patientDetails.assistiveDevice,
        testDate: new Date(),
        environment: 'Flat, unobstructed surface',
        testType: patientDetails.testType,
        stepsAnalyzed: patientDetails.stepsAnalyzed,
      },
      spatiotemporal: {
        walkingSpeed: metrics.walkingSpeed,
        cadence: metrics.cadence,
        meanStepLength: metrics.meanStepLength,
        strideLength,
        strideTime,
        sixMinuteWalkDistance: metrics.sixMinuteWalkDistance,
      },
      variability: {
        stepTimeVariabilityCV: metrics.stepTimeVariabilityCV,
        stepLengthVariabilityCV: metrics.stepLengthVariabilityCV,
        cadenceDrift: metrics.variabilityIncrease ? 'present' as const : 'absent' as const,
      },
      symmetry: {
        walkingAsymmetry: metrics.walkingAsymmetry,
        leftRightTimingDifference: metrics.leftRightTimingDifference,
        phaseCoordinationIndex: metrics.phaseCoordinationIndex,
        symmetryInterpretation: 'mild_asymmetry' as const,
      },
      stability: {
        verticalTrunkRMS: metrics.verticalTrunkRMS,
        mediolateralSwayIndex: metrics.mediolateralSwayIndex,
        gaitSmoothness: metrics.gaitSmoothness,
        verticalInterpretation: 'normal' as const,
        swayInterpretation: 'normal' as const,
        smoothnessInterpretation: 'preserved' as const,
      },
      turning: {
        turnDuration: metrics.turnDuration,
        stepsPerTurn: metrics.stepsPerTurn,
        turnAngularVelocity: metrics.turnAngularVelocity,
        gaitInitiationDelay: metrics.gaitInitiationDelay,
      },
      fatigue: {
        speedDecline: metrics.speedDecline,
        stepLengthShortening: metrics.stepLengthShortening,
        variabilityIncrease: metrics.variabilityIncrease,
      },
      interpretation: {
        ...interpretation,
        fallRiskScore: calculateFallRiskScore(),
        frailtyGaitScore: 35,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    try {
      generateClinicalReportPDF(dataToExport);
      toast.success('PDF report generated');
    } catch (error) {
      toast.error('Failed to generate PDF');
    }
  };

  const fallRiskScore = calculateFallRiskScore();
  const fallRiskLevel = fallRiskScore >= 60 ? 'very_high' : fallRiskScore >= 40 ? 'high' : fallRiskScore >= 20 ? 'moderate' : 'low';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <FileText className="h-6 w-6 text-primary" />
              Digital Gait Analysis Report
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Smartphone-based, waist-mounted assessment
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => handleExportPDF()}>
              <Download className="h-4 w-4 mr-2" />
              Export PDF
            </Button>
            <Button onClick={handleSaveAssessment}>
              Save Assessment
            </Button>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="new" className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              New Assessment
            </TabsTrigger>
            <TabsTrigger value="history" className="flex items-center gap-2">
              <History className="h-4 w-4" />
              History ({assessments.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="new" className="space-y-6 mt-6">
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              {/* Left Column - Patient & Test Details */}
              <div className="space-y-6">
                {/* Section 1: Patient & Test Details */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader number={1} title="Patient & Test Details" />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <Label>Patient Name</Label>
                        <Input 
                          value={patientDetails.patientName}
                          onChange={(e) => setPatientDetails(p => ({ ...p, patientName: e.target.value }))}
                          placeholder="Enter patient name"
                        />
                      </div>
                      <div>
                        <Label>Age</Label>
                        <Input 
                          type="number"
                          value={patientDetails.age}
                          onChange={(e) => setPatientDetails(p => ({ ...p, age: parseInt(e.target.value) || 0 }))}
                        />
                      </div>
                      <div>
                        <Label>Sex</Label>
                        <Select 
                          value={patientDetails.sex}
                          onValueChange={(v) => setPatientDetails(p => ({ ...p, sex: v as any }))}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="male">Male</SelectItem>
                            <SelectItem value="female">Female</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Height (cm)</Label>
                        <Input 
                          type="number"
                          value={patientDetails.height}
                          onChange={(e) => setPatientDetails(p => ({ ...p, height: parseInt(e.target.value) || 0 }))}
                        />
                      </div>
                      <div>
                        <Label>Weight (kg)</Label>
                        <Input 
                          type="number"
                          value={patientDetails.weight}
                          onChange={(e) => setPatientDetails(p => ({ ...p, weight: parseInt(e.target.value) || 0 }))}
                        />
                      </div>
                    </div>

                    <div className="border-t pt-4 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs">Phone Placement</Label>
                          <Select 
                            value={patientDetails.phonePlacement}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, phonePlacement: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="front_pocket">Front trouser pocket</SelectItem>
                              <SelectItem value="belt_case">Belt case</SelectItem>
                              <SelectItem value="waist">Near waist (other)</SelectItem>
                              <SelectItem value="hand">Hand-held</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Orientation</Label>
                          <Select 
                            value={patientDetails.orientation}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, orientation: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="unrestricted">Unrestricted</SelectItem>
                              <SelectItem value="fixed">Fixed</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Attachment</Label>
                          <Select 
                            value={patientDetails.attachment}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, attachment: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="passive">Passive (not fixed)</SelectItem>
                              <SelectItem value="fixed">Fixed</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Footwear</Label>
                          <Select 
                            value={patientDetails.footwear}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, footwear: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="barefoot">Barefoot</SelectItem>
                              <SelectItem value="shoes">Shoes</SelectItem>
                              <SelectItem value="slippers">Slippers</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Assistive Device</Label>
                          <Select 
                            value={patientDetails.assistiveDevice}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, assistiveDevice: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="cane">Cane</SelectItem>
                              <SelectItem value="walker">Walker</SelectItem>
                              <SelectItem value="wheelchair">Wheelchair</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Test Type</Label>
                          <Select 
                            value={patientDetails.testType}
                            onValueChange={(v) => setPatientDetails(p => ({ ...p, testType: v as any }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="natural_walk">Natural walk</SelectItem>
                              <SelectItem value="timed_walk">Timed walk</SelectItem>
                              <SelectItem value="6_minute_walk">6-minute walk</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs">Steps Analyzed</Label>
                        <Input 
                          type="number"
                          className="h-9"
                          value={patientDetails.stepsAnalyzed}
                          onChange={(e) => setPatientDetails(p => ({ ...p, stepsAnalyzed: parseInt(e.target.value) || 0 }))}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Fall Risk Score Card */}
                <Card className={`border-2 ${
                  fallRiskLevel === 'very_high' ? 'border-destructive bg-destructive/5' :
                  fallRiskLevel === 'high' ? 'border-[hsl(var(--status-warning))] bg-[hsl(var(--status-warning-bg))]' :
                  fallRiskLevel === 'moderate' ? 'border-[hsl(var(--status-warning))]/50 bg-[hsl(var(--status-warning-bg))]/50' :
                  'border-[hsl(var(--status-normal))] bg-[hsl(var(--status-normal-bg))]'
                }`}>
                  <CardContent className="pt-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-muted-foreground">Fall Risk Score</p>
                        <p className="text-4xl font-bold mt-1">{fallRiskScore}</p>
                        <Badge className={`mt-2 ${
                          fallRiskLevel === 'very_high' ? 'bg-destructive' :
                          fallRiskLevel === 'high' ? 'bg-[hsl(var(--status-warning))]' :
                          fallRiskLevel === 'moderate' ? 'bg-[hsl(var(--status-warning))]/70' :
                          'bg-[hsl(var(--status-normal))]'
                        }`}>
                          {fallRiskLevel.replace('_', ' ').toUpperCase()} RISK
                        </Badge>
                      </div>
                      <AlertTriangle className={`h-16 w-16 ${
                        fallRiskLevel === 'very_high' ? 'text-destructive' :
                        fallRiskLevel === 'high' ? 'text-[hsl(var(--status-warning))]' :
                        fallRiskLevel === 'moderate' ? 'text-[hsl(var(--status-warning))]/70' :
                        'text-[hsl(var(--status-normal))]'
                      }`} />
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Middle Column - Primary Metrics */}
              <div className="space-y-6">
                {/* Section 2: Primary Spatiotemporal Gait Metrics */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader 
                      number={2} 
                      title="Primary Spatiotemporal Gait Metrics"
                      subtitle="Measured directly via device sensors / HealthKit"
                    />
                  </CardHeader>
                  <CardContent className="space-y-1">
                    <MetricRow 
                      label="Walking Speed"
                      value={metrics.walkingSpeed}
                      unit="m/s"
                      referenceRange="≥ 1.0 m/s"
                      status={getSpeedStatus()}
                      interpretation={getSpeedStatus() === 'normal' ? 'Normal' : getSpeedStatus() === 'warning' ? 'Reduced' : 'Low'}
                    />
                    <MetricRow 
                      label="Cadence"
                      value={metrics.cadence}
                      unit="steps/min"
                      referenceRange="100–120"
                      status={metrics.cadence >= 100 && metrics.cadence <= 120 ? 'normal' : 'warning'}
                      interpretation={metrics.cadence >= 100 ? 'Normal' : 'Low'}
                    />
                    <MetricRow 
                      label="Mean Step Length"
                      value={metrics.meanStepLength}
                      unit="m"
                      referenceRange="0.60–0.75"
                      status={metrics.meanStepLength >= 0.6 ? 'normal' : 'warning'}
                      interpretation={metrics.meanStepLength >= 0.6 ? 'Normal' : 'Short'}
                    />
                    <MetricRow 
                      label="Stride Length"
                      value={strideLength}
                      unit="m"
                      status="info"
                    />
                    <MetricRow 
                      label="Stride Time"
                      value={strideTime.toFixed(3)}
                      unit="s"
                      status="info"
                    />
                    {metrics.sixMinuteWalkDistance && (
                      <MetricRow 
                        label="6-Minute Walk Distance"
                        value={metrics.sixMinuteWalkDistance}
                        unit="m"
                        referenceRange={`${get6MWTPercentile()} percentile`}
                        status={get6MWTPercentile()?.includes('<5') ? 'critical' : 
                                get6MWTPercentile()?.includes('5th-25') ? 'warning' : 'normal'}
                        interpretation={get6MWTPercentile() || ''}
                      />
                    )}
                  </CardContent>
                </Card>

                {/* Section 3: Variability & Rhythm */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader 
                      number={3} 
                      title="Variability & Rhythm"
                      subtitle="Markers of gait consistency and neurological control"
                    />
                  </CardHeader>
                  <CardContent className="space-y-1">
                    <MetricRow 
                      label="Step Time Variability (CV)"
                      value={metrics.stepTimeVariabilityCV}
                      unit="%"
                      status={getVariabilityStatus()}
                      interpretation={getVariabilityStatus() === 'normal' ? 'Normal' : 'Increased'}
                    />
                    <MetricRow 
                      label="Step Length Variability (CV)"
                      value={metrics.stepLengthVariabilityCV}
                      unit="%"
                      status={metrics.stepLengthVariabilityCV <= 4 ? 'normal' : 'warning'}
                      interpretation={metrics.stepLengthVariabilityCV <= 4 ? 'Normal' : 'Increased'}
                    />
                    <div className="pt-2 text-xs text-muted-foreground italic flex items-start gap-2">
                      <Info className="h-3 w-3 mt-0.5 flex-shrink-0" />
                      Increased variability is associated with impaired motor control and higher fall risk.
                    </div>
                  </CardContent>
                </Card>

                {/* Section 4: Symmetry & Coordination */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader number={4} title="Symmetry & Coordination" />
                  </CardHeader>
                  <CardContent className="space-y-1">
                    <MetricRow 
                      label="Walking Asymmetry"
                      value={metrics.walkingAsymmetry}
                      unit="%"
                      referenceRange="< 5%"
                      status={getAsymmetryStatus()}
                    />
                    <MetricRow 
                      label="Left–Right Timing Difference"
                      value={metrics.leftRightTimingDifference}
                      unit="ms"
                      referenceRange="Minimal"
                      status={metrics.leftRightTimingDifference <= 20 ? 'normal' : 'warning'}
                    />
                    <MetricRow 
                      label="Phase Coordination Index"
                      value={metrics.phaseCoordinationIndex.toFixed(2)}
                      unit=""
                      referenceRange="Low preferred"
                      status={metrics.phaseCoordinationIndex <= 0.1 ? 'normal' : 'warning'}
                    />
                    <div className="pt-3 border-t mt-3">
                      <p className="text-sm font-medium text-foreground">Interpretation:</p>
                      <div className="flex items-center gap-2 mt-1">
                        <div className={`w-3 h-3 rounded-full ${
                          metrics.walkingAsymmetry <= 5 ? 'bg-[hsl(var(--status-normal))]' :
                          metrics.walkingAsymmetry <= 10 ? 'bg-[hsl(var(--status-warning))]' :
                          'bg-destructive'
                        }`} />
                        <span className="text-sm">{getSymmetryInterpretation()}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Right Column - Stability, Turning, Fatigue, Summary */}
              <div className="space-y-6">
                {/* Section 5: Stability & Balance Proxies */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader 
                      number={5} 
                      title="Stability & Balance Proxies"
                      subtitle="Derived from trunk acceleration while walking"
                    />
                  </CardHeader>
                  <CardContent className="space-y-1">
                    <MetricRow 
                      label="Vertical Trunk RMS"
                      value={metrics.verticalTrunkRMS}
                      unit="g"
                      status={metrics.verticalTrunkRMS <= 0.35 ? 'normal' : 'warning'}
                      interpretation={metrics.verticalTrunkRMS <= 0.35 ? 'Normal' : 'Elevated'}
                    />
                    <MetricRow 
                      label="Mediolateral Sway Index"
                      value={metrics.mediolateralSwayIndex}
                      unit="g"
                      status={metrics.mediolateralSwayIndex <= 0.3 ? 'normal' : 'warning'}
                      interpretation={metrics.mediolateralSwayIndex <= 0.3 ? 'Normal' : 'Increased'}
                    />
                    <MetricRow 
                      label="Gait Smoothness (Harmonic Ratio)"
                      value={metrics.gaitSmoothness}
                      unit=""
                      status={metrics.gaitSmoothness >= 2.5 ? 'normal' : 'warning'}
                      interpretation={metrics.gaitSmoothness >= 2.5 ? 'Preserved' : 'Reduced'}
                    />
                    <div className="pt-2 text-xs text-muted-foreground italic flex items-start gap-2">
                      <Info className="h-3 w-3 mt-0.5 flex-shrink-0" />
                      Increased mediolateral variability suggests impaired balance control.
                    </div>
                  </CardContent>
                </Card>

                {/* Section 6: Turning & Transitions */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader number={6} title="Turning & Transitions" />
                  </CardHeader>
                  <CardContent className="space-y-1">
                    <MetricRow label="Turn Duration" value={metrics.turnDuration} unit="s" status="info" />
                    <MetricRow label="Steps per Turn" value={metrics.stepsPerTurn} unit="" status="info" />
                    <MetricRow label="Turn Angular Velocity" value={metrics.turnAngularVelocity} unit="°/s" status="info" />
                    <MetricRow label="Gait Initiation Delay" value={metrics.gaitInitiationDelay} unit="ms" status="info" />
                    <div className="pt-2 text-xs text-muted-foreground italic flex items-start gap-2">
                      <Info className="h-3 w-3 mt-0.5 flex-shrink-0" />
                      Turning instability is often an early marker of neurological gait impairment.
                    </div>
                  </CardContent>
                </Card>

                {/* Section 7: Fatigue Effects */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader 
                      number={7} 
                      title="Fatigue Effects"
                      subtitle="Applicable if walk ≥ 2 minutes"
                    />
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Speed Decline</span>
                      <div className="flex items-center gap-4">
                        <CheckboxItem 
                          label="No" 
                          checked={!metrics.speedDecline}
                          onChange={() => setMetrics(m => ({ ...m, speedDecline: false }))}
                        />
                        <CheckboxItem 
                          label="Yes" 
                          checked={metrics.speedDecline}
                          onChange={() => setMetrics(m => ({ ...m, speedDecline: true }))}
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Step Length Shortening</span>
                      <div className="flex items-center gap-4">
                        <CheckboxItem 
                          label="No" 
                          checked={!metrics.stepLengthShortening}
                          onChange={() => setMetrics(m => ({ ...m, stepLengthShortening: false }))}
                        />
                        <CheckboxItem 
                          label="Yes" 
                          checked={metrics.stepLengthShortening}
                          onChange={() => setMetrics(m => ({ ...m, stepLengthShortening: true }))}
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Variability Increase</span>
                      <div className="flex items-center gap-4">
                        <CheckboxItem 
                          label="No" 
                          checked={!metrics.variabilityIncrease}
                          onChange={() => setMetrics(m => ({ ...m, variabilityIncrease: false }))}
                        />
                        <CheckboxItem 
                          label="Yes" 
                          checked={metrics.variabilityIncrease}
                          onChange={() => setMetrics(m => ({ ...m, variabilityIncrease: true }))}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Section 8: Summary Interpretation */}
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader number={8} title="Summary Interpretation" subtitle="Clinician-Facing" />
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <Label className="text-xs font-medium">Overall Gait Pattern</Label>
                      <Select 
                        value={interpretation.overallPattern}
                        onValueChange={(v) => setInterpretation(i => ({ ...i, overallPattern: v as GaitPattern }))}
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="within_normal_limits">Within normal limits</SelectItem>
                          <SelectItem value="mild_impairment">Mild impairment</SelectItem>
                          <SelectItem value="moderate_impairment">Moderate impairment</SelectItem>
                          <SelectItem value="severe_impairment">Severe impairment</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-medium">Dominant Abnormal Features</Label>
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        {(['reduced_speed', 'increased_variability', 'asymmetry', 'balance_instability', 'fatigue_deterioration'] as AbnormalFeature[]).map(feature => (
                          <CheckboxItem
                            key={feature}
                            label={feature.replace(/_/g, ' ')}
                            checked={interpretation.abnormalFeatures.includes(feature)}
                            onChange={(checked) => {
                              setInterpretation(i => ({
                                ...i,
                                abnormalFeatures: checked 
                                  ? [...i.abnormalFeatures, feature]
                                  : i.abnormalFeatures.filter(f => f !== feature)
                              }));
                            }}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <Label className="text-xs font-medium">Pattern Suggests</Label>
                      <Select 
                        value={interpretation.suggestedPattern}
                        onValueChange={(v) => setInterpretation(i => ({ ...i, suggestedPattern: v as SuggestedPattern }))}
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="normal_aging">Normal aging</SelectItem>
                          <SelectItem value="sensory_ataxia">Sensory ataxia</SelectItem>
                          <SelectItem value="parkinsonian">Parkinsonian pattern</SelectItem>
                          <SelectItem value="hemiparetic">Hemiparetic gait</SelectItem>
                          <SelectItem value="deconditioning_frailty">Deconditioning / frailty</SelectItem>
                          <SelectItem value="other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground mt-1 italic">
                        (Pattern recognition is supportive, not diagnostic.)
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            {/* Limitations & Methodology */}
            <Card className="bg-muted/30">
              <CardHeader className="pb-2">
                <SectionHeader number={10} title="Limitations & Methodology" />
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-muted-foreground space-y-1.5">
                  <li className="flex items-start gap-2">
                    <span className="text-primary">•</span>
                    Smartphone-based, waist-mounted inertial assessment
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-primary">•</span>
                    No direct ground reaction force measurement
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-primary">•</span>
                    Balance metrics are surrogate markers
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-primary">•</span>
                    Accuracy depends on correct phone placement and height entry
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-primary">•</span>
                    Not a substitute for laboratory gait analysis when indicated
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Clinical Disclaimer */}
            <Card className="border-primary/30 bg-accent/30">
              <CardContent className="py-4">
                <p className="text-sm text-center text-muted-foreground">
                  <strong className="text-foreground">Clinical Disclaimer:</strong> This assessment provides quantitative gait metrics for clinical support and longitudinal monitoring. 
                  It does not establish a diagnosis and should be interpreted in conjunction with clinical examination and other investigations.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history" className="mt-6">
            {assessments.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center">
                  <FileText className="h-12 w-12 text-muted-foreground/50 mx-auto mb-4" />
                  <h3 className="text-lg font-medium text-foreground">No assessments yet</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Complete a new assessment to see it here.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {assessments.map((assessment) => (
                  <Card key={assessment.id} className="hover:shadow-md transition-shadow">
                    <CardContent className="py-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                            <User className="h-6 w-6 text-primary" />
                          </div>
                          <div>
                            <h3 className="font-semibold text-foreground">
                              {assessment.patientDetails.patientName}
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              {new Date(assessment.createdAt).toLocaleDateString('en-US', {
                                year: 'numeric',
                                month: 'long',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-6">
                          <div className="text-right hidden sm:block">
                            <p className="text-sm text-muted-foreground">Speed</p>
                            <p className="font-semibold">{assessment.spatiotemporal.walkingSpeed.toFixed(2)} m/s</p>
                          </div>
                          <div className="text-right hidden sm:block">
                            <p className="text-sm text-muted-foreground">Fall Risk</p>
                            <Badge className={
                              assessment.interpretation.fallRiskScore >= 60 ? 'bg-destructive' :
                              assessment.interpretation.fallRiskScore >= 40 ? 'bg-[hsl(var(--status-warning))]' :
                              'bg-[hsl(var(--status-normal))]'
                            }>
                              {assessment.interpretation.fallRiskScore}%
                            </Badge>
                          </div>
                          <Button variant="outline" size="sm" onClick={() => handleExportPDF(assessment)}>
                            <Download className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
