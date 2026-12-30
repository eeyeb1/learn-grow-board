CREATE TABLE public.admin_password_reset_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_password_reset_events TO service_role;
REVOKE ALL ON public.admin_password_reset_events FROM anon, authenticated;
ALTER TABLE public.admin_password_reset_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX admin_password_reset_events_target_idx ON public.admin_password_reset_events (target_user_id, created_at DESC);
CREATE INDEX admin_password_reset_events_actor_idx ON public.admin_password_reset_events (actor_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.guard_admin_password_reset_events()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Password reset audit events are append-only';
END;
$function$;

CREATE TRIGGER admin_password_reset_events_append_only
BEFORE UPDATE OR DELETE ON public.admin_password_reset_events
FOR EACH ROW EXECUTE FUNCTION public.guard_admin_password_reset_events();

CREATE OR REPLACE FUNCTION public.admin_audit_log(_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]') INTO r FROM (
    SELECT * FROM (
      SELECT 'company_review' AS area, crr.id, crr.created_at, crr.reviewer_id AS actor_id, crr.action, coalesce(nullif(s.trading_name,''), s.legal_name) AS target, s.id::text AS target_id, crr.private_notes AS note FROM company_registration_reviews crr JOIN company_registration_submissions s ON s.id=crr.submission_id
      UNION ALL SELECT 'opportunity', e.id, e.created_at, e.actor_id, e.action, j.title, j.id::text, e.note FROM job_review_events e JOIN jobs j ON j.id=e.job_id WHERE e.actor_role='platform_admin'
      UNION ALL SELECT 'safety_report', e.id, e.created_at, e.actor_id, e.action, 'Report '||upper(left(e.report_id::text,8)), e.report_id::text, e.note FROM safety_report_events e WHERE e.actor_id IS NOT NULL
      UNION ALL SELECT 'account', a.id, a.created_at, a.actor_id, a.action, coalesce(p.full_name, p.email, 'Account'), a.user_id::text, a.reason FROM account_suspensions a LEFT JOIN profiles p ON p.user_id=a.user_id
      UNION ALL SELECT 'account', r.id, r.created_at, r.actor_id, 'password_reset_sent', coalesce(p.full_name, p.email, 'Account'), r.target_user_id::text, 'Recovery email sent; no password was viewed or changed by the administrator.' FROM admin_password_reset_events r LEFT JOIN profiles p ON p.user_id=r.target_user_id
      UNION ALL SELECT 'admin_recovery', c.id, c.created_at, c.platform_admin_id, 'appointed_admin', 'Company '||upper(left(c.company_id::text,8)), c.company_id::text, c.authority_evidence FROM company_admin_recoveries c
    ) u ORDER BY created_at DESC LIMIT least(greatest(coalesce(_limit,200),1),500)
  ) x;
  SELECT coalesce(jsonb_agg(e || jsonb_build_object('actor_name', coalesce(p.full_name,p.email,'System')) ORDER BY (e->>'created_at') DESC),'[]') INTO r
    FROM jsonb_array_elements(r) e LEFT JOIN profiles p ON p.user_id = (e->>'actor_id')::uuid;
  RETURN r;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_audit_log(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(integer) TO authenticated;