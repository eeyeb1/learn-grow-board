-- Re-approving an established administrator must work when the company has several administrators.
CREATE OR REPLACE FUNCTION public.review_company_registration(_submission_id uuid, _decision text, _legitimacy_evidence text, _authority_evidence text, _notes text, _message text, _company_id uuid DEFAULT NULL::uuid, _domains text[] DEFAULT '{}'::text[], _authority_method text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid:=auth.uid(); s company_registration_submissions%ROWTYPE; cid uuid; rev uuid; d text; candidate_count integer; confirmed timestamptz; current_email text;
BEGIN
 IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
 SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found'; END IF;
 IF s.status='draft' THEN RAISE EXCEPTION 'Registration not found'; END IF;
 IF uid=s.user_id THEN RAISE EXCEPTION 'You cannot review your own company registration'; END IF;
 IF _decision IS NULL OR _decision NOT IN ('note','verified','rejected','suspended','reverification_required','appeal_declined') OR length(btrim(coalesce(_notes,''))) NOT BETWEEN 5 AND 5000 OR length(coalesce(_legitimacy_evidence,''))>5000 OR length(coalesce(_authority_evidence,''))>5000 OR length(coalesce(_message,''))>1000 OR coalesce(cardinality(_domains),0)>10 THEN RAISE EXCEPTION 'Enter valid private review notes'; END IF;
 IF _decision<>'note' AND length(btrim(coalesce(_message,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Enter an applicant-safe decision message'; END IF;
 IF _decision='rejected' AND s.status<>'pending' THEN RAISE EXCEPTION 'Only pending registrations can be rejected'; END IF;
 IF _decision='suspended' AND s.status<>'verified' THEN RAISE EXCEPTION 'Only an approved registration can be suspended'; END IF;
 IF _decision='reverification_required' AND s.status<>'verified' THEN RAISE EXCEPTION 'Only a verified company can be asked to reverify'; END IF;
 IF _decision='appeal_declined' AND NOT (s.status='suspended' AND s.appeal_open) THEN RAISE EXCEPTION 'There is no open appeal to decline'; END IF;
 IF _decision='rejected' AND s.company_id IS NOT NULL AND public.company_is_verified(s.company_id) THEN RAISE EXCEPTION 'Suspend or request reverification of an established company instead'; END IF;
 cid:=s.company_id;
 IF _decision='verified' THEN
 IF s.status NOT IN ('pending','suspended') THEN RAISE EXCEPTION 'This registration has already been decided'; END IF;
 IF length(btrim(coalesce(_legitimacy_evidence,'')))<20 OR length(btrim(coalesce(_authority_evidence,'')))<20 THEN RAISE EXCEPTION 'Document separate company legitimacy and applicant authority evidence; email, domain or registry records alone are insufficient'; END IF;
 IF _authority_method IS NULL THEN RAISE EXCEPTION 'Choose how the applicant''s authority was independently verified'; END IF;
 IF s.organisation_type IS NULL OR s.safety_details='{}'::jsonb THEN RAISE EXCEPTION 'This application is missing the authority and safety sections. Request more information so the applicant can complete them'; END IF;
 SELECT email_confirmed_at,email INTO confirmed,current_email FROM auth.users WHERE id=s.user_id;
 IF confirmed IS NULL OR (lower(current_email) IS DISTINCT FROM lower(s.work_email) AND NOT EXISTS(SELECT 1 FROM employee_identities e WHERE e.user_id=s.user_id AND e.work_email=lower(s.work_email) AND e.work_email_verified_at IS NOT NULL)) THEN RAISE EXCEPTION 'Applicant must still control the verified submitted email'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('company-registration-review',0));
 IF s.company_id IS NOT NULL AND _company_id IS DISTINCT FROM s.company_id THEN RAISE EXCEPTION 'Restoration must use the original company'; END IF;
 cid:=_company_id;
 IF cid IS NULL THEN
 SELECT count(*) INTO candidate_count FROM company_profiles c WHERE c.user_id=s.user_id OR lower(c.company_name)=lower(s.legal_name) OR (s.trading_name<>'' AND lower(c.company_name)=lower(s.trading_name)) OR (s.website<>'' AND lower(regexp_replace(coalesce(c.company_website,''),'/+$',''))=lower(regexp_replace(s.website,'/+$',''))) OR EXISTS(SELECT 1 FROM company_registration_submissions prior WHERE prior.company_id=c.id AND prior.status NOT IN ('draft','rejected') AND (lower(prior.legal_name)=lower(s.legal_name) OR (s.registration_identifier<>'' AND lower(prior.registration_identifier)=lower(s.registration_identifier))));
 IF candidate_count>0 THEN RAISE EXCEPTION 'A possible existing company was found. Select the canonical company rather than creating a duplicate'; END IF;
 INSERT INTO company_profiles(user_id,company_name,company_website,industry) VALUES(s.user_id,coalesce(nullif(s.trading_name,''),s.legal_name),s.website,s.industry) RETURNING id INTO cid;
 ELSE
 PERFORM 1 FROM company_profiles WHERE id=cid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Select an existing company'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM company_memberships WHERE company_id=cid AND role='company_admin' AND status='approved' AND user_id<>s.user_id) AND NOT (s.company_id IS NOT NULL AND cid=s.company_id AND EXISTS(SELECT 1 FROM company_memberships own WHERE own.company_id=cid AND own.user_id=s.user_id AND own.role='company_admin' AND own.status='approved')) THEN RAISE EXCEPTION 'An authorised administrator already exists. Registration cannot replace or add an administrator'; END IF;
 IF EXISTS(SELECT 1 FROM company_registration_submissions WHERE company_id=cid AND user_id<>s.user_id AND status IN ('verified','suspended','reverification_required')) THEN RAISE EXCEPTION 'This company has already been claimed and reviewed; do not transfer its administrator'; END IF;
 IF EXISTS(SELECT 1 FROM company_verifications v WHERE v.company_id=cid AND v.status IN ('verified','suspended','reverification_required')) AND NOT EXISTS(SELECT 1 FROM company_memberships m WHERE m.company_id=cid AND m.user_id=s.user_id AND m.role='company_admin' AND m.status='approved') THEN RAISE EXCEPTION 'An established company requires a separate administrator recovery process'; END IF;
 FOREACH d IN ARRAY coalesce(_domains,'{}') LOOP
 IF d IS NULL OR d<>lower(btrim(d)) OR NOT public.company_domain_match_allowed(d) THEN RAISE EXCEPTION 'Consumer or disposable domains cannot be approved for automatic matching. Use manual membership approval'; END IF;
 IF EXISTS(SELECT 1 FROM company_domains WHERE domain=d AND company_id<>cid) THEN RAISE EXCEPTION 'Domain is already assigned to another company'; END IF;
 END LOOP;
 INSERT INTO company_verifications(company_id,status,reviewed_by,reviewed_at) VALUES(cid,'verified',uid,now()) ON CONFLICT(company_id) DO UPDATE SET status='verified',reviewed_by=uid,reviewed_at=now();
 INSERT INTO company_memberships(company_id,user_id,role,status,manage_placements,approved_by,approved_at) VALUES(cid,s.user_id,'company_admin','approved',true,uid,now()) ON CONFLICT(company_id,user_id) DO UPDATE SET role='company_admin',status='approved',manage_placements=true,approved_by=uid,approved_at=now();
 UPDATE company_domains SET approved=false WHERE company_id=cid;
 FOREACH d IN ARRAY coalesce(_domains,'{}') LOOP
 INSERT INTO company_domains(company_id,domain,approved,approved_by,approved_at) VALUES(cid,d,true,uid,now()) ON CONFLICT(domain) DO UPDATE SET approved=true,approved_by=uid,approved_at=now();
 END LOOP;
 INSERT INTO company_access_requests(user_id,company_id,pathway,status,requested_domain) VALUES(s.user_id,cid,'register','approved',lower(split_part(s.work_email,'@',2))) ON CONFLICT(user_id,company_id,pathway) DO UPDATE SET status='approved';
 ELSIF _decision='suspended' THEN
 UPDATE company_verifications SET status='suspended',reviewed_by=uid,reviewed_at=now() WHERE company_id=cid;
 UPDATE company_domains SET approved=false WHERE company_id=cid;
 ELSIF _decision='reverification_required' THEN
 UPDATE company_verifications SET status='reverification_required',reviewed_by=uid,reviewed_at=now() WHERE company_id=cid;
 END IF;
 INSERT INTO company_registration_reviews(submission_id,company_id,reviewer_id,action,legitimacy_evidence,authority_evidence,private_notes,applicant_message,approved_domains,authority_method,submission_version) VALUES(s.id,cid,uid,_decision,coalesce(_legitimacy_evidence,''),coalesce(_authority_evidence,''),_notes,coalesce(_message,''),coalesce(_domains,'{}'),CASE WHEN _decision='verified' THEN _authority_method END,s.submission_version) RETURNING id INTO rev;
 IF _decision<>'note' THEN
 UPDATE company_registration_submissions SET company_id=cid,status=CASE WHEN _decision='appeal_declined' THEN s.status ELSE _decision END,appeal_open=false,updated_at=now(),decision_message=_message,reviewed_by=uid,reviewed_at=now() WHERE id=s.id;
 PERFORM public._notify(s.user_id,'company','company-review:'||rev::text,'Company registration update','Your company access status has changed.',_message,CASE WHEN _decision='verified' THEN '/employer/dashboard?company='||cid::text ELSE '/employer/verification?application='||s.id::text END);
 END IF;
 RETURN rev;
END $function$;
