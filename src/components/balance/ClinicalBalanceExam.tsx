import { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SectionHeader } from '@/components/clinical/SectionHeader';
import { CheckboxItem } from '@/components/clinical/CheckboxItem';
import { Play, Square, RotateCcw, Save, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLocalStorage } from '@/hooks/useLocalStorage';

export interface BalanceExamRecord {
  id: string;
  savedAt: string;
  patient: { name: string; age: number | null; sex: 'female' | 'male' | null };
  falls: Record<FallsQuestion, boolean | null>;
  tugSeconds: number | null;
  chairStands: number | null;
  balanceStage: number | null;
  gaitSigns: string[];
  flags: string[];
}

type FallsQuestion = 'fell' | 'unsteady' | 'worried';

const FALLS_QUESTIONS: { key: FallsQuestion; label: string }[] = [
  { key: 'fell', label: 'Fallen in the past year?' },
  { key: 'unsteady', label: 'Feels unsteady when standing or walking?' },
  { key: 'worried', label: 'Worries about falling?' },
];

const TUG_RISK_SECONDS = 12;
const CHAIR_STAND_SECONDS = 30;

// Below-average cut-offs for the 30-second chair stand (CDC STEADI), by age band and sex.
// Scores below the cut-off are flagged. Verify against your clinical reference before use.
const CHAIR_STAND_CUTOFFS: Record<'female' | 'male', { minAge: number; maxAge: number; below: number }[]> = {
  female: [
    { minAge: 60, maxAge: 64, below: 12 },
    { minAge: 65, maxAge: 69, below: 11 },
    { minAge: 70, maxAge: 74, below: 10 },
    { minAge: 75, maxAge: 79, below: 10 },
    { minAge: 80, maxAge: 84, below: 9 },
    { minAge: 85, maxAge: 89, below: 8 },
    { minAge: 90, maxAge: 94, below: 4 },
  ],
  male: [
    { minAge: 60, maxAge: 64, below: 14 },
    { minAge: 65, maxAge: 69, below: 12 },
    { minAge: 70, maxAge: 74, below: 12 },
    { minAge: 75, maxAge: 79, below: 11 },
    { minAge: 80, maxAge: 84, below: 10 },
    { minAge: 85, maxAge: 89, below: 8 },
    { minAge: 90, maxAge: 94, below: 7 },
  ],
};

const BALANCE_STAGES = [
  { stage: 1, label: 'Feet side by side' },
  { stage: 2, label: 'Semi-tandem (instep touching big toe)' },
  { stage: 3, label: 'Tandem (heel to toe)' },
  { stage: 4, label: 'Single-leg stand' },
];

const GAIT_SIGNS = [
  'Loss of balance / staggering',
  'Shuffling or short steps',
  'Wide base of support',
  'Uses walls or furniture for support',
  'Slow, hesitant gait',
  'Poor foot clearance',
  'Asymmetric step length',
  'Reduced arm swing',
  'Veers off path',
];

function chairStandCutoff(age: number | null, sex: 'female' | 'male' | null): number | null {
  if (age === null || sex === null) return null;
  const band = CHAIR_STAND_CUTOFFS[sex].find(b => age >= b.minAge && age <= b.maxAge);
  return band ? band.below : null;
}

function fmtSeconds(ms: number) {
  return (ms / 1000).toFixed(1);
}

// Stopwatch used for Timed Up & Go
function Stopwatch({ onRecord, value }: { onRecord: (seconds: number) => void; value: number | null }) {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const start = () => {
    startRef.current = Date.now();
    setElapsed(0);
    setRunning(true);
    timerRef.current = setInterval(() => setElapsed(Date.now() - startRef.current), 100);
  };

  const stop = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    const ms = Date.now() - startRef.current;
    setElapsed(ms);
    setRunning(false);
    onRecord(Math.round(ms / 100) / 10);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-mono text-2xl tabular-nums w-28">{fmtSeconds(running ? elapsed : (value ?? 0) * 1000)}s</span>
      {!running ? (
        <Button size="sm" onClick={start}><Play className="h-4 w-4 mr-1" />Start</Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={stop}><Square className="h-4 w-4 mr-1" />Stop</Button>
      )}
      <Button size="sm" variant="outline" onClick={() => { setElapsed(0); onRecord(0); }} disabled={running}>
        <RotateCcw className="h-4 w-4 mr-1" />Reset
      </Button>
    </div>
  );
}

// 30-second countdown; the count of stands is entered after the timer ends
function ChairStandTimer({ onEnd }: { onEnd: () => void }) {
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState(CHAIR_STAND_SECONDS);
  const endRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const start = () => {
    setRemaining(CHAIR_STAND_SECONDS);
    endRef.current = Date.now() + CHAIR_STAND_SECONDS * 1000;
    setRunning(true);
    timerRef.current = setInterval(() => {
      const left = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        setRunning(false);
        onEnd();
      }
    }, 200);
  };

  const reset = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setRunning(false);
    setRemaining(CHAIR_STAND_SECONDS);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-mono text-2xl tabular-nums w-28">{remaining}s</span>
      {!running ? (
        <Button size="sm" onClick={start}><Play className="h-4 w-4 mr-1" />Start</Button>
      ) : (
        <Button size="sm" variant="secondary" disabled><Square className="h-4 w-4 mr-1" />Running</Button>
      )}
      <Button size="sm" variant="outline" onClick={reset} disabled={running}>
        <RotateCcw className="h-4 w-4 mr-1" />Reset
      </Button>
    </div>
  );
}

const emptyForm = (): Omit<BalanceExamRecord, 'id' | 'savedAt' | 'flags'> => ({
  patient: { name: '', age: null, sex: null },
  falls: { fell: null, unsteady: null, worried: null },
  tugSeconds: null,
  chairStands: null,
  balanceStage: null,
  gaitSigns: [],
});

export default function ClinicalBalanceExam() {
  const [form, setForm] = useState(emptyForm);
  const [savedExams, setSavedExams] = useLocalStorage<BalanceExamRecord[]>('gaitmetrics_balance_exam', []);

  const cutoff = chairStandCutoff(form.patient.age, form.patient.sex);
  const fallsPositive = Object.values(form.falls).some(v => v === true);
  const fallsAnswered = Object.values(form.falls).every(v => v !== null);
  const tugRisk = form.tugSeconds !== null && form.tugSeconds >= TUG_RISK_SECONDS;
  const chairLow = form.chairStands !== null && cutoff !== null && form.chairStands < cutoff;
  const balanceRisk = form.balanceStage !== null && form.balanceStage < 3;

  const flags: string[] = [];
  if (fallsPositive) flags.push('Falls screen positive');
  if (tugRisk) flags.push(`TUG ≥ ${TUG_RISK_SECONDS} s (risk)`);
  if (chairLow) flags.push(`Chair stand below norm (< ${cutoff})`);
  if (balanceRisk) flags.push('Cannot hold tandem stance 10 s (risk)');
  if (form.gaitSigns.length > 0) flags.push(`Gait observations: ${form.gaitSigns.length}`);

  const setPatient = (patch: Partial<BalanceExamRecord['patient']>) =>
    setForm(f => ({ ...f, patient: { ...f.patient, ...patch } }));

  const toggleGaitSign = (label: string, checked: boolean) =>
    setForm(f => ({
      ...f,
      gaitSigns: checked ? [...f.gaitSigns, label] : f.gaitSigns.filter(s => s !== label),
    }));

  const saveExam = () => {
    const record: BalanceExamRecord = {
      ...form,
      id: crypto.randomUUID(),
      savedAt: new Date().toISOString(),
      flags,
    };
    setSavedExams(prev => [record, ...prev]);
    toast.success('Balance exam saved');
  };

  const resetAll = () => setForm(emptyForm());

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Clinical Balance Exam</h1>
          <p className="text-muted-foreground">Falls screen, Timed Up &amp; Go, chair stand, tandem balance and gait observation</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={resetAll}><RotateCcw className="h-4 w-4 mr-1" />Reset exam</Button>
          <Button onClick={saveExam}><Save className="h-4 w-4 mr-1" />Save exam</Button>
        </div>
      </div>

      {/* STEP 1 */}
      <Card>
        <CardContent className="pt-6">
          <SectionHeader number={1} title="Patient" subtitle="Age and sex set the chair-stand norms." />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="pt-name">Name</Label>
              <Input id="pt-name" value={form.patient.name} onChange={e => setPatient({ name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-age">Age</Label>
              <Input
                id="pt-age"
                type="number"
                min={0}
                max={120}
                value={form.patient.age ?? ''}
                onChange={e => setPatient({ age: e.target.value === '' ? null : Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <Label>Sex</Label>
              <div className="flex gap-4 pt-2">
                {(['female', 'male'] as const).map(s => (
                  <label key={s} className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="radio"
                      name="sex"
                      checked={form.patient.sex === s}
                      onChange={() => setPatient({ sex: s })}
                    />
                    {s === 'female' ? 'Female' : 'Male'}
                  </label>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* STEP 2 */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between mb-2">
            <SectionHeader number={2} title="Falls screening" subtitle="Any “yes” is a positive screen." />
          </div>
          <div className="flex items-center justify-between mb-4">
            <Badge variant={fallsPositive ? 'destructive' : 'outline'} className="gap-1">
              {fallsPositive ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3 text-green-500" />}
              {fallsPositive ? 'Positive screen' : fallsAnswered ? 'Within norms' : 'Not yet answered'}
            </Badge>
            <Button size="sm" variant="outline" onClick={() => setForm(f => ({ ...f, falls: { fell: null, unsteady: null, worried: null } }))}>
              <RotateCcw className="h-4 w-4 mr-1" />Reset
            </Button>
          </div>
          <div className="space-y-3">
            {FALLS_QUESTIONS.map(q => (
              <div key={q.key} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <span className="text-sm">{q.label}</span>
                <div className="flex gap-4">
                  {[true, false].map(val => (
                    <label key={String(val)} className="flex items-center gap-2 cursor-pointer text-sm">
                      <input
                        type="radio"
                        name={`falls-${q.key}`}
                        checked={form.falls[q.key] === val}
                        onChange={() => setForm(f => ({ ...f, falls: { ...f.falls, [q.key]: val } }))}
                      />
                      {val ? 'Yes' : 'No'}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* STEP 3 */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between mb-2">
            <SectionHeader number={3} title="Timed Up & Go" subtitle="Rise from chair, walk 3 m at usual pace, turn, return and sit. ≥ 12 s indicates risk." />
          </div>
          <div className="flex items-center justify-between mb-4">
            <Badge variant={tugRisk ? 'destructive' : 'outline'}>
              {form.tugSeconds === null ? 'Not recorded' : tugRisk ? 'At risk' : 'Below 12 s'}
            </Badge>
          </div>
          <Stopwatch value={form.tugSeconds} onRecord={s => setForm(f => ({ ...f, tugSeconds: s === 0 ? null : s }))} />
          <p className="text-xs text-muted-foreground mt-3">Recorded time (s): {form.tugSeconds ?? '—'}</p>
        </CardContent>
      </Card>

      {/* STEP 4 */}
      <Card>
        <CardContent className="pt-6">
          <SectionHeader number={4} title="30-second chair stand" subtitle="Arms crossed, count full stands in 30 s. Enter age 60–94 for norms." />
          <div className="flex items-center justify-between mb-4">
            <Badge variant={chairLow ? 'destructive' : 'outline'}>
              {form.chairStands === null
                ? 'Not recorded'
                : cutoff === null
                  ? 'Enter age and sex for norms'
                  : chairLow ? `Below norm (< ${cutoff})` : 'Within norms'}
            </Badge>
            <Button size="sm" variant="outline" onClick={() => setForm(f => ({ ...f, chairStands: null }))}>
              <RotateCcw className="h-4 w-4 mr-1" />Reset
            </Button>
          </div>
          <ChairStandTimer onEnd={() => toast.info('30 s complete: enter the number of stands')} />
          <div className="mt-4 flex items-center gap-3">
            <Label htmlFor="stands">Number of stands</Label>
            <Input
              id="stands"
              type="number"
              min={0}
              className="w-28"
              value={form.chairStands ?? ''}
              onChange={e => setForm(f => ({ ...f, chairStands: e.target.value === '' ? null : Number(e.target.value) }))}
            />
          </div>
        </CardContent>
      </Card>

      {/* STEP 5 */}
      <Card>
        <CardContent className="pt-6">
          <SectionHeader number={5} title="4-stage balance" subtitle="Select the highest stance held for 10 s without support. Failing tandem indicates risk." />
          <div className="flex items-center justify-between mb-4">
            <Badge variant={balanceRisk ? 'destructive' : 'outline'}>
              {form.balanceStage === null ? 'Not recorded' : balanceRisk ? 'Tandem not held' : 'Tandem held'}
            </Badge>
            <Button size="sm" variant="outline" onClick={() => setForm(f => ({ ...f, balanceStage: null }))}>
              <RotateCcw className="h-4 w-4 mr-1" />Reset
            </Button>
          </div>
          <div className="space-y-2">
            {BALANCE_STAGES.map(s => (
              <label key={s.stage} className="flex items-center gap-3 cursor-pointer text-sm">
                <input
                  type="radio"
                  name="balance-stage"
                  checked={form.balanceStage === s.stage}
                  onChange={() => setForm(f => ({ ...f, balanceStage: s.stage }))}
                />
                <span className="font-mono w-5">{s.stage}</span>
                {s.label}
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* STEP 6 */}
      <Card>
        <CardContent className="pt-6">
          <SectionHeader number={6} title="Gait observation" subtitle="Observe during TUG and a 10 m walk." />
          <div className="flex items-center justify-between mb-4">
            <Badge variant="outline">{form.gaitSigns.length} observed</Badge>
            <Button size="sm" variant="outline" onClick={() => setForm(f => ({ ...f, gaitSigns: [] }))}>
              <RotateCcw className="h-4 w-4 mr-1" />Reset
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {GAIT_SIGNS.map(sign => (
              <CheckboxItem
                key={sign}
                label={sign}
                checked={form.gaitSigns.includes(sign)}
                onChange={checked => toggleGaitSign(sign, checked)}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Summary */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Summary</CardTitle>
          <CardDescription>Flags are computed from the entries above. They are not a diagnosis.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {flags.length === 0 ? (
            <p className="text-sm text-muted-foreground">No flags yet.</p>
          ) : (
            <ul className="list-disc pl-5 text-sm space-y-1">
              {flags.map(f => <li key={f}>{f}</li>)}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">Saved exams on this device: {savedExams.length}</p>
        </CardContent>
      </Card>
    </div>
  );
}
