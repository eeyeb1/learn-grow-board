import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';

export default function AssignReviewer({ reportId, assignedTo, reporterId, onDone }: { reportId: string; assignedTo: string | null; reporterId: string; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['admin-reviewers'], queryFn: async () => { const { data, error } = await supabase.rpc('admin_list_reviewers'); if (error) throw error; return data as unknown as { user_id: string; name: string }[]; } });
  const options = (q.data ?? []).filter((r) => r.user_id !== reporterId);
  return <div className="space-y-1">
    <Label htmlFor="assign-reviewer">Assigned administrator</Label>
    <Select disabled={busy || q.isLoading} value={assignedTo ?? undefined} onValueChange={async (v) => { setBusy(true); setError(''); const { error } = await supabase.rpc('admin_assign_safety_report', { _report_id: reportId, _assignee: v }); setBusy(false); if (error) setError(error.message); else onDone(); }}>
      <SelectTrigger id="assign-reviewer" className="max-w-xs"><SelectValue placeholder="Unassigned" /></SelectTrigger>
      <SelectContent>{options.map((r) => <SelectItem key={r.user_id} value={r.user_id}>{r.name}</SelectItem>)}</SelectContent>
    </Select>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}
