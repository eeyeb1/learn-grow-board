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
    'recent_activity', public.admin_audit_log(8)
  );
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_overview() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;