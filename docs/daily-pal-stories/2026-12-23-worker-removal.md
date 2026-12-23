# Owner direction: no dedicated film worker

The owner rejected the dedicated Studio film worker and its host/shared-secret setup.
This supersedes earlier worker-deployment directions. No replacement service the owner
has to operate is introduced.

The polling worker, HTTP transport, container, preflight, signing helper and public
worker/diagnostic endpoint are removed. The original illustration/kinetic renderer is
retained under `scripts/pal-film` solely as an internal export-test library. It is not
an app background service or an owner setup step.

Member authorization, private playback/share/download and evidence remain intact.
Existing database objects, migrations and files are preserved. New automatic queue
creation is off, and enabling a workspace is refused while automatic export has no
replacement. Turning an existing workspace off remains available.

## Replacement investigation

The platform's AI Gateway guidance supports generated video jobs followed by downloading
the resulting bytes into app storage. This does not establish a drop-in deterministic
renderer for the existing illustrated scene manifests, measured typography and precisely
timed sound. The knowledge lookup did not confirm a managed deterministic rendering
integration for this project. No provider has been chosen, connected or exercised.

A suitable app-owned export approach must meet the brief's actual-film quality, source
rights, private delivery and bounded cost requirements. Provider capabilities, data
handling and charges need verification before activation. No paid calls or external
upload of private business material occurred during removal.

Finished automatic daily MP4 export remains unavailable until that replacement exists.
Removing the worker does not silently turn a plan into a video or replace it with canned
output. The broader researched-story planning contract and eight Pal directions remain.