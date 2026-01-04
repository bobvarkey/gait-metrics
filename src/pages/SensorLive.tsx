import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { 
  Activity, 
  ArrowLeft, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  Smartphone,
  RotateCcw,
  Pause,
  Play
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface SensorReading {
  x: number;
  y: number;
  z: number;
  magnitude: number;
  timestamp: number;
}

interface SensorStats {
  min: number;
  max: number;
  avg: number;
  current: number;
}

const MAX_HISTORY = 150;

export default function SensorLive() {
  const [isActive, setIsActive] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [sensorStatus, setSensorStatus] = useState<'idle' | 'requesting' | 'active' | 'error'>('idle');
  
  // Accelerometer state
  const [accelReading, setAccelReading] = useState<SensorReading | null>(null);
  const [accelHistory, setAccelHistory] = useState<SensorReading[]>([]);
  
  // Gyroscope state
  const [gyroReading, setGyroReading] = useState<SensorReading | null>(null);
  const [gyroHistory, setGyroHistory] = useState<SensorReading[]>([]);
  
  // Stats
  const [sampleCount, setSampleCount] = useState(0);
  const hasReceivedDataRef = useRef(false);
  const [sampleRate, setSampleRate] = useState(0);
  const lastSampleTimeRef = useRef<number>(Date.now());
  const sampleCountRef = useRef<number>(0);

  const handleMotion = useCallback((event: DeviceMotionEvent) => {
    const now = Date.now();
    
    if (!hasReceivedDataRef.current) {
      hasReceivedDataRef.current = true;
      console.log('[SensorLive] First motion data received');
    }
    
    // Accelerometer
    const accel = event.accelerationIncludingGravity;
    if (accel && accel.x !== null && accel.y !== null && accel.z !== null) {
      const reading: SensorReading = {
        x: accel.x,
        y: accel.y,
        z: accel.z,
        magnitude: Math.sqrt(accel.x ** 2 + accel.y ** 2 + accel.z ** 2),
        timestamp: now,
      };
      setAccelReading(reading);
      setAccelHistory(prev => [...prev, reading].slice(-MAX_HISTORY));
    }
    
    // Gyroscope (rotation rate)
    const rotation = event.rotationRate;
    if (rotation && rotation.alpha !== null && rotation.beta !== null && rotation.gamma !== null) {
      const gyroReading: SensorReading = {
        x: rotation.beta || 0,  // X rotation (tilt front/back)
        y: rotation.gamma || 0, // Y rotation (tilt left/right)
        z: rotation.alpha || 0, // Z rotation (compass)
        magnitude: Math.sqrt((rotation.beta || 0) ** 2 + (rotation.gamma || 0) ** 2 + (rotation.alpha || 0) ** 2),
        timestamp: now,
      };
      setGyroReading(gyroReading);
      setGyroHistory(prev => [...prev, gyroReading].slice(-MAX_HISTORY));
    }
    
    setSampleCount(c => c + 1);
    sampleCountRef.current += 1;
  }, []);

  // Calculate sample rate
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const elapsed = (now - lastSampleTimeRef.current) / 1000;
      if (elapsed > 0) {
        setSampleRate(Math.round(sampleCountRef.current / elapsed));
        sampleCountRef.current = 0;
        lastSampleTimeRef.current = now;
      }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const startSensors = async () => {
    setSensorStatus('requesting');
    setSampleCount(0);
    setAccelHistory([]);
    setGyroHistory([]);
    setAccelReading(null);
    setGyroReading(null);
    hasReceivedDataRef.current = false;
    sampleCountRef.current = 0;
    lastSampleTimeRef.current = Date.now();

    // iOS permission
    if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
      try {
        const permission = await (DeviceMotionEvent as any).requestPermission();
        if (permission !== 'granted') {
          setSensorStatus('error');
          setHasPermission(false);
          return;
        }
        setHasPermission(true);
      } catch (e) {
        console.error('Permission request failed:', e);
        setSensorStatus('error');
        setHasPermission(false);
        return;
      }
    } else {
      setHasPermission(true);
    }

    window.addEventListener('devicemotion', handleMotion);
    setIsActive(true);
    setSensorStatus('active');
  };

  const stopSensors = () => {
    window.removeEventListener('devicemotion', handleMotion);
    setIsActive(false);
    setSensorStatus('idle');
  };

  const resetData = () => {
    setSampleCount(0);
    setAccelHistory([]);
    setGyroHistory([]);
    sampleCountRef.current = 0;
  };

  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [handleMotion]);

  const calculateStats = (history: SensorReading[], axis: 'x' | 'y' | 'z' | 'magnitude'): SensorStats => {
    if (history.length === 0) return { min: 0, max: 0, avg: 0, current: 0 };
    const values = history.map(r => r[axis]);
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg: values.reduce((a, b) => a + b, 0) / values.length,
      current: values[values.length - 1] || 0,
    };
  };

  const normalizeValue = (value: number, range: number) => {
    return Math.max(0, Math.min(100, ((value + range) / (2 * range)) * 100));
  };

  const renderWaveform = (history: SensorReading[], range: number, height: number = 120) => {
    if (history.length < 2) return null;
    
    return (
      <svg viewBox={`0 0 300 ${height}`} className="w-full h-full" preserveAspectRatio="none">
        {/* Grid lines */}
        <line x1="0" y1={height/2} x2="300" y2={height/2} stroke="currentColor" strokeOpacity="0.1" />
        <line x1="0" y1={height/4} x2="300" y2={height/4} stroke="currentColor" strokeOpacity="0.05" strokeDasharray="4" />
        <line x1="0" y1={height*3/4} x2="300" y2={height*3/4} stroke="currentColor" strokeOpacity="0.05" strokeDasharray="4" />
        
        {/* X axis */}
        <polyline
          fill="none"
          stroke="rgb(239 68 68)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={history.map((r, i) => {
            const x = (i / (MAX_HISTORY - 1)) * 300;
            const y = height/2 - (r.x / range) * (height/2 - 5);
            return `${x},${Math.max(2, Math.min(height - 2, y))}`;
          }).join(' ')}
        />
        {/* Y axis */}
        <polyline
          fill="none"
          stroke="rgb(34 197 94)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={history.map((r, i) => {
            const x = (i / (MAX_HISTORY - 1)) * 300;
            const y = height/2 - (r.y / range) * (height/2 - 5);
            return `${x},${Math.max(2, Math.min(height - 2, y))}`;
          }).join(' ')}
        />
        {/* Z axis */}
        <polyline
          fill="none"
          stroke="rgb(59 130 246)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={history.map((r, i) => {
            const x = (i / (MAX_HISTORY - 1)) * 300;
            const y = height/2 - (r.z / range) * (height/2 - 5);
            return `${x},${Math.max(2, Math.min(height - 2, y))}`;
          }).join(' ')}
        />
      </svg>
    );
  };

  const renderMagnitudeWaveform = (history: SensorReading[], expectedBase: number, range: number, height: number = 80) => {
    if (history.length < 2) return null;
    
    return (
      <svg viewBox={`0 0 300 ${height}`} className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="magnitudeGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.3" />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* Fill area */}
        <path
          fill="url(#magnitudeGradient)"
          d={`M0,${height} ${history.map((r, i) => {
            const x = (i / (MAX_HISTORY - 1)) * 300;
            const y = height - ((r.magnitude - expectedBase + range) / (2 * range)) * height;
            return `L${x},${Math.max(0, Math.min(height, y))}`;
          }).join(' ')} L300,${height} Z`}
        />
        {/* Line */}
        <polyline
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={history.map((r, i) => {
            const x = (i / (MAX_HISTORY - 1)) * 300;
            const y = height - ((r.magnitude - expectedBase + range) / (2 * range)) * height;
            return `${x},${Math.max(2, Math.min(height - 2, y))}`;
          }).join(' ')}
        />
      </svg>
    );
  };

  return (
    <div className="min-h-screen bg-background p-4 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Activity className="h-5 w-5 text-primary" />
              Live Sensor Monitor
            </h1>
            <p className="text-sm text-muted-foreground">Real-time motion data visualization</p>
          </div>
        </div>
        
        {sensorStatus === 'active' && (
          <Badge className="bg-green-500 gap-1 animate-pulse">
            <span className="w-2 h-2 rounded-full bg-white" />
            Live
          </Badge>
        )}
      </div>

      {/* Status Bar */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-muted-foreground" />
                {sensorStatus === 'idle' && <Badge variant="secondary">Ready</Badge>}
                {sensorStatus === 'requesting' && <Badge variant="secondary" className="animate-pulse">Requesting...</Badge>}
                {sensorStatus === 'active' && (
                  <Badge className="bg-green-500 gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Active
                  </Badge>
                )}
                {sensorStatus === 'error' && (
                  <Badge variant="destructive" className="gap-1">
                    <XCircle className="h-3 w-3" /> Error
                  </Badge>
                )}
              </div>
              
              {isActive && (
                <>
                  <div className="text-sm">
                    <span className="font-mono font-bold">{sampleCount}</span>
                    <span className="text-muted-foreground ml-1">samples</span>
                  </div>
                  <div className="text-sm">
                    <span className="font-mono font-bold">{sampleRate}</span>
                    <span className="text-muted-foreground ml-1">Hz</span>
                  </div>
                </>
              )}
            </div>
            
            <div className="flex gap-2">
              {isActive && (
                <Button variant="outline" size="sm" onClick={resetData} className="gap-1">
                  <RotateCcw className="h-4 w-4" />
                  Reset
                </Button>
              )}
              {!isActive ? (
                <Button onClick={startSensors} className="gap-2">
                  <Play className="h-4 w-4" />
                  Start
                </Button>
              ) : (
                <Button onClick={stopSensors} variant="destructive" className="gap-2">
                  <Pause className="h-4 w-4" />
                  Stop
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Permission Error */}
      {hasPermission === false && (
        <Card className="mb-4 border-destructive">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-destructive mt-0.5" />
              <div>
                <p className="font-medium text-destructive">Motion permission denied</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Enable motion access in device settings, or use Safari on iOS.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Accelerometer Section */}
      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            Accelerometer
            <span className="text-xs font-normal text-muted-foreground ml-2">(m/s²)</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Live Values Grid */}
          <div className="grid grid-cols-4 gap-2">
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-center">
              <div className="text-xs text-red-600 dark:text-red-400 font-medium">X</div>
              <div className="text-xl font-bold font-mono text-red-700 dark:text-red-300">
                {accelReading?.x.toFixed(2) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-center">
              <div className="text-xs text-green-600 dark:text-green-400 font-medium">Y</div>
              <div className="text-xl font-bold font-mono text-green-700 dark:text-green-300">
                {accelReading?.y.toFixed(2) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-center">
              <div className="text-xs text-blue-600 dark:text-blue-400 font-medium">Z</div>
              <div className="text-xl font-bold font-mono text-blue-700 dark:text-blue-300">
                {accelReading?.z.toFixed(2) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-primary/10 border border-primary/30 text-center">
              <div className="text-xs text-primary font-medium">Mag</div>
              <div className="text-xl font-bold font-mono text-primary">
                {accelReading?.magnitude.toFixed(1) || '—'}
              </div>
            </div>
          </div>

          {/* Axis Progress Bars */}
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-red-600">X</span>
              <Progress 
                value={normalizeValue(accelReading?.x || 0, 15)} 
                className="h-4 flex-1 [&>div]:bg-red-500"
              />
              <span className="w-16 text-xs font-mono text-right">{accelReading?.x.toFixed(2) || '0.00'}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-green-600">Y</span>
              <Progress 
                value={normalizeValue(accelReading?.y || 0, 15)} 
                className="h-4 flex-1 [&>div]:bg-green-500"
              />
              <span className="w-16 text-xs font-mono text-right">{accelReading?.y.toFixed(2) || '0.00'}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-blue-600">Z</span>
              <Progress 
                value={normalizeValue(accelReading?.z || 0, 15)} 
                className="h-4 flex-1 [&>div]:bg-blue-500"
              />
              <span className="w-16 text-xs font-mono text-right">{accelReading?.z.toFixed(2) || '0.00'}</span>
            </div>
          </div>

          {/* Waveform */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">XYZ Waveform</div>
            <div className="h-32 bg-muted/30 rounded-lg border overflow-hidden">
              {renderWaveform(accelHistory, 15, 128)}
            </div>
            <div className="flex justify-center gap-6 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-red-500 rounded" /> X (lateral)</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-green-500 rounded" /> Y (forward)</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-blue-500 rounded" /> Z (vertical)</span>
            </div>
          </div>

          {/* Magnitude Waveform */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">Magnitude (expect ~9.8 when still)</div>
            <div className="h-20 bg-muted/30 rounded-lg border overflow-hidden">
              {renderMagnitudeWaveform(accelHistory, 9.8, 5, 80)}
            </div>
          </div>

          {/* Statistics */}
          {accelHistory.length > 10 && (
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Min Mag</div>
                <div className="font-mono font-bold">{calculateStats(accelHistory, 'magnitude').min.toFixed(2)}</div>
              </div>
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Max Mag</div>
                <div className="font-mono font-bold">{calculateStats(accelHistory, 'magnitude').max.toFixed(2)}</div>
              </div>
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Avg Mag</div>
                <div className="font-mono font-bold">{calculateStats(accelHistory, 'magnitude').avg.toFixed(2)}</div>
              </div>
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Variance</div>
                <div className="font-mono font-bold">
                  {(calculateStats(accelHistory, 'magnitude').max - calculateStats(accelHistory, 'magnitude').min).toFixed(2)}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Gyroscope Section */}
      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-orange-500" />
            Gyroscope
            <span className="text-xs font-normal text-muted-foreground ml-2">(°/s)</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Live Values Grid */}
          <div className="grid grid-cols-4 gap-2">
            <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 text-center">
              <div className="text-xs text-orange-600 dark:text-orange-400 font-medium">α (Alpha)</div>
              <div className="text-xl font-bold font-mono text-orange-700 dark:text-orange-300">
                {gyroReading?.z.toFixed(1) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-center">
              <div className="text-xs text-purple-600 dark:text-purple-400 font-medium">β (Beta)</div>
              <div className="text-xl font-bold font-mono text-purple-700 dark:text-purple-300">
                {gyroReading?.x.toFixed(1) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-center">
              <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">γ (Gamma)</div>
              <div className="text-xl font-bold font-mono text-cyan-700 dark:text-cyan-300">
                {gyroReading?.y.toFixed(1) || '—'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-center">
              <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">Mag</div>
              <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-300">
                {gyroReading?.magnitude.toFixed(1) || '—'}
              </div>
            </div>
          </div>

          {/* Rotation Progress Bars */}
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-orange-600">α</span>
              <Progress 
                value={normalizeValue(gyroReading?.z || 0, 200)} 
                className="h-4 flex-1 [&>div]:bg-orange-500"
              />
              <span className="w-16 text-xs font-mono text-right">{gyroReading?.z.toFixed(1) || '0.0'}°</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-purple-600">β</span>
              <Progress 
                value={normalizeValue(gyroReading?.x || 0, 200)} 
                className="h-4 flex-1 [&>div]:bg-purple-500"
              />
              <span className="w-16 text-xs font-mono text-right">{gyroReading?.x.toFixed(1) || '0.0'}°</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="w-6 text-xs font-medium text-cyan-600">γ</span>
              <Progress 
                value={normalizeValue(gyroReading?.y || 0, 200)} 
                className="h-4 flex-1 [&>div]:bg-cyan-500"
              />
              <span className="w-16 text-xs font-mono text-right">{gyroReading?.y.toFixed(1) || '0.0'}°</span>
            </div>
          </div>

          {/* Gyro Waveform */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">Rotation Rate Waveform</div>
            <div className="h-32 bg-muted/30 rounded-lg border overflow-hidden">
              {gyroHistory.length > 1 && (
                <svg viewBox="0 0 300 128" className="w-full h-full" preserveAspectRatio="none">
                  <line x1="0" y1="64" x2="300" y2="64" stroke="currentColor" strokeOpacity="0.1" />
                  {/* Alpha */}
                  <polyline
                    fill="none"
                    stroke="rgb(249 115 22)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    points={gyroHistory.map((r, i) => {
                      const x = (i / (MAX_HISTORY - 1)) * 300;
                      const y = 64 - (r.z / 200) * 60;
                      return `${x},${Math.max(2, Math.min(126, y))}`;
                    }).join(' ')}
                  />
                  {/* Beta */}
                  <polyline
                    fill="none"
                    stroke="rgb(168 85 247)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    points={gyroHistory.map((r, i) => {
                      const x = (i / (MAX_HISTORY - 1)) * 300;
                      const y = 64 - (r.x / 200) * 60;
                      return `${x},${Math.max(2, Math.min(126, y))}`;
                    }).join(' ')}
                  />
                  {/* Gamma */}
                  <polyline
                    fill="none"
                    stroke="rgb(6 182 212)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    points={gyroHistory.map((r, i) => {
                      const x = (i / (MAX_HISTORY - 1)) * 300;
                      const y = 64 - (r.y / 200) * 60;
                      return `${x},${Math.max(2, Math.min(126, y))}`;
                    }).join(' ')}
                  />
                </svg>
              )}
            </div>
            <div className="flex justify-center gap-6 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-orange-500 rounded" /> α (yaw)</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-purple-500 rounded" /> β (pitch)</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-1 bg-cyan-500 rounded" /> γ (roll)</span>
            </div>
          </div>

          {/* Gyro Statistics */}
          {gyroHistory.length > 10 && (
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Max α</div>
                <div className="font-mono font-bold">{calculateStats(gyroHistory, 'z').max.toFixed(1)}°/s</div>
              </div>
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Max β</div>
                <div className="font-mono font-bold">{calculateStats(gyroHistory, 'x').max.toFixed(1)}°/s</div>
              </div>
              <div className="p-2 bg-muted/50 rounded">
                <div className="text-muted-foreground">Max γ</div>
                <div className="font-mono font-bold">{calculateStats(gyroHistory, 'y').max.toFixed(1)}°/s</div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Instructions */}
      {!isActive && (
        <Card>
          <CardContent className="p-4">
            <h4 className="text-sm font-semibold mb-2">Instructions</h4>
            <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
              <li>Tap "Start" and grant motion permission if prompted</li>
              <li>Move your device to see real-time sensor data</li>
              <li>Accelerometer shows linear acceleration (gravity + movement)</li>
              <li>Gyroscope shows rotation rates around each axis</li>
              <li>When still, accelerometer magnitude should be ~9.8 m/s²</li>
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
