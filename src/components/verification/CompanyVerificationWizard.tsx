import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import type { EmployeeIdentity } from '@/lib/employeeIdentity';
import { useVerificationServices } from '@/hooks/useCompanyApplications';
import { AUTHORITY_BASIS, documentRequired, emptyForm, formFrom, normaliseCompanyNumber, offersUnpaid, OPPORTUNITY_TYPES, ORGANISATION_TYPES, stepErrors, STEPS, verificationService, websiteOptional, type ApplicationForm, type CompanyApplication, type RegistryProfile } from '@/lib/companyVerification';
import CompanySearch from './CompanySearch';
import DocumentUpload from './DocumentUpload';
import WorkEmailStep from './WorkEmailStep';
import { ChoiceField, TextField } from './fields';

export default function CompanyVerificationWizard({ application, identity, refreshIdentity }: { application: CompanyApplication | null; identity?: EmployeeIdentity | null; refreshIdentity: () => Promise<void> }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const services = useVerificationServices();
  const accountEmail = user?.email ?? '';
  const initial = application ? formFrom(application, accountEmail) : { form: emptyForm(accountEmail), registry: null };
  const [form, setForm] = useState<ApplicationForm>(initial.form);
  const [registry, setRegistry] = useState<RegistryProfile | null>(initial.registry);
  const [step, setStep] = useState(application?.status === 'draft' ? Math.min(application.draft_step, 4) : 0);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const idRef = useRef<string | null>(application?.id ?? null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current) heading.current?.focus(); }, [step]);

  const errors = showErrors ? stepErrors(step, form) : {};
  const set = <K extends keyof ApplicationForm>(key: K) => (value: ApplicationForm[K]) => { setSavedAt(''); setError(''); setForm((f) => ({ ...f, [key]: value })); };
  const text = (key: keyof ApplicationForm, label: string, max: number, extra: Partial<React.ComponentProps<typeof TextField>> = {}) => <TextField id={`cv-${key}`} label={label} max={max} value={form[key] as string} onChange={set(key) as (v: string) => void} error={errors[key]} {...extra} />;

  async function save(next = step, data = form): Promise<string> {
    const r = await supabase.rpc('save_company_registration_draft', { _id: idRef.current as string, _data: JSON.parse(JSON.stringify(data)), _step: next });
    if (r.error) throw new Error(r.error.message);
    idRef.current = r.data;
    setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    return r.data;
  }
  async function run(key: string, task: () => Promise<void>) {
    if (busy) return;
    setBusy(key); setError('');
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : 'Your changes could not be saved. Please try again.'); } finally { setBusy(''); }
  }
  const go = (next: number) => { moved.current = true; setShowErrors(false); setStep(next); };
  const move = (next: number) => run('next', async () => { await save(next); go(next); });
  function next() {
    if (Object.keys(stepErrors(step, form)).length) { setShowErrors(true); setError('Check the highlighted answers before continuing.'); return; }
    void move(step + 1);
  }
  const later = () => run('later', async () => { await save(); await client.invalidateQueries({ queryKey: ['company-applications'] }); navigate(`/employer/verification?application=${idRef.current}`); });
  function submit() {
    const incomplete = [0, 1, 2, 3].find((i) => Object.keys(stepErrors(i, form)).length);
    if (incomplete !== undefined) { go(incomplete); setShowErrors(true); setError(`Complete “${STEPS[incomplete]}” before submitting.`); return; }
    if (Object.keys(stepErrors(4, form)).length) { setShowErrors(true); return; }
    void run('submit', async () => {
      const id = await save(4);
      const r = await supabase.rpc('submit_company_verification', { _id: id });
      if (r.error) throw new Error(r.error.message);
      sessionStorage.removeItem('employer-pathway');
      await client.invalidateQueries({ queryKey: ['company-applications'] });
      navigate(`/employer/verification?application=${id}`, { replace: true });
    });
  }
  async function choose(r: RegistryProfile) {
    const base = { ...form, organisation_type: 'limited_company', companies_house_number: r.company_number, legal_name: r.company_name.slice(0, 160) };
    const id = await save(0, base);
    const { profile } = await verificationService<{ profile: RegistryProfile }>({ action: 'attach', submission_id: id, company_number: r.company_number });
    setForm({ ...base, legal_name: profile.company_name.slice(0, 160), business_location: profile.registered_office.slice(0, 300) || form.business_location });
    setRegistry(profile);
  }
  const official = registry && registry.company_number === normaliseCompanyNumber(form.companies_house_number) ? registry : null;
  const limited = form.organisation_type === 'limited_company';
  const toggleType = (key: string, on: boolean) => set('opportunity_types')(on ? [...form.opportunity_types, key] : form.opportunity_types.filter((t) => t !== key));

  return <div>
    <nav aria-label="Application progress"><p className="text-sm text-muted-foreground sm:hidden">Step {step + 1} of {STEPS.length}</p><ol className="mt-2 flex gap-2 sm:mt-0">{STEPS.map((name, i) => <li key={name} className="flex-1"><button type="button" disabled={!!busy || i > step} aria-current={i === step ? 'step' : undefined} onClick={() => void move(i)} className="w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default"><span className={`block h-1.5 rounded-full ${i <= step ? 'bg-primary' : 'bg-border'}`} /><span className={`mt-2 hidden items-center gap-1 text-xs sm:flex ${i === step ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{i < step && <Check className="h-3 w-3 shrink-0 text-primary" />}{name}</span><span className="sr-only sm:hidden">{name}</span></button></li>)}</ol></nav>
    {application?.decision_message && application.status !== 'draft' && <div className="mt-6 rounded-lg border border-secondary/50 bg-secondary/10 p-4 text-sm"><p className="font-medium">Message from the reviewer</p><p className="mt-1 whitespace-pre-wrap break-words">{application.decision_message}</p></div>}
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (step === 4) submit(); else next(); }} className="mt-8 space-y-6">
      <h2 ref={heading} tabIndex={-1} className="font-display text-2xl font-semibold outline-none">{STEPS[step]}</h2>
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      {step === 0 && <>
        <ChoiceField id="cv-organisation_type" label="What type of organisation is it?" error={errors.organisation_type} value={form.organisation_type} onChange={set('organisation_type')} options={Object.entries(ORGANISATION_TYPES)} />
        {limited && (services.data?.registry ? <CompanySearch onSelect={choose} disabled={!!busy} /> : !services.isLoading && <p role="note" className="rounded-lg border border-border bg-muted p-3 text-sm">Company search is not available right now. Enter the details below and the reviewer will check them against the official register.</p>)}
        {official && <div className="rounded-lg border border-primary/40 bg-accent p-4 text-sm"><p className="font-medium">Found on Companies House</p><dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">{[['Registered name', official.company_name], ['Number', official.company_number], ['Register status', official.company_status], ['Incorporated', official.incorporated_on ?? 'Not listed']].map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl></div>}
        {form.organisation_type && <><div className="grid gap-5 sm:grid-cols-2">
          {limited && text('companies_house_number', 'Companies House number', 12)}
          {!limited && text('registration_identifier', form.organisation_type === 'charity' ? 'Charity registration number' : 'Registration number (if you have one)', 100)}
          {text('legal_name', limited ? 'Registered company name' : 'Legal or official name', 160)}
          {text('trading_name', 'Trading name (if different)', 160)}
          {text('industry', 'Industry', 100)}
          {text('website', websiteOptional(form.organisation_type) ? 'Website (if you have one)' : 'Official website', 300, { type: 'url', placeholder: 'https://' })}
        </div>{text('business_location', limited ? 'Registered or main business address' : 'Main business location', 300)}</>}
      </>}

      {step === 1 && <WorkEmailStep accountEmail={accountEmail} identity={identity} company={form.legal_name} value={form.work_email} onChange={set('work_email')} error={errors.work_email} deliveryReady={services.data?.work_email ?? false} refresh={refreshIdentity} />}

      {step === 2 && <>
        <p className="text-sm text-muted-foreground">A reviewer independently checks that you may act for {form.trading_name || form.legal_name || 'the organisation'}. If it is already verified here, <Link className="font-medium text-primary underline-offset-4 hover:underline" to="/employer/employee-details">join it as an employee</Link> instead; an existing administrator can then approve you.</p>
        <ChoiceField id="cv-authority_basis" label="What gives you authority to represent it?" error={errors.authority_basis} value={form.authority_basis} onChange={set('authority_basis')} options={Object.entries(AUTHORITY_BASIS)} />
        {text('relationship', 'Your position and responsibilities', 1000, { rows: 3 })}
        {text('authority_contact', 'Official contact who can confirm this', 500, { hint: 'A name with a switchboard number or company email. The reviewer uses contact details they find independently, not only the ones you give.' })}
        {text('submitted_evidence', 'How can we check your authority?', 5000, { rows: 4, hint: 'For example, where you are listed as a director or on the official website.' })}
        {(form.authority_basis || form.documents.length > 0) && <DocumentUpload userId={user!.id} ensureSaved={() => save()} documents={form.documents} onChange={set('documents')} required={documentRequired(form.authority_basis)} error={errors.documents} />}
      </>}

      {step === 3 && <>
        <p className="text-sm text-muted-foreground">These answers are reviewed separately from your company’s identity. They help us keep participants safe and do not replace your own legal or safeguarding advice.</p>
        <fieldset className="space-y-3"><legend className="text-sm font-medium">Which opportunities do you plan to offer?</legend>{Object.entries(OPPORTUNITY_TYPES).map(([key, label]) => <div key={key} className="flex items-center gap-3"><Checkbox id={`type-${key}`} checked={form.opportunity_types.includes(key)} onCheckedChange={(v) => toggleType(key, v === true)} /><Label htmlFor={`type-${key}`} className="font-normal">{label}</Label></div>)}{errors.opportunity_types && <p className="text-sm text-destructive">{errors.opportunity_types}</p>}</fieldset>
        <div className="grid gap-5 sm:grid-cols-2">{text('safeguarding_name', 'Safeguarding contact', 120)}{text('safeguarding_role', 'Their role', 120)}</div>
        {text('safeguarding_email', 'Safeguarding contact email', 254, { type: 'email', hint: 'Kept private. Used only for safety reviews and concerns.' })}
        {text('supervision_arrangements', 'How will participants be supervised?', 3000, { rows: 4, hint: 'Who supervises, how often, and what happens when that person is away.' })}
        <ChoiceField id="cv-involves_minors" label="Could anyone under 18 take part?" error={errors.involves_minors} value={form.involves_minors} onChange={set('involves_minors')} options={[['no', 'No, adults only'], ['yes', 'Yes, with safeguards']]} />
        {form.involves_minors === 'yes' && text('minors_arrangements', 'Extra safeguards for under-18s', 3000, { rows: 3, hint: 'For example, background checks, parental consent, working hours and risk assessment.' })}
        {offersUnpaid(form.opportunity_types) && <><ChoiceField id="cv-unpaid_work" label="Would unpaid participants do work you would otherwise pay someone for?" error={errors.unpaid_work} value={form.unpaid_work} onChange={set('unpaid_work')} options={[['no', 'No, they observe or learn'], ['unsure', 'Not sure'], ['yes', 'Yes']]} />{['yes', 'unsure'].includes(form.unpaid_work) && text('unpaid_work_details', 'Describe that work', 3000, { rows: 3, hint: 'This may need to be paid. A person will review it before any listing is published.' })}</>}
      </>}

      {step === 4 && <>
        <Summary form={form} edit={(i) => void move(i)} />
        <fieldset className="space-y-4 border-t border-border pt-6"><legend className="sr-only">Declarations</legend>{([['declaration_accurate', 'The information is accurate, and I will update it if it changes.'], ['declaration_authority', 'I am authorised to represent this organisation, and I understand that a reviewer will check this independently.']] as const).map(([key, label]) => <div key={key}><div className="flex items-start gap-3"><Checkbox id={`cv-${key}`} checked={form[key]} onCheckedChange={(v) => set(key)(v === true)} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `cv-${key}-error` : undefined} /><Label htmlFor={`cv-${key}`} className="font-normal leading-relaxed">{label}</Label></div>{errors[key] && <p id={`cv-${key}-error`} className="mt-1 text-sm text-destructive">{errors[key]}</p>}</div>)}</fieldset>
        <p className="flex gap-2 text-sm text-muted-foreground"><LockKeyhole className="h-4 w-4 shrink-0" />Submitting does not verify the company or give you access. Your evidence is visible only to you and platform reviewers.</p>
      </>}

      <div className="flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center">
        {step > 0 && <Button type="button" variant="ghost" disabled={!!busy} onClick={() => void move(step - 1)}>Back</Button>}
        <Button type="button" variant="outline" disabled={!!busy} onClick={() => void later()}>{busy === 'later' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save and continue later</Button>
        <Button type="submit" disabled={!!busy} className="sm:ml-auto">{(busy === 'next' || busy === 'submit') && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{step === 4 ? 'Submit for review' : 'Save and continue'}</Button>
      </div>
      <p role="status" className="text-right text-xs text-muted-foreground">{savedAt && `Saved at ${savedAt}`}</p>
    </form>
  </div>;
}

function Summary({ form: f, edit }: { form: ApplicationForm; edit: (step: number) => void }) {
  const pick = (map: Record<string, string>, key: string) => map[key] ?? '';
  const groups: [number, [string, string][]][] = [
    [0, [['Organisation', pick(ORGANISATION_TYPES, f.organisation_type)], ['Name', f.legal_name], ['Trading name', f.trading_name], ['Number', f.organisation_type === 'limited_company' ? f.companies_house_number : f.registration_identifier], ['Website', f.website], ['Industry', f.industry], ['Location', f.business_location]]],
    [1, [['Email', f.work_email]]],
    [2, [['Authority', pick(AUTHORITY_BASIS, f.authority_basis)], ['Position', f.relationship], ['Contact', f.authority_contact], ['Evidence', f.submitted_evidence], ['Documents', f.documents.map((d) => d.name).join(', ')]]],
    [3, [['Opportunities', f.opportunity_types.map((t) => pick(OPPORTUNITY_TYPES, t)).join(', ')], ['Safeguarding contact', [f.safeguarding_name, f.safeguarding_role, f.safeguarding_email].filter(Boolean).join(', ')], ['Supervision', f.supervision_arrangements], ['Under-18s', f.involves_minors === 'yes' ? f.minors_arrangements || 'Yes' : f.involves_minors ? 'Adults only' : ''], ['Unpaid work', offersUnpaid(f.opportunity_types) ? (f.unpaid_work === 'no' ? 'Observation and learning only' : f.unpaid_work_details) : '']]],
  ];
  return <div className="divide-y divide-border">{groups.map(([i, rows]) => <section key={i} className="py-5 first:pt-0"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{STEPS[i]}</h3><Button type="button" size="sm" variant="ghost" onClick={() => edit(i)}>Edit<span className="sr-only"> {STEPS[i]}</span></Button></div><dl className="mt-3 space-y-3 text-sm">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid gap-1 sm:grid-cols-[10rem_1fr]"><dt className="text-muted-foreground">{k}</dt><dd className="whitespace-pre-wrap break-words">{v}</dd></div>)}</dl></section>)}</div>;
}
