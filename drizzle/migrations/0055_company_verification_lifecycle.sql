-- 1. Lifecycle columns on the existing registration record
ALTER TABLE public.company_registration_submissions DROP CONSTRAINT company_registration_submissions_status_check;
ALTER TABLE public.company_registration_submissions ADD CONSTRAINT company_registration_submissions_status_check CHECK (status IN ('draft','email_pending','pending','action_required','verified','rejected','suspended','reverification_required'));
ALTER TABLE public.company_registration_submissions
 ADD COLUMN draft_data jsonb NOT NULL DEFAULT '{}'::jsonb,
 ADD COLUMN draft_step smallint NOT NULL DEFAULT 0,
 ADD COLUMN organisation_type text CHECK (organisation_type IN ('limited_company','sole_trader','partnership','charity','public_body','other')),
 ADD COLUMN companies_house_number text,
 ADD COLUMN registry_snapshot jsonb,
 ADD COLUMN registry_checked_at timestamptz,
 ADD COLUMN authority_basis text CHECK (authority_basis IN ('director_or_officer','owner','trustee','authorised_representative')),
 ADD COLUMN authority_contact text NOT NULL DEFAULT '',
 ADD COLUMN safety_details jsonb NOT NULL DEFAULT '{}'::jsonb,
 ADD COLUMN safety_flags text[] NOT NULL DEFAULT '{}',
 ADD COLUMN safety_review_status text NOT NULL DEFAULT 'not_provided' CHECK (safety_review_status IN ('not_provided','not_required','pending','cleared','concerns')),
 ADD COLUMN documents jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN submission_version integer NOT NULL DEFAULT 1,
 ADD COLUMN appeal_statement text,
 ADD COLUMN appealed_at timestamptz,
 ADD COLUMN appeal_open boolean NOT NULL DEFAULT false,
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX company_registration_submissions_company_idx ON public.company_registration_submissions(company_id);
CREATE INDEX company_registration_submissions_status_idx ON public.company_registration_submissions(status, submitted_at);
CREATE INDEX company_registration_submissions_number_idx ON public.company_registration_submissions(companies_house_number) WHERE companies_house_number IS NOT NULL;
CREATE UNIQUE INDEX company_registration_one_draft_idx ON public.company_registration_submissions(user_id) WHERE status='draft';
ALTER POLICY "Private company submissions" ON public.company_registration_submissions USING (user_id=(SELECT auth.uid()) OR (status<>'draft' AND (SELECT public.has_role(auth.uid(),'admin'))));

ALTER TABLE public.company_verifications DROP CONSTRAINT company_verifications_status_check;
ALTER TABLE public.company_verifications ADD CONSTRAINT company_verifications_status_check CHECK (status IN ('pending','verified','rejected','suspended','reverification_required'));

ALTER TABLE public.company_registration_reviews DROP CONSTRAINT company_registration_reviews_action_check;
ALTER TABLE public.company_registration_reviews ADD CONSTRAINT company_registration_reviews_action_check CHECK (action IN ('note','verified','rejected','suspended','info_requested','reverification_required','appeal_declined','safety_cleared','safety_concerns'));
ALTER TABLE public.company_registration_reviews ADD COLUMN authority_method text CHECK (authority_method IN ('official_channel_callback','registry_officer_identity','written_authorisation','existing_admin_confirmation','registered_address_letter','other_documented'));
ALTER TABLE public.company_registration_reviews ADD COLUMN submission_version integer;
CREATE INDEX company_registration_reviews_submission_idx ON public.company_registration_reviews(submission_id, created_at DESC);

-- 2. Append-only applicant/system history
CREATE TABLE public.company_registration_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 submission_id uuid NOT NULL REFERENCES public.company_registration_submissions(id),
 actor_id uuid,
 action text NOT NULL,
 from_status text,
 to_status text,
 version integer,
 snapshot jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.company_registration_events TO authenticated;
GRANT ALL ON public.company_registration_events TO service_role;
ALTER TABLE public.company_registration_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX company_registration_events_submission_idx ON public.company_registration_events(submission_id, created_at DESC);
CREATE INDEX company_registration_events_actor_idx ON public.company_registration_events(actor_id, created_at DESC);
CREATE POLICY "Platform administrators read registration history" ON public.company_registration_events FOR SELECT TO authenticated USING ((SELECT public.has_role(auth.uid(),'admin')));
CREATE FUNCTION public.guard_registration_history() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN RAISE EXCEPTION 'Verification history is append-only'; END $$;
CREATE TRIGGER company_registration_events_immutable BEFORE UPDATE OR DELETE ON public.company_registration_events FOR EACH ROW EXECUTE FUNCTION public.guard_registration_history();
CREATE TRIGGER company_registration_reviews_immutable BEFORE UPDATE OR DELETE ON public.company_registration_reviews FOR EACH ROW EXECUTE FUNCTION public.guard_registration_history();

-- 3. Registry lookup throttle (service only)
CREATE TABLE public.registry_lookup_log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.registry_lookup_log TO service_role;
ALTER TABLE public.registry_lookup_log ENABLE ROW LEVEL SECURITY;
CREATE INDEX registry_lookup_log_user_idx ON public.registry_lookup_log(user_id, created_at DESC);
CREATE FUNCTION public.claim_registry_lookup(_uid uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(_uid::text,7));
 DELETE FROM registry_lookup_log WHERE created_at<now()-interval '1 day';
 IF (SELECT count(*) FROM registry_lookup_log WHERE user_id=_uid AND created_at>now()-interval '10 minutes')>=30 THEN RETURN false; END IF;
 INSERT INTO registry_lookup_log(user_id) VALUES(_uid);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.claim_registry_lookup(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_registry_lookup(uuid) TO service_role;

REVOKE ALL ON public.registry_lookup_log FROM anon,authenticated;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.company_registration_submissions,public.company_registration_reviews,public.company_registration_events FROM anon,authenticated;
REVOKE ALL ON public.company_registration_submissions,public.company_registration_reviews,public.company_registration_events FROM anon;

-- 4. Helpers
CREATE FUNCTION public.company_is_verified(_company_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM company_verifications WHERE company_id=_company_id AND status='verified')
$$;
REVOKE ALL ON FUNCTION public.company_is_verified(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_is_verified(uuid) TO anon,authenticated,service_role;
-- Computed field: company_profiles(company_verified) reads the live decision, never a copied flag.
CREATE FUNCTION public.company_verified(c public.company_profiles) RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$ SELECT public.company_is_verified(c.id) $$;
REVOKE ALL ON FUNCTION public.company_verified(public.company_profiles) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_verified(public.company_profiles) TO anon,authenticated,service_role;
CREATE FUNCTION public.normalise_company_number(_n text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT CASE WHEN x ~ '^[0-9]{1,8}$' THEN lpad(x,8,'0') WHEN x ~ '^[A-Z0-9]{2}[0-9]{5}[0-9A-Z]$' THEN x ELSE NULL END FROM (SELECT upper(regexp_replace(coalesce(_n,''),'\s','','g')) x) s
$$;
CREATE FUNCTION public.company_registration_editable(_status text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT _status IN ('draft','email_pending','action_required','rejected','reverification_required') $$;
CREATE FUNCTION public._notify_platform_admins(_key text,_title text,_preview text,_link text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT public._notify(user_id,'company',_key,_title,_preview,NULL,_link) FROM user_roles WHERE role='admin'
$$;
REVOKE ALL ON FUNCTION public._notify_platform_admins(text,text,text,text) FROM PUBLIC,anon,authenticated;

-- 5. Private evidence documents: path is <user>/<submission>/<file>
CREATE FUNCTION public.company_document_access(_path text,_op text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM company_registration_submissions s WHERE s.user_id=auth.uid() AND split_part(_path,'/',1)=s.user_id::text AND split_part(_path,'/',2)=s.id::text
  AND CASE _op
   WHEN 'insert' THEN public.company_registration_editable(s.status) AND _path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/[a-f0-9-]{36}\.(pdf|jpg|png)$' AND (SELECT count(*) FROM storage.objects o WHERE o.bucket_id='company-verification' AND o.name LIKE s.user_id::text||'/'||s.id::text||'/%')<10
   WHEN 'delete' THEN public.company_registration_editable(s.status) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.documents) d WHERE d->>'path'=_path)
   WHEN 'read' THEN true ELSE false END)
$$;
REVOKE ALL ON FUNCTION public.company_document_access(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.company_document_access(text,text) TO authenticated,service_role;
CREATE POLICY "Applicants upload verification documents" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='company-verification' AND public.company_document_access(name,'insert'));
CREATE POLICY "Applicants read own verification documents" ON storage.objects FOR SELECT TO authenticated USING (bucket_id='company-verification' AND public.company_document_access(name,'read'));
CREATE POLICY "Applicants remove unsent verification documents" ON storage.objects FOR DELETE TO authenticated USING (bucket_id='company-verification' AND public.company_document_access(name,'delete'));
-- Service-only: authorises and logs each reviewer view before a short-lived link is issued.
CREATE FUNCTION public.authorise_company_document_view(_uid uuid,_submission_id uuid,_path text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s company_registration_submissions%ROWTYPE;
BEGIN
 SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id;
 IF NOT FOUND OR _path NOT LIKE s.user_id::text||'/'||s.id::text||'/%' THEN RETURN false; END IF;
 IF s.user_id=_uid THEN RETURN true; END IF;
 IF NOT public.has_role(_uid,'admin') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.documents) d WHERE d->>'path'=_path) THEN RETURN false; END IF;
 INSERT INTO company_registration_events(submission_id,actor_id,action,version,snapshot) VALUES(s.id,_uid,'document_viewed',s.submission_version,jsonb_build_object('path',_path));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.authorise_company_document_view(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorise_company_document_view(uuid,uuid,text) TO service_role;
-- Service-only: official registry data is written by the server, never by the applicant.
CREATE FUNCTION public.set_company_registry_snapshot(_uid uuid,_submission_id uuid,_snapshot jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s company_registration_submissions%ROWTYPE;
BEGIN
 SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT ((s.user_id=_uid AND public.company_registration_editable(s.status)) OR (public.has_role(_uid,'admin') AND s.user_id<>_uid AND s.status<>'draft' AND s.companies_house_number=_snapshot->>'company_number')) THEN RETURN false; END IF;
 IF s.user_id=_uid THEN
  UPDATE company_registration_submissions SET draft_data=draft_data||jsonb_build_object('registry',_snapshot),updated_at=now() WHERE id=s.id;
 ELSE
  UPDATE company_registration_submissions SET registry_snapshot=_snapshot,registry_checked_at=now() WHERE id=s.id;
  INSERT INTO company_registration_events(submission_id,actor_id,action,version,snapshot) VALUES(s.id,_uid,'registry_checked',s.submission_version,_snapshot);
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.set_company_registry_snapshot(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_company_registry_snapshot(uuid,uuid,jsonb) TO service_role;

-- 6. Save and continue later
CREATE FUNCTION public.save_company_registration_draft(_id uuid,_data jsonb,_step integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); s company_registration_submissions%ROWTYPE; k text; d jsonb; rid uuid;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to continue'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=uid AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Verify your account email before registering a company'; END IF;
 IF public.is_account_suspended(uid) THEN RAISE EXCEPTION 'This account is suspended'; END IF;
 IF jsonb_typeof(_data) IS DISTINCT FROM 'object' OR length(_data::text)>40000 OR coalesce(_step,-1) NOT BETWEEN 0 AND 4 THEN RAISE EXCEPTION 'Invalid application details'; END IF;
 _data:=_data-'registry';
 FOR k IN SELECT jsonb_object_keys(_data) LOOP
  IF k NOT IN ('organisation_type','legal_name','trading_name','website','industry','business_location','registration_identifier','companies_house_number','work_email','relationship','authority_basis','authority_contact','submitted_evidence','documents','safeguarding_name','safeguarding_role','safeguarding_email','supervision_arrangements','opportunity_types','involves_minors','minors_arrangements','unpaid_work','unpaid_work_details','declaration_accurate','declaration_authority') THEN RAISE EXCEPTION 'Unknown application field'; END IF;
  IF k IN ('documents','opportunity_types') THEN
   IF jsonb_typeof(_data->k)<>'array' OR jsonb_array_length(_data->k)>10 THEN RAISE EXCEPTION 'Invalid application details'; END IF;
  ELSIF k LIKE 'declaration%' THEN
   IF jsonb_typeof(_data->k)<>'boolean' THEN RAISE EXCEPTION 'Invalid application details'; END IF;
  ELSIF jsonb_typeof(_data->k)<>'string' OR length(_data->>k)>5000 THEN RAISE EXCEPTION 'Invalid application details'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));
 IF _id IS NULL THEN SELECT id INTO _id FROM company_registration_submissions WHERE user_id=uid AND status='draft'; END IF;
 IF _id IS NULL THEN
  INSERT INTO company_registration_submissions(user_id,legal_name,website,industry,business_location,work_email,relationship,submitted_evidence,status,draft_data,draft_step)
   VALUES(uid,'','','','','','','','draft',_data,_step) RETURNING id INTO rid;
  INSERT INTO company_registration_events(submission_id,actor_id,action,to_status,version) VALUES(rid,uid,'draft_started','draft',1);
  RETURN rid;
 END IF;
 SELECT * INTO s FROM company_registration_submissions WHERE id=_id AND user_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
 IF NOT public.company_registration_editable(s.status) THEN RAISE EXCEPTION 'This application is locked while it is under review or already decided'; END IF;
 -- Keep server-written registry data only while it still matches the chosen company number.
 IF s.draft_data ? 'registry' AND s.draft_data->'registry'->>'company_number' = public.normalise_company_number(_data->>'companies_house_number') THEN d:=_data||jsonb_build_object('registry',s.draft_data->'registry'); ELSE d:=_data; END IF;
 UPDATE company_registration_submissions SET draft_data=d,draft_step=_step,updated_at=now() WHERE id=s.id;
 RETURN s.id;
END $$;

-- 7. Submission / resubmission
CREATE FUNCTION public.submit_company_verification(_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); s company_registration_submissions%ROWTYPE; d jsonb; em text; conf timestamptz; wm text; nm text; num text; org text; basis text; flags text[]:='{}'; safety jsonb; docs jsonb:='[]'::jsonb; x jsonb; nxt text; reg jsonb; ident text; types text[]; sstat text; v integer;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to continue'; END IF;
 IF public.is_account_suspended(uid) THEN RAISE EXCEPTION 'This account is suspended'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));
 SELECT * INTO s FROM company_registration_submissions WHERE id=_id AND user_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
 IF NOT public.company_registration_editable(s.status) THEN RAISE EXCEPTION 'This application has already been submitted'; END IF;
 IF (SELECT count(*) FROM company_registration_events WHERE actor_id=uid AND action='submitted' AND created_at>now()-interval '24 hours')>=5 THEN RAISE EXCEPTION 'Too many submissions today. Please try again tomorrow.'; END IF;
 IF s.status='rejected' AND (SELECT count(*) FROM company_registration_events WHERE submission_id=s.id AND from_status='rejected' AND created_at>now()-interval '30 days')>=3 THEN RAISE EXCEPTION 'This application has been resubmitted several times recently. Please wait before trying again.'; END IF;
 d:=s.draft_data;
 SELECT lower(email),email_confirmed_at INTO em,conf FROM auth.users WHERE id=uid;
 IF conf IS NULL THEN RAISE EXCEPTION 'Verify your account email before submitting'; END IF;
 org:=d->>'organisation_type'; nm:=btrim(coalesce(d->>'legal_name','')); num:=NULL; ident:=btrim(coalesce(d->>'registration_identifier','')); basis:=d->>'authority_basis';
 IF org IS NULL OR org NOT IN ('limited_company','sole_trader','partnership','charity','public_body','other') THEN RAISE EXCEPTION 'Company details: choose an organisation type'; END IF;
 IF org='limited_company' THEN
  num:=public.normalise_company_number(d->>'companies_house_number');
  IF num IS NULL THEN RAISE EXCEPTION 'Company details: enter a valid Companies House number'; END IF;
  ident:=num;
 ELSIF org='charity' AND length(ident)<4 THEN RAISE EXCEPTION 'Company details: enter the charity registration number'; END IF;
 IF length(nm) NOT BETWEEN 2 AND 160 OR length(coalesce(d->>'trading_name',''))>160 OR length(btrim(coalesce(d->>'industry',''))) NOT BETWEEN 2 AND 100 OR length(btrim(coalesce(d->>'business_location',''))) NOT BETWEEN 2 AND 300 OR length(ident)>100 THEN RAISE EXCEPTION 'Company details: complete the name, industry and location'; END IF;
 IF btrim(coalesce(d->>'website',''))='' THEN
  IF org NOT IN ('sole_trader','partnership','other') THEN RAISE EXCEPTION 'Company details: enter the official website'; END IF;
 ELSIF length(d->>'website')>300 OR btrim(d->>'website') !~ '^https://[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}([/?#][^[:space:]]*)?$' THEN RAISE EXCEPTION 'Company details: use a valid https website'; END IF;
 wm:=lower(btrim(coalesce(d->>'work_email','')));
 IF wm=em THEN nxt:='pending';
 ELSIF EXISTS(SELECT 1 FROM employee_identities WHERE user_id=uid AND work_email=wm) THEN nxt:=CASE WHEN EXISTS(SELECT 1 FROM employee_identities WHERE user_id=uid AND work_email=wm AND work_email_verified_at IS NOT NULL) THEN 'pending' ELSE 'email_pending' END;
 ELSE RAISE EXCEPTION 'Email verification: use your confirmed account email or request a link for your work email'; END IF;
 IF basis IS NULL OR basis NOT IN ('director_or_officer','owner','trustee','authorised_representative') OR length(btrim(coalesce(d->>'relationship',''))) NOT BETWEEN 5 AND 1000 OR length(btrim(coalesce(d->>'submitted_evidence',''))) NOT BETWEEN 20 AND 5000 THEN RAISE EXCEPTION 'Administrator authority: explain your role and how we can check it'; END IF;
 IF length(btrim(coalesce(d->>'authority_contact',''))) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'Administrator authority: give an official contact who can confirm your authority'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(coalesce(d->'documents','[]'::jsonb)) LOOP
  IF jsonb_typeof(x->'path') IS DISTINCT FROM 'string' OR NOT ((x->>'path') LIKE uid::text||'/'||s.id::text||'/%') OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='company-verification' AND o.name=x->>'path') THEN RAISE EXCEPTION 'Administrator authority: a document could not be found. Upload it again'; END IF;
  docs:=docs||jsonb_build_array(jsonb_build_object('path',x->>'path','name',left(coalesce(x->>'name','Document'),120)));
 END LOOP;
 IF basis='authorised_representative' AND jsonb_array_length(docs)=0 THEN RAISE EXCEPTION 'Administrator authority: upload a written authorisation from someone who can bind the organisation'; END IF;
 types:=ARRAY(SELECT DISTINCT jsonb_array_elements_text(coalesce(d->'opportunity_types','[]'::jsonb)) ORDER BY 1);
 IF cardinality(types)=0 OR NOT types <@ ARRAY['shadowing','learning_project','paid_task','paid_job'] THEN RAISE EXCEPTION 'Safety information: choose the opportunities you plan to offer'; END IF;
 IF length(btrim(coalesce(d->>'safeguarding_name',''))) NOT BETWEEN 2 AND 120 OR length(btrim(coalesce(d->>'safeguarding_role',''))) NOT BETWEEN 2 AND 120 OR coalesce(d->>'safeguarding_email','') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' OR length(d->>'safeguarding_email')>254 THEN RAISE EXCEPTION 'Safety information: name a safeguarding contact with a role and email'; END IF;
 IF length(btrim(coalesce(d->>'supervision_arrangements',''))) NOT BETWEEN 30 AND 3000 THEN RAISE EXCEPTION 'Safety information: describe supervision in at least 30 characters'; END IF;
 IF coalesce(d->>'involves_minors','') NOT IN ('yes','no') OR (d->>'involves_minors'='yes' AND length(btrim(coalesce(d->>'minors_arrangements',''))) NOT BETWEEN 30 AND 3000) THEN RAISE EXCEPTION 'Safety information: say whether under-18s may take part and describe the safeguards'; END IF;
 IF types && ARRAY['shadowing','learning_project'] AND (coalesce(d->>'unpaid_work','') NOT IN ('yes','no','unsure') OR (d->>'unpaid_work' IN ('yes','unsure') AND length(btrim(coalesce(d->>'unpaid_work_details',''))) NOT BETWEEN 20 AND 3000)) THEN RAISE EXCEPTION 'Safety information: explain whether unpaid participants would do productive work'; END IF;
 IF coalesce((d->>'declaration_accurate')::boolean,false) IS NOT TRUE OR coalesce((d->>'declaration_authority')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'Final review: confirm both declarations'; END IF;
 IF EXISTS(SELECT 1 FROM company_registration_submissions o WHERE o.id<>s.id AND o.user_id=uid AND lower(o.legal_name)=lower(nm)) THEN RAISE EXCEPTION 'You already have an application for this company. Open it from your verification status page.'; END IF;
 IF s.company_id IS NULL AND ident<>'' AND EXISTS(SELECT 1 FROM company_registration_submissions o WHERE o.id<>s.id AND o.company_id IS NOT NULL AND o.status IN ('verified','suspended','reverification_required','pending','action_required') AND lower(coalesce(o.companies_house_number,o.registration_identifier))=lower(ident)) THEN RAISE EXCEPTION 'This company already has a verified record here. Ask its administrator to invite you, or join it as an employee.'; END IF;
 IF types && ARRAY['shadowing','learning_project'] AND d->>'unpaid_work' IN ('yes','unsure') THEN flags:=flags||'unpaid_productive_work'::text; END IF;
 IF d->>'involves_minors'='yes' THEN flags:=flags||'involves_minors'::text; END IF;
 safety:=jsonb_build_object('safeguarding_name',btrim(d->>'safeguarding_name'),'safeguarding_role',btrim(d->>'safeguarding_role'),'safeguarding_email',lower(btrim(d->>'safeguarding_email')),'supervision_arrangements',btrim(d->>'supervision_arrangements'),'opportunity_types',to_jsonb(types),'involves_minors',d->>'involves_minors','minors_arrangements',CASE WHEN d->>'involves_minors'='yes' THEN btrim(d->>'minors_arrangements') ELSE '' END,'unpaid_work',coalesce(d->>'unpaid_work',''),'unpaid_work_details',CASE WHEN d->>'unpaid_work' IN ('yes','unsure') THEN btrim(d->>'unpaid_work_details') ELSE '' END);
 sstat:=CASE WHEN cardinality(flags)=0 THEN 'not_required' WHEN s.safety_review_status='cleared' AND s.safety_details=safety THEN 'cleared' ELSE 'pending' END;
 reg:=CASE WHEN num IS NOT NULL AND d->'registry'->>'company_number'=num THEN d->'registry' END;
 v:=s.submission_version+CASE WHEN s.status='draft' THEN 0 ELSE 1 END;
 UPDATE company_registration_submissions SET legal_name=nm,trading_name=btrim(coalesce(d->>'trading_name','')),website=btrim(coalesce(d->>'website','')),industry=btrim(d->>'industry'),business_location=btrim(d->>'business_location'),registration_identifier=ident,companies_house_number=num,organisation_type=org,work_email=wm,relationship=btrim(d->>'relationship'),authority_basis=basis,authority_contact=btrim(d->>'authority_contact'),submitted_evidence=btrim(d->>'submitted_evidence'),documents=docs,safety_details=safety,safety_flags=flags,safety_review_status=sstat,registry_snapshot=reg,registry_checked_at=CASE WHEN reg IS NULL THEN NULL ELSE (reg->>'checked_at')::timestamptz END,status=nxt,submission_version=v,submitted_at=now(),decision_message=NULL,updated_at=now() WHERE id=s.id;
 INSERT INTO company_registration_events(submission_id,actor_id,action,from_status,to_status,version,snapshot) VALUES(s.id,uid,'submitted',s.status,nxt,v,d);
 IF nxt='pending' THEN PERFORM public._notify_platform_admins('company-submitted:'||s.id||':'||v,'Company verification awaiting review','A company application is ready for review.','/admin/companies?application='||s.id); END IF;
 RETURN nxt;
END $$;

-- 8. Appeals
CREATE FUNCTION public.appeal_company_decision(_id uuid,_statement text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); s company_registration_submissions%ROWTYPE; nxt text;
BEGIN
 SELECT * INTO s FROM company_registration_submissions WHERE id=_id AND user_id=uid FOR UPDATE;
 IF uid IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
 IF s.status NOT IN ('rejected','suspended') OR s.appeal_open THEN RAISE EXCEPTION 'There is no decision open to appeal'; END IF;
 IF length(btrim(coalesce(_statement,''))) NOT BETWEEN 30 AND 3000 THEN RAISE EXCEPTION 'Explain your appeal in 30 to 3000 characters'; END IF;
 IF (SELECT count(*) FROM company_registration_events WHERE submission_id=s.id AND action='appealed' AND created_at>now()-interval '30 days')>=2 THEN RAISE EXCEPTION 'You can appeal at most twice in 30 days'; END IF;
 nxt:=CASE WHEN s.status='rejected' THEN 'pending' ELSE s.status END;
 UPDATE company_registration_submissions SET status=nxt,appeal_statement=btrim(_statement),appealed_at=now(),appeal_open=true,updated_at=now() WHERE id=s.id;
 INSERT INTO company_registration_events(submission_id,actor_id,action,from_status,to_status,version,snapshot) VALUES(s.id,uid,'appealed',s.status,nxt,s.submission_version,jsonb_build_object('statement',btrim(_statement)));
 PERFORM public._notify_platform_admins('company-appeal:'||s.id||':'||extract(epoch FROM now())::bigint,'Company verification appeal','An applicant appealed a verification decision.','/admin/companies?application='||s.id);
 RETURN nxt;
END $$;

-- 9. Applicant status page: own applications with an applicant-safe timeline
CREATE FUNCTION public.get_my_company_applications() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid();
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to continue'; END IF;
 RETURN coalesce((SELECT jsonb_agg((to_jsonb(s)-'reviewed_by')||jsonb_build_object('timeline',coalesce((SELECT jsonb_agg(t ORDER BY t->>'created_at' DESC) FROM (
   SELECT jsonb_build_object('created_at',e.created_at,'action',e.action,'to_status',e.to_status,'version',e.version,'message',NULL) t FROM company_registration_events e WHERE e.submission_id=s.id AND e.action IN ('draft_started','submitted','email_confirmed','appealed')
   UNION ALL SELECT jsonb_build_object('created_at',r.created_at,'action',r.action,'to_status',NULL,'version',r.submission_version,'message',nullif(r.applicant_message,'')) FROM company_registration_reviews r WHERE r.submission_id=s.id AND r.action<>'note') q(t)),'[]'::jsonb)) ORDER BY s.updated_at DESC) FROM company_registration_submissions s WHERE s.user_id=uid),'[]'::jsonb);
END $$;

-- 10. Separate opportunity-compliance review of the company's safety answers
CREATE FUNCTION public.review_company_safety(_submission_id uuid,_outcome text,_notes text,_message text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); s company_registration_submissions%ROWTYPE; rev uuid;
BEGIN
 IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
 SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id FOR UPDATE;
 IF NOT FOUND OR s.status='draft' OR s.safety_review_status='not_provided' THEN RAISE EXCEPTION 'No safety information has been submitted'; END IF;
 IF uid=s.user_id THEN RAISE EXCEPTION 'You cannot review your own company registration'; END IF;
 IF _outcome NOT IN ('cleared','concerns') OR _outcome IS NULL THEN RAISE EXCEPTION 'Choose a safety review outcome'; END IF;
 IF length(btrim(coalesce(_notes,''))) NOT BETWEEN 20 AND 4000 THEN RAISE EXCEPTION 'Record a human assessment of 20 to 4000 characters'; END IF;
 IF _outcome='concerns' AND length(btrim(coalesce(_message,''))) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Tell the company what needs to change'; END IF;
 UPDATE company_registration_submissions SET safety_review_status=_outcome,updated_at=now() WHERE id=s.id;
 INSERT INTO company_registration_reviews(submission_id,company_id,reviewer_id,action,legitimacy_evidence,authority_evidence,private_notes,applicant_message,submission_version) VALUES(s.id,s.company_id,uid,'safety_'||_outcome,'','',btrim(_notes),btrim(coalesce(_message,'')),s.submission_version) RETURNING id INTO rev;
 PERFORM public._notify(s.user_id,'company','company-safety:'||rev,'Safety information reviewed','Your company safety review has an update.',CASE WHEN _outcome='cleared' THEN 'Your safety arrangements were reviewed. Individual opportunities are still checked separately.' ELSE btrim(_message) END,'/employer/verification?application='||s.id);
END $$;

-- 11. Approved-domain management with audit note (independent of email proof)
CREATE FUNCTION public.set_company_domain(_company_id uuid,_domain text,_approve boolean,_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); d text:=lower(btrim(coalesce(_domain,'')));
BEGIN
 IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
 IF _approve IS NULL OR length(btrim(coalesce(_note,''))) NOT BETWEEN 20 AND 2000 THEN RAISE EXCEPTION 'Document how domain ownership was checked (at least 20 characters)'; END IF;
 IF EXISTS(SELECT 1 FROM company_registration_submissions WHERE company_id=_company_id AND user_id=uid) THEN RAISE EXCEPTION 'You cannot review your own company'; END IF;
 PERFORM set_config('app.permission_note',btrim(_note),true);
 IF _approve THEN
  IF NOT public.company_is_verified(_company_id) THEN RAISE EXCEPTION 'Domains can only be approved for verified companies'; END IF;
  IF NOT public.company_domain_match_allowed(d) THEN RAISE EXCEPTION 'Consumer or disposable domains cannot be approved for automatic matching'; END IF;
  IF EXISTS(SELECT 1 FROM company_domains WHERE domain=d AND company_id<>_company_id) THEN RAISE EXCEPTION 'Domain is already assigned to another company'; END IF;
  INSERT INTO company_domains(company_id,domain,approved,approved_by,approved_at) VALUES(_company_id,d,true,uid,now()) ON CONFLICT(domain) DO UPDATE SET approved=true,approved_by=uid,approved_at=now();
 ELSE
  UPDATE company_domains SET approved=false WHERE company_id=_company_id AND domain=d AND approved;
  IF NOT FOUND THEN RAISE EXCEPTION 'That domain is not currently approved for this company'; END IF;
 END IF;
END $$;

DO $$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['save_company_registration_draft(uuid,jsonb,integer)','submit_company_verification(uuid)','appeal_company_decision(uuid,text)','get_my_company_applications()','review_company_safety(uuid,text,text,text)','set_company_domain(uuid,text,boolean,text)'] LOOP EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated'; END LOOP; END $$;

-- 12. Seekers only ever see published listings of currently verified companies
ALTER POLICY "Active jobs are viewable by everyone" ON public.jobs USING (status='active' AND public.company_is_verified(company_id));
COMMENT ON FUNCTION public.submit_company_registration(jsonb) IS 'DEPRECATED: replaced by save_company_registration_draft and submit_company_verification; entries made this way cannot be verified until completed.';

-- 13. Existing functions, extended in place
DROP FUNCTION public.review_company_registration(uuid,text,text,text,text,text,uuid,text[]);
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
 IF EXISTS(SELECT 1 FROM company_memberships WHERE company_id=cid AND role='company_admin' AND status='approved' AND user_id<>s.user_id) THEN RAISE EXCEPTION 'An authorised administrator already exists. Registration cannot replace or add an administrator'; END IF;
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
REVOKE ALL ON FUNCTION public.review_company_registration(uuid,text,text,text,text,text,uuid,text[],text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_company_registration(uuid,text,text,text,text,text,uuid,text[],text) TO authenticated;
CREATE OR REPLACE FUNCTION public.admin_request_company_info(_submission_id uuid, _message text, _notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid := auth.uid(); s company_registration_submissions%ROWTYPE;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid,'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  SELECT * INTO s FROM company_registration_submissions WHERE id=_submission_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found'; END IF;
  IF s.user_id = uid THEN RAISE EXCEPTION 'You cannot review your own company registration'; END IF;
  IF s.status NOT IN ('pending','email_pending') THEN RAISE EXCEPTION 'Only pending registrations can be asked for more information'; END IF;
  IF length(btrim(coalesce(_message,''))) NOT BETWEEN 10 AND 1000 OR length(btrim(coalesce(_notes,''))) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Enter an applicant message (10+ characters) and private notes'; END IF;
  INSERT INTO company_registration_reviews(submission_id,company_id,reviewer_id,action,legitimacy_evidence,authority_evidence,private_notes,applicant_message,submission_version)
    VALUES (s.id, s.company_id, uid, 'info_requested', '', '', btrim(_notes), btrim(_message), s.submission_version);
  UPDATE company_registration_submissions SET status='action_required', updated_at=now(), decision_message = btrim(_message) WHERE id = s.id;
  PERFORM public._notify(s.user_id,'company','company-info:'||s.id||':'||extract(epoch FROM now())::bigint,
    'More information needed','Your company registration needs more information.', btrim(_message), '/employer/verification?application='||s.id);
END $function$;
CREATE OR REPLACE FUNCTION public.confirm_employee_email(_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid:=auth.uid(); c employee_email_challenges%ROWTYPE; em text; matched uuid; _ignored text;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Sign in with the platform account that requested this link'; END IF;
 IF _hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid verification link'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,1));
 SELECT * INTO c FROM employee_email_challenges WHERE token_hash=_hash AND user_id=uid FOR UPDATE;
 IF NOT FOUND OR c.consumed_at IS NOT NULL OR c.invalidated_at IS NOT NULL OR c.expires_at<=now() THEN RAISE EXCEPTION 'This verification link is invalid, expired or already used'; END IF;
 SELECT work_email INTO em FROM employee_identities WHERE user_id=uid FOR UPDATE;
 IF em IS DISTINCT FROM c.work_email THEN RAISE EXCEPTION 'Your work email changed. Request a new verification link'; END IF;
 matched:=public.employee_domain_company(em);
 UPDATE employee_email_challenges SET consumed_at=now() WHERE id=c.id;
 UPDATE employee_identities SET work_email_verified_at=now(),matched_company_id=matched,updated_at=now() WHERE user_id=uid;
 WITH moved AS (UPDATE company_registration_submissions SET status='pending',updated_at=now() WHERE user_id=uid AND status='email_pending' AND work_email=em RETURNING id,submission_version), logged AS (INSERT INTO company_registration_events(submission_id,actor_id,action,from_status,to_status,version) SELECT id,uid,'email_confirmed','email_pending','pending',submission_version FROM moved RETURNING submission_id,version) SELECT public._notify_platform_admins('company-submitted:'||submission_id||':'||version,'Company verification awaiting review','A company application is ready for review.','/admin/companies?application='||submission_id) INTO _ignored FROM logged LIMIT 1;
 PERFORM public._notify(uid,'company','work-email-verified:'||c.id::text,'Work email verified','Your company access status has changed.',CASE WHEN matched IS NULL THEN 'Your work email is verified. Request a manual membership review; no company drafting permission has been granted.' ELSE 'Your work email is verified. Personal draft access is available; membership and publication require separate company approval.' END,'/employer/status');
END $function$;
CREATE OR REPLACE FUNCTION public.company_profile_visible(_company_id uuid, _uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.jobs j WHERE j.company_id = _company_id AND j.status = 'active' AND public.company_is_verified(j.company_id))
    OR (_uid IS NOT NULL AND _uid = auth.uid() AND (
      EXISTS (SELECT 1 FROM public.company_profiles c WHERE c.id = _company_id AND c.user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.company_memberships m WHERE m.company_id = _company_id AND m.user_id = _uid)
      OR EXISTS (SELECT 1 FROM public.applications a JOIN public.jobs j ON j.id::text = a.job_id WHERE j.company_id = _company_id AND a.user_id = _uid)
      OR public.has_role(_uid, 'admin')));
$function$;
CREATE OR REPLACE FUNCTION public.guard_application_open()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j jobs; minor boolean:=coalesce((SELECT is_minor FROM public_profiles WHERE user_id=NEW.user_id),false);
BEGIN
  IF NEW.job_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO j FROM jobs WHERE id::text=lower(NEW.job_id) AND status='active' AND (expires_at IS NULL OR expires_at>now()) AND public.company_is_verified(company_id);
    IF j.id IS NULL THEN RAISE EXCEPTION 'This opportunity is not accepting applications'; END IF;
    IF minor AND coalesce(j.opportunity_details->>'under_18_policy','')<>'safeguarded' THEN RAISE EXCEPTION 'This opportunity has not been approved for under-18s'; END IF;
  ELSIF minor THEN RAISE EXCEPTION 'Sample opportunities have not been approved for under-18s'; END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.review_job_submission(_request_id uuid, _decision text, _note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r job_publication_requests%ROWTYPE; j jobs%ROWTYPE; nxt text; platform boolean; others int; msg text;
BEGIN
  SELECT * INTO r FROM job_publication_requests WHERE id=_request_id FOR UPDATE;
  IF auth.uid() IS NULL OR r.id IS NULL OR NOT public._company_permission_impl(r.company_id,auth.uid(),'admin') THEN RAISE EXCEPTION 'Company administrator approval required'; END IF;
  SELECT * INTO j FROM jobs WHERE id=r.job_id FOR UPDATE;
  IF _decision NOT IN ('approve','reject','changes') OR r.status<>'pending' OR j.status<>'pending_company' OR r.revision<>j.publication_revision THEN RAISE EXCEPTION 'This submission is no longer awaiting company approval'; END IF;
  IF length(btrim(coalesce(_note,''))) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Record an explanation of 10 to 2000 characters'; END IF;
  SELECT count(*) INTO others FROM company_memberships m WHERE m.company_id=r.company_id AND m.role='company_admin' AND m.status='approved' AND m.user_id<>auth.uid() AND public._company_permission_impl(r.company_id,m.user_id,'admin');
  IF r.requested_by=auth.uid() AND others>0 THEN RAISE EXCEPTION 'You cannot approve your own submission; another company administrator must review it'; END IF;
  IF _decision='approve' THEN
    IF r.requested_by<>auth.uid() AND NOT public.company_job_permission(j.id,r.requested_by,'read') THEN RAISE EXCEPTION 'The submitter no longer has access; ask for a fresh submission'; END IF;
    PERFORM public.check_opportunity(j, true);
    platform := j.safety_review_required OR EXISTS(SELECT 1 FROM company_registration_submissions cs WHERE cs.company_id=j.company_id AND cs.safety_review_status NOT IN ('not_required','cleared')) OR j.category IN ('shadowing','learning_project') OR r.requested_by=auth.uid() OR NOT EXISTS(SELECT 1 FROM job_publication_requests x WHERE x.company_id=j.company_id AND x.status='approved' AND x.id<>r.id AND (NOT x.platform_review_required OR x.platform_status='approved'));
    nxt := CASE WHEN platform THEN 'pending_platform' ELSE 'active' END;
    UPDATE job_publication_requests SET status='approved',reviewed_by=auth.uid(),reviewed_at=now(),note=btrim(_note),approved_snapshot=public.job_material(j),platform_review_required=platform,platform_status=CASE WHEN platform THEN 'pending' END WHERE id=r.id;
    msg := CASE WHEN platform THEN 'Your company approved it. It now needs a platform safety review before publication.' ELSE 'Your company approved it and it is now published.' END;
  ELSE
    nxt := CASE WHEN _decision='reject' THEN 'rejected' ELSE 'changes_requested' END;
    UPDATE job_publication_requests SET status=CASE WHEN _decision='reject' THEN 'rejected' ELSE 'changes_requested' END,reviewed_by=auth.uid(),reviewed_at=now(),note=btrim(_note) WHERE id=r.id;
    msg := CASE WHEN _decision='reject' THEN 'Your company rejected it. Reason: ' ELSE 'Your company requested changes: ' END || btrim(_note);
  END IF;
  PERFORM set_config('app.job_transition','1',true);
  UPDATE jobs SET status=nxt WHERE id=j.id;
  PERFORM set_config('app.job_transition','',true);
  PERFORM public._job_event(j,r.id,'company_admin',CASE _decision WHEN 'approve' THEN 'company_approved' WHEN 'reject' THEN 'company_rejected' ELSE 'changes_requested' END,'pending_company',CASE WHEN _decision='approve' THEN 'company_approved' ELSE nxt END,btrim(_note));
  IF nxt<>'company_approved' AND _decision='approve' THEN PERFORM public._job_event(j,r.id,'system',CASE WHEN nxt='active' THEN 'published' ELSE 'sent_to_platform_review' END,'company_approved',nxt,NULL); END IF;
  PERFORM public._notify(r.requested_by,'company','job-review:'||r.id::text||':'||_decision,'Opportunity approval update','Your opportunity''s approval status has changed.',msg,'/employer/drafts?company='||r.company_id::text);
  IF nxt='pending_platform' THEN
    PERFORM public._notify(ur.user_id,'company','job-platform:'||r.id::text,'Opportunity awaiting safety review','A company-approved opportunity needs platform safety review.',NULL,'/admin/opportunities') FROM user_roles ur WHERE ur.role='admin';
  END IF;
  RETURN nxt;
END $function$;
CREATE OR REPLACE FUNCTION public.list_platform_job_reviews()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator required'; END IF;
  RETURN jsonb_build_object(
   'pending',coalesce((SELECT jsonb_agg(jsonb_build_object('request_id',r.id,'job_id',j.id,'company_name',c.company_name,'revision',r.revision,'company_note',r.note,'company_reviewed_at',r.reviewed_at,'snapshot',r.approved_snapshot,'safety_flags',j.safety_flags,'safety_review_required',j.safety_review_required,'company_safety_status',(SELECT cs.safety_review_status FROM company_registration_submissions cs WHERE cs.company_id=j.company_id ORDER BY cs.updated_at DESC LIMIT 1),'assessments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'decision',a.decision,'note',a.note,'checks',a.checks,'created_at',a.created_at,'reviewer_id',a.reviewer_id) ORDER BY a.created_at DESC) FROM listing_safety_assessments a WHERE a.request_id=r.id),'[]'::jsonb)) ORDER BY r.reviewed_at) FROM job_publication_requests r JOIN jobs j ON j.id=r.job_id JOIN company_profiles c ON c.id=r.company_id WHERE r.platform_status='pending' AND j.status='pending_platform'),'[]'::jsonb),
   'listings',coalesce((SELECT jsonb_agg(x) FROM (SELECT jsonb_build_object('job_id',j.id,'title',j.title,'status',j.status,'company_name',c.company_name,'updated_at',j.updated_at,'safety_flags',j.safety_flags) x FROM jobs j JOIN company_profiles c ON c.id=j.company_id WHERE j.status IN ('active','closed','suspended','company_approved') ORDER BY j.updated_at DESC LIMIT 100) s),'[]'::jsonb));
END $function$;
CREATE OR REPLACE FUNCTION public.list_company_review_candidates()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'company_name',c.company_name,'website',c.company_website,'status',coalesce(v.status,'pending'),'registration_identifier',s.registration_identifier,'domains',coalesce((SELECT jsonb_agg(jsonb_build_object('domain',d.domain,'approved',d.approved,'approved_at',d.approved_at,'approved_by',d.approved_by) ORDER BY d.domain) FROM company_domains d WHERE d.company_id=c.id),'[]'::jsonb),'has_admin',EXISTS(SELECT 1 FROM company_memberships m WHERE m.company_id=c.id AND m.role='company_admin' AND m.status='approved'))) FROM company_profiles c LEFT JOIN company_verifications v ON v.company_id=c.id LEFT JOIN LATERAL (SELECT registration_identifier FROM company_registration_submissions WHERE company_id=c.id AND status NOT IN ('draft','rejected') ORDER BY reviewed_at DESC NULLS LAST LIMIT 1) s ON true),'[]'::jsonb);
END $function$;
CREATE OR REPLACE FUNCTION public.admin_action_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Platform administrator access required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(q ORDER BY (q->>'rank')::int, q->>'created_at') FROM (
    SELECT jsonb_build_object('kind','safety_report','id',s.id,'title',initcap(replace(s.reason,'_',' '))||' · '||s.subject_type,
      'urgency',CASE WHEN s.priority='urgent' OR s.urgent OR s.status='escalated' THEN 'urgent' WHEN s.reason IN ('safeguarding','harassment','unsafe_tasks') THEN 'high' ELSE 'normal' END,
      'rank',CASE WHEN s.priority='urgent' OR s.urgent OR s.status='escalated' THEN 0 WHEN s.reason IN ('safeguarding','harassment','unsafe_tasks') THEN 1 ELSE 3 END,
      'status',s.status,'created_at',s.created_at,'link','/admin/safety','assigned',s.assigned_to IS NOT NULL,
      'investigation',s.subject_type IN ('seeker','employee','employer')) q
      FROM safety_reports s WHERE s.status NOT IN ('resolved','dismissed')
    UNION ALL SELECT jsonb_build_object('kind','company_verification','id',c.id,'title',coalesce(nullif(c.trading_name,''),c.legal_name),'urgency','normal','rank',2,'status',CASE WHEN c.appeal_open THEN 'appeal open' WHEN c.submission_version>1 THEN 'resubmitted' ELSE c.status END,'created_at',c.submitted_at,'link','/admin/companies?application='||c.id)
      FROM company_registration_submissions c WHERE c.status='pending' OR (c.status='suspended' AND c.appeal_open)
    UNION ALL SELECT jsonb_build_object('kind','company_safety','id',c.id,'title',coalesce(nullif(c.trading_name,''),c.legal_name)||' · safety answers','urgency','high','rank',1,'status','compliance review pending','created_at',c.submitted_at,'link','/admin/companies?application='||c.id)
      FROM company_registration_submissions c WHERE c.safety_review_status='pending' AND c.status IN ('pending','verified')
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
END $function$;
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
      UNION ALL SELECT 'admin_recovery', c.id, c.created_at, c.platform_admin_id, 'appointed_admin', 'Company '||upper(left(c.company_id::text,8)), c.company_id::text, c.authority_evidence FROM company_admin_recoveries c
    ) u ORDER BY created_at DESC LIMIT least(greatest(coalesce(_limit,200),1),500)
  ) x;
  SELECT coalesce(jsonb_agg(e || jsonb_build_object('actor_name', coalesce(p.full_name,p.email,'System')) ORDER BY (e->>'created_at') DESC),'[]') INTO r
    FROM jsonb_array_elements(r) e LEFT JOIN profiles p ON p.user_id = (e->>'actor_id')::uuid;
  RETURN r;
END $function$;
