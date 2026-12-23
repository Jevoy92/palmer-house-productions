# Roadmap

## In progress
- [x] Daily Pal Stories: sourced multi-detail context supports planning without compulsory fact preapproval; legacy inputs preserved. Live research stays disabled.
- [x] Daily Pal Stories: private diagnostic upload/readback verified and cleaned up; no workspace enabled. Diagnostic setup retired.
- [x] Removed the dedicated film worker and hosting/secret setup; private playback, access checks and local renderer tests preserved.
- [ ] Daily Pal Stories automatic export: waiting on a supported app-owned replacement and explicit approval for any service costs. No owner-managed worker.
- [ ] Daily Pal Stories live research/drafting: waiting on a trusted source-ingestion adapter and authorized spending controls.
- [ ] Daily Pal Stories next: recorded sound and photography with licence records, business logo in exports, scheduler, credit price, human polish and energy scoring.
- [x] Correct v2 same-color Pal edits, narrow color grants, and run rollback-only regressions; nothing published.
- [x] Apply daily Pal story editions and verify rollback-only isolation and unchanged Studio Quest schema; Jevoy handles publishing.
- [x] Apply the Pal conversation hub migration and verify isolated rollback-only database tests; publishing awaits Jevoy’s review.
- [x] OpenAI Ads pixel on every page (debug on; switch off once Ads Manager sees visits)
- [ ] Social posting via bundle.social: 20 free posts/month for every member, $19/month add-on raises it to 100. Waiting on: bundle.social API key.

## Parked (waiting on Jevoy)
- [ ] Google Drive / Docs import for Studio members — on hold. Needs a Palmer House
      Google Cloud OAuth client first (Drive API + Docs API enabled, redirect URI
      https://connector-gateway.lovable.dev/api/v1/app-users/oauth2/callback), and
      because Studio is for outside customers, Google will require a verification
      review for Drive access.
- [ ] Google Business Profile, YouTube, Search Console — same verification requirement.

## Done recently
- Voice notes, documents, images, audio/video intake in conversations
- Moved Studio off the retired AI model
- [x] Social posting (bundle.social): connect IG/FB, post/schedule/cancel, 20 free/mo, $19/mo add-on → 100. Staff-only until STUDIO_SOCIAL_POSTING_ENABLED=true.
- [ ] Social posting: staff test with a real IG/FB account + Stripe test-mode add-on purchase (needs Jevoy's accounts)
- [ ] Ads pixel: confirm events in Ads Manager, then turn debug off
- [ ] Monthly Palmer House newsletter (listed as membership benefit; not built)
- [x] Membership filming benefits at checkout (needs Stripe test-mode run per tier)
- [x] Newsletter: handle contact.topics.updated, bounce/complaint suppression, fixed paid segment 7296d3e1…, no unsubscribed:false on routine sync; then secrets form (RESEND_API_KEY, RESEND_WEBHOOK_SECRET)
- [ ] Newsletter: user adds RESEND_API_KEY + RESEND_WEBHOOK_SECRET, creates webhook (+email.bounced, email.complained), then live sync test
- [ ] Unbooked-client follow-ups (day 2/day 5) and stop-on-booking — blocked: needs a proper Google Calendar/HoneyBook connection to know who actually booked.
