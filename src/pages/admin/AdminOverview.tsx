import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Building2, Flag, FileSearch, Inbox, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { AdminPage, AdminState, Stat, UrgencyBadge } from '@/components/admin/AdminPage';
import { actionRequired, queueKindLabel } from '@/lib/adminQueue';
import { auditActionLabel, auditAreaLabel, type AuditEntry } from '@/lib/adminAudit';
import { useActionQueue } from './AdminQueue';

type Overview = { registered_seekers: number; total_accounts: number; verified_companies: number; published_opportunities: number; active_placements: number; verified_minutes: number; suspended_accounts: number; recent_activity: AuditEntry[] };

export default function AdminOverview() {
  const queue = useActionQueue();
  const ov = useQuery({ queryKey: ['admin-overview'], queryFn: async () => { const { data, error } = await supabase.rpc('admin_overview'); if (error) throw error; return data as unknown as Overview; } });
  const a = queue.data ? actionRequired(queue.data) : null;
  const cards = a ? [
    { label: 'High-priority reported issues', value: a.urgentSafety, icon: ShieldAlert, to: '/admin/safety', danger: true },
    { label: 'Companies awaiting verification', value: a.companies, icon: Building2, to: '/admin/companies' },
    { label: 'Flagged listings', value: a.flagged, icon: Flag, to: '/admin/opportunities', danger: true },
    { label: 'Opportunities in platform moderation', value: a.moderation, icon: FileSearch, to: '/admin/opportunities' },
    { label: 'Other outstanding reviews', value: a.other, icon: Inbox, to: '/admin/queue' },
  ] : [];
  return <AdminPage title="Control centre" description="Operational status of the platform from live records.">
    <section aria-labelledby="ar"><h2 id="ar" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Action required</h2>
      <AdminState loading={queue.isLoading} error={queue.error} onRetry={() => void queue.refetch()} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{cards.map((c) => { const hot = c.value > 0 && c.danger; return <Link key={c.label} to={c.to} className={`group rounded-md border bg-card p-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${hot ? 'border-destructive/50' : c.value > 0 ? 'border-primary/40' : 'border-border'}`}>
        <div className="flex items-center justify-between"><c.icon className={`h-4 w-4 ${hot ? 'text-destructive' : 'text-muted-foreground'}`} /><ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" /></div>
        <p className={`mt-2 text-2xl font-semibold tabular-nums ${hot ? 'text-destructive' : ''}`}>{c.value}</p><p className="text-xs text-muted-foreground">{c.label}</p></Link>; })}</div>
    </section>
    <div className="mt-6 grid gap-6 lg:grid-cols-3">
      <section className="lg:col-span-2"><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Top of the queue</h2><Button asChild size="sm" variant="ghost"><Link to="/admin/queue">Open action queue</Link></Button></div>
        {queue.data && (queue.data.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No outstanding items.</p>
          : <ul className="divide-y divide-border rounded-md border border-border bg-card">{queue.data.slice(0, 8).map((i) => <li key={`${i.kind}:${i.id}`}><Link to={i.link} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/30"><UrgencyBadge urgency={i.urgency} /><span className="w-40 shrink-0 text-muted-foreground">{queueKindLabel(i.kind)}</span><span className="min-w-0 flex-1 truncate font-medium">{i.title}</span><span className="tabular-nums text-xs text-muted-foreground">{new Date(i.created_at).toLocaleDateString()}</span></Link></li>)}</ul>)}
        {a && a.urgentSafety > 0 && <p className="mt-3 flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"><AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />Urgent safety reports come before routine work. If anyone may be in immediate danger, contact emergency services (999 in the UK).</p>}
      </section>
      <section><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Platform snapshot</h2>
        <AdminState loading={ov.isLoading} error={ov.error} onRetry={() => void ov.refetch()} />
        {ov.data && <div className="grid grid-cols-2 gap-2"><Stat label="Seekers" value={ov.data.registered_seekers} /><Stat label="Verified companies" value={ov.data.verified_companies} /><Stat label="Published" value={ov.data.published_opportunities} /><Stat label="Active placements" value={ov.data.active_placements} /><Stat label="Verified hours" value={Math.round(ov.data.verified_minutes / 6) / 10} /><Stat label="Suspended" value={ov.data.suspended_accounts} /></div>}
        <Button asChild size="sm" variant="link" className="mt-1 px-0"><Link to="/admin/analytics">Full analytics</Link></Button>
      </section>
    </div>
    <section className="mt-6"><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Recent administrator activity</h2><Button asChild size="sm" variant="ghost"><Link to="/admin/audit">Audit log</Link></Button></div>
      {ov.data && (ov.data.recent_activity.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No administrator actions recorded yet.</p>
        : <ul className="divide-y divide-border rounded-md border border-border bg-card text-sm">{ov.data.recent_activity.map((e) => <li key={`${e.area}:${e.id}`} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span><strong className="font-medium">{auditActionLabel(e.action)}</strong> · {e.target}</span><span className="text-xs text-muted-foreground">{auditAreaLabel(e.area)} · {e.actor_name} · {new Date(e.created_at).toLocaleString()}</span></li>)}</ul>)}
    </section>
  </AdminPage>;
}
