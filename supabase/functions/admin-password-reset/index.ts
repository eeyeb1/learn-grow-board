import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';

const Body = z.object({
  user_id: z.string().uuid(),
  redirect_to: z.string().url().max(500),
}).strict();

const allowedOrigins = new Set([
  'https://grow-skill-bridge.lovable.app',
  'https://id-preview--14b06358-3904-4cb6-aeb9-daf65201c9b3.lovable.app',
  'http://localhost:8080',
]);

const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

function validRedirect(value: string) {
  try {
    const target = new URL(value);
    return allowedOrigins.has(target.origin) && target.pathname === '/reset-password' && !target.search && !target.hash;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !serviceKey || !anonKey) return reply(503, { error: 'Password reset is unavailable.' });

  const bearer = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!bearer) return reply(401, { error: 'Sign in to continue.' });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return reply(401, { error: 'Your session expired. Sign in again.' });

  const role = await admin.rpc('has_role', { _user_id: auth.user.id, _role: 'admin' });
  if (role.error || role.data !== true) return reply(403, { error: 'Platform administrator access required.' });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply(400, { error: 'Choose an account and use the standard password-reset page.' });
  if (!validRedirect(parsed.data.redirect_to)) return reply(400, { error: 'The password-reset destination is not allowed.' });

  const target = await admin.auth.admin.getUserById(parsed.data.user_id);
  if (target.error || !target.data.user) return reply(404, { error: 'Account not found.' });
  const targetUser = target.data.user;
  if (!targetUser.email) return reply(400, { error: 'This account has no email address for password recovery.' });

  const roles = await admin.from('user_roles').select('role').eq('user_id', targetUser.id);
  if (roles.error) return reply(500, { error: 'The account permissions could not be checked.' });
  if (roles.data.some((r) => r.role === 'admin')) {
    return reply(403, { error: 'Platform administrator accounts must use the normal password recovery page.' });
  }

  const sender = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const sent = await sender.auth.resetPasswordForEmail(targetUser.email, { redirectTo: parsed.data.redirect_to });
  if (sent.error) {
    console.error('admin-password-reset email failed', sent.error.status ?? 'unknown');
    return reply(sent.error.status === 429 ? 429 : 502, {
      error: sent.error.status === 429
        ? 'The email service is temporarily limiting reset requests. Please wait and try again.'
        : 'The reset email could not be sent. Please try again.',
    });
  }

  const audit = await admin.from('admin_password_reset_events').insert({ actor_id: auth.user.id, target_user_id: targetUser.id });
  if (audit.error) {
    console.error('admin-password-reset audit failed', audit.error.code ?? 'unknown');
    return reply(500, { error: 'The reset email was sent, but the audit record could not be saved. Check the audit log before trying again.' });
  }

  return reply(200, { sent: true });
});
