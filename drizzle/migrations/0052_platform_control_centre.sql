ALTER TABLE public.safety_reports DROP CONSTRAINT IF EXISTS safety_reports_reason_check;
ALTER TABLE public.safety_reports ADD CONSTRAINT safety_reports_reason_check CHECK (reason IN ('misleading','unpaid_work','discrimination','harassment','unsafe_tasks','safeguarding','payment','privacy','retaliation','other','fake_opportunity','fraudulent_verification','account_abuse','technical'));

CREATE OR REPLACE FUNCTION public.admin_action_queue() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(q ORDER BY (q->>'rank')::int, q->>'created_at') FROM (
    SELECT jsonb_build_object('kind','safety_report','id',s.id,'title',initcap(replace(s.reason,'_',' '))||' · '||s.subject_type,
      'urgency',CASE WHEN s.priority='urgent' OR s.urgent OR s.status='escalated' THEN 'urgent' WHEN s.reason IN ('safeguarding','harassment','unsafe_tasks') THEN 'high' ELSE 'normal' END,
      'rank',CASE WHEN s.priority='urgent' OR s.urgent OR s.status='escalated' THEN 0 WHEN s.reason IN ('safeguarding','harassment','unsafe_tasks') THEN 1 ELSE 3 END,
      'status',s.status,'created_at',s.created_at,'link','/admin/safety','assigned',s.assigned_to IS NOT NULL,
      'investigation',s.subject_type IN ('seeker','employee','employer')) q
      FROM safety_reports s WHERE s.status NOT IN ('resolved','dismissed')
    UNION ALL SELECT jsonb_build_object('kind','company_verification','id',c.id,'title',coalesce(nullif(c.trading_name,''),c.legal_name),'urgency','normal','rank',2,'status',c.status,'created_at',c.submitted_at,'link','/admin/companies')
      FROM company_registration_submissions c WHERE c.status='pending'
    UNION ALL SELECT jsonb_build_object('kind','opportunity_review','id',r.id,'title',coalesce(j.title,'Opportunity'),'urgency',CASE WHEN coalesce(array_length(j.safety_flags,1),0)>0 THEN 'high' ELSE 'normal' END,'rank',CASE WHEN coalesce(array_length(j.safety_flags,1),0)>0 THEN 1 ELSE 2 END,'status','pending platform review','created_at',coalesce(r.reviewed_at,r.created_at),'link','/admin/opportunities','flagged',coalesce(array_length(j.safety_flags,1),0)>0)
      FROM job_publication_requests r JOIN jobs j ON j.id=r.job_id WHERE r.platform_review_required AND r.platform_status='pending'
    UNION ALL SELECT jsonb_build_object('kind','placement_dispute','id',p.id,'title','Disputed placement','urgency','high','rank',1,'status','disputed','created_at',coalesce(p.disputed_at,p.updated_at),'link','/admin/oversight')
      FROM placements p WHERE p.status='disputed'
    UNION ALL SELECT jsonb_build_object('kind','message_report','id',m.id,'title','Message report · '||m.reason,'urgency',CASE WHEN m.reason='safeguarding' THEN 'high' ELSE 'normal' END,'rank',CASE WHEN m.reason='safeguarding' THEN 1 ELSE 3 END,'status',m.status,'created_at',m.created_at,'link','/moderation/references')
      FROM message_reports m WHERE m.status IN ('open','pending')
    UNION ALL SELECT jsonb_build_object('kind','reference_report','id',x.id,'title','Reference report','urgency','normal','rank',3,'status',x.status,'created_at',x.created_at,'link','/moderation/references')
      FROM reference_reports x WHERE x.status IN ('open','pending')
    UNION ALL SELECT jsonb_build_object('kind','skill_report','id',x.id,'title','Skill dispute','urgency','normal','rank',3,'status',x.status,'created_at',x.created_at,'link','/moderation/references')
      FROM skill_reports x WHERE x.status IN ('open','pending')
    UNION ALL SELECT jsonb_build_object('kind','portfolio_removal','id',x.id,'title','Portfolio removal request','urgency','normal','rank',3,'status',x.status,'created_at',x.created_at,'link','/moderation/references')
      FROM portfolio_removal_requests x WHERE x.status IN ('open','pending')
  ) s(q)), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.admin_platform_stats(_days integer DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE since timestamptz := CASE WHEN _days IS NULL THEN '-infinity'::timestamptz ELSE now() - make_interval(days => _days) END; apps bigint; plc bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  IF _days IS NOT NULL AND _days NOT IN (7,30,90) THEN RAISE EXCEPTION 'Choose 7, 30, 90 days or all time'; END IF;
  SELECT count(*) INTO apps FROM applications WHERE created_at >= since;
  SELECT count(*) INTO plc FROM placements p JOIN applications a ON a.id=p.application_id WHERE a.created_at >= since;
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
      SELECT w, (SELECT count(*) FROM auth.users u WHERE date_trunc('week',u.created_at)=w) ac, (SELECT count(*) FROM applications a WHERE date_trunc('week',a.created_at)=w) ap
      FROM generate_series(date_trunc('week', greatest(coalesce(nullif(since,'-infinity'::timestamptz),(SELECT min(created_at) FROM auth.users)), now()-interval '2 years')), date_trunc('week',now()), interval '1 week') w) g)
  );
END $$;

CREATE OR REPLACE FUNCTION public.admin_oversight() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN jsonb_build_object('generated_at', now(),
    'jobs_by_status', (SELECT coalesce(jsonb_object_agg(status,n),'{}') FROM (SELECT status,count(*) n FROM jobs GROUP BY status) x),
    'placements_by_status', (SELECT coalesce(jsonb_object_agg(status,n),'{}') FROM (SELECT status,count(*) n FROM placements GROUP BY status) x),
    'hours_by_status', (SELECT coalesce(jsonb_object_agg(status,m),'{}') FROM (SELECT status,sum(minutes) m FROM hour_entries GROUP BY status) x),
    'listings', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',j.id,'title',j.title,'company',j.company,'status',j.status,'created_at',j.created_at,'flags',coalesce(j.safety_flags,'{}')) ORDER BY j.created_at DESC),'[]') FROM (SELECT * FROM jobs WHERE status<>'draft' ORDER BY created_at DESC LIMIT 200) j),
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
    'pending_email_challenges', (SELECT count(*) FROM employee_email_challenges),
    'db_ms', round((extract(epoch FROM clock_timestamp()-t0)*1000)::numeric,1));
END $$;

CREATE OR REPLACE FUNCTION public.admin_assign_safety_report(_report_id uuid, _assignee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r safety_reports;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  IF NOT (public.has_role(_assignee,'admin') OR public.has_role(_assignee,'moderator')) THEN RAISE EXCEPTION 'Assign only to an administrator or moderator'; END IF;
  SELECT * INTO r FROM safety_reports WHERE id=_report_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Report not found'; END IF;
  IF r.reporter_id=_assignee THEN RAISE EXCEPTION 'A reporter cannot investigate their own report'; END IF;
  IF r.assigned_to IS NOT DISTINCT FROM _assignee THEN RETURN; END IF;
  UPDATE safety_reports SET assigned_to=_assignee, updated_at=now() WHERE id=r.id;
  INSERT INTO safety_report_events(report_id,actor_id,action,from_status,to_status,note) VALUES(r.id,uid,'assign',r.status,r.status,'Assigned to '||coalesce((SELECT full_name FROM profiles WHERE user_id=_assignee),'reviewer'));
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_reviewers() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('user_id',r.user_id,'name',coalesce(p.full_name,'Reviewer'))),'[]') FROM user_roles r LEFT JOIN profiles p ON p.user_id=r.user_id WHERE r.role IN ('admin','moderator'));
END $$;

DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['admin_action_queue()','admin_platform_stats(integer)','admin_oversight()','admin_diagnostics()','admin_assign_safety_report(uuid,uuid)','admin_list_reviewers()'] LOOP
  EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM public, anon', f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
END LOOP; END $$;