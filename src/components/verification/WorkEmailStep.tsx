import { useState } from 'react';
import { CheckCircle2, Loader2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { employeeSchema, type EmployeeIdentity } from '@/lib/employeeIdentity';
import { verificationService } from '@/lib/companyVerification';
import { ChoiceField, TextField } from './fields';

export default function WorkEmailStep({ accountEmail, identity, company, value, onChange, error, deliveryReady, refresh }: { accountEmail: string; identity?: EmployeeIdentity | null; company: string; value: string; onChange: (email: string) => void; error?: string; deliveryReady: boolean; refresh: () => Promise<void> }) {
  const other = value.toLowerCase() !== accountEmail.toLowerCase();
  const [mode, setMode] = useState(other ? 'other' : 'account');
  const [name, setName] = useState(identity?.full_name ?? '');
  const [title, setTitle] = useState(identity?.job_title ?? '');
  const [email, setEmail] = useState(other ? value : identity?.work_email ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const confirmed = !!identity?.work_email_verified_at && identity.work_email === email.trim().toLowerCase();
  async function send() {
    const parsed = employeeSchema.safeParse({ full_name: name, job_title: title, claimed_company: company || 'Company application', work_email: email });
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Check your details.'); return; }
    setBusy(true); setProblem(''); setNotice('');
    try {
      const d = parsed.data;
      const saved = await supabase.rpc('save_employee_identity', { _name: d.full_name, _job_title: d.job_title, _company: d.claimed_company, _work_email: d.work_email });
      if (saved.error) throw new Error(saved.error.message);
      onChange(d.work_email);
      await verificationService({ action: 'send' }, 'employee-work-email');
      setNotice('Link requested. It works once and expires after 30 minutes. Open it while signed in to this account.');
    } catch (e) { setProblem(e instanceof Error ? e.message : 'The link could not be sent.'); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6">
    <ChoiceField id="email-mode" label="Which email represents you at the company?" error={mode === 'account' ? error : undefined} value={mode} onChange={(m) => { setMode(m); onChange(m === 'account' ? accountEmail : email.trim().toLowerCase()); }} options={[['account', `My confirmed account email: ${accountEmail}`], ['other', 'A different work email']]} />
    {mode === 'account' ? <p className="flex gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />You already confirmed this address when you signed up. A personal email address is accepted, but the reviewer will rely on your other evidence.</p>
      : confirmed ? <p className="flex gap-2 text-sm"><CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />{email} is confirmed.</p>
      : <div className="space-y-5 border-t border-border pt-6">
        {!deliveryReady && <p role="note" className="rounded-lg border border-border bg-muted p-3 text-sm">Links to a different work address cannot be sent yet. Use your confirmed account email to continue now.</p>}
        <div className="grid gap-5 sm:grid-cols-2"><TextField id="identity-name" label="Your name" max={100} value={name} onChange={setName} autoComplete="name" /><TextField id="identity-title" label="Job title" max={100} value={title} onChange={setTitle} autoComplete="organization-title" /></div>
        <TextField id="identity-email" label="Work email" type="email" max={254} value={email} error={error} onChange={(v) => { setEmail(v); onChange(v.trim().toLowerCase()); }} hint="If you already belong to another company here, changing this address pauses that membership until it is confirmed again." autoComplete="email" />
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
        <div className="flex flex-wrap gap-3"><Button type="button" disabled={busy || !deliveryReady} onClick={() => void send()}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}Send verification link</Button><Button type="button" variant="outline" onClick={() => void refresh()}>I have opened the link</Button></div>
      </div>}
    <p className="border-t border-border pt-5 text-sm text-muted-foreground">A confirmed email shows you control that inbox. It does not prove employment, and it never makes you a company administrator.</p>
  </div>;
}
