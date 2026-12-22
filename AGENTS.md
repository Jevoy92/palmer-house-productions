<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
- Expo guest demo (/expo/demo) is stateless on the client and metered only by the server-only expo_demo_usage table; it never touches member credits or saves guest content — keeps booth guests isolated and the bill capped.
- Customer booking emails go through `queueCustomerEmail`, which atomically claims a deterministic key in `customer_email_outbox` and is retried by the queue processor on failure; it never throws — payment fulfillment must not depend on email delivery, and newsletter preferences never block service emails.
- Booking CTAs link to Google appointment pages in `src/lib/booking-links.ts`; clicking never marks a call scheduled, and paid-only CTAs gate on `isActivePaidMember`.
- Customer-email retries keep the email processor awake with one content-free internal marker in the transactional queue, settled before any send logic; never use it for anything else — it avoids reading vault secrets or adding a permanent cron.
- Studio database types derive from generated types with only the Pal-save color argument widened to nullable; PostgreSQL uses NULL to preserve the saved color, which generated RPC types cannot express.
- Daily Pal editions are pinned by the inspiration insert trigger and accessed through service-role-only inspiration RPCs; this keeps each UTC day's first story stable without exposing edition rows to clients.
- Pal v2 saves retain the initial conflict check but re-read Brand Identity after the legacy save before restoring color; grant only accent_color UPDATE in addition to existing editable profile columns to protect identity fields.
- Daily Pal Stories compile trusted sourced context or legacy approved inputs into versioned plans; the separate `workers/pal-film` process encodes files and only verified exports reach `studio_film_promote` — the web runtime cannot encode and drafts never count as deliveries. Spec: `docs/daily-pal-stories/`.
- Worker diagnostics are finite, signed, default-off and confined to a non-customer storage prefix with all workspace flags off — connection tests must never fabricate production jobs or weaken leases.
- Film tables, functions and the `studio-films` bucket are service-role only; members go through `/api/studio/films` after a membership check and the worker through the HMAC-signed `/api/public/studio-film-worker` — the worker holds no database or storage credentials.
