import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { auditActionLabel, auditAreaLabel, type AuditEntry } from '@/lib/adminAudit';

export default function AdminAudit() {
  const [area, setArea] = useState('all');
  const [query, setQuery] = useState('');
  const q = useQuery({ queryKey: ['admin-audit'], queryFn: async () => { const { data, error } = await supabase.rpc('admin_audit_log', { _limit: 500 }); if (error) throw error; return data as unknown as AuditEntry[]; } });
  const rows = useMemo(() => (q.data ?? []).filter((e) => (area === 'all' || e.area === area) && (!query.trim() || `${e.target} ${e.actor_name} ${e.action} ${e.note ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))), [q.data, area, query]);
  return <main className="mx-auto max-w-6xl px-5 py-8">
    <h1 className="font-display text-3xl font-bold">Audit log</h1>
    <p className="mt-2 text-sm text-muted-foreground">Append-only history of administrator decisions on companies, opportunities, reports and accounts.</p>
    <div className="mt-6 grid gap-3 sm:grid-cols-2"><div><Label htmlFor="audit-area">Area</Label><Select value={area} onValueChange={setArea}><SelectTrigger id="audit-area"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All areas</SelectItem>{['company_review','opportunity','safety_report','account','admin_recovery'].map((a) => <SelectItem key={a} value={a}>{auditAreaLabel(a)}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="audit-search">Search</Label><Input id="audit-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Record, administrator or note" /></div></div>
    {q.isLoading ? <p role="status" className="mt-6 flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Loading…</p>
      : q.error ? <p role="alert" className="mt-6 text-destructive">The audit log could not be loaded.</p>
      : rows.length === 0 ? <p className="mt-6 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">No administrator actions match.</p>
      : <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="border-b border-border text-xs text-muted-foreground"><tr><th className="p-3">When</th><th className="p-3">Administrator</th><th className="p-3">Area</th><th className="p-3">Action</th><th className="p-3">Affected record</th><th className="p-3">Note</th></tr></thead><tbody className="divide-y divide-border">{rows.map((e) => <tr key={`${e.area}:${e.id}`} className="align-top"><td className="whitespace-nowrap p-3">{new Date(e.created_at).toLocaleString()}</td><td className="p-3">{e.actor_name}</td><td className="p-3">{auditAreaLabel(e.area)}</td><td className="p-3">{auditActionLabel(e.action)}</td><td className="p-3 break-words">{e.target}<span className="block text-xs text-muted-foreground">{e.target_id.slice(0, 8).toUpperCase()}</span></td><td className="max-w-xs p-3 text-muted-foreground"><span className="line-clamp-3 whitespace-pre-wrap">{e.note}</span></td></tr>)}</tbody></table></div>}
  </main>;
}
