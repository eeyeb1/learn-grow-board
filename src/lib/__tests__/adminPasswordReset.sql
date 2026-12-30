-- Admin password-reset audit rules. Run only against a disposable clone; everything rolls back.
BEGIN;
CREATE FUNCTION pg_temp.ok(c boolean,l text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',l; END IF; RAISE NOTICE 'PASS: %',l; END $$;
CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('f0000000-0000-0000-0000-00000000000'||n)::uuid $$;
CREATE FUNCTION pg_temp.as_user(n int) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub',pg_temp.u(n)::text,true) $$;
CREATE FUNCTION pg_temp.denied(_sql text,_like text,_label text) RETURNS void LANGUAGE plpgsql AS $$ DECLARE m text; BEGIN BEGIN EXECUTE _sql; EXCEPTION WHEN OTHERS THEN m:=SQLERRM; END; IF m IS NULL THEN RAISE EXCEPTION 'FAIL: % (was allowed)',_label; ELSIF m NOT ILIKE _like THEN RAISE EXCEPTION 'FAIL: % (%)',_label,m; END IF; RAISE NOTICE 'PASS: %',_label; END $$;

INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
  (pg_temp.u(1),'platform-admin@example.org',now()),
  (pg_temp.u(2),'company-admin@example.org',now()),
  (pg_temp.u(3),'ordinary-user@example.org',now());
INSERT INTO profiles(user_id,email,full_name) VALUES
  (pg_temp.u(1),'platform-admin@example.org','Platform Admin'),
  (pg_temp.u(2),'company-admin@example.org','Company Admin'),
  (pg_temp.u(3),'ordinary-user@example.org','Ordinary User');
INSERT INTO user_roles(user_id,role) VALUES (pg_temp.u(1),'admin');
INSERT INTO admin_password_reset_events(actor_id,target_user_id) VALUES (pg_temp.u(1),pg_temp.u(2));

SELECT pg_temp.ok((SELECT count(*)=1 FROM admin_password_reset_events WHERE actor_id=pg_temp.u(1) AND target_user_id=pg_temp.u(2)),'Reset event records administrator and target without a password or link');
SELECT pg_temp.as_user(1); SET LOCAL ROLE authenticated;
SELECT pg_temp.ok((SELECT count(*)=1 FROM jsonb_array_elements(admin_audit_log(500)) e WHERE e->>'action'='password_reset_sent' AND e->>'target'='Company Admin' AND e->>'actor_name'='Platform Admin'),'Admin audit shows the reset event with names');
SELECT pg_temp.denied($q$SELECT * FROM admin_password_reset_events$q$,'%permission denied%','Raw reset events are not exposed to client roles');
SELECT pg_temp.as_user(3);
SELECT pg_temp.denied($q$SELECT admin_audit_log(10)$q$,'%administrator access required%','Non-admin cannot read the audit log');
RESET ROLE;
SELECT pg_temp.denied($q$UPDATE admin_password_reset_events SET target_user_id=pg_temp.u(3)$q$,'%append-only%','Reset events cannot be updated');
SELECT pg_temp.denied($q$DELETE FROM admin_password_reset_events$q$,'%append-only%','Reset events cannot be deleted');
ROLLBACK;
