import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { AdminPage, AdminState, Stat } from '@/components/admin/AdminPage';

type O = { generated_at: string; jobs_by_status: Record<string, number>; placements_by_status: Record<string, number>; hours_by_status: Record<string, number>; listings: { id: string; title: string; company: string | null; status: string; created_at: string; expires_at: string | null; flags: string[] }[]; disputed: { id: string; company: string | null; reason: string | null; disputed_at: string | null }[]; open_verification_reports: number };
const hrs = (m?: number) => Math.round((m ?? 0) / 6) / 10;
const STATUS: Record<string, string> = { active: 'Published', pending_company: 'Pending company approval', pending_platform: 'Pending platform review', changes_requested: 'Changes requested', paused: 'Paused', closed: 'Closed', archived: 'Archived', suspended: 'Suspended', rejected: 'Rejected' };

export default function AdminOversight() {
  const [sp, setSp] = useSearchParams(); const text = sp.get('q') ?? '';
  const q = useQuery({ queryKey: ['admin-oversight'], queryFn: async () => { const { data, error } = await supabase.rpc('admin_oversight'); if (error) throw error; return data as unknown as O; } });
  const d = q.data;
  const rows = useMemo(() => (d?.listings ?? []).filter((l) => !text || `${l.title} ${l.company ?? ''}`.toLowerCase().includes(text.toLowerCase())), [d, text]);
  const closed = d ? ['closed', 'suspended', 'archived', 'paused'].reduce((s, k) => s + (d.jobs_by_status[k] ?? 0), 0) : 0;
  return <AdminPage title="Opportunity & experience oversight" description={d ? `Snapshot taken ${new Date(d.generated_at).toLocaleString()}. Publication still requires company administrator approval; this page is for oversight and moderation.` : undefined}>
    <AdminState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} />
    {d && <>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Published" value={d.jobs_by_status.active ?? 0} /><Stat label="Closed / paused / suspended" value={closed} />
        <Stat label="Active placements" value={d.placements_by_status.active ?? 0} /><Stat label="Completed placements" value={d.placements_by_status.completed ?? 0} />
        <Stat label="Employer-verified hours" value={hrs(d.hours_by_status.approved)} hint={`${hrs(d.hours_by_status.pending)} h pending`} />
        <Stat label="Disputed / suspicious records" value={d.disputed.length + d.open_verification_reports} hint="Disputes, skill & reference reports" />
      </div>
      {d.disputed.length > 0 && <section className="mt-6"><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Disputed placements</h2><ul className="divide-y divide-border rounded-md border border-border bg-card text-sm">{d.disputed.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span><strong className="font-medium">{p.company ?? 'Company'}</strong> · {p.reason ?? 'No reason recorded'}</span><Link className="text-primary hover:underline" to={`/placements/${p.id}`}>Open record</Link></li>)}</ul></section>}
      <section className="mt-6"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Listings (newest 200, drafts excluded)</h2><Input aria-label="Search listings" className="h-9 max-w-xs" placeholder="Title or company" value={text} onChange={(e) => { const n = new URLSearchParams(sp); e.target.value ? n.set('q', e.target.value) : n.delete('q'); setSp(n, { replace: true }); }} /></div>
        {rows.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No listings match.</p>
          : <div className="overflow-x-auto rounded-md border border-border bg-card"><table className="w-full text-left text-sm"><thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Listing</th><th className="px-3 py-2">Company</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Safety flags</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Closes</th></tr></thead>
            <tbody className="divide-y divide-border">{rows.map((l) => <tr key={l.id}><td className="px-3 py-2 font-medium">{l.status === 'active' ? <Link className="hover:underline" to={`/jobs/${l.id}`}>{l.title}</Link> : l.title}</td><td className="px-3 py-2">{l.company ?? '—'}</td><td className="px-3 py-2">{STATUS[l.status] ?? l.status}</td><td className="px-3 py-2">{l.flags.length ? <span className="text-destructive">{l.flags.length} flag{l.flags.length > 1 ? 's' : ''}</span> : '—'}</td><td className="px-3 py-2 tabular-nums">{new Date(l.created_at).toLocaleDateString()}</td><td className="px-3 py-2 tabular-nums">{l.expires_at ? new Date(l.expires_at).toLocaleDateString() : '—'}</td></tr>)}</tbody></table></div>}
      </section>
    </>}
  </AdminPage>;
}
