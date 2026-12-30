// @ts-nocheck -- run with `bun test`; bun types are not part of the app build
import { test, expect } from 'bun:test';
import { STATUS, canAppeal, documentProblem, emptyForm, formFrom, isEditable, normaliseCompanyNumber, registryWarnings, reviewSchema, stepErrors } from './companyVerification';
import { normaliseNumber, toProfile } from '../../supabase/functions/company-verification/registry';

const f = (x) => ({ ...emptyForm('owner@gmail.com'), ...x });
test('all eight requested statuses are explained', () => {
  expect(Object.values(STATUS).map((s) => s.label)).toEqual(['Draft', 'Email Pending', 'Under Review', 'Action Required', 'Verified', 'Rejected', 'Suspended', 'Reverification Required']);
  expect(Object.values(STATUS).every((s) => s.meaning && s.next)).toBe(true);
});
test('applications are locked under review, once verified and while suspended', () => expect(['pending', 'verified', 'suspended'].some(isEditable)).toBe(false));
test('only rejected or suspended decisions without an open appeal can be appealed', () => {
  expect([canAppeal('rejected', false), canAppeal('suspended', false), canAppeal('suspended', true), canAppeal('verified', false)]).toEqual([true, true, false, false]);
});
test('company numbers are normalised identically in the form and on the server', () => {
  for (const [input, out] of [['1234567', '01234567'], ['sc 123456', 'SC123456'], ['OC301234', 'OC301234'], ['Acme', null], ['123456789', null]]) { expect(normaliseCompanyNumber(input)).toBe(out); expect(normaliseNumber(input)).toBe(out); }
});
test('sole traders can apply without a website or company number, companies cannot', () => {
  const base = { legal_name: 'A Trader', industry: 'Joinery', business_location: 'Leeds' };
  expect(stepErrors(0, f({ ...base, organisation_type: 'sole_trader' }))).toEqual({});
  expect(Object.keys(stepErrors(0, f({ ...base, organisation_type: 'limited_company' }))).sort()).toEqual(['companies_house_number', 'website']);
});
test('a document is only required from an authorised representative', () => {
  const a = { relationship: 'Operations lead', authority_contact: 'Jo Director, 0113 000 0000', submitted_evidence: 'Signed letter from the director' };
  expect(stepErrors(2, f({ ...a, authority_basis: 'director_or_officer' }))).toEqual({});
  expect(stepErrors(2, f({ ...a, authority_basis: 'authorised_representative' })).documents).toBeTruthy();
});
test('under-18 and unpaid work answers require an explanation', () => {
  const e = stepErrors(3, f({ opportunity_types: ['shadowing'], involves_minors: 'yes', unpaid_work: 'unsure' }));
  expect(Boolean(e.minors_arrangements && e.unpaid_work_details)).toBe(true);
});
test('register differences are shown to reviewers', () => {
  const app = { organisation_type: 'limited_company', legal_name: 'Acme Limited', companies_house_number: '01234567' };
  const r = toProfile({ company_number: '01234567', company_name: 'ACME LTD', company_status: 'active' });
  expect(registryWarnings(app, r)).toEqual([]);
  expect(registryWarnings(app, { ...r, company_status: 'dissolved', company_name: 'OTHER LTD' })).toHaveLength(2);
  expect(registryWarnings(app, null)).toHaveLength(1);
});
test('approval requires legitimacy, authority and an independent method', () => {
  const ok = { decision: 'verified', legitimacy: 'Independently checked business evidence.', authority: 'Independent director confirmation.', method: 'official_channel_callback', notes: 'Documented checks.', message: 'Approved.', domains: [] };
  expect(reviewSchema.safeParse(ok).success).toBe(true);
  for (const bad of [{ method: '' }, { authority: '' }, { legitimacy: '' }, { message: '' }]) expect(reviewSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
});
test('reopening an application asks for the declarations again', () => expect(formFrom({ draft_data: { declaration_accurate: true, legal_name: 'Acme' }, legal_name: '', trading_name: '', website: '', industry: '', business_location: '', registration_identifier: '', work_email: '', relationship: '', submitted_evidence: '' }, 'a@b.org').form).toMatchObject({ legal_name: 'Acme', work_email: 'a@b.org', declaration_accurate: false }));
test('documents are checked by content, not only by name', async () => {
  expect(await documentProblem(new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' }))).toBeNull();
  expect(await documentProblem(new File(['<html>'], 'a.pdf', { type: 'application/pdf' }))).toBeTruthy();
});
