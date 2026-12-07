import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { AdminPage, AdminState, UrgencyBadge } from '@/components/admin/AdminPage';
import { QUEUE_KIND_LABELS, queueKindLabel, type QueueItem } from '@/lib/adminQueue';

export const useActionQueue = () => useQuery({ queryKey: ['admin-queue'], refetchInterval: 60_000, queryFn: async () => { const { data, error } = await supabase.rpc('admin_action_queue'); if (error) throw error; return data as unknown as QueueItem[]; } });

export default function AdminQueue() {
  const [sp, setSp] = useSearchParams();
  const kind = sp.get('kind') ?? 'all', urgency = sp.get('urgency') ?? 'all', text = sp.get('q') ?? '';
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (!v || v === 'all') n.delete(k); else n.set(k, v); setSp(n, { replace: true }); };
  const q = useActionQueue();
  const rows = useMemo(() => (q.data ?? []).filter((i) => (kind === 'all' || i.kind === kind || (kind === 'investigation' && i.investigation)) && (urgency === 'all' || i.urgency === urgency) && (!text || `${i.title} ${i.id}`.toLowerCase().includes(text.toLowerCase()))), [q.data, kind, urgency, text]);
  return <AdminPage title="Action queue" description="Every outstanding item across verification, reports, moderation and disputes. Urgent safety items are listed first. Open an item to act in its existing workflow.">
    <div className="flex flex-wrap gap-2">
      <Input aria-label="Search queue" className="h-9 max-w-xs" placeholder="Search title or ID" value={text} onChange={(e) => set('q', e.target.value)} />
      <Select value={kind} onValueChange={(v) => set('kind', v)}><SelectTrigger aria-label="Item type" className="h-9 w-52"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="investigation">Account investigations</SelectItem>{Object.entries(QUEUE_KIND_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
      <Select value={urgency} onValueChange={(v) => set('urgency', v)}><SelectTrigger aria-label="Urgency" className="h-9 w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Any urgency</SelectItem><SelectItem value="urgent">Urgent</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="normal">Normal</SelectItem></SelectContent></Select>
    </div>
    <div className="mt-4"><AdminState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} /></div>
    {q.data && (rows.length === 0 ? <p className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Nothing outstanding matches these filters.</p>
      : <div className="overflow-x-auto rounded-md border border-border bg-card"><table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Urgency</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Created</th><th className="px-3 py-2"><span className="sr-only">Open</span></th></tr></thead>
        <tbody className="divide-y divide-border">{rows.map((i) => <tr key={`${i.kind}:${i.id}`} className="hover:bg-muted/30">
          <td className="px-3 py-2"><UrgencyBadge urgency={i.urgency} /></td>
          <td className="whitespace-nowrap px-3 py-2">{queueKindLabel(i.kind)}{i.investigation && <span className="ml-1 text-xs text-muted-foreground">· account</span>}</td>
          <td className="px-3 py-2"><span className="font-medium">{i.title}</span><span className="block font-mono text-xs text-muted-foreground">{i.id.slice(0, 8).toUpperCase()}{i.kind === 'safety_report' && !i.assigned ? ' · unassigned' : ''}</span></td>
          <td className="px-3 py-2 capitalize">{i.status.replace(/_/g, ' ')}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular-nums">{new Date(i.created_at).toLocaleDateString()}</td>
          <td className="px-3 py-2 text-right"><Link className="text-sm font-medium text-primary hover:underline" to={i.link} state={{ from: '/admin/queue' }}>Review</Link></td>
        </tr>)}</tbody></table></div>)}
  </AdminPage>;
}
