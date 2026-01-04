import { useState, useEffect, useRef, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Smartphone, Activity, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';

interface AccelReading {
  x: number;
  y: number;
  z: number;
  magnitude: number;
  timestamp: number;
}

export function SensorTest() {
  const [isOpen, setIsOpen] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [sensorStatus, setSensorStatus] = useState<'idle' | 'requesting' | 'active' | 'error'>('idle');
  const [currentReading, setCurrentReading] = useState<AccelReading | null>(null);
  const [readingHistory, setReadingHistory] = useState<AccelReading[]>([]);
  const [sampleCount, setSampleCount] = useState(0);
  
  const maxHistoryLength = 50;

  const handleMotion = useCallback((event: DeviceMotionEvent) => {
    const accel = event.accelerationIncludingGravity;
    if (!accel || accel.x === null || accel.y === null || accel.z === null) {
      return;
    }

    const reading: AccelReading = {
      x: accel.x,
      y: accel.y,
      z: accel.z,
      magnitude: Math.sqrt(accel.x ** 2 + accel.y ** 2 + accel.z ** 2),
      timestamp: Date.now(),
    };

    setCurrentReading(reading);
    setSampleCount(c => c + 1);
    setReadingHistory(prev => {
      const updated = [...prev, reading];
      return updated.slice(-maxHistoryLength);
    });
  }, []);

  const startTest = async () => {
    setSensorStatus('requesting');
    setSampleCount(0);
    setReadingHistory([]);
    setCurrentReading(null);

    // Check for iOS permission requirement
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
    setIsTesting(true);
    setSensorStatus('active');
  };

  const stopTest = () => {
    window.removeEventListener('devicemotion', handleMotion);
    setIsTesting(false);
    setSensorStatus('idle');
  };

  useEffect(() => {
    if (!isOpen && isTesting) {
      stopTest();
    }
  }, [isOpen, isTesting]);

  useEffect(() => {
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [handleMotion]);

  // Calculate min/max for visualization
  const getAxisRange = (axis: 'x' | 'y' | 'z') => {
    if (readingHistory.length === 0) return { min: -10, max: 10 };
    const values = readingHistory.map(r => r[axis]);
    return {
      min: Math.min(...values, -10),
      max: Math.max(...values, 10),
    };
  };

  const normalizeValue = (value: number, min: number, max: number) => {
    const range = max - min;
    if (range === 0) return 50;
    return ((value - min) / range) * 100;
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-2">
          <Smartphone className="h-4 w-4" />
          Test Sensor
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            Motion Sensor Test
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Status */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border">
            <span className="text-sm font-medium">Sensor Status</span>
            {sensorStatus === 'idle' && (
              <Badge variant="secondary">Ready to test</Badge>
            )}
            {sensorStatus === 'requesting' && (
              <Badge variant="secondary" className="animate-pulse">Requesting...</Badge>
            )}
            {sensorStatus === 'active' && (
              <Badge className="bg-green-500 gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Active
              </Badge>
            )}
            {sensorStatus === 'error' && (
              <Badge variant="destructive" className="gap-1">
                <XCircle className="h-3 w-3" />
                Error
              </Badge>
            )}
          </div>

          {/* Permission Notice */}
          {hasPermission === false && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-5 w-5 text-red-600 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-red-800 dark:text-red-200">
                    Motion permission denied
                  </p>
                  <p className="text-xs text-red-700 dark:text-red-300 mt-1">
                    Please enable motion access in your device settings, or try using Safari on iOS.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="flex gap-2">
            {!isTesting ? (
              <Button onClick={startTest} className="flex-1 gap-2">
                <Activity className="h-4 w-4" />
                Start Test
              </Button>
            ) : (
              <Button onClick={stopTest} variant="destructive" className="flex-1 gap-2">
                Stop Test
              </Button>
            )}
          </div>

          {/* Sample Counter */}
          {isTesting && (
            <div className="text-center">
              <span className="text-2xl font-bold font-mono">{sampleCount}</span>
              <span className="text-sm text-muted-foreground ml-2">samples received</span>
            </div>
          )}

          {/* Live Values */}
          {currentReading && (
            <div className="space-y-3">
              <h4 className="text-sm font-semibold">Live Accelerometer Values</h4>
              
              <div className="grid grid-cols-3 gap-2">
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-center">
                  <div className="text-xs text-red-600 dark:text-red-400 font-medium">X (lateral)</div>
                  <div className="text-lg font-bold font-mono text-red-700 dark:text-red-300">
                    {currentReading.x.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">m/s²</div>
                </div>
                <div className="p-3 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-center">
                  <div className="text-xs text-green-600 dark:text-green-400 font-medium">Y (forward)</div>
                  <div className="text-lg font-bold font-mono text-green-700 dark:text-green-300">
                    {currentReading.y.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">m/s²</div>
                </div>
                <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-center">
                  <div className="text-xs text-blue-600 dark:text-blue-400 font-medium">Z (vertical)</div>
                  <div className="text-lg font-bold font-mono text-blue-700 dark:text-blue-300">
                    {currentReading.z.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">m/s²</div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-primary/10 border border-primary/30 text-center">
                <div className="text-xs text-primary font-medium">Magnitude</div>
                <div className="text-2xl font-bold font-mono text-primary">
                  {currentReading.magnitude.toFixed(2)}
                </div>
                <div className="text-[10px] text-muted-foreground">m/s² (should be ~9.8 when still)</div>
              </div>
            </div>
          )}

          {/* Visual Bars */}
          {readingHistory.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-semibold">Axis Activity</h4>
              
              <div className="space-y-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-red-600">X-Axis</span>
                    <span className="text-muted-foreground">{currentReading?.x.toFixed(1)}</span>
                  </div>
                  <Progress 
                    value={normalizeValue(currentReading?.x || 0, -15, 15)} 
                    className="h-3 [&>div]:bg-red-500"
                  />
                </div>
                
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-green-600">Y-Axis</span>
                    <span className="text-muted-foreground">{currentReading?.y.toFixed(1)}</span>
                  </div>
                  <Progress 
                    value={normalizeValue(currentReading?.y || 0, -15, 15)} 
                    className="h-3 [&>div]:bg-green-500"
                  />
                </div>
                
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-blue-600">Z-Axis</span>
                    <span className="text-muted-foreground">{currentReading?.z.toFixed(1)}</span>
                  </div>
                  <Progress 
                    value={normalizeValue(currentReading?.z || 0, -15, 15)} 
                    className="h-3 [&>div]:bg-blue-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Waveform Visualization */}
          {readingHistory.length > 10 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold">Motion Waveform</h4>
              <div className="h-24 bg-muted/30 rounded-lg border p-2 overflow-hidden">
                <svg viewBox="0 0 200 80" className="w-full h-full" preserveAspectRatio="none">
                  {/* X axis line */}
                  <polyline
                    fill="none"
                    stroke="rgb(239 68 68)"
                    strokeWidth="1.5"
                    points={readingHistory.map((r, i) => {
                      const x = (i / (maxHistoryLength - 1)) * 200;
                      const y = 40 - (r.x / 15) * 35;
                      return `${x},${Math.max(0, Math.min(80, y))}`;
                    }).join(' ')}
                  />
                  {/* Y axis line */}
                  <polyline
                    fill="none"
                    stroke="rgb(34 197 94)"
                    strokeWidth="1.5"
                    points={readingHistory.map((r, i) => {
                      const x = (i / (maxHistoryLength - 1)) * 200;
                      const y = 40 - (r.y / 15) * 35;
                      return `${x},${Math.max(0, Math.min(80, y))}`;
                    }).join(' ')}
                  />
                  {/* Z axis line */}
                  <polyline
                    fill="none"
                    stroke="rgb(59 130 246)"
                    strokeWidth="1.5"
                    points={readingHistory.map((r, i) => {
                      const x = (i / (maxHistoryLength - 1)) * 200;
                      const y = 40 - ((r.z - 9.8) / 15) * 35;
                      return `${x},${Math.max(0, Math.min(80, y))}`;
                    }).join(' ')}
                  />
                  {/* Center line */}
                  <line x1="0" y1="40" x2="200" y2="40" stroke="currentColor" strokeOpacity="0.2" strokeDasharray="4" />
                </svg>
              </div>
              <div className="flex justify-center gap-4 text-xs">
                <span className="flex items-center gap-1">
                  <span className="w-3 h-0.5 bg-red-500 rounded" /> X
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-3 h-0.5 bg-green-500 rounded" /> Y
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-3 h-0.5 bg-blue-500 rounded" /> Z
                </span>
              </div>
            </div>
          )}

          {/* Instructions */}
          <div className="p-3 rounded-lg bg-muted/50 border">
            <h4 className="text-xs font-semibold mb-2">How to use:</h4>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>Tap "Start Test" and allow motion access if prompted</li>
              <li>Move your device gently - values should change</li>
              <li>When still, magnitude should be ~9.8 (gravity)</li>
              <li>If values don't change, sensors may not be available</li>
            </ol>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
