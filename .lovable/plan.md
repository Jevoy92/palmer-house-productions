# Remove the dedicated Studio film worker

## Goal
Remove the dedicated worker and its hosting/secret setup from Daily Pal Stories. Keep the broader sourced-story direction and private delivery safeguards. Do not replace it with another service the owner has to manage.

## Current state confirmed in this turn
- The unpublished app contains a signed worker endpoint, a polling worker and worker-hosting instructions.
- The planner supports sourced multi-detail context alongside legacy approved inputs. Live research and automatic drafting are not active.
- The encoder is separate because this website’s server runtime cannot spawn ffmpeg. This is a runtime constraint, not a requirement that the owner operate a worker.
- The worker-secret form was cancelled before execution. No external worker deployment was performed.

## Changes
1. Remove the dedicated polling worker, its HTTP transport, container deployment files, preflight setup and worker-specific storage diagnostic endpoint/harness.
2. Remove the app’s worker request handler and public worker endpoint. Preserve member authorization, private film playback, downloads, sharing and source checks.
3. Remove worker-hosting and secret-setup requirements from current documentation and the work tracker. Keep the original brief and prior verification evidence as historical reference, explicitly superseded.
4. Keep reusable scene rendering and file verification code only as an internal test/export library, not a hosted worker. Update its imports and tests so nothing expects a worker process or shared worker secret.
5. Preserve sourced-story planning, eight Pal styles and legacy content. Leave existing database tables, functions, migration history and private storage unchanged; there is no need for destructive schema cleanup.
6. Keep workspace rollout flags off. Do not queue new films for a removed export path, label a plan ready, or promise automatic finished-video delivery before a replacement export path exists.

## Replacement export boundary
A finished MP4 still needs something to assemble and encode it. Investigate an app-owned managed export approach that does not require an owner-managed worker. Confirm actual capabilities, private-storage delivery, content-sharing permissions and costs before proposing a provider or activating calls. No provider connection, paid generation or external upload is authorized by this removal plan.

Removing the dedicated worker does not by itself implement automatic daily MP4 export. That remains a clearly disclosed limitation until a supported replacement is approved and exercised end to end. Existing private ready films, if present, must remain playable.

## Checks
- Run the relevant planner, manifest, file-share and renderer tests after updating their imports.
- Test that the removed worker/diagnostic paths no longer accept work and that members still cannot access another workspace’s films.
- Check the latest app build feedback; resolve errors introduced by removal.
- Confirm no publication, workspace activation, customer-data change or paid external call occurred.
- Record the removal task and replacement-export limitation in the work tracker in build mode, then save the code changes in a commit.

## Not included
Website publication, enabling any workspace, removing stored films or database objects, changing billing, automatic social posting, paid export services or another host/secret setup.
