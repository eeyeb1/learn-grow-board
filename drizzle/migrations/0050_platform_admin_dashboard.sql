CREATE TABLE public.account_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('suspended','restored')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.account_suspensions TO service_role;
ALTER TABLE public.account_suspensions ENABLE ROW LEVEL SECURITY;
CREATE INDEX account_suspensions_user_idx ON public.account_suspensions (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.is_account_suspended(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT action='suspended' FROM account_suspensions WHERE user_id=_uid ORDER BY created_at DESC LIMIT 1), false)
$$;
REVOKE EXECUTE ON FUNCTION public.is_account_suspended(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_account_suspended(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.my_account_suspended() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.is_account_suspended(auth.uid()) $$;
REVOKE EXECUTE ON FUNCTION public.my_account_suspended() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_account_suspended() TO authenticated;

CREATE POLICY "Suspended accounts cannot apply" ON public.applications AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_account_suspended((select auth.uid())));
CREATE POLICY "Suspended accounts cannot log hours" ON public.hour_entries AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_account_suspended((select auth.uid())));
CREATE POLICY "Suspended accounts cannot edit hours" ON public.hour_entries AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT public.is_account_suspended((select auth.uid())));
CREATE POLICY "Suspended accounts cannot create listings" ON public.jobs AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT public.is_account_suspended((select auth.uid())));
CREATE POLICY "Suspended accounts cannot edit listings" ON public.jobs AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT public.is_account_suspended((select auth.uid())));

CREATE OR REPLACE FUNCTION public.admin_set_account_suspension(_user_id uuid, _suspend boolean, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); cur boolean;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  IF _user_id = uid THEN RAISE EXCEPTION 'You cannot change your own account status'; END IF;
  IF public.has_role(_user_id,'admin') THEN RAISE EXCEPTION 'Platform administrator accounts cannot be suspended here'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=_user_id) THEN RAISE EXCEPTION 'Account not found'; END IF;
  IF length(btrim(coalesce(_reason,''))) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Record a reason of at least 10 characters'; END IF;
  cur := public.is_account_suspended(_user_id);
  IF cur = _suspend THEN RAISE EXCEPTION 'The account is already %', CASE WHEN _suspend THEN 'suspended' ELSE 'active' END; END IF;
  INSERT INTO account_suspensions(user_id,action,reason,actor_id) VALUES (_user_id, CASE WHEN _suspend THEN 'suspended' ELSE 'restored' END, btrim(_reason), uid);
  PERFORM public._notify(_user_id,'company','account-status:'||_user_id||':'||extract(epoch FROM now())::bigint,
    CASE WHEN _suspend THEN 'Account restricted' ELSE 'Account restored' END,
    'Your account status has changed.',
    CASE WHEN _suspend THEN 'A platform administrator has restricted some account actions following a review. Contact support if you believe this is a mistake.' ELSE 'Your account restrictions have been lifted.' END,
    '/settings');
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_account_suspension(uuid,boolean,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_account_suspension(uuid,boolean,text) TO authenticated;

ALTER TABLE public.company_registration_reviews DROP CONSTRAINT IF EXISTS company_registration_reviews_action_check;
ALTER TABLE public.company_registration_reviews ADD CONSTRAINT company_registration_reviews_action_check CHECK (action IN ('note','verified','rejected','suspended','info_requested'));

CREATE OR REPLACE FUNCTION public.admin_request_company_info(_submission_id uuid, _message text, _notes text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s company_registration_submissions%ROWTYPE;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found'; END IF;
  IF s.user_id = uid THEN RAISE EXCEPTION 'You cannot review your own company registration'; END IF;
  IF s.status <> 'pending' THEN RAISE EXCEPTION 'Only pending registrations can be asked for more information'; END IF;
  IF length(btrim(coalesce(_message,''))) NOT BETWEEN 10 AND 1000 OR length(btrim(coalesce(_notes,''))) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Enter an applicant message (10+ characters) and private notes'; END IF;
  INSERT INTO company_registration_reviews(submission_id,company_id,reviewer_id,action,private_notes,applicant_message)
    VALUES (s.id, s.company_id, uid, 'info_requested', btrim(_notes), btrim(_message));
  UPDATE company_registration_submissions SET decision_message = btrim(_message) WHERE id = s.id;
  PERFORM public._notify(s.user_id,'company','company-info:'||s.id||':'||extract(epoch FROM now())::bigint,
    'More information needed','Your company registration needs more information.', btrim(_message), '/employer/status');
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_request_company_info(uuid,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_request_company_info(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_audit_log(_limit integer DEFAULT 200) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]') INTO r FROM (
    SELECT * FROM (
      SELECT 'company_review' AS area, crr.id, crr.created_at, crr.reviewer_id AS actor_id, crr.action, coalesce(s.trading_name, s.legal_name) AS target, s.id::text AS target_id, crr.private_notes AS note FROM company_registration_reviews crr JOIN company_registration_submissions s ON s.id=crr.submission_id
      UNION ALL SELECT 'opportunity', e.id, e.created_at, e.actor_id, e.action, j.title, j.id::text, e.note FROM job_review_events e JOIN jobs j ON j.id=e.job_id WHERE e.actor_role='platform_admin'
      UNION ALL SELECT 'safety_report', e.id, e.created_at, e.actor_id, e.action, 'Report '||upper(left(e.report_id::text,8)), e.report_id::text, e.note FROM safety_report_events e WHERE e.actor_id IS NOT NULL
      UNION ALL SELECT 'account', a.id, a.created_at, a.actor_id, a.action, coalesce(p.full_name, p.email, 'Account'), a.user_id::text, a.reason FROM account_suspensions a LEFT JOIN profiles p ON p.user_id=a.user_id
      UNION ALL SELECT 'admin_recovery', c.id, c.created_at, c.platform_admin_id, 'appointed_admin', 'Company '||upper(left(c.company_id::text,8)), c.company_id::text, c.authority_evidence FROM company_admin_recoveries c
    ) u ORDER BY created_at DESC LIMIT least(greatest(coalesce(_limit,200),1),500)
  ) x;
  SELECT coalesce(jsonb_agg(e || jsonb_build_object('actor_name', coalesce(p.full_name,p.email,'System')) ORDER BY (e->>'created_at') DESC),'[]') INTO r
    FROM jsonb_array_elements(r) e LEFT JOIN profiles p ON p.user_id = (e->>'actor_id')::uuid;
  RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_audit_log(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN jsonb_build_object(
    'pending_companies', (SELECT count(*) FROM company_registration_submissions WHERE status='pending'),
    'open_safety_reports', (SELECT count(*) FROM safety_reports WHERE status NOT IN ('resolved','dismissed')),
    'urgent_safety_reports', (SELECT count(*) FROM safety_reports WHERE priority='urgent' AND status NOT IN ('resolved','dismissed')),
    'open_other_reports', (SELECT count(*) FROM message_reports WHERE status IN ('open','pending')) + (SELECT count(*) FROM reference_reports WHERE status IN ('open','pending')),
    'opportunities_awaiting', (SELECT count(*) FROM job_publication_requests WHERE platform_review_required AND platform_status='pending'),
    'registered_seekers', (SELECT count(*) FROM profiles WHERE coalesce(user_type,'applicant') <> 'company'),
    'total_accounts', (SELECT count(*) FROM auth.users),
    'verified_companies', (SELECT count(*) FROM company_verifications WHERE status='verified'),
    'published_opportunities', (SELECT count(*) FROM jobs WHERE status='active'),
    'active_placements', (SELECT count(*) FROM placements WHERE status='active'),
    'verified_minutes', (SELECT coalesce(sum(minutes),0) FROM hour_entries WHERE status='approved'),
    'suspended_accounts', (SELECT count(*) FROM (SELECT DISTINCT ON (user_id) action FROM account_suspensions ORDER BY user_id, created_at DESC) s WHERE action='suspended'),
    'recent_activity', (SELECT coalesce(jsonb_agg(e), '[]') FROM (SELECT e FROM jsonb_array_elements(public.admin_audit_log(8)) e) q)
  );
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_overview() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_search_users(_q text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q text := lower(btrim(coalesce(_q,''))); r jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  IF length(q) > 200 THEN RAISE EXCEPTION 'Search is too long'; END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'created_at' DESC), '[]') INTO r FROM (
    SELECT jsonb_build_object(
      'user_id', u.id, 'email', u.email, 'full_name', p.full_name, 'user_type', coalesce(p.user_type,'applicant'),
      'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at, 'email_confirmed', u.email_confirmed_at IS NOT NULL,
      'roles', (SELECT coalesce(jsonb_agg(role), '[]') FROM user_roles WHERE user_id=u.id),
      'suspended', public.is_account_suspended(u.id),
      'suspension_history', (SELECT coalesce(jsonb_agg(jsonb_build_object('action',a.action,'reason',a.reason,'created_at',a.created_at) ORDER BY a.created_at DESC),'[]') FROM account_suspensions a WHERE a.user_id=u.id),
      'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('company_id',m.company_id,'name',coalesce(cp.company_name,'Company'),'role',m.role,'status',m.status)),'[]') FROM company_memberships m LEFT JOIN company_profiles cp ON cp.id=m.company_id WHERE m.user_id=u.id),
      'applications', (SELECT count(*) FROM applications WHERE user_id=u.id),
      'reports_about', (SELECT count(*) FROM safety_reports WHERE subject_id=u.id)
    ) x
    FROM auth.users u LEFT JOIN profiles p ON p.user_id=u.id
    WHERE q = '' OR lower(coalesce(u.email,'')) LIKE '%'||q||'%' OR lower(coalesce(p.full_name,'')) LIKE '%'||q||'%' OR u.id::text = q
    ORDER BY u.created_at DESC LIMIT 50
  ) s;
  RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_search_users(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_users(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_platform_capabilities() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('admin', public.has_role(auth.uid(),'admin'), 'moderator', public.has_role(auth.uid(),'moderator'))
$$;
REVOKE EXECUTE ON FUNCTION public.my_platform_capabilities() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_platform_capabilities() TO authenticated;