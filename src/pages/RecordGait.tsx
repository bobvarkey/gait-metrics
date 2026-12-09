import { useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertCircle, Upload, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import CameraRecorder, { RecordingResult } from '@/components/gait/CameraRecorder';

// Local gait-pose service (pose-gait/): `gait-pose serve --port 8777`
const SERVICE_URL = (import.meta.env.VITE_GAIT_SERVICE_URL as string | undefined) ?? 'http://127.0.0.1:8777';

interface AnalysisResponse {
  job_id: string;
  metrics: Record<string, unknown> | null;
  kinematics: Record<string, unknown> | null;
  quality: Record<string, unknown> | null;
  calibration: Record<string, unknown> | null;
  files: Record<string, string>;
}

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'string' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

function ScalarTable({ data }: { data: Record<string, unknown> | null | undefined }) {
  if (!data) return <p className="text-sm text-muted-foreground">No data.</p>;
  const rows = Object.entries(data).filter(([, v]) => v === null || typeof v !== 'object');
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-b last:border-0">
            <td className="py-1.5 pr-4 text-muted-foreground">{k.replace(/_/g, ' ')}</td>
            <td className="py-1.5 font-mono text-right">{formatValue(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function RecordGait() {
  const [heightCm, setHeightCm] = useState('');
  const [refPoints, setRefPoints] = useState('');
  const [refCm, setRefCm] = useState('');
  const [mode, setMode] = useState<'overground' | 'treadmill'>('overground');
  const [recording, setRecording] = useState<RecordingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const calibrationReady = heightCm.trim() !== '' || (refPoints.trim() !== '' && refCm.trim() !== '');

  const analyze = async () => {
    if (!recording) return;
    if (!calibrationReady) {
      toast.error('Enter your height in cm, or a reference length (pixel points and cm)');
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    const params = new URLSearchParams({ mode });
    if (refPoints.trim() && refCm.trim()) {
      params.set('ref_points', refPoints.trim());
      params.set('ref_cm', refCm.trim());
    } else {
      params.set('height_cm', heightCm.trim());
    }
    try {
      const res = await fetch(`${SERVICE_URL}/api/analyze?${params}`, {
        method: 'POST',
        headers: { 'Content-Type': recording.mimeType.split(';')[0] || 'video/webm' },
        body: recording.blob,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setResult(body as AnalysisResponse);
      toast.success('Gait analysis complete');
    } catch (err) {
      const msg = err instanceof TypeError
        ? `Cannot reach the gait service at ${SERVICE_URL}. Start it with: gait-pose serve --port 8777`
        : err instanceof Error ? err.message : 'Analysis failed';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setRecording(null);
    setResult(null);
    setError(null);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Record Gait</h1>
          <p className="text-muted-foreground">
            Record a side-view walk on this device's camera, then compute joint kinematics and gait metrics.
          </p>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">1. Calibration</CardTitle>
            <CardDescription>Enter height, or a reference length in the walking plane (more accurate).</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="h">Standing height (cm)</Label>
              <Input id="h" type="number" min={50} max={250} value={heightCm} onChange={e => setHeightCm(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Mode</Label>
              <div className="flex gap-4 pt-2 text-sm">
                {(['overground', 'treadmill'] as const).map(m => (
                  <label key={m} className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
                    {m === 'overground' ? 'Overground' : 'Treadmill'}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="rp">Reference points x1,y1,x2,y2 (px, optional)</Label>
              <Input id="rp" placeholder="120,650,1180,652" value={refPoints} onChange={e => setRefPoints(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rc">Reference length (cm, optional)</Label>
              <Input id="rc" type="number" min={1} value={refCm} onChange={e => setRefCm(e.target.value)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">2. Record</CardTitle>
            <CardDescription>Stand 2 m from the camera, walk across the frame at a steady pace, about 8–10 s.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!recording ? (
              <CameraRecorder onRecordingComplete={setRecording} maxSeconds={60} />
            ) : (
              <div className="flex flex-col items-center gap-3">
                <video src={URL.createObjectURL(recording.blob)} controls className="w-full max-w-2xl rounded-lg" />
                <p className="text-sm text-muted-foreground">
                  {recording.durationSeconds.toFixed(1)} s, {recording.mimeType || 'unknown format'}
                </p>
                <Button variant="outline" onClick={reset}><RotateCcw className="h-4 w-4 mr-1" />Record again</Button>
              </div>
            )}
          </CardContent>
        </Card>

        {recording && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">3. Analyse</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button onClick={analyze} disabled={busy || !calibrationReady}>
                {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
                {busy ? 'Analysing (this can take a minute)…' : 'Compute kinematics'}
              </Button>
              {error && (
                <div className="flex items-start gap-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {result && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  Gait metrics <Badge variant="outline">{result.job_id.slice(0, 8)}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent><ScalarTable data={result.metrics} /></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Joint kinematics (summary)</CardTitle>
                <CardDescription>Single-camera estimates, not OpenCap or OpenSim output.</CardDescription>
              </CardHeader>
              <CardContent>
                <ScalarTable data={result.kinematics} />
                {result.kinematics && Object.entries(result.kinematics).some(([, v]) => v && typeof v === 'object') && (
                  <details className="mt-3 text-xs">
                    <summary className="cursor-pointer text-muted-foreground">Nested values</summary>
                    <pre className="mt-2 overflow-auto max-h-64">{JSON.stringify(result.kinematics, null, 2)}</pre>
                  </details>
                )}
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Output files</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="text-sm space-y-1">
                  {Object.entries(result.files).map(([name, path]) => (
                    <li key={name}>
                      <a className="text-primary underline" href={`${SERVICE_URL}${path}`} target="_blank" rel="noreferrer">{name}</a>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
