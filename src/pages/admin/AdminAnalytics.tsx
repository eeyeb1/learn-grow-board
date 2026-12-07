import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/integrations/supabase/client';
import { AdminPage, AdminState, Stat } from '@/components/admin/AdminPage';

type S = { generated_at: string; total_seekers: number; new_accounts: number; verified_companies: number; published_opportunities: number; applications: number; placements_from_applications: number; conversion_rate: number | null; active_placements: number; completed_placements: number; approved_minutes: number; verification_median_hours: number | null; verification_reviewed: number; outstanding_safety_reports: number; growth: { week: string; accounts: number; applications: number }[] };
const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']] as const;

export default function AdminAnalytics() {
  const [sp, setSp] = useSearchParams();
  const range = sp.get('range') ?? '30';
  const q = useQuery({ queryKey: ['admin-stats', range], queryFn: async () => { const { data, error } = await supabase.rpc('admin_platform_stats', { _days: range === 'all' ? null : Number(range) }); if (error) throw error; return data as unknown as S; } });
  const d = q.data;
  return <AdminPage title="Platform analytics" description={d ? `Computed from live records at ${new Date(d.generated_at).toLocaleString()}.` : undefined}
    actions={<Tabs value={range} onValueChange={(v) => setSp({ range: v }, { replace: true })}><TabsList>{RANGES.map(([v, l]) => <TabsTrigger key={v} value={v}>{l}</TabsTrigger>)}</TabsList></Tabs>}>
    <AdminState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} />
    {d && <>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Current totals</h2>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6"><Stat label="Seekers" value={d.total_seekers} /><Stat label="Verified companies" value={d.verified_companies} /><Stat label="Published opportunities" value={d.published_opportunities} /><Stat label="Active placements" value={d.active_placements} /><Stat label="Outstanding safety reports" value={d.outstanding_safety_reports} /><Stat label="New accounts" value={d.new_accounts} hint="In selected period" /></div>
      <h2 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">In selected period</h2>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Applications submitted" value={d.applications} />
        <Stat label="Application → placement" value={d.conversion_rate == null ? '—' : `${d.conversion_rate}%`} hint={d.applications ? `${d.placements_from_applications} of ${d.applications} applications` : 'No applications yet'} />
        <Stat label="Completed placements" value={d.completed_placements} />
        <Stat label="Approved hours" value={Math.round(d.approved_minutes / 6) / 10} hint="Supervisor-approved entries" />
        <Stat label="Verification turnaround" value={d.verification_median_hours == null ? '—' : `${d.verification_median_hours} h`} hint={`Median of ${d.verification_reviewed} reviewed`} />
      </div>
      {d.applications > 0 && d.applications < 20 && <p className="mt-2 text-xs text-muted-foreground">Fewer than 20 applications in this period: treat the conversion rate as indicative only.</p>}
      <section className="mt-6 rounded-md border border-border bg-card p-3"><h2 className="text-sm font-semibold">Growth by week</h2><p className="text-xs text-muted-foreground">New accounts and applications submitted per calendar week.</p>
        <div className="mt-3 h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={d.growth.map((g) => ({ ...g, week: new Date(g.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }))}><CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" /><XAxis dataKey="week" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" width={30} /><Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', fontSize: 12 }} /><Area type="monotone" dataKey="accounts" name="New accounts" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.15)" /><Area type="monotone" dataKey="applications" name="Applications" stroke="hsl(var(--accent-foreground))" fill="hsl(var(--accent) / 0.3)" /></AreaChart></ResponsiveContainer></div>
      </section>
      <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">Metric definitions</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground"><li>Seekers: accounts not registered as a company.</li><li>Verified companies: companies whose verification status is Verified.</li><li>Application → placement: placements created from applications submitted in the period, divided by those applications.</li><li>Approved hours: hour entries a supervisor approved in the period.</li><li>Verification turnaround: median time from company submission to administrator decision, for decisions in the period.</li></ul></details>
    </>}
  </AdminPage>;
}
