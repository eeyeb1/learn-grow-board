import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, Search } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

type Account = { user_id: string; email: string | null; full_name: string | null; user_type: string; created_at: string; last_sign_in_at: string | null; email_confirmed: boolean; roles: string[]; suspended: boolean; suspension_history: { action: string; reason: string; created_at: string }[]; companies: { company_id: string; name: string; role: string; status: string }[]; applications: number; reports_about: number };

export default function AdminUsers() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [input, setInput] = useState('');
  const [term, setTerm] = useState('');
  const [target, setTarget] = useState<Account | null>(null);
  const [resetTarget, setResetTarget] = useState<Account | null>(null);
  const [resetNotice, setResetNotice] = useState('');
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['admin-users', term], queryFn: async () => { const { data, error } = await supabase.rpc('admin_search_users', { _q: term }); if (error) throw error; return data as unknown as Account[]; } });
  const m = useMutation({
    mutationFn: async (a: Account) => { const { error } = await supabase.rpc('admin_set_account_suspension', { _user_id: a.user_id, _suspend: !a.suspended, _reason: reason.trim() }); if (error) throw error; },
    onSuccess: () => { setTarget(null); setReason(''); void qc.invalidateQueries({ queryKey: ['admin-users'] }); void qc.invalidateQueries({ queryKey: ['admin-overview'] }); void qc.invalidateQueries({ queryKey: ['admin-audit'] }); },
  });
  const reset = useMutation({
    mutationFn: async (a: Account) => {
      const { data, error } = await supabase.functions.invoke('admin-password-reset', { body: { user_id: a.user_id, redirect_to: `${window.location.origin}/reset-password` } });
      if (error) {
        const detail = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
        throw new Error(detail?.error ?? 'The reset email could not be sent. Please try again.');
      }
      if (data?.error) throw new Error(data.error);
      if (data?.sent !== true) throw new Error('The reset email could not be sent. Please try again.');
    },
    onSuccess: (_data, a) => {
      setResetTarget(null);
      setResetNotice(`Password reset email sent to ${a.email}.`);
      void qc.invalidateQueries({ queryKey: ['admin-audit'] });
    },
  });
  return <main className="mx-auto max-w-6xl px-5 py-8">
    <h1 className="font-display text-3xl font-bold">Users & companies</h1>
    <p className="mt-2 text-sm text-muted-foreground">Search seekers, employers and employees. Suspended accounts cannot apply, log hours or edit listings. Password reset emails go to the account holder; passwords are never visible or chosen here. Platform administrator accounts cannot be suspended or reset here.</p>
    <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); setTerm(input.trim()); }}><Label htmlFor="user-search" className="sr-only">Search accounts</Label><Input id="user-search" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Name, email or account ID" maxLength={200} /><Button type="submit"><Search className="mr-2 h-4 w-4" />Search</Button></form>
    {resetNotice && <p role="status" className="mt-4 rounded-lg border border-border bg-accent p-3 text-sm text-accent-foreground">{resetNotice}</p>}
    {q.isLoading ? <p role="status" className="mt-6 flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Loading accounts…</p>
      : q.error ? <p role="alert" className="mt-6 text-destructive">Accounts could not be loaded.</p>
      : !q.data?.length ? <p className="mt-6 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">No accounts match this search.</p>
      : <ul className="mt-6 divide-y divide-border rounded-xl border border-border bg-card">{q.data.map((a) => <li key={a.user_id} className="flex flex-wrap items-start justify-between gap-4 p-4">
        <div className="min-w-0"><p className="font-medium break-words">{a.full_name || 'No name'} <span className="font-normal text-muted-foreground">· {a.email}</span></p>
          <div className="mt-2 flex flex-wrap gap-2">{a.suspended ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="secondary">Active</Badge>}<Badge variant="outline">{a.user_type === 'company' ? 'Employer presentation' : 'Seeker'}</Badge>{a.roles.includes('admin') && <Badge>Platform admin</Badge>}{a.roles.includes('moderator') && <Badge variant="outline">Moderator</Badge>}{!a.email_confirmed && <Badge variant="outline">Email unconfirmed</Badge>}</div>
          <p className="mt-2 text-xs text-muted-foreground">Joined {new Date(a.created_at).toLocaleDateString()} · Last sign-in {a.last_sign_in_at ? new Date(a.last_sign_in_at).toLocaleDateString() : 'never'} · {a.applications} applications · {a.reports_about} reports about this account</p>
          {a.companies.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Companies: {a.companies.map((c) => `${c.name} (${c.role.replace(/_/g, ' ')}, ${c.status})`).join('; ')}</p>}
          {a.suspension_history[0] && <p className="mt-1 text-xs text-muted-foreground">Last status change: {a.suspension_history[0].action} on {new Date(a.suspension_history[0].created_at).toLocaleDateString()} — {a.suspension_history[0].reason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {a.email && !a.roles.includes('admin') && <Button variant="outline" size="sm" onClick={() => { setResetTarget(a); setResetNotice(''); reset.reset(); }}><KeyRound className="mr-2 h-4 w-4" />Reset password</Button>}
          {!a.roles.includes('admin') && a.user_id !== user?.id && <Button variant={a.suspended ? 'outline' : 'destructive'} size="sm" onClick={() => { setTarget(a); setReason(''); m.reset(); }}>{a.suspended ? 'Restore account' : 'Suspend account'}</Button>}
        </div>
      </li>)}</ul>}
    <AlertDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}><AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>{target?.suspended ? 'Restore' : 'Suspend'} {target?.full_name || target?.email}?</AlertDialogTitle><AlertDialogDescription>{target?.suspended ? 'The account will be able to apply, log hours and edit listings again.' : 'The account will be blocked from applying, logging hours and creating or editing listings. Existing records are kept. The person is told their account is restricted, not who reported them.'}</AlertDialogDescription></AlertDialogHeader>
      <div className="space-y-2"><Label htmlFor="suspend-reason">Reason (recorded in the audit log)</Label><Textarea id="suspend-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      {m.error && <p role="alert" className="text-sm text-destructive">{(m.error as Error).message}</p>}
      <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={m.isPending || reason.trim().length < 10} onClick={(e) => { e.preventDefault(); if (target) m.mutate(target); }}>{m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
    <AlertDialog open={!!resetTarget} onOpenChange={(o) => !o && setResetTarget(null)}><AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Reset password for {resetTarget?.full_name || resetTarget?.email}?</AlertDialogTitle><AlertDialogDescription>We will send a standard password-reset email to <strong>{resetTarget?.email}</strong>. The account holder must open the expiring link and choose their own new password. You will not see or change their password.</AlertDialogDescription></AlertDialogHeader>
      {reset.error && <p role="alert" className="text-sm text-destructive">{(reset.error as Error).message}</p>}
      <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={reset.isPending} onClick={(e) => { e.preventDefault(); if (resetTarget) reset.mutate(resetTarget); }}>{reset.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send reset link</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
  </main>;
}
