CREATE OR REPLACE FUNCTION public.admin_platform_stats(_days integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE since timestamptz := CASE WHEN _days IS NULL THEN '-infinity'::timestamptz ELSE now() - make_interval(days => _days) END; apps bigint; plc bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  IF _days IS NOT NULL AND _days NOT IN (7,30,90) THEN RAISE EXCEPTION 'Choose 7, 30, 90 days or all time'; END IF;
  SELECT count(*) INTO apps FROM applications WHERE submitted_at >= since;
  SELECT count(*) INTO plc FROM placements p JOIN applications a ON a.id=p.application_id WHERE a.submitted_at >= since;
  RETURN jsonb_build_object(
    'generated_at', now(), 'days', _days,
    'total_seekers', (SELECT count(*) FROM profiles WHERE coalesce(user_type,'applicant')<>'company'),
    'new_accounts', (SELECT count(*) FROM auth.users WHERE created_at >= since),
    'verified_companies', (SELECT count(*) FROM company_verifications WHERE status='verified'),
    'published_opportunities', (SELECT count(*) FROM jobs WHERE status='active'),
    'applications', apps, 'placements_from_applications', plc,
    'conversion_rate', CASE WHEN apps=0 THEN NULL ELSE round(plc::numeric*100/apps,1) END,
    'active_placements', (SELECT count(*) FROM placements WHERE status='active'),
    'completed_placements', (SELECT count(*) FROM placements WHERE status='completed' AND coalesce(completed_at,updated_at) >= since),
    'approved_minutes', (SELECT coalesce(sum(minutes),0) FROM hour_entries WHERE status='approved' AND coalesce(reviewed_at,created_at) >= since),
    'verification_median_hours', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM reviewed_at-submitted_at)/3600))::numeric,1) FROM company_registration_submissions WHERE reviewed_at IS NOT NULL AND reviewed_at >= since),
    'verification_reviewed', (SELECT count(*) FROM company_registration_submissions WHERE reviewed_at IS NOT NULL AND reviewed_at >= since),
    'outstanding_safety_reports', (SELECT count(*) FROM safety_reports WHERE status NOT IN ('resolved','dismissed')),
    'growth', (SELECT coalesce(jsonb_agg(jsonb_build_object('week',w,'accounts',ac,'applications',ap) ORDER BY w),'[]') FROM (
      SELECT w, (SELECT count(*) FROM auth.users u WHERE date_trunc('week',u.created_at)=w) ac, (SELECT count(*) FROM applications a WHERE date_trunc('week',a.submitted_at)=w) ap
      FROM generate_series(date_trunc('week', greatest(coalesce(nullif(since,'-infinity'::timestamptz),(SELECT min(created_at) FROM auth.users)), now()-interval '2 years')), date_trunc('week',now()), interval '1 week') w) g)
  );
END $$;