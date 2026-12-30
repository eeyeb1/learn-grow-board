# Company verification results

## Reuse and changes

The five-step form and its status page use the existing account, company registration submissions, employee work-email identity, company domains and memberships. Existing company review, staff invitation/promotion, opportunity approval, safety assessment and in-app notification systems remain the authority sources. No account, company membership or administrator was created for a check.

Two migrations (0055 and 0056) extend the existing registration row with private draft answers, organisation type, server-written official registry snapshot, authority basis and contact, private document references, safety answers/flags/status, version and appeal fields. They add append-only applicant/system events; existing administrator reviews become append-only and record authority method and application version. A service-only lookup log limits searches. Documents use a private 10 MB bucket with applicant-scoped policies and an audited reviewer-download authorisation service.

Request-for-information now sets Action Required. Resubmission uses the same application with a new version; suspension remains in force during an appeal. Reverification pauses company permissions and public visibility. Re-approval works even when several administrators exist, without permitting new takeover claims.

Search results, register snapshots and officer information come from the official Companies House service through the linked protected connection. Manual registration supports non-registry organisations. Registry matching and work-email matching never confer authority. Existing invitation, membership and promotion processes cover adding a second administrator; new registration cannot take over an existing company.

Safety identity and opportunity compliance remain separate. Unresolved company safety answers route listings to platform review; individual listing flags and documented safety-assessment requirements remain intact. The Company Verified indicator is computed from the current decision, not a client flag. Published listings from never-verified, suspended or reverification-required companies are hidden from seekers and cannot receive applications.

## Test results

### Unit tests: 78 passed, 0 failed

`bun test src/lib` exercises existing recommendations, listing/approval statuses, company roles, employee email validation, applications, hours, completion, messaging and safety plus 11 new guided-verification cases. New cases cover eight states, edit/appeal rules, company number normalisation, manual paths, document necessity/content, safeguards, registry differences, approval evidence and restoring a saved form.

### Disposable database tests: 190 assertions passed

No live user rows were copied or changed. Public schema, grants and policies were restored into a disposable local database with minimal auth/storage fixtures. All fixture writes roll back.

| Suite | Passed assertions |
| --- | ---: |
| Company verification lifecycle | 57 |
| Existing registration workflow, updated for new form | 31 |
| Employer permissions | 50 |
| Opportunity approval | 15 |
| Company public profile privacy | 14 |
| Placement completion | 17 |
| Placement feedback | 5 |
| Completion safeguards | 1 |

The multi-administrator reverification regression was exercised before the fix (failed with “administrator already exists”) and after the fix (passed). Impostor/duplicate company claims remain denied.

Verification cases include private partial save/resume, server-only registry writes, direct-write denial, cross-user isolation, authority/safety declarations, required representative evidence, email-pending/confirmation, locked review, applicant-safe timeline, reviewer notification, evidence-backed approval, append-only history, employee draft-only permissions, domain removal, seeker visibility/badge, denied application, separate safety review, reverification, suspended appeals, file policies, search limits, duplicate registered number and sole-trader manual registration.

### Browser checks: passed

Read-only live checks as the existing platform administrator: `/admin/companies` shows the genuine pending legacy application; it cannot be verified until missing sections are completed, and request-information/rejection options remain available. No review was submitted. Own empty status page, verification service status, actual Companies House search for Tesco, current officer lookup (12 returned), visitor redirects and unauthenticated lookup denial were checked.

Controlled UI checks stubbed saves/submissions and official records: per-step validation, search and selected company/address prefill, unavailable work-email notice, representative document requirement, disguised document refusal, safety questions, final declarations, submission navigation, saved-step restoration, all eight status screens and appeal availability. Desktop and mobile screenshots were inspected; mobile width did not overflow. These tests do not prove a live application or registry snapshot was saved, or that a company decision/document download works end to end.

Live visitor job query returned an empty list: the two previously active database listings belong to a company with no completed verification decision and are now correctly hidden. Static sample listings were not removed or given verified badges.

Build entries after the final app changes reported build OK. Independent review found one high-severity multi-administrator restoration defect; fixed and covered by a failing-before/passing-after regression. Database linter still reports pre-existing warnings; the new service-only lookup log intentionally has RLS with no client policies, and the public verification boolean is intentionally callable anonymously. This was not a full-platform security audit.

## Remaining setup and manual checks

- Work-email delivery: no sender domain is configured. Account-email registration remains usable; other work-email links stay disabled. After domain setup, shared app-email infrastructure, the registered work-email template and a trusted app origin must be completed and deployed, then delivery, expiry, replay and email change exercised.
- Real approval/rejection, competing business claims, evidence downloads, reverification and suspension with actual company data need authorised real reviewers and evidence. No company was falsely verified.
- Companies House lookup succeeded live. Selection/prefill was tested with controlled data to avoid creating a live application in the administrator's account.
- Custom request limits were confirmed by Emmanuel: 30 searches per 10 minutes and 5 submissions per day. Existing work-email request limits were preserved.
