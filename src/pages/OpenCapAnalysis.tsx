import { useState, useRef, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { OpenCapAnalysis, GaitCycleMetrics, KinematicsFrame } from '@/types/freeLiving';
import {
  Video,
  Play,
  Pause,
  Upload,
  Camera,
  RotateCcw,
  Download,
  Activity,
  Ruler,
  Info,
  AlertTriangle,
  CheckCircle2,
  Bone,
  Target,
  TrendingUp,
  Footprints
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  AreaChart,
  Area
} from 'recharts';
import { toast } from 'sonner';

// Generate mock OpenCap analysis data
const generateMockAnalysis = (): OpenCapAnalysis => {
  const frames: KinematicsFrame[] = [];
  const gaitCycles: GaitCycleMetrics[] = [];

  // Generate frame data for about 10 seconds at 30 fps
  for (let i = 0; i < 300; i++) {
    const phase = (i % 60) / 60; // Normalize to gait cycle
    const timestamp = i * 33.33; // ~30 fps

    frames.push({
      frameNumber: i,
      timestamp,
      joints: {
        hipFlexion: {
          left: 30 * Math.sin(phase * Math.PI * 2) + 5,
          right: 30 * Math.sin(phase * Math.PI * 2 + Math.PI) + 5,
        },
        hipAbduction: {
          left: 8 * Math.sin(phase * Math.PI * 4) + 2,
          right: 8 * Math.sin(phase * Math.PI * 4 + Math.PI) + 2,
        },
        kneeFlexion: {
          left: 35 * Math.abs(Math.sin(phase * Math.PI * 2)) + 5,
          right: 35 * Math.abs(Math.sin(phase * Math.PI * 2 + Math.PI)) + 5,
        },
        ankleFlexion: {
          left: 15 * Math.sin(phase * Math.PI * 2 + 0.5) - 5,
          right: 15 * Math.sin(phase * Math.PI * 2 + Math.PI + 0.5) - 5,
        },
      },
      pelvis: {
        tilt: 8 + 4 * Math.sin(phase * Math.PI * 4),
        obliquity: 5 * Math.sin(phase * Math.PI * 2),
        rotation: 8 * Math.sin(phase * Math.PI * 2),
      },
      trunk: {
        lean: 3 + 2 * Math.sin(phase * Math.PI * 4),
        rotation: 6 * Math.sin(phase * Math.PI * 2 + 0.3),
      },
    });
  }

  // Generate gait cycle metrics
  for (let i = 0; i < 5; i++) {
    gaitCycles.push({
      cycleNumber: i + 1,
      duration: 1000 + Math.random() * 200,
      phases: {
        stance: 58 + Math.random() * 4,
        swing: 38 + Math.random() * 4,
        doubleSupport: 18 + Math.random() * 4,
        singleSupport: 38 + Math.random() * 4,
      },
      peakAngles: {
        hipFlexion: { left: 32 + Math.random() * 6, right: 30 + Math.random() * 6 },
        hipExtension: { left: -12 - Math.random() * 4, right: -10 - Math.random() * 4 },
        kneeFlexion: { left: 58 + Math.random() * 8, right: 55 + Math.random() * 8 },
        ankleFlexion: { left: 12 + Math.random() * 4, right: 10 + Math.random() * 4 },
        anklePlantarflexion: { left: -18 - Math.random() * 6, right: -15 - Math.random() * 6 },
      },
      toeClearance: { left: 1.5 + Math.random() * 0.8, right: 1.8 + Math.random() * 0.8 },
      stepWidth: 10 + Math.random() * 4,
      footProgressionAngle: { left: -8 - Math.random() * 6, right: -6 - Math.random() * 6 },
    });
  }

  return {
    id: `oca-${Date.now()}`,
    patientId: 'p-001',
    duration: 10,
    framesAnalyzed: 300,
    samplingRate: 30,
    frames,
    gaitCycles,
    summary: {
      averageToeClearance: { left: 1.6, right: 1.9 },
      peakHipFlexion: { left: 35, right: 33 },
      peakKneeFlexion: { left: 62, right: 58 },
      ankleRangeOfMotion: { left: 28, right: 25 },
      pelvicTiltRange: 8,
      trunkLeanRange: 5,
      stepWidthAverage: 12,
      asymmetryIndex: 8,
    },
    qualityScore: 85,
    timestamp: new Date(),
  };
};

export default function OpenCapAnalysisPage() {
  const [analyses, setAnalyses] = useLocalStorage<OpenCapAnalysis[]>('gaitmetrics_opencap', []);
  const [currentAnalysis, setCurrentAnalysis] = useState<OpenCapAnalysis | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [selectedCycle, setSelectedCycle] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const handleStartRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setIsRecording(true);
        toast.success('Camera started - record gait from the side');
      }
    } catch (error) {
      toast.error('Unable to access camera');
    }
  }, []);

  const handleStopRecording = useCallback(() => {
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsRecording(false);
    
    // Simulate analysis
    setIsAnalyzing(true);
    let progress = 0;
    const interval = setInterval(() => {
      progress += 5;
      setAnalysisProgress(progress);
      if (progress >= 100) {
        clearInterval(interval);
        const analysis = generateMockAnalysis();
        setCurrentAnalysis(analysis);
        setAnalyses(prev => [analysis, ...prev]);
        setIsAnalyzing(false);
        toast.success('Video analysis complete');
      }
    }, 150);
  }, [setAnalyses]);

  const handleLoadDemo = () => {
    const analysis = generateMockAnalysis();
    setCurrentAnalysis(analysis);
    setAnalyses(prev => [analysis, ...prev]);
    toast.success('Demo analysis loaded');
  };

  // Prepare chart data
  const jointAngleData = currentAnalysis?.frames
    .filter((_, i) => i % 3 === 0) // Sample every 3rd frame
    .map(frame => ({
      time: (frame.timestamp / 1000).toFixed(2),
      hipL: frame.joints.hipFlexion.left.toFixed(1),
      hipR: frame.joints.hipFlexion.right.toFixed(1),
      kneeL: frame.joints.kneeFlexion.left.toFixed(1),
      kneeR: frame.joints.kneeFlexion.right.toFixed(1),
      ankleL: frame.joints.ankleFlexion.left.toFixed(1),
      ankleR: frame.joints.ankleFlexion.right.toFixed(1),
    })) || [];

  const gaitPhaseData = currentAnalysis?.gaitCycles.map((cycle, i) => ({
    cycle: `Cycle ${i + 1}`,
    stance: cycle.phases.stance,
    swing: cycle.phases.swing,
    doubleSupport: cycle.phases.doubleSupport,
  })) || [];

  const asymmetryRadarData = currentAnalysis ? [
    { metric: 'Hip Flexion', left: currentAnalysis.summary.peakHipFlexion.left, right: currentAnalysis.summary.peakHipFlexion.right },
    { metric: 'Knee Flexion', left: currentAnalysis.summary.peakKneeFlexion.left, right: currentAnalysis.summary.peakKneeFlexion.right },
    { metric: 'Ankle ROM', left: currentAnalysis.summary.ankleRangeOfMotion.left, right: currentAnalysis.summary.ankleRangeOfMotion.right },
    { metric: 'Toe Clear.', left: currentAnalysis.summary.averageToeClearance.left * 20, right: currentAnalysis.summary.averageToeClearance.right * 20 },
  ] : [];

  const toeClearanceData = currentAnalysis?.gaitCycles.map((cycle, i) => ({
    cycle: `Cycle ${i + 1}`,
    left: cycle.toeClearance.left,
    right: cycle.toeClearance.right,
    minSafe: 1.0,
  })) || [];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Video className="h-6 w-6 text-primary" />
              OpenCap Video Kinematics
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Markerless motion capture for joint angle analysis
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleLoadDemo}>
              <Activity className="h-4 w-4 mr-2" />
              Load Demo
            </Button>
            {currentAnalysis && (
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Export
              </Button>
            )}
          </div>
        </div>

        {!currentAnalysis && !isRecording && !isAnalyzing ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Recording Card */}
            <Card className="border-dashed border-2">
              <CardContent className="py-12 text-center">
                <Camera className="h-16 w-16 text-primary mx-auto mb-4" />
                <h3 className="text-xl font-semibold text-foreground mb-2">Record New Video</h3>
                <p className="text-muted-foreground mb-6 max-w-md mx-auto">
                  Record a side-view video of the patient walking. OpenCap will analyze the video 
                  to extract joint angles and gait metrics.
                </p>
                <Button onClick={handleStartRecording} size="lg">
                  <Camera className="h-5 w-5 mr-2" />
                  Start Camera
                </Button>
              </CardContent>
            </Card>

            {/* Instructions Card */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Info className="h-5 w-5 text-primary" />
                  Recording Guidelines
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">1</div>
                  <div>
                    <p className="font-medium">Position camera at hip height</p>
                    <p className="text-sm text-muted-foreground">Perpendicular to the walking path, 3-4 meters away</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">2</div>
                  <div>
                    <p className="font-medium">Ensure good lighting</p>
                    <p className="text-sm text-muted-foreground">Avoid backlighting and harsh shadows</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">3</div>
                  <div>
                    <p className="font-medium">Patient in fitted clothing</p>
                    <p className="text-sm text-muted-foreground">Loose clothing may obscure joint positions</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">4</div>
                  <div>
                    <p className="font-medium">Record 3-5 complete gait cycles</p>
                    <p className="text-sm text-muted-foreground">About 10-15 seconds of walking</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : isRecording ? (
          <Card>
            <CardContent className="py-6">
              <div className="aspect-video bg-black rounded-lg overflow-hidden mb-4">
                <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
              </div>
              <div className="flex justify-center gap-4">
                <Button onClick={handleStopRecording} variant="destructive" size="lg">
                  <Pause className="h-5 w-5 mr-2" />
                  Stop & Analyze
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : isAnalyzing ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Activity className="h-16 w-16 text-primary mx-auto mb-4 animate-pulse" />
              <h3 className="text-xl font-semibold text-foreground mb-2">Analyzing Video...</h3>
              <p className="text-muted-foreground mb-6">
                Extracting joint angles and calculating gait metrics
              </p>
              <div className="max-w-md mx-auto">
                <Progress value={analysisProgress} className="h-2" />
                <p className="text-sm text-muted-foreground mt-2">{analysisProgress}% complete</p>
              </div>
            </CardContent>
          </Card>
        ) : currentAnalysis && (
          <>
            {/* Quality Score */}
            <div className="flex items-center gap-4">
              <Badge className={currentAnalysis.qualityScore >= 80 ? 'bg-[hsl(var(--status-normal))]' : 'bg-[hsl(var(--status-warning))]'}>
                Quality Score: {currentAnalysis.qualityScore}%
              </Badge>
              <span className="text-sm text-muted-foreground">
                {currentAnalysis.framesAnalyzed} frames analyzed at {currentAnalysis.samplingRate} Hz
              </span>
              <Button variant="ghost" size="sm" onClick={() => setCurrentAnalysis(null)}>
                <RotateCcw className="h-4 w-4 mr-1" />
                New Recording
              </Button>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Toe Clearance</p>
                      <p className="text-2xl font-bold mt-1">
                        {((currentAnalysis.summary.averageToeClearance.left + currentAnalysis.summary.averageToeClearance.right) / 2).toFixed(1)} cm
                      </p>
                      <Badge className={currentAnalysis.summary.averageToeClearance.left >= 1.0 ? 'bg-[hsl(var(--status-normal))]' : 'bg-[hsl(var(--status-warning))]'} variant="secondary">
                        {currentAnalysis.summary.averageToeClearance.left >= 1.0 ? 'Adequate' : 'Low'}
                      </Badge>
                    </div>
                    <Footprints className="h-8 w-8 text-primary/50" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Peak Knee Flexion</p>
                      <p className="text-2xl font-bold mt-1">
                        {Math.round((currentAnalysis.summary.peakKneeFlexion.left + currentAnalysis.summary.peakKneeFlexion.right) / 2)}°
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">Normal: 60-70°</p>
                    </div>
                    <Bone className="h-8 w-8 text-primary/50" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Step Width</p>
                      <p className="text-2xl font-bold mt-1">{currentAnalysis.summary.stepWidthAverage.toFixed(1)} cm</p>
                      <p className="text-xs text-muted-foreground mt-1">Normal: 8-12 cm</p>
                    </div>
                    <Ruler className="h-8 w-8 text-primary/50" />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm text-muted-foreground">Asymmetry Index</p>
                      <p className="text-2xl font-bold mt-1">{currentAnalysis.summary.asymmetryIndex}%</p>
                      <Badge className={currentAnalysis.summary.asymmetryIndex <= 10 ? 'bg-[hsl(var(--status-normal))]' : 'bg-[hsl(var(--status-warning))]'} variant="secondary">
                        {currentAnalysis.summary.asymmetryIndex <= 10 ? 'Symmetric' : 'Asymmetric'}
                      </Badge>
                    </div>
                    <Target className="h-8 w-8 text-primary/50" />
                  </div>
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="angles" className="space-y-6">
              <TabsList>
                <TabsTrigger value="angles">Joint Angles</TabsTrigger>
                <TabsTrigger value="clearance">Toe Clearance</TabsTrigger>
                <TabsTrigger value="symmetry">Symmetry Analysis</TabsTrigger>
                <TabsTrigger value="phases">Gait Phases</TabsTrigger>
              </TabsList>

              <TabsContent value="angles" className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Hip Flexion */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Hip Flexion/Extension</CardTitle>
                      <CardDescription>Sagittal plane hip angle during gait</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={jointAngleData}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="time" label={{ value: 'Time (s)', position: 'bottom' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <YAxis label={{ value: 'Angle (°)', angle: -90, position: 'insideLeft' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                            <Legend />
                            <Line type="monotone" dataKey="hipL" name="Left" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="hipR" name="Right" stroke="hsl(var(--chart-2))" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Knee Flexion */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Knee Flexion</CardTitle>
                      <CardDescription>Sagittal plane knee angle during gait</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={jointAngleData}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="time" label={{ value: 'Time (s)', position: 'bottom' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <YAxis label={{ value: 'Angle (°)', angle: -90, position: 'insideLeft' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                            <Legend />
                            <Line type="monotone" dataKey="kneeL" name="Left" stroke="hsl(var(--chart-3))" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="kneeR" name="Right" stroke="hsl(var(--chart-4))" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Ankle */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Ankle Dorsi/Plantarflexion</CardTitle>
                      <CardDescription>Sagittal plane ankle angle during gait</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={jointAngleData}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="time" label={{ value: 'Time (s)', position: 'bottom' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <YAxis label={{ value: 'Angle (°)', angle: -90, position: 'insideLeft' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                            <Legend />
                            <Line type="monotone" dataKey="ankleL" name="Left" stroke="hsl(var(--chart-5))" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="ankleR" name="Right" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Peak Angles Summary */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Peak Joint Angles Summary</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-4">
                        {currentAnalysis.gaitCycles[selectedCycle] && (
                          <>
                            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                              <div className="flex items-center gap-2">
                                <Bone className="h-4 w-4 text-primary" />
                                <span className="font-medium">Hip Flexion</span>
                              </div>
                              <div className="flex gap-4">
                                <span className="text-sm">L: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.hipFlexion.left.toFixed(0)}°</span>
                                <span className="text-sm">R: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.hipFlexion.right.toFixed(0)}°</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                              <div className="flex items-center gap-2">
                                <Bone className="h-4 w-4 text-primary" />
                                <span className="font-medium">Knee Flexion (Swing)</span>
                              </div>
                              <div className="flex gap-4">
                                <span className="text-sm">L: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.kneeFlexion.left.toFixed(0)}°</span>
                                <span className="text-sm">R: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.kneeFlexion.right.toFixed(0)}°</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                              <div className="flex items-center gap-2">
                                <Bone className="h-4 w-4 text-primary" />
                                <span className="font-medium">Ankle Dorsiflexion</span>
                              </div>
                              <div className="flex gap-4">
                                <span className="text-sm">L: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.ankleFlexion.left.toFixed(0)}°</span>
                                <span className="text-sm">R: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.ankleFlexion.right.toFixed(0)}°</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                              <div className="flex items-center gap-2">
                                <Bone className="h-4 w-4 text-primary" />
                                <span className="font-medium">Plantarflexion (Push-off)</span>
                              </div>
                              <div className="flex gap-4">
                                <span className="text-sm">L: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.anklePlantarflexion.left.toFixed(0)}°</span>
                                <span className="text-sm">R: {currentAnalysis.gaitCycles[selectedCycle].peakAngles.anklePlantarflexion.right.toFixed(0)}°</span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="clearance" className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Footprints className="h-5 w-5 text-primary" />
                        Minimum Toe Clearance
                      </CardTitle>
                      <CardDescription>Critical metric for trip and fall prevention</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={toeClearanceData}>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                            <XAxis dataKey="cycle" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <YAxis domain={[0, 4]} label={{ value: 'cm', angle: -90, position: 'insideLeft' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                            <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                            <Legend />
                            <Area type="monotone" dataKey="left" name="Left" stroke="hsl(var(--chart-1))" fill="hsl(var(--chart-1))" fillOpacity={0.3} />
                            <Area type="monotone" dataKey="right" name="Right" stroke="hsl(var(--chart-2))" fill="hsl(var(--chart-2))" fillOpacity={0.3} />
                            <Line type="monotone" dataKey="minSafe" name="Min Safe" stroke="hsl(var(--destructive))" strokeDasharray="5 5" />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Toe Clearance Assessment</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="p-4 rounded-lg bg-muted/50">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-medium">Left Foot</span>
                          <span className="text-2xl font-bold">{currentAnalysis.summary.averageToeClearance.left.toFixed(1)} cm</span>
                        </div>
                        <Progress 
                          value={Math.min(currentAnalysis.summary.averageToeClearance.left / 3 * 100, 100)} 
                          className="h-2"
                        />
                      </div>
                      <div className="p-4 rounded-lg bg-muted/50">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-medium">Right Foot</span>
                          <span className="text-2xl font-bold">{currentAnalysis.summary.averageToeClearance.right.toFixed(1)} cm</span>
                        </div>
                        <Progress 
                          value={Math.min(currentAnalysis.summary.averageToeClearance.right / 3 * 100, 100)} 
                          className="h-2"
                        />
                      </div>

                      <div className="p-4 rounded-lg bg-accent/30 mt-4">
                        <div className="flex items-start gap-3">
                          {currentAnalysis.summary.averageToeClearance.left >= 1.0 && currentAnalysis.summary.averageToeClearance.right >= 1.0 ? (
                            <CheckCircle2 className="h-5 w-5 text-[hsl(var(--status-normal))] mt-0.5" />
                          ) : (
                            <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-warning))] mt-0.5" />
                          )}
                          <div>
                            <p className="font-medium text-foreground">Clinical Note</p>
                            <p className="text-sm text-muted-foreground mt-1">
                              {currentAnalysis.summary.averageToeClearance.left >= 1.0 && currentAnalysis.summary.averageToeClearance.right >= 1.0
                                ? 'Toe clearance is adequate for safe ambulation. Continue monitoring for fatigue-related changes.'
                                : 'Low toe clearance detected. Increased trip risk - consider gait training and footwear assessment.'}
                            </p>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="symmetry" className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Left vs Right Comparison</CardTitle>
                      <CardDescription>Radar chart showing bilateral joint angle peaks</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="h-80">
                        <ResponsiveContainer width="100%" height="100%">
                          <RadarChart data={asymmetryRadarData}>
                            <PolarGrid />
                            <PolarAngleAxis dataKey="metric" className="text-xs" />
                            <PolarRadiusAxis />
                            <Radar name="Left" dataKey="left" stroke="hsl(var(--chart-1))" fill="hsl(var(--chart-1))" fillOpacity={0.3} />
                            <Radar name="Right" dataKey="right" stroke="hsl(var(--chart-2))" fill="hsl(var(--chart-2))" fillOpacity={0.3} />
                            <Legend />
                          </RadarChart>
                        </ResponsiveContainer>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">Asymmetry Analysis</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="text-center p-6 rounded-lg bg-muted/50">
                        <p className="text-sm text-muted-foreground mb-2">Overall Asymmetry Index</p>
                        <p className="text-5xl font-bold">{currentAnalysis.summary.asymmetryIndex}%</p>
                        <Badge className={`mt-3 ${currentAnalysis.summary.asymmetryIndex <= 5 ? 'bg-[hsl(var(--status-normal))]' : currentAnalysis.summary.asymmetryIndex <= 10 ? 'bg-[hsl(var(--status-warning))]' : 'bg-destructive'}`}>
                          {currentAnalysis.summary.asymmetryIndex <= 5 ? 'Excellent Symmetry' : currentAnalysis.summary.asymmetryIndex <= 10 ? 'Acceptable' : 'Significant Asymmetry'}
                        </Badge>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-sm">Hip Flexion Difference</span>
                          <span className="font-medium">{Math.abs(currentAnalysis.summary.peakHipFlexion.left - currentAnalysis.summary.peakHipFlexion.right).toFixed(0)}°</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-sm">Knee Flexion Difference</span>
                          <span className="font-medium">{Math.abs(currentAnalysis.summary.peakKneeFlexion.left - currentAnalysis.summary.peakKneeFlexion.right).toFixed(0)}°</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-sm">Ankle ROM Difference</span>
                          <span className="font-medium">{Math.abs(currentAnalysis.summary.ankleRangeOfMotion.left - currentAnalysis.summary.ankleRangeOfMotion.right).toFixed(0)}°</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="phases" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Gait Cycle Phase Distribution</CardTitle>
                    <CardDescription>Temporal parameters for each analyzed gait cycle</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={gaitPhaseData}>
                          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                          <XAxis dataKey="cycle" className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                          <YAxis domain={[0, 100]} label={{ value: '% of Gait Cycle', angle: -90, position: 'insideLeft' }} className="text-xs" tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                          <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                          <Legend />
                          <Area type="monotone" dataKey="stance" name="Stance Phase" stackId="1" stroke="hsl(var(--chart-1))" fill="hsl(var(--chart-1))" />
                          <Area type="monotone" dataKey="swing" name="Swing Phase" stackId="1" stroke="hsl(var(--chart-2))" fill="hsl(var(--chart-2))" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {currentAnalysis.gaitCycles[0] && (
                    <>
                      <Card>
                        <CardContent className="pt-6 text-center">
                          <p className="text-sm text-muted-foreground">Stance Phase</p>
                          <p className="text-3xl font-bold mt-1">{currentAnalysis.gaitCycles[0].phases.stance.toFixed(0)}%</p>
                          <p className="text-xs text-muted-foreground mt-1">Normal: 58-62%</p>
                        </CardContent>
                      </Card>
                      <Card>
                        <CardContent className="pt-6 text-center">
                          <p className="text-sm text-muted-foreground">Swing Phase</p>
                          <p className="text-3xl font-bold mt-1">{currentAnalysis.gaitCycles[0].phases.swing.toFixed(0)}%</p>
                          <p className="text-xs text-muted-foreground mt-1">Normal: 38-42%</p>
                        </CardContent>
                      </Card>
                      <Card>
                        <CardContent className="pt-6 text-center">
                          <p className="text-sm text-muted-foreground">Double Support</p>
                          <p className="text-3xl font-bold mt-1">{currentAnalysis.gaitCycles[0].phases.doubleSupport.toFixed(0)}%</p>
                          <p className="text-xs text-muted-foreground mt-1">Normal: 16-24%</p>
                        </CardContent>
                      </Card>
                      <Card>
                        <CardContent className="pt-6 text-center">
                          <p className="text-sm text-muted-foreground">Single Support</p>
                          <p className="text-3xl font-bold mt-1">{currentAnalysis.gaitCycles[0].phases.singleSupport.toFixed(0)}%</p>
                          <p className="text-xs text-muted-foreground mt-1">Normal: 38-42%</p>
                        </CardContent>
                      </Card>
                    </>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            {/* Methodology Disclaimer */}
            <Card className="bg-muted/30">
              <CardContent className="py-4">
                <p className="text-sm text-center text-muted-foreground">
                  <strong className="text-foreground">Methodology:</strong> Video-based markerless motion capture using OpenCap algorithms. 
                  Accuracy depends on video quality, lighting, and patient positioning. Results should be interpreted alongside clinical examination.
                </p>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
