# Daily Pal Stories: implementation notes

`brief.md` is the complete creative and engineering specification (final edition, received
22 December 2026). `clara.example.json` is its planning example and `Kareem-sources.md` lists
the reference film's sources. The illustrated PDF, the Word copy and the four reference MP4s
are kept in the project's uploaded files only. They are references: they are not in this
repository, are not served by the app and are never used as output.

The owner's newer direction is recorded in `2026-12-22-clarification.md`: no compulsory
advance fact preapproval or single-detail limit. `worker-verification.md` documents the
finite no-publish connection test and its boundaries.

## What exists today

| Brief stage | Where | Notes |
|---|---|---|
| Legacy inventory / story context | `studio_film_facts`, `story-context.ts` | Legacy approved facts plus trusted version-2 multi-detail context. No live ingestion adapter yet. |
| Daily planning | `src/lib/pal-film/planner.ts` | Open slots coordinated from supported contexts or legacy inputs and 45 days of history. No AI call, no credits. |
| Direction profiles | `src/lib/pal-film/profiles.ts` | Eight versioned directors. Version pinned per film. |
| Film plan | `src/lib/pal-film/contract.ts`, `validate.ts` | Versioned manifest, component and sound registry, repair codes, fingerprint. |
| Queue and lifecycle | `drizzle/migrations/0018_daily_pal_films.sql` | One slot per workspace, local date and Pal. Leases, bounded retries, atomic promote. |
| Render worker | `workers/pal-film/` | SVG scenes drawn with resvg, original score, ffmpeg encode, verification of the encoded file. |
| Studio server | `src/lib/studio-film.server.ts` | `/api/studio/films` for members, signed `/api/public/studio-film-worker` for the worker. |
| Owner experience | `src/components/studio/StudioFilms.tsx` | Above the existing Pal pitches. Play, Share video, Download MP4, Copy caption, feedback, evidence. |

The existing pitches (`pal-story.ts`, `studio-inspiration.server.ts`, `StudioStories.tsx`) are
unchanged and remain coaching for the owner. They never appear as film deliveries.

## Rules the code enforces

- A film is `ready` only through `studio_film_promote`, and the table refuses a `ready` row
  without a verified file inside that workspace's folder.
- Legacy approved lines and trusted sourced story drafts compile to the same versioned manifest;
  factual lines map to evidence and creative language is separately labelled. No live drafting yet.
- No presenters, no recordings, no third-party footage. Original drawings, OFL type and an
  original synthesised score (`workers/pal-film/assets/LICENSES.md`).
- Films, covers and evidence live in the private `studio-films` bucket with no client policies.
  Members receive 30-minute addresses only after their membership is checked.
- Reading the feed, planning and retries never touch the credit ledger. No film debits credits yet.
- Rollout is per workspace (`studio_film_settings.enabled`, off by default) plus a deployment-wide
  stop (`STUDIO_DAILY_FILMS=off`). Turning it off stops new jobs and keeps finished films.

## Running it

```
node workers/pal-film/local.ts clara /tmp/pal-film      # fixture facts -> verified MP4, no database
node workers/pal-film/local.ts all /tmp/pal-film-all    # the same fact through all eight directors
node --test scripts/pal-film-*.test.mjs                 # plan, planner, share and real render tests
```
`scripts/studio-films.integration.sql` is the rollback-only database test.

## Activation, in order

1. Add a `STUDIO_FILM_WORKER_SECRET` of at least 32 characters to the project's secrets.
2. Host the worker (`workers/pal-film/Dockerfile`) with the same secret and
   `STUDIO_FILM_API=https://<site>/api/public/studio-film-worker`. It needs Node 24 and ffmpeg.
3. Publish the site so the two new routes exist on the live address.
4. As a Palmer House operator, open Studio in a pilot workspace and choose
   "Turn on for this workspace" only after separate approval. Legacy facts remain optional;
   autonomous research requires the trusted ingestion adapter, which is not active yet.
5. Watch a first film end to end on a phone: play, share sheet, download, withdraw the fact.

## Not built yet

- Recorded sound, photography and workspace uploads as film material (needs licence records first).
- The business logo in the export; films are signed with the business name in type.
- A live research/AI director and trusted context-ingestion adapter. Offline context and
  multi-detail planning are implemented, but online retrieval/drafting are not active.
- A scheduler. Today the plan is created when a member of an enabled workspace opens Studio.
- A credit price for films and its entry in the existing ledger.
- Narration, timed captions and human scoring of the two creative gates.
