&nbsp;

#  Daily Pal Stories: autonomous direction and safe worker verification

## Outcome

Let Pals develop coherent daily films from relevant business context, proactive research and reusable assets, without requiring the owner to preload or approve every fact or limiting a film to one detail. Separately prove the rendering worker can connect to private storage without publishing the website or enabling any workspace.

## Confirmed current state

- The planner compiles approved inventory lines into films; it does not currently research or write new story angles.
- The worker renders illustrations, kinetic text and original sound into an MP4. The website runs on a runtime that cannot run this encoding process.
- The worker uses signed requests and job-scoped upload addresses rather than holding database or storage credentials.
- The worker secret is absent. There are zero enabled workspaces, film facts, slots or stored film objects. The film bucket is private with no matching client storage policies.
- Documentation describes revocable shared previews, but does not establish that they support this worker’s API requests. No external worker access through a shared preview has been verified.

## 1. Correct the creative restrictions

- Keep the original brief intact as historical reference and add a dated clarification documenting the owner’s new direction.
- Replace mandatory owner-approved inventory as the sole input with a versioned story context containing relevant workspace material, sourced research, creative interpretation and rights-cleared media.
- Permit multiple supporting details within one coherent narrative. Keep a clear audience-facing point, not a compulsory one-fact format.
- Preserve existing approved facts and legacy films as usable inputs; do not delete or rewrite them.
- Separate factual claims from creative language. Verify factual claims against recorded sources; never turn an inference into invented business results, testimonials or proof.
- Owner review is optional for ordinary supported stories. Unresolved rights or unsupported claims hold the affected material, not every future story.
- Retain all eight Pal identities, daily coordination, variety history and separate polish/energy gates.

## 2. Prepare autonomous research without activating spending

- Inspect existing Studio context and connected research services before choosing an integration. Do not assume chat search tools are callable by the app.
- Build the source/asset interfaces with recorded offline responses first. Keep all live AI, search and paid media calls disabled in this scope.
- Track source URL, retrieval date, claim support and asset reuse permission separately: finding an image online does not authorize its use.
- Keep private customer material out of external services unless the owner explicitly authorizes the destination and audience.
- Make model-generated plans schema-validated; preserve evidence throughout planning, rendering and release.
- Add bounded work, durable deduplication, pause controls and spending limits before later live activation. Use the existing ledger; do not introduce another charge system.

## 3. Prepare the worker locally, not on a paid host

- Use the project’s development environment for a finite connection test. This is a test location, not a persistent production worker deployment.
- Audit the existing worker/container for reproducible dependencies, font availability, restricted execution, temporary-file cleanup and bounded jobs.
- Keep encoding separate from the website. Retain the existing renderer for supported scenes, with an extensible media contract for licensed photography, footage and real sound rather than replacing it prematurely.
- Configure the worker secret through the project’s secret controls; never include credentials in source, output or logs. Keep all workspace flags off.
- Exercise signed empty-queue requests against the local API. Verify missing/invalid/stale signatures are rejected and a valid worker receives no job when nothing is enabled.
- Do not publish, create a public preview link, open a tunnel or provision an external host. Those actions are not included in this plan.

## 4. Verify private storage without creating a customer film

- Add a narrowly scoped, default-off diagnostic that cannot claim a customer job, enable a workspace or promote a film.
- Plan approval authorizes only one disposable diagnostic MP4/cover upload to a reserved non-customer prefix in the existing private bucket, followed by cleanup. No business rows, customer content or ready-film records are created.
- Render an original local diagnostic, verify its file properties, and use scoped signed upload addresses. Download it privately and compare byte hashes to the local originals; verify unauthenticated access is denied.
- Do not call the production job upload/complete operations using fabricated customer jobs or weaken their lease checks.
- Remove diagnostic objects and disable the diagnostic immediately afterward. Confirm workspace flags, facts and slots remain unchanged and the bucket is empty again.
- If the supported preview runtime cannot issue or exercise these addresses safely, stop and report the limitation; do not substitute an untracked schema change, a public bucket or credentials given to the worker.

## 5. Tests and reporting

- Add tests for multiple supported details, no mandatory preapproval, missing/conflicting sources, unsupported claims, ambiguous asset rights and legacy compatibility.
- Exercise worker signatures, empty queue, upload/readback/cleanup, denial of public reads, invalid scoped paths and diagnostic isolation.
- Run relevant existing planner, renderer and retry tests with bounded concurrency. Do not report a mock transport as a verified live storage connection.
- Report the actual files changed, tests run, local API path, connection evidence, limitations and commit. Update the work tracker in build mode with both the autonomous-story revision and worker verification tasks.

## Technical details

- Evolve `src/lib/pal-film` contracts, planner and validation alongside Studio server claim/release context; changing only the visible approval controls would leave the server restriction intact.
- Reuse `workers/pal-film`, the HMAC verification helper and the existing private storage client. Keep the worker free of database/storage credentials.
- Live research integrations and Gateway calls require verified available services/models and the Gateway SDK. No live inference is part of this verification run.
- Any necessary schema change must be additive, narrowly scoped and tracked; avoid migrations if contract/adapter changes suffice. No live customer data changes.

## Explicitly held for later approval

Persistent external hosting and its costs; live research/AI/media spending; production customer processing; website publication; workspace activation; social posting. A future host must pass a real authenticated reachability test before being called connected.