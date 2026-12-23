# Historical verification — setup retired on 23 December 2026

The following records the earlier local storage test, not current setup instructions.
The worker, diagnostic API, shared-secret setup and container were removed at the
owner's request. Do not follow or reintroduce the retired commands below.

Verified in the earlier run: original 13-second 1080×1920 H.264/AAC film (956,134 bytes),
cover (61,886 bytes), matching private-readback SHA-256 hashes, public-read denial,
invalid signature 401, wrong run scope 403, duplicate upload 409 and cleanup.
Metadata after cleanup showed zero enabled workspaces, facts, slots and bucket objects.
No customer film or external worker deployment was created.

Video SHA-256: `4d4154b8bd9e891ed48e1b16a291e517332cb358615ecd182c7d4eead24040d1`.
Cover SHA-256: `df7c29a0038dfd868ba7fafbc73ebe6148be57544d757120953eca68996130d9`.

---

# Finite worker/private-storage verification

Nothing in this procedure publishes the website, enables a workspace, creates a
customer film, changes database rows, posts socially or calls an AI service.

## Local prerequisites

- Node 24+, ffmpeg and ffprobe.
- `node workers/pal-film/preflight.ts` checks all five font hashes and both encoders.
- The worker has its own exact dependency versions and `bun.lock`. Its Dockerfile
  installs only those dependencies with a frozen lock, not the website's dependencies.
- The container is unprivileged. A container build/host run is a separate check; local
  success is not evidence that a third-party host or image build has been exercised.

## Storage diagnostic

Render original local test material to a temporary folder, then run the operator-only
finite loopback harness:

```text
node workers/pal-film/local.ts clara /tmp/pal-film-connection
PAL_FILM_STORAGE_SMOKE=approved bun scripts/pal-film-storage-smoke.ts /tmp/pal-film-connection/clara
```

The harness binds only 127.0.0.1 on an ephemeral port and invokes the real existing
worker handler. Its isolated, non-production test signing key exists only for that
test process; it does not configure the development server or published site.
The server-side test process uses the existing private storage client; the rendering
worker never needs storage/database credentials. For a separate worker process,
explicitly pass only PATH, HOME and the required worker variables, not the parent's
database/third-party credentials.

The signed diagnostic is default off. When explicitly enabled for one UUID and less
than 30 minutes, it uses only two fixed `_diagnostics/<run>/connection` paths. It
requires zero enabled workspaces, cannot claim/promote a film and refuses caller paths.
Upload addresses disallow overwrite. Repeat address requests before an upload resolve
to the same two paths; they do not create more objects. These are bounded diagnostic
capabilities, not a production job queue.

The test checks invalid signing, an empty queue, wrong run scope, private MP4/cover
upload, duplicate refusal after upload, signed readback hashes, public denial, cleanup
and disabled diagnostic behavior. Results contain no tokens or signed URLs. If an
upload or read fails, cleanup is still attempted and failures are reported. Verify the
bucket is empty afterward with database metadata; do not rely only on the cleanup reply.

## External deployment is held

No paid host, public preview link or tunnel is created. The production worker's shared
secret is not the loopback test key. Set it through the secure project secret form when
connecting an approved host. The current live site does not have the unpublished API;
the locked preview's external reachability must be verified rather than presumed.
Run `STUDIO_FILM_ONCE=true` for a finite authenticated empty-queue probe before starting
a persistent worker. All workspace flags stay off until separate rollout approval.