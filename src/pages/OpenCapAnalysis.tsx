import { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HoverTip } from '@/components/ui/hover-tip';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  CurveSet,
  GaitRun,
  MotRun,
  TremorHand,
  TremorRun,
  isNum,
  minMaxRange,
  parseFile,
  ParseError,
} from '@/lib/gaitData';
import {
  angleLabel,
  GAIT_FIELDS,
  SPEED_DROP_FIELDS,
  gaitText,
  motText,
  symmetryRows,
  tremorRunText,
  withUnit,
} from '@/lib/resultText';
import { copyToClipboard, downloadText } from '@/lib/download';

const LEFT = 'hsl(var(--chart-1))';
const RIGHT = 'hsl(var(--chart-3))';

const axisTick = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const tooltipStyle = {
  backgroundColor: 'hsl(var(--card))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 8,
  fontSize: 12,
};

const nn = (v: number) => (Number.isFinite(v) ? v : null);

function Row({ label, tip, value }: { label: string; tip?: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 border-b border-border/60 last:border-0">
      <span className="text-sm text-muted-foreground">
        <HoverTip tip={tip}>{label}</HoverTip>
      </span>
      <span className="text-sm font-medium tabular-nums text-right">{value}</span>
    </div>
  );
}

function GaitTab({ run }: { run: GaitRun }) {
  const m = run.metrics;
  const sd = typeof m.speed_drop === 'object' && m.speed_drop ? (m.speed_drop as Record<string, unknown>) : null;
  const sym = symmetryRows(run);
  return (
    <div className="space-y-6">
      <Card className="px-4 py-2">
        {GAIT_FIELDS.map((f) => {
          const v = m[f.key];
          return isNum(v) ? <Row key={f.key} label={f.label} tip={f.def && run.definitions[f.def]} value={withUnit(v, f)} /> : null;
        })}
        {sd &&
          SPEED_DROP_FIELDS.map((f) => {
            const v = sd[f.key];
            return isNum(v) ? <Row key={f.key + f.unit} label={f.label} tip={f.def && run.definitions[f.def]} value={withUnit(v, f)} /> : null;
          })}
      </Card>
      {sym.length > 0 && (
        <Card className="px-4 py-2">
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 items-baseline text-sm">
            <span />
            <span className="py-2 text-xs text-muted-foreground text-right">Left</span>
            <span className="py-2 text-xs text-muted-foreground text-right">Right</span>
            <span className="py-2 text-xs text-muted-foreground text-right">
              <HoverTip tip={run.definitions.symmetry_index_pct}>Index %</HoverTip>
            </span>
            {sym.map((r) => (
              <SymRow key={r.key} r={r} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function SymRow({ r }: { r: ReturnType<typeof symmetryRows>[number] }) {
  const d = r.unit === 's' ? 2 : 1;
  const cell = (v: number | null, dec: number) => (v === null ? '' : v.toFixed(dec));
  return (
    <>
      <span className="py-2 border-t border-border/60 text-muted-foreground">{r.label}</span>
      <span className="py-2 border-t border-border/60 text-right tabular-nums">{cell(r.left, d)}</span>
      <span className="py-2 border-t border-border/60 text-right tabular-nums">{cell(r.right, d)}</span>
      <span className="py-2 border-t border-border/60 text-right tabular-nums font-medium">{cell(r.si, 1)}</span>
    </>
  );
}

function CurveChart({ title, joint, curves }: { title: string; joint: string; curves: CurveSet }) {
  const data = curves.percent.map((p, i) => {
    const row: Record<string, number | number[] | null> = { p };
    for (const s of ['L', 'R'] as const) {
      const mean = curves[s].mean[joint]?.[i];
      const sd = curves[s].sd?.[joint]?.[i];
      row[`${s}m`] = mean === undefined ? null : nn(mean);
      row[`${s}b`] = mean !== undefined && sd !== undefined && Number.isFinite(mean) && Number.isFinite(sd) ? [mean - sd, mean + sd] : null;
    }
    return row;
  });
  return (
    <div>
      <p className="text-sm text-muted-foreground mb-2">{title}</p>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ left: -16, right: 8, top: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="p" type="number" domain={[0, 100]} tick={axisTick} unit="%" />
            <YAxis tick={axisTick} unit="°" />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => (typeof v === 'number' ? v.toFixed(1) : String(v))} />
            {curves.L.sd?.[joint] && <Area dataKey="Lb" stroke="none" fill={LEFT} fillOpacity={0.15} isAnimationActive={false} legendType="none" tooltipType="none" />}
            {curves.R.sd?.[joint] && <Area dataKey="Rb" stroke="none" fill={RIGHT} fillOpacity={0.15} isAnimationActive={false} legendType="none" tooltipType="none" />}
            <Line dataKey="Lm" name="Left" stroke={LEFT} dot={false} strokeWidth={2} isAnimationActive={false} />
            <Line dataKey="Rm" name="Right" stroke={RIGHT} dot={false} strokeWidth={2} isAnimationActive={false} />
            <Legend
              wrapperStyle={{ fontSize: 12 }}
              payload={[
                { value: 'Left', type: 'plainline', color: LEFT, payload: { strokeDasharray: '' } },
                { value: 'Right', type: 'plainline', color: RIGHT, payload: { strokeDasharray: '' } },
              ]}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function AnglesTab({ run, label, setLabel }: { run: GaitRun; label: string; setLabel: (l: string) => void }) {
  const set = run.angleSets.find((s) => s.label === label) ?? run.angleSets[0];
  const curves = (run.curveSets.find((c) => c.label === set?.label) ?? run.curveSets[0])?.curves;
  const joints = [
    ['hip_flexion', 'Hip flexion'],
    ['knee_flexion', 'Knee flexion'],
    ['ankle_dorsiflexion', 'Ankle dorsiflexion'],
  ].filter(([j]) => curves && (curves.L.mean[j] || curves.R.mean[j]));
  return (
    <div className="space-y-6">
      {run.angleSets.length > 1 && (
        <div className="inline-flex rounded-md border border-border p-0.5">
          {run.angleSets.map((s) => (
            <button
              key={s.label}
              onClick={() => setLabel(s.label)}
              className={`px-3 py-1 text-sm rounded ${s.label === set.label ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      {set && (
        <Card className="px-4 py-2">
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 items-baseline text-sm">
            <span />
            <span className="py-2 text-xs text-muted-foreground text-right">Min</span>
            <span className="py-2 text-xs text-muted-foreground text-right">Max</span>
            <span className="py-2 text-xs text-muted-foreground text-right">Range</span>
            {Object.entries(set.angles).map(([k, a]) => (
              <AngleRow key={k} k={k} a={a} tip={run.definitions[k.replace(/_[LR]$/, '') + '_deg'] ?? run.definitions[k.replace(/_[LR]$/, '')]} />
            ))}
          </div>
        </Card>
      )}
      {curves && joints.length > 0 && (
        <Card className="p-4 space-y-6">
          {joints.map(([j, title]) => (
            <CurveChart key={j} title={title} joint={j} curves={curves} />
          ))}
        </Card>
      )}
    </div>
  );
}

function AngleRow({ k, a, tip }: { k: string; a: { min?: number | null; max?: number | null; range?: number | null }; tip?: string }) {
  const c = (v?: number | null) => (isNum(v) ? v.toFixed(1) : '');
  const cls = 'py-2 border-t border-border/60 text-right tabular-nums';
  return (
    <>
      <span className="py-2 border-t border-border/60 text-muted-foreground">
        <HoverTip tip={tip}>{angleLabel(k)}</HoverTip>
      </span>
      <span className={cls}>{c(a.min)}</span>
      <span className={cls}>{c(a.max)}</span>
      <span className={`${cls} font-medium`}>{c(a.range)}</span>
    </>
  );
}

function TremorTab({ run }: { run: TremorRun }) {
  const d = run.definitions;
  const cols = run.hands.filter((h) => !h.error);
  const side = (h: TremorHand) => (h.side === 'L' ? 'Left' : h.side === 'R' ? 'Right' : h.side);
  const rows: { label: string; tip?: string; get: (h: TremorHand) => string }[] = [
    { label: 'Dominant frequency', tip: d.dominant_frequency_hz, get: (h) => (isNum(h.dominant_frequency_hz) ? `${h.dominant_frequency_hz.toFixed(2)} Hz` : '') },
    { label: 'RMS displacement', tip: d.rms_displacement, get: (h) => (isNum(h.rms_displacement) ? `${h.rms_displacement.toFixed(3)} ${h.unit ?? ''}` : '') },
    { label: 'Peak-to-peak amplitude', tip: d.amplitude_peak_to_peak, get: (h) => (isNum(h.amplitude_peak_to_peak) ? `${h.amplitude_peak_to_peak.toFixed(3)} ${h.unit ?? ''}` : '') },
    { label: 'Band power fraction', tip: d.band_power_fraction, get: (h) => (isNum(h.band_power_fraction) ? `${(h.band_power_fraction * 100).toFixed(1)} %` : '') },
    { label: 'Frequency SD', tip: d.frequency_stability, get: (h) => (isNum(h.frequency_stability?.frequency_hz_sd) ? `${h.frequency_stability!.frequency_hz_sd!.toFixed(2)} Hz` : '') },
    { label: 'Frequency CV', tip: d.frequency_stability, get: (h) => (isNum(h.frequency_stability?.frequency_cv_pct) ? `${h.frequency_stability!.frequency_cv_pct!.toFixed(1)} %` : '') },
    { label: 'Windows within 1 Hz of peak', tip: d.frequency_stability, get: (h) => (isNum(h.frequency_stability?.windows_within_1hz_of_peak_pct) ? `${h.frequency_stability!.windows_within_1hz_of_peak_pct!.toFixed(0)} %` : '') },
  ].filter((r) => cols.some((h) => r.get(h) !== ''));
  const wf = cols.map((h) => ({ h, pts: (h.window_frequencies ?? []).filter((w) => isNum(w.hz)) })).filter((x) => x.pts.length > 1);
  const lr = run.leftRight;
  const wdata = (() => {
    const times = new Set<number>();
    wf.forEach((x) => x.pts.forEach((p) => times.add(p.t_s)));
    return [...times].sort((a, b) => a - b).map((t) => {
      const row: Record<string, number | null> = { t };
      wf.forEach((x) => (row[x.h.side] = x.pts.find((p) => p.t_s === t)?.hz ?? null));
      return row;
    });
  })();
  return (
    <div className="space-y-6">
      <Card className="px-4 py-2">
        <div className="grid items-baseline text-sm gap-x-4" style={{ gridTemplateColumns: `1fr ${cols.map(() => 'auto').join(' ')}` }}>
          <span />
          {cols.map((h) => (
            <span key={h.side} className="py-2 text-xs text-muted-foreground text-right">{side(h)}</span>
          ))}
          {rows.map((r) => (
            <TremorRow key={r.label} label={r.label} tip={r.tip} vals={cols.map(r.get)} />
          ))}
        </div>
        {lr && (
          <div className="mt-2">
            {isNum(lr.frequency_difference_hz) && <Row label="Frequency difference left minus right" value={`${lr.frequency_difference_hz.toFixed(2)} Hz`} />}
            {isNum(lr.rms_ratio_left_right) && <Row label="RMS ratio left to right" tip={d.left_right} value={lr.rms_ratio_left_right.toFixed(2)} />}
            {isNum(lr.rms_symmetry_index_pct) && <Row label="RMS symmetry index" tip={d.left_right} value={`${lr.rms_symmetry_index_pct.toFixed(1)} %`} />}
          </div>
        )}
      </Card>
      {wdata.length > 1 && (
        <Card className="p-4">
          <p className="text-sm text-muted-foreground mb-2">Frequency by window</p>
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={wdata} margin={{ left: -16, right: 8, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="t" tick={axisTick} unit=" s" />
                <YAxis tick={axisTick} unit=" Hz" domain={['auto', 'auto']} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => (typeof v === 'number' ? v.toFixed(2) : String(v))} />
                {wf.map((x) => (
                  <Line key={x.h.side} dataKey={x.h.side} name={side(x.h)} stroke={x.h.side === 'R' ? RIGHT : LEFT} dot={false} strokeWidth={2} isAnimationActive={false} />
                ))}
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}

function TremorRow({ label, tip, vals }: { label: string; tip?: string; vals: string[] }) {
  return (
    <>
      <span className="py-2 border-t border-border/60 text-muted-foreground">
        <HoverTip tip={tip}>{label}</HoverTip>
      </span>
      {vals.map((v, i) => (
        <span key={i} className="py-2 border-t border-border/60 text-right tabular-nums font-medium">{v}</span>
      ))}
    </>
  );
}

const TRACE_GROUPS: { title: string; r: string; l: string }[] = [
  { title: 'Hip flexion', r: 'hip_flexion_r', l: 'hip_flexion_l' },
  { title: 'Knee flexion', r: 'knee_angle_r', l: 'knee_angle_l' },
  { title: 'Ankle dorsiflexion', r: 'ankle_angle_r', l: 'ankle_angle_l' },
];

function MotTab({ run }: { run: MotRun }) {
  const groups = TRACE_GROUPS.filter((g) => run.columns[g.r] || run.columns[g.l]);
  const stats = Object.entries(run.columns)
    .map(([k, v]) => ({ k, m: minMaxRange(v) }))
    .filter((x) => x.m);
  return (
    <div className="space-y-6">
      <Card className="px-4 py-2">
        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 items-baseline text-sm">
          <span />
          <span className="py-2 text-xs text-muted-foreground text-right">Min</span>
          <span className="py-2 text-xs text-muted-foreground text-right">Max</span>
          <span className="py-2 text-xs text-muted-foreground text-right">Range</span>
          {stats.map(({ k, m }) => (
            <AngleRow key={k} k={k} a={m!} />
          ))}
        </div>
      </Card>
      {groups.length > 0 && (
        <Card className="p-4 space-y-6">
          {groups.map((g) => {
            const data = run.time.map((t, i) => ({
              t,
              l: run.columns[g.l] ? nn(run.columns[g.l][i]) : null,
              r: run.columns[g.r] ? nn(run.columns[g.r][i]) : null,
            }));
            return (
              <div key={g.title}>
                <p className="text-sm text-muted-foreground mb-2">{g.title}</p>
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ left: -16, right: 8, top: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={axisTick} tickFormatter={(v: number) => v.toFixed(1)} unit=" s" />
                      <YAxis tick={axisTick} unit="°" />
                      <Tooltip contentStyle={tooltipStyle} labelFormatter={(v: number) => `${v.toFixed(2)} s`} formatter={(v: unknown) => (typeof v === 'number' ? v.toFixed(1) : String(v))} />
                      {run.columns[g.l] && <Line dataKey="l" name="Left" stroke={LEFT} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
                      {run.columns[g.r] && <Line dataKey="r" name="Right" stroke={RIGHT} dot={false} strokeWidth={1.5} isAnimationActive={false} />}
                      <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

export default function OpenCapAnalysisPage() {
  const [gait, setGait] = useState<GaitRun | null>(null);
  const [tremor, setTremor] = useState<TremorRun | null>(null);
  const [mot, setMot] = useState<MotRun | null>(null);
  const [tab, setTab] = useState('');
  const [angleSetLabel, setAngleSetLabel] = useState('');
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // earlier versions stored generated demo analyses here
    try {
      window.localStorage.removeItem('gaitmetrics_opencap');
    } catch {
      /* ignore */
    }
  }, []);

  const tabs = useMemo(() => {
    const t: { id: string; label: string }[] = [];
    if (gait) t.push({ id: 'gait', label: 'Gait' });
    if (gait && (gait.angleSets.length || gait.curveSets.length)) t.push({ id: 'angles', label: 'Angles' });
    if (tremor) t.push({ id: 'tremor', label: 'Tremor' });
    if (mot) t.push({ id: 'mot', label: 'Traces' });
    return t;
  }, [gait, tremor, mot]);
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id ?? '';

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      try {
        const run = await parseFile(f);
        if (run.kind === 'gait') {
          setGait(run);
          setAngleSetLabel('');
        } else if (run.kind === 'tremor') setTremor(run);
        else setMot(run);
      } catch (e) {
        toast.error(`${f.name}: ${e instanceof ParseError ? e.message : 'Could not read the file'}`);
      }
    }
    if (input.current) input.current.value = '';
  };

  const text = () => {
    const parts: string[] = [];
    if (gait) parts.push(gaitText(gait, angleSetLabel || undefined));
    if (tremor) parts.push(tremorRunText(tremor));
    if (mot && !gait) parts.push(motText(mot));
    return parts.join('\n');
  };

  const copy = async () => {
    if (await copyToClipboard(text())) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const clear = () => {
    setGait(null);
    setTremor(null);
    setMot(null);
  };

  const loaded = tabs.length > 0;

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <input
          ref={input}
          type="file"
          accept=".json,.mot,application/json"
          multiple
          className="hidden"
          onChange={(e) => onFiles(e.target.files)}
          data-testid="results-file"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-foreground">OpenCap Video Kinematics</h1>
          {loaded && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={copy}>
                {copied ? <Check className="h-4 w-4 mr-2" /> : <Copy className="h-4 w-4 mr-2" />}
                Copy
              </Button>
              <Button variant="outline" size="sm" onClick={() => downloadText('gait-results.txt', text() + '\n')}>
                <Download className="h-4 w-4 mr-2" />
                Export
              </Button>
              <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
                <Upload className="h-4 w-4 mr-2" />
                Load
              </Button>
              <Button variant="ghost" size="icon" onClick={clear} aria-label="Clear">
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {!loaded ? (
          <div className="flex justify-center py-24">
            <Button size="lg" onClick={() => input.current?.click()}>
              <Upload className="h-5 w-5 mr-2" />
              Load results
            </Button>
          </div>
        ) : (
          <Tabs value={active} onValueChange={setTab} className="space-y-6">
            <TabsList className="max-w-full overflow-x-auto justify-start">
              {tabs.map((t) => (
                <TabsTrigger key={t.id} value={t.id}>
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {gait && (
              <TabsContent value="gait">
                <GaitTab run={gait} />
              </TabsContent>
            )}
            {gait && (
              <TabsContent value="angles">
                <AnglesTab run={gait} label={angleSetLabel || gait.angleSets[0]?.label || ''} setLabel={setAngleSetLabel} />
              </TabsContent>
            )}
            {tremor && (
              <TabsContent value="tremor">
                <TremorTab run={tremor} />
              </TabsContent>
            )}
            {mot && (
              <TabsContent value="mot">
                <MotTab run={mot} />
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>
    </DashboardLayout>
  );
}
