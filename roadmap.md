# Roadmap

## Guided company verification
- [x] Inspect and reuse existing identities, company records, roles, drafts, approvals, notifications and review workflow.
- [x] Five-step application with private saved drafts, Companies House lookup and prefill, email choices, authority checks, safety answers, final declarations, resubmission and appeals.
- [x] Eight-state status page, private documents, permanent review history and platform-admin review of identity, safety and domains.
- [x] Current company verification gates real seeker listings, applications and the Company Verified indicator; email proof never grants membership or publication.
- [x] Companies House connected and deployed; real search and current officer lookup exercised successfully in the app.
- [x] 78 unit tests and 190 isolated database assertions passed. Browser walkthrough covered guided form and eight statuses with mocked writes, plus live read-only admin, visitor and Companies House checks. Review finding on multi-admin reverification fixed and tested.
- [ ] Enable actual work-email sending (waiting for the owner to configure a sender domain); then scaffold shared app emails, register work-email template, configure trusted origin and test delivery.
- [x] Emmanuel confirmed custom limits: 30 searches per 10 minutes and 5 submissions per day, with existing work-email limits.
- [ ] Genuine company approval, document download and complete email-link round trips require real company authority evidence and sender setup. No company was approved for testing.

## Platform control centre
- [x] Dedicated admin layout, header, View public website, admin landing redirect.
- [x] Control centre overview, unified Action queue, oversight, analytics with ranges, diagnostics.
- [x] Report assignment and new report categories (fake opportunity, fraudulent verification, account abuse, technical).
- [ ] Signed-in click-through by the administrator (blocker: Google sign-in can't be automated here).

## Admin password reset
- [x] Add Reset password to Users & companies for seekers, employees and company administrators; platform-admin accounts are excluded. The protected backend sends the existing recovery email, accepts only trusted reset destinations and writes a private append-only audit event.
- [x] 78 unit tests and 196 isolated database assertions passed; mocked desktop/mobile browser flow and live signed-out, destination and administrator-target checks passed; build OK. No real reset email was sent during testing.
- [ ] Complete one real recovery-email round trip with a non-administrator test account (requires a real inbox and deliberately sending that account an email).

## Selected security fixes
- [x] Enable leaked-password checks for new and changed passwords.
- [x] Replace unrestricted blog-comment reads with published-post scoping; no other findings changed.
- [x] Replace unrestricted blog-like reads with published-post scoping; no other findings changed.
- [x] Re-scan confirmed all three selected findings cleared; rollback-only anonymous access test passed and all three statuses updated.

## Integrated platform audit
- [x] Run existing unit and database security suites across registration, verification, drafting, publication, applications, placements, hours, feedback, certificates and notifications: 72 unit tests and 132 database checks passed.
- [x] Exercise nine roles and two unrelated companies with disposable fixtures, including direct API/RLS denial, escalation, revocation, invalid transitions and duplicates; no live fixtures created.
- [x] Check signed-out and unauthorised live-preview flows plus anonymous private-record API reads; 14 browser checks passed and no private rows were exposed.
- [x] Remove simulated phone authentication and legacy client company/profile authority writes; preserve seeker email/Google flows and rerun affected tests.
- [x] Record exact passed, failed and manual-review results in `.lovable/reviews/platform-integration-audit.md`.
- [ ] Verify genuine signed-in role UIs, real email/OAuth round-trips and certificate PDF/QR presentation (blocker: user selected isolated tests only; no verified company or platform administrator exists).

## Platform safety
- [x] Require workplace, hours, payment, supervision, safeguarding-contact and under-18 listing details; route unpaid-work and other safety flags through documented human review before publication.
- [x] Add private listing/employer/employee/seeker/safety reporting, urgent admin escalation, anti-retaliation wording and append-only investigation history.
- [x] Enforce under-18 application and placement restrictions while preserving guardian-supervised messaging and existing privacy controls; application workflow and certificate-completion function bodies checked directly.
- [x] Add employer conduct/suspension guidance; 72 tests passed, direct private-table reads returned no rows, reviewer RPC/page access was denied, real report submission and immediate read-back passed on desktop/mobile with no browser errors; the server returned unpaid_productive_work for a customer-service learning listing; test reports removed.
- [ ] Verify genuine admin investigation and flagged-listing publication decisions (blocker: no platform administrator or verified company exists).

## Company analytics
- [x] Add role-scoped, aggregate-only analytics with listing/department/date filters, small-sample safeguards and privacy-safe CSV export.
- [x] Verify real direct access denial, database grants/authority checks, empty-state UI, CSV download and responsive layout; 67 unit tests and latest build passed.
- [ ] Verify populated metrics against genuine company activity (blocker: no verified company, placements, hours or verified skills exist).

## Secure messaging
- [x] Application/placement-bound messaging, notifications, blocking, reporting, moderation, guardian-copied under-18 contact, 2-month retention, anti-spam checks; 6 new tests; unauthorised reads/sends/moderation denied.
- [ ] Verify a real seeker/staff/guardian conversation (blocker: no verified company, application or moderator exists).

## Employer completion
- [x] Connect authorised completion review to existing certificate issuance, privacy and correction controls; pending/correction hours block completion, zero approved hours award no certificate, reissue preserves privacy and revoked references.
- [x] 54 unit tests and eight database structure checks passed; signed-in seeker experiences and three unrelated completion/issuance denials checked; unknown verification shows No certificate found; latest build passed.
- [ ] Verify genuine employer completion and certificate/correction read-back (blocker: no verified company or placements exist; rolled-back fixture test cannot create auth fixtures with current database test permissions).

## Placement skills and professional references
- [x] Connect assigned-supervisor feedback to existing placement and seeker screens; preserve private viewing and public opt-in.
- [x] Enforce observed skill examples, audited edits and dispute moderation; 49 existing tests and six signed-in direct permission denials passed; publication filters checked.
- [ ] Verify a genuine supervisor/seeker feedback round-trip (blocked until a verified company and assigned supervisor exist).

## Employer integration
- [x] Add guided Create Opportunity form (categories, all requested fields, autosave, preview, duplicate, delete, version history, unpaid-work/supervision warnings) with server-side validation; 9 unit tests and 6 server rule checks passed.
- [ ] Try the form with a genuine draft contributor or company admin (blocker: no verified company exists).
- [x] Add admin Employee Management page (members, requests, invitations, roles, assignments, revocation, history), exact-domain single-use 7-day invitations bound to the verified work email, checked admin promotion and platform-admin zero-admin recovery; direct calls by a non-admin account were refused.
- [ ] Try invitations, promotion and recovery with a genuine company admin (blocker: no verified company or administrator exists; invitation emails also wait on email sending setup).
- [x] Add admin-only company profile editing, optional verified public pages, open opportunity links and privacy-safe opt-in impact; 14 isolated privacy tests, 33 existing permission tests and 21 unit tests passed; signed-in seeker access and unknown-company editor denial checked.
- [ ] Verify company profile save, logo upload and public-page publication through a genuine company admin account (blocker: no verified company or trusted company administrator exists; isolated admin save/read-back passed without fabricating live authority).
- [x] Enforce scoped employer roles, explicit listing/placement assignments, administrator publication approval and immutable permission auditing; preserve seeker access.
- [x] Add authorised staff controls; 33 actual-policy tests passed in a disposable database with rolled-back fixtures, plus 20 existing unit tests. Checked real signed-in seeker dashboard, unknown-company denial, direct staff escalation/publication/membership-write denial and signed-out switching.
- [ ] Verify staff assignment and publication approval through a genuine company administrator's UI (blocker: no verified company or trusted company administrator exists; isolated database approval/read-back passed, no real authority was fabricated).
- [x] Add private employee details and service-issued, hashed, account-bound single-use work-email confirmation; email changes pause employee access.
- [x] Match exact verified company domains for restricted personal drafts; provide unmatched manual requests and platform-admin referral without automatic company identity.
- [x] Add company-admin employee approval/rejection, private audit notes and existing company status notifications, without publication or operational-record authority.
- [x] Verify signed-in employee save, pending manual request read-back, delivered in-app request notification, fabricated-link denial, mobile layout and seeker dashboard; 20 unit tests passed. Direct checks deny self-approval, company/manual queue access, challenge issuance, token disclosure and verification writes. Temporary records removed.
- [ ] Enable and verify actual work-email delivery, expiry/replay/re-verification round-trip (blocker: sender domain must be configured; then scaffold shared app emails and employee-work-email template, configure trusted app origin, and enable delivery. No work address was falsely verified).
- [ ] Verify genuine matched-company drafting and company-admin approval/rejection end-to-end (blocker: no verified company or trusted company administrator exists).
- [x] Add private company registration details, evidence and applicant status tracking.
- [x] Add platform-administrator review, authority checks, audit history and safe approval/suspension.
- [x] Verify signed-in registration submission and pending read-back without authority, consumer/disposable domain denial, unauthorised review/candidate denial, private history isolation and seeker access; 16 unit tests passed; temporary submission removed.
- [ ] Verify genuine administrator approval/rejection/suspension, takeover conflicts and approval notification/dashboard end-to-end (blocker: no platform administrator is assigned and genuine company authority evidence is required; no company was falsely verified).
- [x] Inspect existing features and prepare the short integration plan without changing application functionality.
- [x] Add separate employer/employee sign-in, registration and password recovery using existing identities.
- [x] Add verified-company membership, draft eligibility and server-enforced access routing without changing seeker data.
- [x] Check sign-in errors, mobile presentation, signed-in seeker switching, unknown-company rejection, legacy posting rejection and direct publication/self-appointment denial; 11 unit tests passed.
- [ ] Verify approved administrator/employee/domain-only workspaces end-to-end (blocker: genuine company verification and trusted administrator appointment are still needed).
- [ ] Verify email confirmation, social-provider consent and completed password recovery end-to-end (blocker: these require the real email/identity-provider round-trip; invalid recovery links were checked).

## Before publishing
- [ ] Assign a moderator account so reference reports can be reviewed (blocker: Emmanuel must name which account gets the moderator role). Until then, /moderation/references shows "Only moderators can view this page" to everyone.
- [x] Formal opportunity approval workflow: submit/withdraw, company approve/reject/request changes, platform safety review, close/suspend, renewed approval after material edits, notifications and immutable audit; rolled-back database test passed.
- [ ] Try the approval queue in the browser with a real company admin and platform admin (blocker: no verified company or platform administrator assigned yet).

## Platform Admin Dashboard
- [x] Build secure `/admin` dashboard (overview, company applications, reports, moderation, users, audit) on existing records and server-checked platform-admin role; redirect admin after sign-in; test access and actions.
- [ ] Click through `/admin` while signed in as the administrator (blocker: sign-in uses Google, which automated checks cannot complete).
