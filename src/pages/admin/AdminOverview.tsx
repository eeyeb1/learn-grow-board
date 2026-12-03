import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Briefcase, Building2, Clock, FileSearch, Loader2, ShieldAlert, UserX, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { auditActionLabel, auditAreaLabel, type AuditEntry } from '@/lib/adminAudit';

type Overview = { pending_companies: number; open_safety_reports: number; urgent_safety_reports: number; open_other_reports: number; opportunities_awaiting: number; registered_seekers: number; total_accounts: number; verified_companies: number; published_opportunities: number; active_placements: number; verified_minutes: number; suspended_accounts: number; recent_activity: AuditEntry[] };

export default function AdminOverview() {
  const q = useQuery({ queryKey: ['admin-overview'], queryFn: async () => { const { data, error } = await supabase.rpc('admin_overview'); if (error) throw error; return data as unknown as Overview; } });
  const d = q.data;
  const cards = d ? [
    { label: 'Pending company applications', value: d.pending_companies, icon: Building2, to: '/admin/companies', urgent: d.pending_companies > 0 },
    { label: 'Open safety reports', value: d.open_safety_reports, icon: ShieldAlert, to: '/admin/safety', urgent: d.urgent_safety_reports > 0, hint: d.urgent_safety_reports ? `${d.urgent_safety_reports} urgent` : undefined },
    { label: 'Other open reports', value: d.open_other_reports, icon: AlertTriangle, to: '/moderation/references', hint: 'Messages, references' },
    { label: 'Opportunities awaiting review', value: d.opportunities_awaiting, icon: FileSearch, to: '/admin/opportunities', urgent: d.opportunities_awaiting > 0 },
    { label: 'Registered seekers', value: d.registered_seekers, icon: Users, to: '/admin/users', hint: `${d.total_accounts} accounts in total` },
    { label: 'Verified companies', value: d.verified_companies, icon: Building2, to: '/admin/companies' },
    { label: 'Published opportunities', value: d.published_opportunities, icon: Briefcase, to: '/admin/opportunities' },
    { label: 'Active placements', value: d.active_placements, icon: Activity },
    { label: 'Verified hours', value: Math.round(d.verified_minutes / 60 * 10) / 10, icon: Clock, hint: 'From approved hour entries' },
    { label: 'Suspended accounts', value: d.suspended_accounts, icon: UserX, to: '/admin/users' },
  ] : [];
  return <main className="mx-auto max-w-6xl px-5 py-8">
    <h1 className="font-display text-3xl font-bold">Overview</h1>
    <p className="mt-2 text-sm text-muted-foreground">Live figures from platform records. Only platform administrators can load them.</p>
    {q.isLoading ? <p role="status" className="mt-8 flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Loading…</p>
      : q.error ? <div className="mt-8"><p role="alert" className="text-destructive">The overview could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => void q.refetch()}>Try again</Button></div>
      : <>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">{cards.map((c) => { const body = <div className={`h-full rounded-xl border bg-card p-4 transition-colors ${c.urgent ? 'border-primary/50' : 'border-border'} ${c.to ? 'hover:bg-muted/40' : ''}`}><c.icon className={`h-5 w-5 ${c.urgent ? 'text-primary' : 'text-muted-foreground'}`} /><p className="mt-3 text-3xl font-bold">{c.value}</p><p className="mt-1 text-sm">{c.label}</p>{c.hint && <p className="mt-1 text-xs text-muted-foreground">{c.hint}</p>}</div>; return c.to ? <Link key={c.label} to={c.to} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">{body}</Link> : <div key={c.label}>{body}</div>; })}</div>
        <section className="mt-10"><div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Recent administrator activity</h2><Button asChild variant="link"><Link to="/admin/audit">Full audit log</Link></Button></div>
          {d!.recent_activity.length === 0 ? <p className="mt-3 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No administrator actions recorded yet.</p>
            : <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">{d!.recent_activity.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-2 p-4 text-sm"><span><strong>{auditActionLabel(e.action)}</strong> · {e.target}</span><span className="text-muted-foreground">{auditAreaLabel(e.area)} · {e.actor_name} · {new Date(e.created_at).toLocaleString()}</span></li>)}</ul>}
        </section>
      </>}
  </main>;
}
