import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

export type ApplicationStatus = 'draft' | 'email_pending' | 'pending' | 'action_required' | 'verified' | 'rejected' | 'suspended' | 'reverification_required';
export const STATUS: Record<ApplicationStatus, { label: string; meaning: string; next: string }> = {
  draft: { label: 'Draft', meaning: 'Your application is saved but has not been sent.', next: 'Finish the remaining steps and submit it for review.' },
  email_pending: { label: 'Email Pending', meaning: 'Your application is submitted, but your work email is not confirmed yet.', next: 'Open the single-use link sent to your work email. Review starts after that.' },
  pending: { label: 'Under Review', meaning: 'A platform administrator is checking the business and your authority to represent it. No company access has been granted.', next: 'Nothing to do for now. We will notify you when there is a decision or a question.' },
  action_required: { label: 'Action Required', meaning: 'The reviewer needs more information before deciding.', next: 'Read the message, update your application and resubmit it.' },
  verified: { label: 'Verified', meaning: 'A reviewer confirmed the business and your authority to represent it.', next: 'Open your company dashboard. Each opportunity is still checked separately before it is published.' },
  rejected: { label: 'Rejected', meaning: 'The reviewer could not confirm the application.', next: 'Correct the details and resubmit, or appeal if you think the decision is wrong.' },
  suspended: { label: 'Suspended', meaning: 'Company access is paused and its listings are hidden from seekers.', next: 'You can appeal and explain what has changed. Access stays paused until a reviewer decides.' },
  reverification_required: { label: 'Reverification Required', meaning: 'Your company details need to be confirmed again. Access and listings are paused until then.', next: 'Check every section, update anything that changed and resubmit.' },
};
export const statusInfo = (s: string) => STATUS[s as ApplicationStatus] ?? { label: s, meaning: '', next: '' };
export const isEditable = (s: string) => ['draft', 'email_pending', 'action_required', 'rejected', 'reverification_required'].includes(s);
export const canAppeal = (s: string, open: boolean) => (s === 'rejected' || s === 'suspended') && !open;

export const STEPS = ['Company details', 'Email verification', 'Administrator authority', 'Safety information', 'Final review'] as const;
export const ORGANISATION_TYPES = { limited_company: 'Company registered with Companies House', sole_trader: 'Sole trader', partnership: 'Partnership', charity: 'Charity', public_body: 'School, council or other public body', other: 'Another organisation' } as const;
export const AUTHORITY_BASIS = { director_or_officer: 'Director or company officer', owner: 'Owner or partner', trustee: 'Trustee', authorised_representative: 'Employee or agent with written authorisation' } as const;
export const OPPORTUNITY_TYPES = { shadowing: 'Work shadowing (unpaid)', learning_project: 'Supervised learning project (unpaid)', paid_task: 'Paid task', paid_job: 'Paid job' } as const;
export const AUTHORITY_METHODS = { official_channel_callback: 'Called back on an independently found official number', registry_officer_identity: 'Matched a registered officer and confirmed their identity', written_authorisation: 'Written authorisation confirmed with the signatory', existing_admin_confirmation: 'Confirmed by an existing verified administrator', registered_address_letter: 'Letter or code sent to the registered address', other_documented: 'Another documented check' } as const;
export const COMPANY_SAFETY_FLAGS: Record<string, string> = { unpaid_productive_work: 'Unpaid participants may do productive work', involves_minors: 'Under-18s may take part' };
export const SAFETY_STATUS: Record<string, string> = { not_provided: 'Not provided', not_required: 'No flags raised', pending: 'Awaiting safety review', cleared: 'Reviewed', concerns: 'Changes needed' };

export type DocumentRef = { path: string; name: string };
export type RegistryProfile = { company_number: string; company_name: string; company_status: string; company_type: string; incorporated_on: string | null; registered_office: string; sic_codes?: string[]; checked_at?: string };
export interface ApplicationForm {
  organisation_type: string; legal_name: string; trading_name: string; website: string; industry: string; business_location: string; registration_identifier: string; companies_house_number: string;
  work_email: string; relationship: string; authority_basis: string; authority_contact: string; submitted_evidence: string; documents: DocumentRef[];
  safeguarding_name: string; safeguarding_role: string; safeguarding_email: string; supervision_arrangements: string; opportunity_types: string[]; involves_minors: string; minors_arrangements: string; unpaid_work: string; unpaid_work_details: string;
  declaration_accurate: boolean; declaration_authority: boolean;
}
export const emptyForm = (email: string): ApplicationForm => ({ organisation_type: '', legal_name: '', trading_name: '', website: '', industry: '', business_location: '', registration_identifier: '', companies_house_number: '', work_email: email, relationship: '', authority_basis: '', authority_contact: '', submitted_evidence: '', documents: [], safeguarding_name: '', safeguarding_role: '', safeguarding_email: '', supervision_arrangements: '', opportunity_types: [], involves_minors: '', minors_arrangements: '', unpaid_work: '', unpaid_work_details: '', declaration_accurate: false, declaration_authority: false });

export type TimelineEntry = { created_at: string; action: string; to_status: string | null; version: number | null; message: string | null };
export type CompanyApplication = Tables<'company_registration_submissions'> & { timeline: TimelineEntry[] };

/** Restores a saved form; applications sent before the guided form fall back to their submitted fields. */
export function formFrom(app: Pick<CompanyApplication, 'draft_data' | 'legal_name' | 'trading_name' | 'website' | 'industry' | 'business_location' | 'registration_identifier' | 'work_email' | 'relationship' | 'submitted_evidence'>, email: string): { form: ApplicationForm; registry: RegistryProfile | null } {
  const { registry, ...saved } = (app.draft_data ?? {}) as Partial<ApplicationForm> & { registry?: RegistryProfile };
  const base = { ...emptyForm(email), legal_name: app.legal_name, trading_name: app.trading_name, website: app.website, industry: app.industry, business_location: app.business_location, registration_identifier: app.registration_identifier, relationship: app.relationship, submitted_evidence: app.submitted_evidence, work_email: app.work_email || email };
  return { form: { ...base, ...saved, declaration_accurate: false, declaration_authority: false }, registry: registry ?? null };
}

export const normaliseCompanyNumber = (value: string) => {
  const v = value.replace(/\s/g, '').toUpperCase();
  if (/^\d{1,8}$/.test(v)) return v.padStart(8, '0');
  return /^[A-Z0-9]{2}\d{5}[0-9A-Z]$/.test(v) ? v : null;
};
export const documentRequired = (basis: string) => basis === 'authorised_representative';
export const offersUnpaid = (types: string[]) => types.some((t) => t === 'shadowing' || t === 'learning_project');
export const websiteOptional = (type: string) => ['sole_trader', 'partnership', 'other'].includes(type);

type Errors = Partial<Record<keyof ApplicationForm, string>>;
const between = (v: string, min: number, max: number) => v.trim().length >= min && v.trim().length <= max;
/** Friendly checks for one step. The server repeats every rule on submission. */
export function stepErrors(step: number, f: ApplicationForm): Errors {
  const e: Errors = {};
  if (step === 0) {
    if (!f.organisation_type) e.organisation_type = 'Choose the type of organisation';
    if (f.organisation_type === 'limited_company' && !normaliseCompanyNumber(f.companies_house_number)) e.companies_house_number = 'Enter the 8-character company number';
    if (f.organisation_type === 'charity' && !between(f.registration_identifier, 4, 100)) e.registration_identifier = 'Enter the charity registration number';
    if (!between(f.legal_name, 2, 160)) e.legal_name = 'Enter the legal or registered name';
    if (!between(f.industry, 2, 100)) e.industry = 'Enter the industry';
    if (!between(f.business_location, 2, 300)) e.business_location = 'Enter the main business address or location';
    if (!f.website.trim() ? !websiteOptional(f.organisation_type) : !/^https:\/\/[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}([/?#]\S*)?$/.test(f.website.trim())) e.website = 'Enter a full website address starting with https://';
  }
  if (step === 1 && !z.string().email().safeParse(f.work_email.trim()).success) e.work_email = 'Choose the email address to verify';
  if (step === 2) {
    if (!f.authority_basis) e.authority_basis = 'Choose your role';
    if (!between(f.relationship, 5, 1000)) e.relationship = 'Describe your position in the organisation';
    if (!between(f.authority_contact, 10, 500)) e.authority_contact = 'Give a name and official contact details';
    if (!between(f.submitted_evidence, 20, 5000)) e.submitted_evidence = 'Explain how we can check this, in at least 20 characters';
    if (documentRequired(f.authority_basis) && f.documents.length === 0) e.documents = 'Upload the written authorisation';
  }
  if (step === 3) {
    if (!f.opportunity_types.length) e.opportunity_types = 'Choose at least one';
    if (!between(f.safeguarding_name, 2, 120)) e.safeguarding_name = 'Enter a name';
    if (!between(f.safeguarding_role, 2, 120)) e.safeguarding_role = 'Enter their role';
    if (!z.string().email().max(254).safeParse(f.safeguarding_email.trim()).success) e.safeguarding_email = 'Enter a valid email';
    if (!between(f.supervision_arrangements, 30, 3000)) e.supervision_arrangements = 'Describe supervision in at least 30 characters';
    if (!f.involves_minors) e.involves_minors = 'Choose yes or no';
    if (f.involves_minors === 'yes' && !between(f.minors_arrangements, 30, 3000)) e.minors_arrangements = 'Describe the extra safeguards in at least 30 characters';
    if (offersUnpaid(f.opportunity_types)) {
      if (!f.unpaid_work) e.unpaid_work = 'Choose an answer';
      if (['yes', 'unsure'].includes(f.unpaid_work) && !between(f.unpaid_work_details, 20, 3000)) e.unpaid_work_details = 'Describe the work in at least 20 characters';
    }
  }
  if (step === 4) {
    if (!f.declaration_accurate) e.declaration_accurate = 'Confirm that the information is accurate';
    if (!f.declaration_authority) e.declaration_authority = 'Confirm that you have authority';
  }
  return e;
}

/** Differences a reviewer should look at. A match is supporting evidence only, never proof of authority. */
export function registryWarnings(app: { organisation_type: string | null; legal_name: string; companies_house_number: string | null }, r: RegistryProfile | null): string[] {
  if (app.organisation_type !== 'limited_company') return [];
  if (!r) return ['Not checked against Companies House. Check the official register before deciding.'];
  const out: string[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/\blimited\b/g, 'ltd').replace(/[^a-z0-9]/g, '');
  if (r.company_number !== app.companies_house_number) out.push('The register record is for a different company number.');
  if (norm(r.company_name) !== norm(app.legal_name)) out.push(`The registered name is “${r.company_name}”.`);
  if (r.company_status !== 'active') out.push(`The register shows this company as ${r.company_status || 'not active'}.`);
  return out;
}

export const reviewSchema = z.object({
  decision: z.enum(['note', 'verified', 'rejected', 'suspended', 'reverification_required', 'appeal_declined']),
  legitimacy: z.string().trim().max(5000), authority: z.string().trim().max(5000), method: z.string(),
  notes: z.string().trim().min(5, 'Add private notes').max(5000), message: z.string().trim().max(1000),
  domains: z.array(z.string().regex(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/, 'Enter domains without https or paths')).max(10),
}).superRefine((v, ctx) => {
  if (v.decision === 'verified') {
    for (const key of ['legitimacy', 'authority'] as const) if (v[key].length < 20) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'Document independent evidence in at least 20 characters' });
    if (!(v.method in AUTHORITY_METHODS)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['method'], message: 'Choose how authority was independently verified' });
  }
  if (v.decision !== 'note' && v.message.length < 5) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['message'], message: 'Enter a safe message for the applicant' });
});

/** Calls the verification service and turns any failure into a readable message. */
export async function verificationService<T>(body: Record<string, unknown>, fn = 'company-verification'): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    const detail = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
    throw new Error(detail?.error ?? 'This could not be completed. Please try again.');
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export const DOCUMENT_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
/** Checks size and the file's real leading bytes, not just its name. */
export async function documentProblem(file: File): Promise<string | null> {
  if (!DOCUMENT_TYPES[file.type]) return 'Upload a PDF, JPG or PNG file.';
  if (file.size > 10 * 1024 * 1024) return 'The file must be 10 MB or smaller.';
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const ok = file.type === 'application/pdf' ? hex === '25504446' : file.type === 'image/png' ? hex === '89504e47' : hex.startsWith('ffd8ff');
  return ok ? null : 'This file does not match its type. Export it again and retry.';
}
