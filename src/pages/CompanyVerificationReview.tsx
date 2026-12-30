import { Fragment } from 'react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { ShieldCheck, LockKeyhole, Loader2 } from 'lucide-react';
import EmployerShell from '@/components/EmployerShell';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { STATUS, statusInfo } from '@/lib/companyVerification';
import ReviewDetail, { type Candidate } from '@/components/verification/ReviewDetail';
import type { Tables } from '@/integrations/supabase/types';
import EmployeeMembershipReview from '@/components/EmployeeMembershipReview';
import { AdminRecovery } from '@/components/EmployeeManagement';

type Submission = Tables<'company_registration_submissions'>;
type Review = Tables<'company_registration_reviews'>;
type Event = Tables<'company_registration_events'>;
export default function CompanyVerificationReview({ embedded = false }: { embedded?: boolean } = {}) {
  const Shell = embedded ? Fragment : EmployerShell;
  const { user, loading: authLoading } = useAuth();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Submission[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [params, setParams] = useSearchParams();
  const selected = params.get('application');
  const setSelected = (id: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('application', id); return n; }, { replace: true });
  const [filter, setFilter] = useState(selected ? 'all' : 'open');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    if (!user) return;
    setLoading(true); setError('');
    const role = await supabase.rpc('has_role', { _user_id: user.id, _role: 'admin' });
    if (role.error) { setError('Could not check administrator access.'); setLoading(false); return; }
    setAllowed(role.data === true);
    if (!role.data) { setLoading(false); return; }
    const [submissions, history, companies, log] = await Promise.all([
      supabase.from('company_registration_submissions').select('*').order('submitted_at', { ascending: false }),
      supabase.from('company_registration_reviews').select('*').order('created_at', { ascending: false }),
      supabase.rpc('list_company_review_candidates'),
      supabase.from('company_registration_events').select('*').order('created_at', { ascending: false }).limit(1000),
    ]);
    if (submissions.error || history.error || companies.error || log.error) setError('Could not load the private review queue.');
    else { setRows(submissions.data ?? []); setReviews(history.data ?? []); setCandidates(companies.data as unknown as Candidate[]); setEvents(log.data ?? []); }
    setLoading(false);
  }
  useEffect(() => { void load(); }, [user?.id]);
  if (!authLoading && !user) return <Navigate to="/employer/sign-in?next=/admin" replace />;
  const active = rows.find(s => s.id === selected);
  // Open = waiting on a reviewer: new applications, appeals, or unresolved safety answers.
  const isOpen = (s: Submission) => s.status === 'pending' || s.appeal_open || (s.status === 'verified' && s.safety_review_status === 'pending');
  const visible = rows.filter(s => (filter === 'all' || (filter === 'open' ? isOpen(s) : s.status === filter)) && (!text || `${s.legal_name} ${s.trading_name} ${s.registration_identifier} ${s.website}`.toLowerCase().includes(text.toLowerCase())));
  return <Shell><main className="container max-w-6xl px-5 py-10">
    <div className="border-b border-border pb-6"><p className="flex gap-2 items-center text-sm text-primary"><ShieldCheck className="h-5 w-5" />Platform administration</p><h1 className="mt-3 font-display text-3xl font-bold">Company verification</h1><p className="mt-3 flex gap-2 text-sm text-muted-foreground"><LockKeyhole className="h-4 w-4 shrink-0" />Private evidence and administrator review history</p><div className="mt-2 flex flex-wrap gap-4"><Button asChild variant="link" className="px-0"><Link to="/moderation/references">Reference and portfolio reports</Link></Button><Button asChild variant="link" className="px-0"><Link to="/admin/safety">Safety investigations</Link></Button></div></div>
    {(loading && !rows.length) || authLoading ? <p role="status" className="py-8 flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" />Checking review access…</p> : error ? <div className="py-8"><p role="alert" className="text-destructive">{error}</p><Button variant="outline" className="mt-4" onClick={() => void load()}>Try again</Button></div> : !allowed ? <p className="py-8 text-muted-foreground">Only platform administrators can review company registrations. Company administrator status does not grant this permission.</p> : <div className="grid gap-8 py-7 lg:grid-cols-[280px_minmax(0,1fr)]"><aside><Label htmlFor="review-filter">Application status</Label><Select value={filter} onValueChange={setFilter}><SelectTrigger id="review-filter" className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="open">Needs a reviewer</SelectItem><SelectItem value="all">All statuses</SelectItem>{Object.entries(STATUS).filter(([key]) => key !== 'draft').map(([key, s]) => <SelectItem key={key} value={key}>{s.label}</SelectItem>)}</SelectContent></Select><Input aria-label="Search applications" className="mt-3" placeholder="Name, number or website" value={text} onChange={e => setText(e.target.value)} /><div className="mt-5 space-y-2">{visible.map(s => <Button key={s.id} variant="ghost" aria-pressed={selected === s.id} className={`w-full h-auto items-start flex-col text-left whitespace-normal py-4 ${selected === s.id ? 'bg-accent' : ''}`} onClick={() => setSelected(s.id)}><span className="break-words">{s.legal_name}</span><span className="mt-1 text-xs text-muted-foreground">{statusInfo(s.status).label}{s.appeal_open ? ' · Appeal' : ''}{s.safety_review_status === 'pending' ? ' · Safety review' : ''} · {new Date(s.submitted_at).toLocaleDateString()}</span></Button>)}{!visible.length && <p className="text-sm text-muted-foreground">No applications match.</p>}</div></aside><div className="min-w-0">{active ? <ReviewDetail key={`${active.id}:${active.updated_at}`} submission={active} candidates={candidates} others={rows} history={reviews.filter(r => r.submission_id === active.id)} events={events.filter(e => e.submission_id === active.id)} reload={load} /> : <p className="text-muted-foreground">Select an application to review it.</p>}</div></div>}
    {allowed && <><EmployeeMembershipReview /><AdminRecovery /></>}
  </main></Shell>;
}
