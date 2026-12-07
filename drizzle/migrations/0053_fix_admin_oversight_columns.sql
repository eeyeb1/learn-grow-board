CREATE OR REPLACE FUNCTION public.admin_oversight() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN jsonb_build_object('generated_at', now(),
    'jobs_by_status', (SELECT coalesce(jsonb_object_agg(status,n),'{}') FROM (SELECT status,count(*) n FROM jobs GROUP BY status) x),
    'placements_by_status', (SELECT coalesce(jsonb_object_agg(status,n),'{}') FROM (SELECT status,count(*) n FROM placements GROUP BY status) x),
    'hours_by_status', (SELECT coalesce(jsonb_object_agg(status,m),'{}') FROM (SELECT status,sum(minutes) m FROM hour_entries GROUP BY status) x),
    'listings', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',j.id,'title',j.title,'company',c.company_name,'status',j.status,'created_at',j.created_at,'expires_at',j.expires_at,'flags',coalesce(j.safety_flags,'{}')) ORDER BY j.created_at DESC),'[]') FROM (SELECT * FROM jobs WHERE status<>'draft' ORDER BY created_at DESC LIMIT 200) j LEFT JOIN company_profiles c ON c.id=j.company_id),
    'disputed', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'company',c.company_name,'reason',p.dispute_reason,'disputed_at',p.disputed_at)),'[]') FROM placements p LEFT JOIN company_profiles c ON c.id=p.company_id WHERE p.status='disputed'),
    'open_verification_reports', (SELECT count(*) FROM safety_reports WHERE reason='fraudulent_verification' AND status NOT IN ('resolved','dismissed'))
      + (SELECT count(*) FROM skill_reports WHERE status IN ('open','pending')) + (SELECT count(*) FROM reference_reports WHERE status IN ('open','pending'))
  );
END $$;

CREATE OR REPLACE FUNCTION public.admin_diagnostics() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE t0 timestamptz := clock_timestamp();
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN jsonb_build_object('checked_at', now(),
    'admins', (SELECT count(*) FROM user_roles WHERE role='admin'),
    'moderators', (SELECT count(*) FROM user_roles WHERE role='moderator'),
    'companies_without_admin', (SELECT count(*) FROM company_verifications v WHERE v.status='verified' AND NOT EXISTS(SELECT 1 FROM company_memberships m WHERE m.company_id=v.company_id AND m.role='company_admin' AND m.status='approved')),
    'stale_pending_companies', (SELECT count(*) FROM company_registration_submissions WHERE status='pending' AND submitted_at < now()-interval '7 days'),
    'stale_hour_reviews', (SELECT count(*) FROM hour_entries WHERE status='pending' AND created_at < now()-interval '14 days'),
    'placements_without_supervisor', (SELECT count(*) FROM placements WHERE status IN ('upcoming','active') AND supervisor_id IS NULL),
    'pending_email_challenges', (SELECT count(*) FROM employee_email_challenges WHERE consumed_at IS NULL AND invalidated_at IS NULL AND expires_at > now()),
    'db_ms', round((extract(epoch FROM clock_timestamp()-t0)*1000)::numeric,1));
END $$;