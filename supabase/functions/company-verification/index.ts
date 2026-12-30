import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { normaliseNumber, toOfficer, toProfile, toSearchResult } from './registry.ts';

const GATEWAY_URL = 'https://connector-gateway.lovable.dev';
const CONNECTOR_ID = Deno.env.get('COMPANIES_HOUSE_CONNECTOR_ID') ?? '';
const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }).strict(),
  z.object({ action: z.literal('search'), query: z.string().trim().min(2).max(160) }).strict(),
  z.object({ action: z.literal('attach'), submission_id: z.string().uuid(), company_number: z.string().max(20) }).strict(),
  z.object({ action: z.literal('officers'), company_number: z.string().max(20) }).strict(),
  z.object({ action: z.literal('document'), submission_id: z.string().uuid(), path: z.string().max(300) }).strict(),
]);

class RegistryError extends Error { constructor(public status: number, message: string) { super(message); } }

async function registry(path: string) {
  const lovableKey = Deno.env.get('LOVABLE_API_KEY'), connectionKey = Deno.env.get('COMPANIES_HOUSE_API_KEY');
  if (!lovableKey || !connectionKey || !CONNECTOR_ID) throw new RegistryError(503, 'Companies House search is not connected yet. You can enter the details yourself; a reviewer checks them.');
  const res = await fetch(`${GATEWAY_URL}/${CONNECTOR_ID}${path}`, { headers: { Authorization: `Bearer ${lovableKey}`, 'X-Connection-Api-Key': connectionKey, Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) { await res.body?.cancel(); throw new RegistryError(404, 'No company was found with that number.'); }
  if (!res.ok) {
    console.error(`Companies House request failed [${res.status}]: ${(await res.text()).slice(0, 500)}`);
    throw new RegistryError(res.status === 429 ? 429 : 502, res.status === 429 ? 'Companies House is busy. Try again in a few minutes.' : 'Companies House could not be reached. Try again, or enter the details yourself.');
  }
  return await res.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return reply(503, { error: 'Company verification is unavailable.' });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const bearer = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!bearer) return reply(401, { error: 'Sign in to continue.' });
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user?.email_confirmed_at) return reply(401, { error: 'Sign in with a confirmed account to continue.' });
  const uid = auth.user.id;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply(400, { error: 'Check the search details and try again.', fields: parsed.error.flatten().fieldErrors });
  const body = parsed.data;
  try {
    if (body.action === 'status') return reply(200, { registry: Boolean(Deno.env.get('LOVABLE_API_KEY') && Deno.env.get('COMPANIES_HOUSE_API_KEY') && CONNECTOR_ID), work_email: Deno.env.get('EMPLOYEE_EMAIL_DELIVERY_ENABLED') === 'true' && Boolean(Deno.env.get('EMPLOYEE_EMAIL_APP_ORIGIN')) });

    if (body.action === 'document') {
      const allowed = await admin.rpc('authorise_company_document_view', { _uid: uid, _submission_id: body.submission_id, _path: body.path });
      if (allowed.error || allowed.data !== true) return reply(403, { error: 'You cannot open this document.' });
      const signed = await admin.storage.from('company-verification').createSignedUrl(body.path, 60, { download: true });
      if (signed.error) return reply(404, { error: 'This document is no longer available.' });
      return reply(200, { url: signed.data.signedUrl });
    }

    if (body.action === 'officers') {
      const role = await admin.rpc('has_role', { _user_id: uid, _role: 'admin' });
      if (role.error || role.data !== true) return reply(403, { error: 'Platform administrator access required.' });
    }
    const claim = await admin.rpc('claim_registry_lookup', { _uid: uid });
    if (claim.error) return reply(503, { error: 'Company search is unavailable. Please try again.' });
    if (claim.data !== true) return reply(429, { error: 'Too many searches. Please wait a few minutes.' });

    if (body.action === 'search') {
      const number = normaliseNumber(body.query);
      if (number) {
        try { return reply(200, { results: [toProfile(await registry(`/company/${number}`))] }); }
        catch (e) { if (!(e instanceof RegistryError) || e.status !== 404) throw e; }
      }
      const found = await registry(`/search/companies?q=${encodeURIComponent(body.query)}&items_per_page=10`);
      return reply(200, { results: (found.items ?? []).map(toSearchResult) });
    }

    const number = normaliseNumber(body.company_number);
    if (!number) return reply(400, { error: 'Enter a valid company number.' });
    if (body.action === 'officers') {
      const data = await registry(`/company/${number}/officers?items_per_page=50`);
      return reply(200, { officers: (data.items ?? []).filter((o: { resigned_on?: string }) => !o.resigned_on).map(toOfficer) });
    }
    const profile = { ...toProfile(await registry(`/company/${number}`)), checked_at: new Date().toISOString() };
    const saved = await admin.rpc('set_company_registry_snapshot', { _uid: uid, _submission_id: body.submission_id, _snapshot: profile });
    if (saved.error || saved.data !== true) return reply(403, { error: 'This application cannot be updated.' });
    return reply(200, { profile });
  } catch (e) {
    if (e instanceof RegistryError) return reply(e.status, { error: e.message });
    console.error('company-verification failed', e instanceof Error ? e.message : e);
    return reply(502, { error: 'This request could not be completed. Please try again.' });
  }
});
