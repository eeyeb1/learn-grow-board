import { useState, type ReactNode } from 'react';
import { AlertTriangle, FileText, Loader2, RefreshCw } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { AUTHORITY_BASIS, AUTHORITY_METHODS, COMPANY_SAFETY_FLAGS, OPPORTUNITY_TYPES, ORGANISATION_TYPES, registryWarnings, reviewSchema, SAFETY_STATUS, statusInfo, verificationService, type DocumentRef, type RegistryProfile } from '@/lib/companyVerification';

type Submission = Tables<'company_registration_submissions'>;
type Domain = { domain: string; approved: boolean; approved_at: string | null };
export type Candidate = { id: string; company_name: string; website: string | null; status: string; has_admin: boolean; registration_identifier: string | null; domains: Domain[] };
type Decision = 'note' | 'verified' | 'rejected' | 'suspended' | 'info_requested' | 'reverification_required' | 'appeal_declined';
const REVIEW_LABELS: Record<string, string> = { note: 'Private note', info_requested: 'More information requested', verified: 'Verified', rejected: 'Rejected', suspended: 'Suspended', reverification_required: 'Reverification requested', appeal_declined: 'Appeal declined', safety_cleared: 'Safety answers cleared', safety_concerns: 'Safety changes requested', draft_started: 'Application started', submitted: 'Submitted', email_confirmed: 'Work email confirmed', appealed: 'Appeal sent', document_viewed: 'Document opened', registry_checked: 'Companies House record refreshed' };
const BUTTONS: Record<Decision, string> = { note: 'Save private note', verified: 'Confirm verification and access', rejected: 'Confirm rejection', suspended: 'Confirm suspension', info_requested: 'Send information request', reverification_required: 'Request reverification', appeal_declined: 'Decline appeal' };
const CONFIRM: Partial<Record<Decision, string>> = { verified: 'The company will be shown as verified and the applicant becomes its administrator.', rejected: 'The applicant will see your message and can resubmit or appeal.', suspended: 'Company access stops immediately, its listings are hidden from seekers and its email domains are removed.', reverification_required: 'Company access and listings are paused until the company resubmits and a reviewer approves it again.', appeal_declined: 'The company stays suspended and the applicant will see your message.' };

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="space-y-4 border-t border-border pt-6"><h3 className="text-lg font-semibold">{title}</h3>{children}</section>;
const Facts = ({ rows }: { rows: [string, string | null | undefined][] }) => <dl className="grid gap-5 sm:grid-cols-2">{rows.map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value || 'Not supplied'}</dd></div>)}</dl>;

export default function ReviewDetail({ submission: s, candidates, others, history, events, reload }: { submission: Submission; candidates: Candidate[]; others: Submission[]; history: Tables<'company_registration_reviews'>[]; events: Tables<'company_registration_events'>[]; reload: () => Promise<void> }) {
  const { user } = useAuth();
  const company = candidates.find((c) => c.id === s.company_id);
  const registry = s.registry_snapshot as unknown as RegistryProfile | null;
  const safety = s.safety_details as Record<string, string> & { opportunity_types?: string[] };
  const complete = !!s.organisation_type && s.safety_review_status !== 'not_provided';
  const warnings = [...registryWarnings(s, registry), ...others.filter((o) => o.id !== s.id && ((s.registration_identifier && o.registration_identifier.toLowerCase() === s.registration_identifier.toLowerCase()) || o.legal_name.toLowerCase() === s.legal_name.toLowerCase())).map((o) => `Another account also applied for “${o.legal_name}” (${statusInfo(o.status).label}). Check for a competing claim.`)];
  const timeline = [...history.map((r) => ({ id: r.id, at: r.created_at, action: r.action, actor: r.reviewer_id, lines: [['Legitimacy', r.legitimacy_evidence], ['Authority', r.authority_evidence], ['Authority check', r.authority_method ? AUTHORITY_METHODS[r.authority_method as keyof typeof AUTHORITY_METHODS] : ''], ['Private notes', r.private_notes], ['Applicant message', r.applicant_message], ['Approved domains', r.approved_domains.join(', ')]] })),
    ...events.map((e) => ({ id: e.id, at: e.created_at, action: e.action, actor: e.actor_id, lines: [['Version', e.version && e.action === 'submitted' ? String(e.version) : ''], ['Statement', (e.snapshot as { statement?: string } | null)?.statement ?? '']] }))].sort((a, b) => b.at.localeCompare(a.at));
  return <div className="space-y-7">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-2xl font-semibold">{s.legal_name}</h2><p className="mt-1 text-xs text-muted-foreground">Version {s.submission_version} · submitted {new Date(s.submitted_at).toLocaleString()}</p></div><div className="flex flex-wrap gap-2"><Badge variant="outline">{statusInfo(s.status).label}</Badge>{s.appeal_open && <Badge variant="destructive">Appeal open</Badge>}</div></div>
    {!complete && <p role="note" className="rounded-lg border border-border bg-muted p-3 text-sm">This application was sent before the authority and safety sections existed. Request more information so the applicant can complete them; it cannot be verified until then.</p>}
    {warnings.length > 0 && <ul className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">{warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{w}</li>)}</ul>}
    {s.appeal_statement && <div className="rounded-lg bg-muted p-4 text-sm"><p className="font-medium">Appeal, {s.appealed_at && new Date(s.appealed_at).toLocaleDateString()}</p><p className="mt-1 whitespace-pre-wrap break-words">{s.appeal_statement}</p></div>}
    <Section title="Company details"><Facts rows={[['Organisation type', ORGANISATION_TYPES[s.organisation_type as keyof typeof ORGANISATION_TYPES]], ['Trading name', s.trading_name], ['Registration number', s.registration_identifier], ['Website', s.website], ['Industry', s.industry], ['Location', s.business_location], ['Work email', `${s.work_email}${s.status === 'email_pending' ? ' (not confirmed)' : ' (confirmed)'}`]]} />{s.organisation_type === 'limited_company' && <RegistryPanel submission={s} registry={registry} reload={reload} />}</Section>
    <Section title="Authority to represent the company"><Facts rows={[['Basis', AUTHORITY_BASIS[s.authority_basis as keyof typeof AUTHORITY_BASIS]], ['Position', s.relationship], ['Official contact given', s.authority_contact], ['Evidence described', s.submitted_evidence]]} /><Documents submission={s} /></Section>
    {complete && <Section title="Opportunity safety"><div className="flex flex-wrap gap-2"><Badge variant="outline">{SAFETY_STATUS[s.safety_review_status]}</Badge>{s.safety_flags.map((f) => <Badge key={f} variant="destructive">{COMPANY_SAFETY_FLAGS[f] ?? f}</Badge>)}</div><Facts rows={[['Planned opportunities', (safety.opportunity_types ?? []).map((t) => OPPORTUNITY_TYPES[t as keyof typeof OPPORTUNITY_TYPES] ?? t).join(', ')], ['Safeguarding contact', [safety.safeguarding_name, safety.safeguarding_role, safety.safeguarding_email].filter(Boolean).join(', ')], ['Supervision', safety.supervision_arrangements], ['Under-18s', safety.involves_minors === 'yes' ? safety.minors_arrangements : 'Adults only'], ['Unpaid productive work', safety.unpaid_work === 'no' ? 'Applicant says no' : safety.unpaid_work_details || 'Not applicable']]} />{s.safety_flags.length > 0 && <SafetyReview submission={s} reload={reload} />}</Section>}
    {company && <DomainPanel company={company} verified={s.status === 'verified'} reload={reload} />}
    {s.user_id === user?.id ? <p className="border-t border-border pt-6 text-sm text-muted-foreground">This is your own application, so another platform administrator must review it.</p> : <DecisionForm submission={s} company={company} candidates={candidates} complete={complete} reload={reload} />}
    <Section title="Review history">{timeline.length ? <ol className="divide-y divide-border">{timeline.map((t) => <li key={t.id} className="space-y-2 py-4 text-sm"><p className="font-medium">{REVIEW_LABELS[t.action] ?? t.action}</p><p className="text-xs text-muted-foreground">{new Date(t.at).toLocaleString()} · {t.actor === user?.id ? 'You' : t.actor === s.user_id ? 'Applicant' : `Reviewer ${t.actor?.slice(0, 8) ?? 'system'}`}</p>{t.lines.filter(([, v]) => v).map(([k, v]) => <p key={k} className="whitespace-pre-wrap break-words"><span className="font-medium">{k}: </span>{v}</p>)}</li>)}</ol> : <p className="text-sm text-muted-foreground">No history recorded.</p>}</Section>
  </div>;
}

function RegistryPanel({ submission: s, registry, reload }: { submission: Submission; registry: RegistryProfile | null; reload: () => Promise<void> }) {
  const [officers, setOfficers] = useState<{ name: string; role: string; appointed_on: string | null }[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function run(key: string, task: () => Promise<void>) { setBusy(key); setError(''); try { await task(); } catch (e) { setError(e instanceof Error ? e.message : 'Companies House could not be reached.'); } finally { setBusy(''); } }
  return <div className="space-y-3 rounded-lg border border-border p-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-medium">Companies House record</h4><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run('refresh', async () => { await verificationService({ action: 'attach', submission_id: s.id, company_number: s.companies_house_number }); await reload(); })}><RefreshCw className={`mr-2 h-3.5 w-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} />Check register</Button><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run('officers', async () => setOfficers((await verificationService<{ officers: typeof officers }>({ action: 'officers', company_number: s.companies_house_number })).officers))}>{busy === 'officers' && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}Show officers</Button></div></div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {registry ? <Facts rows={[['Registered name', registry.company_name], ['Status', registry.company_status], ['Registered office', registry.registered_office], ['Incorporated', registry.incorporated_on], ['Checked', s.registry_checked_at && new Date(s.registry_checked_at).toLocaleString()]]} /> : <p className="text-muted-foreground">No official record has been retrieved.</p>}
    {officers && (officers.length ? <ul className="space-y-1">{officers.map((o, i) => <li key={i}>{o.name} <span className="text-muted-foreground">({o.role}{o.appointed_on ? `, since ${o.appointed_on}` : ''})</span></li>)}</ul> : <p>No current officers are listed.</p>)}
    <p className="text-xs text-muted-foreground">A matching name is not proof of identity. Confirm it separately.</p></div>;
}

function Documents({ submission: s }: { submission: Submission }) {
  const docs = s.documents as unknown as DocumentRef[];
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!docs.length) return <p className="text-sm text-muted-foreground">No documents attached.</p>;
  async function open(d: DocumentRef) {
    setBusy(d.path); setError('');
    try { const { url } = await verificationService<{ url: string }>({ action: 'document', submission_id: s.id, path: d.path }); window.location.assign(url); }
    catch (e) { setError(e instanceof Error ? e.message : 'The document could not be opened.'); } finally { setBusy(''); }
  }
  return <div><ul className="flex flex-wrap gap-2">{docs.map((d) => <li key={d.path}><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void open(d)}>{busy === d.path ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}Download {d.name}</Button></li>)}</ul><p className="mt-2 text-xs text-muted-foreground">Each time you open a document, it is recorded in the history.</p>{error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}</div>;
}

function SafetyReview({ submission: s, reload }: { submission: Submission; reload: () => Promise<void> }) {
  const { user } = useAuth();
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (s.user_id === user?.id) return null;
  async function save(outcome: 'cleared' | 'concerns') {
    setBusy(true); setError('');
    const r = await supabase.rpc('review_company_safety', { _submission_id: s.id, _outcome: outcome, _notes: notes, _message: message });
    setBusy(false);
    if (r.error) setError(r.error.message); else await reload();
  }
  return <div className="space-y-4 rounded-lg border border-border p-4"><p className="text-sm text-muted-foreground">This is separate from the identity decision. Until it is cleared, every listing from this company goes to platform review. Seek qualified employment-law or safeguarding advice where the position is unclear.</p><div className="space-y-2"><Label htmlFor="safety-notes">Private safety assessment</Label><Textarea id="safety-notes" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div><div className="space-y-2"><Label htmlFor="safety-message">Changes the company needs to make (only if not cleared)</Label><Textarea id="safety-message" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex flex-wrap gap-3"><Button size="sm" disabled={busy || notes.trim().length < 20} onClick={() => void save('cleared')}>Clear safety answers</Button><Button size="sm" variant="outline" disabled={busy || notes.trim().length < 20 || message.trim().length < 10} onClick={() => void save('concerns')}>Ask for safety changes</Button></div></div>;
}

function DomainPanel({ company, verified, reload }: { company: Candidate; verified: boolean; reload: () => Promise<void> }) {
  const [domain, setDomain] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(d: string, approve: boolean) {
    setBusy(true); setError('');
    const r = await supabase.rpc('set_company_domain', { _company_id: company.id, _domain: d, _approve: approve, _note: note });
    setBusy(false);
    if (r.error) setError(r.error.message); else await reload();
  }
  const ready = note.trim().length >= 20 && !busy;
  return <Section title="Email domains"><p className="text-sm text-muted-foreground">People with a confirmed address on an approved domain can write their own drafts. They do not become members and cannot publish.</p>
    {company.domains.length > 0 && <ul className="divide-y divide-border border-y border-border text-sm">{company.domains.map((d) => <li key={d.domain} className="flex flex-wrap items-center justify-between gap-3 py-2"><span>{d.domain} <span className="text-muted-foreground">{d.approved ? `approved ${d.approved_at ? new Date(d.approved_at).toLocaleDateString() : ''}` : 'not approved'}</span></span>{verified && <Button size="sm" variant="outline" disabled={!ready} onClick={() => void change(d.domain, !d.approved)}>{d.approved ? 'Remove approval' : 'Approve'}</Button>}</li>)}</ul>}
    {verified ? <><div className="space-y-2"><Label htmlFor="domain-note">How was the change checked? (at least 20 characters)</Label><Textarea id="domain-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div><div className="flex flex-col gap-2 sm:flex-row"><Input aria-label="New company domain" placeholder="company.co.uk" value={domain} maxLength={253} onChange={(e) => setDomain(e.target.value.trim().toLowerCase())} /><Button variant="outline" disabled={!ready || !domain} onClick={() => void change(domain, true)}>Approve domain</Button></div></> : <p className="text-sm text-muted-foreground">Domains have no effect unless the company is verified.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}</Section>;
}

function DecisionForm({ submission: s, company, candidates, complete, reload }: { submission: Submission; company?: Candidate; candidates: Candidate[]; complete: boolean; reload: () => Promise<void> }) {
  const [decision, setDecision] = useState<Decision>('note');
  const [target, setTarget] = useState(s.company_id ?? 'new');
  const [f, setF] = useState({ legitimacy: '', authority: '', method: '', notes: '', message: '', domains: (company?.domains ?? []).map((d) => d.domain).join(', ') });
  const [checks, setChecks] = useState({ legitimacy: false, authority: false, domain: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (key: keyof typeof f) => (value: string) => setF((x) => ({ ...x, [key]: value }));
  const options: [Decision, string, boolean][] = [
    ['note', 'Save a private note', true], ['info_requested', 'Request more information', ['pending', 'email_pending'].includes(s.status)],
    ['verified', s.status === 'suspended' ? 'Restore verified access' : s.company_id ? 'Verify again' : 'Verify and appoint administrator', complete && ['pending', 'suspended'].includes(s.status)],
    ['rejected', 'Reject application', s.status === 'pending'], ['reverification_required', 'Require reverification', s.status === 'verified'], ['suspended', 'Suspend company access', s.status === 'verified'], ['appeal_declined', 'Decline appeal, keep suspended', s.status === 'suspended' && s.appeal_open],
  ];
  const domainList = f.domains.split(/[\s,]+/).filter(Boolean);
  function check(e: React.FormEvent) {
    e.preventDefault(); if (busy) return; setError('');
    if (decision === 'info_requested') { if (f.message.trim().length < 10 || f.notes.trim().length < 5) { setError('Write a message to the applicant (10+ characters) and private notes.'); return; } void save(); return; }
    const parsed = reviewSchema.safeParse({ decision, ...f, domains: domainList });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Check the review'); return; }
    if (decision === 'verified' && (!checks.legitimacy || !checks.authority || (domainList.length > 0 && !checks.domain))) { setError('Confirm the independent checks before approval.'); return; }
    if (CONFIRM[decision]) setConfirming(true); else void save();
  }
  async function save() {
    setBusy(true); setError('');
    const r = decision === 'info_requested'
      ? await supabase.rpc('admin_request_company_info', { _submission_id: s.id, _message: f.message.trim(), _notes: f.notes.trim() })
      : await supabase.rpc('review_company_registration', { _submission_id: s.id, _decision: decision, _legitimacy_evidence: f.legitimacy.trim(), _authority_evidence: f.authority.trim(), _notes: f.notes.trim(), _message: f.message.trim(), _company_id: target === 'new' ? undefined : target, _domains: decision === 'verified' ? domainList : [], _authority_method: decision === 'verified' ? f.method : undefined });
    setBusy(false);
    if (r.error) { setError(r.error.message); return; }
    await reload();
    setDecision('note'); setF((x) => ({ ...x, notes: '', message: '' }));
  }
  const area = (key: 'legitimacy' | 'authority' | 'notes' | 'message', label: string) => <div className="space-y-2"><Label htmlFor={`review-${key}`}>{label}</Label><Textarea id={`review-${key}`} rows={3} maxLength={key === 'message' ? 1000 : 5000} value={f[key]} onChange={(e) => set(key)(e.target.value)} /></div>;
  return <Section title="Record a decision"><form onSubmit={check} noValidate className="space-y-5">
    <div className="space-y-2"><Label htmlFor="review-decision">Decision</Label><Select value={decision} onValueChange={(v) => setDecision(v as Decision)}><SelectTrigger id="review-decision"><SelectValue /></SelectTrigger><SelectContent>{options.filter(([, , show]) => show).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
    {decision === 'verified' && <>
      <div className="space-y-2"><Label htmlFor="canonical-company">Company record</Label><Select value={target} onValueChange={setTarget} disabled={!!s.company_id}><SelectTrigger id="canonical-company"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="new">Create only if no existing company matches</SelectItem>{candidates.map((c) => <SelectItem key={c.id} value={c.id}>{c.company_name} · {c.website || 'No website'} · {c.has_admin ? 'Administrator exists' : c.status}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">An existing administrator cannot be replaced through registration.</p></div>
      {area('legitimacy', 'Evidence that the business is genuine')}
      <div className="space-y-2"><Label htmlFor="authority-method">How was authority independently verified?</Label><Select value={f.method} onValueChange={set('method')}><SelectTrigger id="authority-method"><SelectValue placeholder="Choose a method" /></SelectTrigger><SelectContent>{Object.entries(AUTHORITY_METHODS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
      {area('authority', 'Evidence of the applicant’s authority')}
      <div className="space-y-2"><Label htmlFor="review-domains">Independently checked email domains (optional)</Label><Input id="review-domains" value={f.domains} onChange={(e) => set('domains')(e.target.value)} maxLength={1000} /><p className="text-xs text-muted-foreground">Leave blank for manual membership only. Personal email services cannot be approved.</p></div>
    </>}
    {area('notes', 'Private notes')}{decision !== 'note' && area('message', 'Message shown to the applicant')}
    {decision === 'verified' && <div className="space-y-3">{([['legitimacy', 'I independently checked that the business is genuine.'], ['authority', 'I independently checked the applicant’s authority. Email, domain and register matches alone are not enough.'], ...(domainList.length ? [['domain', 'I independently checked that the company controls every domain listed.']] : [])] as ['legitimacy' | 'authority' | 'domain', string][]).map(([key, text]) => <div key={key} className="flex items-start gap-3"><Checkbox id={`check-${key}`} checked={checks[key]} onCheckedChange={(v) => setChecks((c) => ({ ...c, [key]: v === true }))} /><Label className="font-normal leading-relaxed" htmlFor={`check-${key}`}>{text}</Label></div>)}</div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" variant={decision === 'suspended' || decision === 'rejected' ? 'destructive' : 'default'} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{BUTTONS[decision]}</Button>
  </form>
  <AlertDialog open={confirming} onOpenChange={setConfirming}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{BUTTONS[decision]}?</AlertDialogTitle><AlertDialogDescription>{CONFIRM[decision]} This decision is recorded with your account and the time.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Go back</AlertDialogCancel><AlertDialogAction onClick={() => void save()}>Confirm</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></Section>;
}
