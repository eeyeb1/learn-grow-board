CREATE OR REPLACE FUNCTION public._company_permission_impl(_company_id uuid, _uid uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
SELECT EXISTS(SELECT 1 FROM company_memberships m JOIN company_verifications v ON v.company_id=m.company_id JOIN auth.users u ON u.id=m.user_id LEFT JOIN company_staff_scopes s ON s.company_id=m.company_id AND s.user_id=m.user_id WHERE m.company_id=_company_id AND m.user_id=_uid AND u.email_confirmed_at IS NOT NULL AND m.status='approved' AND v.status='verified' AND (m.role='company_admin' OR EXISTS(SELECT 1 FROM employee_identities e WHERE e.user_id=_uid AND e.work_email_verified_at IS NOT NULL AND e.work_email=m.approved_work_email AND (NOT m.domain_bound OR public.employee_domain_company(e.work_email)=m.company_id))) AND CASE _permission WHEN 'admin' THEN m.role='company_admin' WHEN 'member' THEN true WHEN 'draft' THEN m.role='company_admin' OR 'draft'=ANY(s.permissions) WHEN 'placements' THEN m.role='company_admin' OR EXISTS(SELECT 1 FROM company_resource_assignments a WHERE a.company_id=m.company_id AND a.user_id=m.user_id AND a.placement_id IS NOT NULL AND 'manage'=ANY(a.permissions) AND s.scope IN ('supervisor','approved_employee')) ELSE false END)
$f$;
REVOKE EXECUTE ON FUNCTION public._company_permission_impl(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._company_permission_impl(uuid,uuid,text) TO service_role;

DO $d$
DECLARE r record; def text;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.proname NOT IN ('company_permission','_company_permission_impl')
      AND p.prosrc ~ '(^|[^_a-z.])(public\.)?company_permission\('
  LOOP
    def := pg_get_functiondef(r.oid);
    def := regexp_replace(def, '(?<![_a-z])(public\.)?company_permission\(', 'public._company_permission_impl(', 'g');
    EXECUTE def;
  END LOOP;
END $d$;

CREATE OR REPLACE FUNCTION public.company_permission(_company_id uuid, _uid uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT _uid IS NOT NULL AND _uid = auth.uid() AND public._company_permission_impl(_company_id, _uid, _permission)
$f$;

CREATE OR REPLACE FUNCTION public.company_profile_visible(_company_id uuid, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = _company_id AND j.status = 'active')
    OR (_uid IS NOT NULL AND _uid = auth.uid() AND (
      EXISTS (SELECT 1 FROM public.company_profiles c WHERE c.id = _company_id AND c.user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.company_memberships m WHERE m.company_id = _company_id AND m.user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id::text = a.job_id WHERE j.company_id = _company_id AND a.user_id = _uid)
      OR public.has_role(_uid, 'admin')));
$f$;