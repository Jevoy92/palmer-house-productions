# Let credits do their job

Members pay for credits so the Pals can work for them. Studio should stop treating every use of credits as something to warn about or hold back. The Usage & billing breakdown stays as the one place that shows where credits went.

## What members will notice

1. No cost reminder before each action
   - Remove the small "1 credit per reply", "30 credits for this creation" and "Reserved while working. Released if it fails." lines that sit beside chat, images, campaigns, research, documents and Pal portraits.
   - The only thing left in those spots: when the balance is too low to finish that action, a short "Add credits to continue" link.

2. Daily stories arrive without asking
   - Today, new daily ideas only start after the member presses "Prepare", because that button was kept as a spending gate.
   - Change: the first time a member opens Studio each day, the Pals prepare that day's stories on their own, drawing on the member's credits like any other work. The button stays only as "make more" for an extra batch.
   - If the balance is empty, the day's existing stories stay and one calm line points to Usage & billing.

3. Quieter wording everywhere
   - Drop "No credits were used" / "No extra research credits were charged" tails from routine notices. Keep them only where something actually failed after credits were held, since that is real information.
   - Remove the "A little top-up goes a long way" nudge that appears at 20% of the allowance. Keep the plain empty-balance message.
   - Remove the low-balance dot on the credits button until the balance is nearly empty.
   - Start Here: replace "Check the credit estimate before generating" with a line about what credits unlock.

4. Public pages match
   - Home, Membership, Membership pricing, the trial guide and the FAQ currently promise "the cost is shown before you generate". Reword to: credits power everything in Studio, the breakdown shows where they went, and more can be added any time.
   - The per-action credit table on the pricing page stays, since that is where people compare plans.

## What stays as it is

- Usage & billing: balance, the breakdown of recent use, and buying more credits.
- Work still stops when the balance cannot cover it. Nothing is charged without credits behind it.
- Credits still come back if a creation fails.
- Your own monthly ceiling on the AI bill for the whole Studio (currently $1,000) stays. It protects Palmer House, not member wallets, and members never see it unless it is hit.
- No change to plans, prices, credit amounts per action, top-up packs or anything in Stripe.
- Nothing is published.

## Daily Pal films

The held film export was partly held on cost grounds. With this direction, cost alone is no longer a reason to hold it: a finished film would simply use credits like other work. Choosing the export method and its credit price is still a separate step and is not part of this plan.

## Technical details

- `src/components/studio/StudioCredits.tsx`: `StudioCreditCost` renders nothing unless `summary.available < cost`; remove the `low` nudge block except at zero; tighten the pill dot threshold. Call sites (Assistant, ChatActions, ContentEngine, DraftImage, CustomPal, YourPal, StudioApp) need no edits.
- `src/components/studio/StudioInspiration.tsx`: on first load per local day, call `prepare(true)` once when the daily edition is incomplete; guard with the existing server claim/lease so two tabs cannot double-run. Update the "Only the Prepare button starts a paid batch" comment and the empty-state copy.
- `src/lib/studio-inspiration.server.ts`: keep the `requested ?? daily` check so stale tabs still cannot trigger non-daily batches; daily auto-prepare sends `daily: true`. Reword the paused message.
- Server copy edits in `pal-web-research.server.ts`, `studio-shared-research.server.ts`, `studio-credit-runtime.server.ts`, `studio-transcription*.ts`, `StudioApp.tsx`, `StudioStartHere.tsx`.
- Public copy in `PublicHome.tsx`, `membership.tsx`, `membership.sprint.tsx`, `membership.pricing.tsx`, `faq.tsx`.
- The live `reserve_studio_credits` function already charges proactive work to the member wallet and no longer applies a separate automatic cap, so no migration is needed. The unused `automatic_monthly_budget` argument is left alone.
- Tests: update `scripts/studio-credit.test.mjs` for the cost line (hidden when affordable, shown when short) and add one for once-per-day auto-prepare; check Studio in the browser at phone width.
- Update the Credits System memory note, which still says the system "encourages smart usage".
