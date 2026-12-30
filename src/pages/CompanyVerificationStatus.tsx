import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import EmployerShell from '@/components/EmployerShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/verification/fields';
import { useAuth } from '@/contexts/AuthContext';
import { useCompanyApplications } from '@/hooks/useCompanyApplications';
import { supabase } from '@/integrations/supabase/client';
import { canAppeal, isEditable, SAFETY_STATUS, statusInfo, type CompanyApplication } from '@/lib/companyVerification';

const ACTIONS: Record<string, string> = { draft_started: 'Application started', submitted: 'Submitted', email_confirmed: 'Work email confirmed', appealed: 'Appeal sent', verified: 'Company verified', rejected: 'Application rejected', suspended: 'Company suspended', info_requested: 'More information requested', reverification_required: 'Reverification requested', appeal_declined: 'Appeal declined', safety_cleared: 'Safety answers reviewed', safety_concerns: 'Safety changes requested' };
const nameOf = (a: CompanyApplication) => a.trading_name || a.legal_name || (a.draft_data as { legal_name?: string }).legal_name || 'Unfinished application';

export default function CompanyVerificationStatus() {
  const { user, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = useCompanyApplications();
  if (!loading && !user) return <Navigate to="/employer/sign-in" replace />;
  const active = q.data?.find((a) => a.id === params.get('application')) ?? q.data?.[0];
  return <EmployerShell><main className="mx-auto max-w-3xl px-5 py-12">
    <h1 className="font-display text-3xl font-bold">Verification status</h1>
    {q.isLoading || loading ? <p role="status" className="mt-8 flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Loading your applications…</p>
      : q.error ? <div className="mt-8"><p role="alert" className="text-destructive">Your verification status could not be loaded.</p><Button className="mt-3" variant="outline" onClick={() => void q.refetch()}>Try again</Button></div>
      : !active ? <div className="mt-8 space-y-4"><p className="text-muted-foreground">You have not started a company application.</p><Button asChild><Link to="/employer/onboarding">Start company verification<ArrowRight className="ml-2 h-4 w-4" /></Link></Button></div>
      : <>{q.data!.length > 1 && <div role="group" aria-label="Your applications" className="mt-6 flex flex-wrap gap-2">{q.data!.map((a) => <Button key={a.id} size="sm" variant={a.id === active.id ? 'default' : 'outline'} aria-pressed={a.id === active.id} onClick={() => setParams({ application: a.id }, { replace: true })}>{nameOf(a)}</Button>)}</div>}<Application key={active.id} application={active} reload={() => void q.refetch()} /></>}
  </main></EmployerShell>;
}

function Application({ application: a, reload }: { application: CompanyApplication; reload: () => void }) {
  const info = statusInfo(a.status);
  const editLabel = a.status === 'draft' ? 'Continue application' : a.status === 'email_pending' ? 'Manage work email' : a.status === 'reverification_required' ? 'Confirm company details' : 'Update and resubmit';
  return <div className="mt-8 space-y-9">
    <section aria-labelledby="application-name" className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3"><h2 id="application-name" className="min-w-0 break-words text-xl font-semibold">{nameOf(a)}</h2><Badge variant={a.status === 'verified' ? 'default' : ['rejected', 'suspended'].includes(a.status) ? 'destructive' : 'outline'}>{info.label}</Badge></div>
      <p className="mt-4">{info.meaning}</p>
      {a.decision_message && a.status !== 'draft' && <div className="mt-4 rounded-lg bg-muted p-4 text-sm"><p className="font-medium">Message from the reviewer</p><p className="mt-1 whitespace-pre-wrap break-words">{a.decision_message}</p></div>}
      <p className="mt-4 text-sm text-muted-foreground"><span className="font-medium text-foreground">What to do next: </span>{a.appeal_open ? 'Your appeal is with the review team. We will notify you of the outcome.' : info.next}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        {isEditable(a.status) && <Button asChild><Link to={`/employer/onboarding?application=${a.id}`}>{editLabel}<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>}
        {a.status === 'verified' && a.company_id && <Button asChild><Link to={`/employer/dashboard?company=${a.company_id}`}>Open company dashboard<ArrowRight className="ml-2 h-4 w-4" /></Link></Button>}
        <Button variant="outline" onClick={reload}>Refresh status</Button>
      </div>
    </section>
    {a.status !== 'draft' && <section aria-labelledby="checks"><h2 id="checks" className="text-lg font-semibold">Separate checks</h2><dl className="mt-3 divide-y divide-border border-y border-border text-sm">{[
      ['Company and administrator identity', info.label], ['Safety answers', SAFETY_STATUS[a.safety_review_status] ?? a.safety_review_status], ['Publishing opportunities', a.status === 'verified' ? 'Each listing needs company approval and any required platform check' : 'Not available until the company is verified'],
    ].map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[16rem_1fr]"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl></section>}
    {canAppeal(a.status, a.appeal_open) && <Appeal id={a.id} onSent={reload} />}
    <section aria-labelledby="history"><h2 id="history" className="text-lg font-semibold">History</h2><ol className="mt-4 space-y-5 border-l border-border pl-5">{a.timeline.map((t) => <li key={`${t.created_at}-${t.action}`} className="relative text-sm before:absolute before:-left-[1.56rem] before:top-1.5 before:h-2 before:w-2 before:rounded-full before:bg-primary"><p className="font-medium">{ACTIONS[t.action] ?? t.action}{t.action === 'submitted' && (t.version ?? 1) > 1 ? ' again' : ''}</p><p className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString()}</p>{t.message && <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{t.message}</p>}</li>)}{!a.timeline.length && <li className="text-sm text-muted-foreground">Submitted {new Date(a.submitted_at).toLocaleString()}</li>}</ol></section>
  </div>;
}

function Appeal({ id, onSent }: { id: string; onSent: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (text.trim().length < 30) { setError('Explain your appeal in at least 30 characters.'); return; }
    setBusy(true); setError('');
    const r = await supabase.rpc('appeal_company_decision', { _id: id, _statement: text.trim() });
    setBusy(false);
    if (r.error) setError(r.error.message); else onSent();
  }
  return <section aria-labelledby="appeal-title"><h2 id="appeal-title" className="text-lg font-semibold">Appeal this decision</h2><form noValidate onSubmit={send} className="mt-3 space-y-4"><TextField id="appeal" label="Why should the decision be reviewed?" rows={4} max={3000} value={text} onChange={setText} error={error} hint="Do not include passwords, bank details or identity documents." /><Button type="submit" variant="outline" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send appeal</Button></form></section>;
}
