# Daily Pal Stories: implementation notes

`brief.md` preserves the original creative/engineering specification received 22 December
2026. `clara.example.json` and `Kareem-sources.md` remain private reference documentation.
The illustrated PDF, Word copy and four reference films remain in uploaded files only,
are not served by the app and are never daily output.

The newer owner directions are in `2026-12-22-clarification.md` and
`2026-12-23-worker-removal.md`. There is no dedicated worker, hosting requirement,
shared worker secret or worker/diagnostic API.

## Current implementation

| Stage | Where | Status |
|---|---|---|
| Story context | `src/lib/pal-film/story-context.ts` | Multi-detail sourced context with separate claims, creative lines and media permissions; no live ingestion adapter. |
| Planning | `src/lib/pal-film/planner.ts` | Coordinated eight-Pal planning and 45-day variety history, tested offline; legacy approved inputs preserved. |
| Direction profiles | `src/lib/pal-film/profiles.ts` | Eight versioned illustrated/kinetic directions. |
| Manifest and verification | `src/lib/pal-film/contract.ts`, `validate.ts` | Schema, timeline, rights, evidence, fingerprint and actual-file quality checks. |
| Local render tests | `scripts/pal-film/` | Original illustrations/sound, resvg and ffmpeg; internal test library, not an app-owned background service. |
| Private member playback | `src/lib/studio-film.server.ts` | Membership-checked `/api/studio/films`, private signed file access, sharing, downloads and evidence. |
| Preserved database lifecycle | `drizzle/migrations/0018_daily_pal_films.sql` | History and access rules unchanged; app does not create new jobs. |

The existing Pal pitches remain coaching for the owner, separate from finished films.
The existing player/share controls remain intact for private ready films.

## Safety and availability

- New automatic film export is not connected. Opening Studio never queues a job for a
  removed export path, and enabling a new film workspace is refused. Disabling remains
  available. Existing flags/data are not changed by the removal.
- The app never labels a plan, failed export or mock as a finished film. Stored ready
  films remain private and readable to authorized members under existing feed rules.
- There is no live AI, research, external export service, new charge or automatic posting.
- Legacy approved inputs remain valid, but preapproval and exactly one detail are not
  requirements of the new sourced-story planning contract.
- Local renderer tests do not imply automatic daily delivery is implemented.

## Internal tests

```text
node scripts/pal-film/local.ts clara /tmp/pal-film
node scripts/pal-film/local.ts all /tmp/pal-film-all
bun run test
```

These use original fixture material, do not upload reference films and do not modify
customer data. Historical private-storage test evidence is preserved under `history/`;
its removed setup is not a current deployment guide.

## Remaining work, not activated

A supported app-owned automatic export path, live research/drafting and a trusted
context-ingestion adapter remain to be connected and verified. Any paid provider or
external sharing of private material needs explicit authorization. No replacement
provider, workspace activation or website publication was included in worker removal.

Photography/recorded sound, logo export, narration, human polish/energy scoring,
scheduling and a price in the existing ledger remain separate unfinished work.
