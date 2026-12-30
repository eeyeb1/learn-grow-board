-- Company verification lifecycle. Run ONLY against a disposable schema-only clone; everything rolls back.
BEGIN;
CREATE FUNCTION pg_temp.ok(c boolean,l text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',l; END IF; RAISE NOTICE 'PASS: %',l; END $$;
CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('e0000000-0000-0000-0000-00000000000'||n)::uuid $$;
CREATE FUNCTION pg_temp.as_user(n int) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub',pg_temp.u(n)::text,true) $$;
CREATE FUNCTION pg_temp.denied(_sql text,_like text,_label text) RETURNS void LANGUAGE plpgsql AS $$ DECLARE m text; BEGIN BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END; IF m IS NULL THEN RAISE EXCEPTION 'FAIL: % (was allowed)',_label; ELSIF m NOT ILIKE _like THEN RAISE EXCEPTION 'FAIL: % (%)',_label,m; END IF; RAISE NOTICE 'PASS: %',_label; END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT pg_temp.u(n),e,now() FROM (VALUES (1,'director@acme-example.org'),(2,'reviewer@platform-example.org'),(3,'rival@rival-example.org'),(4,'staff@personal-example.org'),(5,'seeker@example.org')) v(n,e);
INSERT INTO user_roles(user_id,role) VALUES(pg_temp.u(2),'admin');
CREATE FUNCTION pg_temp.form(_x jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('organisation_type','limited_company','companies_house_number','1234567','legal_name','Acme Test Ltd','trading_name','','website','https://acme-example.org','industry','Education','business_location','Leeds','registration_identifier','','work_email','director@acme-example.org','relationship','Company director','authority_basis','director_or_officer','authority_contact','Company secretary, office line 0113 000 0000','submitted_evidence','Listed as an active director on the public register','documents','[]'::jsonb,'safeguarding_name','Sam Lead','safeguarding_role','Safeguarding lead','safeguarding_email','safe@acme-example.org','supervision_arrangements','A named supervisor works alongside every participant each day.','opportunity_types','["shadowing"]'::jsonb,'involves_minors','yes','minors_arrangements','DBS checked supervisor, parental consent and capped hours.','unpaid_work','unsure','unpaid_work_details','Participants may help prepare client packs occasionally.','declaration_accurate',true,'declaration_authority',true)||_x $$;

-- Draft: partial save, private to the applicant, one per person
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT set_config('t.app',save_company_registration_draft(NULL,'{"legal_name":"Acme"}',0)::text,true);
SELECT pg_temp.ok(save_company_registration_draft(NULL,pg_temp.form(),2)=current_setting('t.app')::uuid,'Save and continue reuses the single draft');
SELECT pg_temp.denied($q$SELECT save_company_registration_draft(NULL,'{"status":"verified"}',0)$q$,'%Unknown application field%','Draft cannot smuggle a status');
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"registry":{"company_number":"01234567","company_name":"FORGED"}}'),2);
SELECT pg_temp.ok((SELECT NOT draft_data ? 'registry' FROM company_registration_submissions),'Applicant cannot write official registry data');
SELECT pg_temp.denied($q$UPDATE company_registration_submissions SET status='verified'$q$,'%permission denied%','Applicant cannot update the record directly');
SELECT pg_temp.denied($q$SELECT set_company_registry_snapshot(auth.uid(),current_setting('t.app')::uuid,'{}')$q$,'%permission denied%','Registry writer is server only');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT count(*) FROM company_registration_submissions)=0,'Reviewer cannot see unfinished drafts');
RESET ROLE;
SELECT pg_temp.as_user(3); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.app')::uuid)$q$,'%not found%','Another user cannot submit the application');
RESET ROLE;

-- Validation
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"declaration_authority":false}'),4);
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.app')::uuid)$q$,'%both declarations%','Declarations are required');
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"authority_basis":"authorised_representative"}'),4);
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.app')::uuid)$q$,'%written authorisation%','Representative needs a document');
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"minors_arrangements":""}'),4);
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.app')::uuid)$q$,'%under-18s%','Under-18 safeguards are required when minors take part');
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"work_email":"other@acme-example.org"}'),4);
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.app')::uuid)$q$,'%work email%','Unrequested work email is refused');
-- Separate work email: Email Pending until the single-use link is used
SELECT save_employee_identity('Dee Rector','Director','Acme Test Ltd','other@acme-example.org');
SELECT pg_temp.ok(submit_company_verification(current_setting('t.app')::uuid)='email_pending','Unconfirmed work email gives Email Pending');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT review_company_registration(current_setting('t.app')::uuid,'verified','Registry and trading evidence checked','Authority confirmed by call back','Private notes','You are approved',NULL,'{}','official_channel_callback')$q$,'%already been decided%','Email Pending application cannot be verified');
RESET ROLE;
SELECT begin_employee_email_challenge(pg_temp.u(1),repeat('a',64));
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT confirm_employee_email(repeat('a',64));
SELECT pg_temp.ok((SELECT status='pending' FROM company_registration_submissions),'Confirming the link moves it to Under Review');
SELECT pg_temp.denied($q$SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form(),1)$q$,'%locked%','Application is locked under review');
SELECT pg_temp.ok((SELECT safety_flags @> ARRAY['unpaid_productive_work','involves_minors'] AND safety_review_status='pending' AND companies_house_number='01234567' FROM company_registration_submissions),'Unpaid work and under-18 flags are raised for separate review');
SELECT pg_temp.ok((SELECT count(*) FROM company_memberships)=0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(get_company_access()->'contexts')),'Email proof and submission grant no company access');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*)=1 FROM notifications WHERE user_id=pg_temp.u(2) AND dedupe_key LIKE 'company-submitted:%'),'Reviewer is notified');

-- Review: request information, resubmit, approve
SELECT pg_temp.as_user(3); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT review_company_registration(current_setting('t.app')::uuid,'note','','','Private notes','')$q$,'%administrator access required%','Non-admin cannot review');
SELECT pg_temp.ok((SELECT count(*) FROM company_registration_submissions)=0,'Unrelated user cannot read the application');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT admin_request_company_info(current_setting('t.app')::uuid,'Please add your office phone number','Checking authority');
RESET ROLE;
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT status='action_required' FROM company_registration_submissions),'Information request sets Action Required');
SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form('{"work_email":"other@acme-example.org"}'),4);
SELECT pg_temp.ok(submit_company_verification(current_setting('t.app')::uuid)='pending','Resubmission returns to Under Review');
SELECT pg_temp.ok((SELECT submission_version=2 FROM company_registration_submissions),'Resubmission is a new version');
SELECT pg_temp.ok((SELECT bool_and(x->>'message' IS NULL OR x->>'message' NOT LIKE '%Checking authority%') FROM jsonb_array_elements(get_my_company_applications()->0->'timeline') x),'Applicant timeline hides private notes');
SELECT pg_temp.ok((SELECT count(*) FROM company_registration_reviews)=0,'Applicant cannot read review records');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT review_company_registration(current_setting('t.app')::uuid,'verified','Registry and trading evidence checked','Authority confirmed by call back','Private notes','You are approved')$q$,'%independently verified%','Approval needs an independent authority method');
SELECT review_company_registration(current_setting('t.app')::uuid,'verified','Registry and trading evidence checked','Authority confirmed by call back','Private notes','You are approved',NULL,ARRAY['acme-example.org'],'official_channel_callback');
SELECT set_config('t.co',(SELECT company_id::text FROM company_registration_submissions WHERE id=current_setting('t.app')::uuid),true);
RESET ROLE;
SELECT pg_temp.ok(company_is_verified(current_setting('t.co')::uuid) AND _company_permission_impl(current_setting('t.co')::uuid,pg_temp.u(1),'admin'),'Completed decision verifies company and applicant');
SELECT pg_temp.ok((SELECT reviewer_id=pg_temp.u(2) AND authority_method='official_channel_callback' AND created_at IS NOT NULL FROM company_registration_reviews WHERE action='verified'),'Decision records reviewer, method and time');
SELECT pg_temp.denied($q$DELETE FROM company_registration_reviews$q$,'%append-only%','Review history cannot be deleted');
SELECT pg_temp.denied($q$UPDATE company_registration_events SET action='x'$q$,'%append-only%','Applicant history cannot be changed');

-- Employee draft access by approved domain only, and domain revocation
INSERT INTO employee_identities(user_id,full_name,job_title,claimed_company,work_email,work_email_verified_at) VALUES(pg_temp.u(4),'Staff','Analyst','Acme','staff@acme-example.org',now());
SELECT pg_temp.ok(company_can_draft(current_setting('t.co')::uuid,pg_temp.u(4)) AND NOT _company_permission_impl(current_setting('t.co')::uuid,pg_temp.u(4),'member'),'Verified employee may draft without membership');
SELECT pg_temp.as_user(4); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT set_company_domain(current_setting('t.co')::uuid,'acme-example.org',false,'Attempt by a non administrator')$q$,'%administrator access required%','Employee cannot manage domains');
SELECT pg_temp.denied($q$INSERT INTO jobs(company_id,title,description,location_type,status) VALUES(current_setting('t.co')::uuid,'Direct','Publish attempt','remote','active')$q$,'%','Employee cannot publish directly');
INSERT INTO jobs(company_id,title,description,location_type,status) VALUES(current_setting('t.co')::uuid,'My draft','Draft text','remote','draft');
SELECT pg_temp.ok((SELECT count(*) FROM jobs WHERE title='My draft')=1,'Employee can save an own draft');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT set_company_domain(current_setting('t.co')::uuid,'gmail.com',true,'Consumer domain must never be approved')$q$,'%Consumer%','Consumer domain is refused');
SELECT set_company_domain(current_setting('t.co')::uuid,'acme-example.org',false,'Domain ownership lapsed according to registrar');
RESET ROLE;
SELECT pg_temp.ok(NOT company_can_draft(current_setting('t.co')::uuid,pg_temp.u(4)),'Revoking a domain removes drafting immediately');

-- Seeker visibility follows the live decision
INSERT INTO company_profiles(id,user_id,company_name) VALUES('e1000000-0000-0000-0000-000000000001',pg_temp.u(3),'Unverified Co');
SELECT set_config('request.jwt.claim.sub','',true);
INSERT INTO jobs(id,company_id,created_by,title,description,location_type,status) VALUES('e2000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001',pg_temp.u(3),'Unverified listing','x','remote','active'),('e2000000-0000-0000-0000-000000000002',current_setting('t.co')::uuid,pg_temp.u(1),'Verified listing','x','remote','active');
SET LOCAL ROLE anon;
SELECT pg_temp.ok((SELECT array_agg(title) FROM jobs)=ARRAY['Verified listing'],'Search shows verified company listings only');
SELECT pg_temp.ok((SELECT company_verified(c) FROM company_profiles c WHERE id=current_setting('t.co')::uuid),'Verified badge comes from the live decision');
RESET ROLE;
SELECT pg_temp.as_user(5); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$INSERT INTO applications(user_id,job_id) VALUES(auth.uid(),'e2000000-0000-0000-0000-000000000001')$q$,'%not accepting applications%','Applications to unverified companies are refused');
RESET ROLE;

-- Safety review is separate from identity
SELECT pg_temp.ok((SELECT safety_review_status='pending' AND status='verified' FROM company_registration_submissions WHERE id=current_setting('t.app')::uuid),'Identity approval leaves the safety review open');
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT review_company_safety(current_setting('t.app')::uuid,'cleared','Supervision, consent and unpaid task limits were assessed','');
SELECT pg_temp.ok((SELECT safety_review_status='cleared' FROM company_registration_submissions WHERE id=current_setting('t.app')::uuid),'Safety review outcome is recorded');

-- Reverification, suspension and appeal
SELECT review_company_registration(current_setting('t.app')::uuid,'reverification_required','','','Ownership changed','Please confirm your details');
RESET ROLE;
SET LOCAL ROLE anon; SELECT pg_temp.ok((SELECT count(*) FROM jobs)=0,'Reverification hides listings from seekers'); RESET ROLE;
SELECT pg_temp.ok(NOT _company_permission_impl(current_setting('t.co')::uuid,pg_temp.u(1),'admin'),'Reverification pauses company access');
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(submit_company_verification(current_setting('t.app')::uuid)='pending','Reverification can be resubmitted');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT review_company_registration(current_setting('t.app')::uuid,'verified','Registry and trading evidence checked','Authority confirmed by call back','Private notes','You are approved',NULL,'{}','official_channel_callback')$q$,'%original company%','Reverification cannot create a second company');
RESET ROLE;
INSERT INTO company_memberships(company_id,user_id,role,status) VALUES(current_setting('t.co')::uuid,pg_temp.u(4),'company_admin','approved');
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT review_company_registration(current_setting('t.app')::uuid,'verified','Registry and trading evidence checked','Authority confirmed by call back','Private notes','You are approved',current_setting('t.co')::uuid,'{}','official_channel_callback');
SELECT pg_temp.ok(company_is_verified(current_setting('t.co')::uuid),'Reverification completes for a company with two administrators');
SELECT review_company_registration(current_setting('t.app')::uuid,'suspended','','','Complaint upheld','Suspended after a complaint');
RESET ROLE;
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT pg_temp.denied($q$SELECT save_company_registration_draft(current_setting('t.app')::uuid,pg_temp.form(),1)$q$,'%locked%','Suspended company cannot edit its way back');
SELECT appeal_company_decision(current_setting('t.app')::uuid,'We have fixed the issue and attach an explanation.');
SELECT pg_temp.ok((SELECT status='suspended' AND appeal_open FROM company_registration_submissions),'Appeal keeps the suspension in force');
SELECT pg_temp.denied($q$SELECT appeal_company_decision(current_setting('t.app')::uuid,'We have fixed the issue and attach an explanation.')$q$,'%no decision open%','Only one open appeal');
RESET ROLE;
SELECT pg_temp.as_user(2); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT count(*)=1 FROM jsonb_array_elements(admin_action_queue()) q WHERE q->>'kind'='company_verification' AND q->>'status'='appeal open'),'Appeal reaches the action queue');
SELECT review_company_registration(current_setting('t.app')::uuid,'appeal_declined','','','Appeal considered','The suspension stands');
SELECT pg_temp.ok((SELECT status='suspended' AND NOT appeal_open FROM company_registration_submissions WHERE id=current_setting('t.app')::uuid),'Declined appeal leaves the company suspended');
RESET ROLE;

-- Documents and lookups
SELECT pg_temp.as_user(3); SET LOCAL ROLE authenticated;
SELECT set_config('t.b',save_company_registration_draft(NULL,'{}',0)::text,true);
INSERT INTO storage.objects(bucket_id,name) VALUES('company-verification',auth.uid()||'/'||current_setting('t.b')||'/11111111-1111-1111-1111-111111111111.pdf');
SELECT pg_temp.denied($q$INSERT INTO storage.objects(bucket_id,name) VALUES('company-verification',pg_temp.u(1)||'/'||current_setting('t.app')||'/11111111-1111-1111-1111-111111111112.pdf')$q$,'%row-level security%','Cannot upload into another application');
SELECT pg_temp.denied($q$INSERT INTO storage.objects(bucket_id,name) VALUES('company-verification',auth.uid()||'/'||current_setting('t.b')||'/11111111-1111-1111-1111-111111111112.exe')$q$,'%row-level security%','Unexpected file types are refused');
RESET ROLE;
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated; SELECT pg_temp.ok((SELECT count(*) FROM storage.objects WHERE bucket_id='company-verification')=0,'Documents are private to the applicant'); RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FILTER (WHERE claim_registry_lookup(pg_temp.u(1))) FROM generate_series(1,35))=30,'Registry lookups are limited to 30 per 10 minutes');
SELECT pg_temp.as_user(3); SET LOCAL ROLE authenticated;
SELECT save_company_registration_draft(current_setting('t.b')::uuid,pg_temp.form('{"legal_name":"Acme Clone","work_email":"rival@rival-example.org"}'),4);
SELECT pg_temp.denied($q$SELECT submit_company_verification(current_setting('t.b')::uuid)$q$,'%already has a verified record%','A registered company cannot be claimed again');
SELECT save_company_registration_draft(current_setting('t.b')::uuid,pg_temp.form('{"organisation_type":"sole_trader","companies_house_number":"","legal_name":"Rival Trades","website":"","work_email":"rival@rival-example.org","opportunity_types":["paid_job"],"involves_minors":"no","unpaid_work":""}'),4);
SELECT pg_temp.ok(submit_company_verification(current_setting('t.b')::uuid)='pending','Sole trader without a website or registry number can apply');
RESET ROLE;
ROLLBACK;
