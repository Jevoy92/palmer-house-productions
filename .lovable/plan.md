# Make the Cyber Week sale feel big: banner, countdown and offer block

## What's there today
- Site-wide strip (`JanuaryCampaignBanner`): one line of small text on flat purple, with no timer.
- `/new-year` deadline section: a heading plus three static boxes (days / hours / minutes) that only change once a minute.

## References reviewed
- Live-clock heroes where the timer is the main visual, with huge digits ticking every second and a designed "ended" state (PaneFlow holiday templates).
- Boot-screen / terminal styling: mono "DEALS END IN" labels, scrolling ticker text, glitch-offset headline (Swiper Cyber Monday Glitch).
- Timers placed in two spots: a site-wide bar and an inline timer at the decision point (Shopify timer guide).

The adaptation follows house rules: light base, flat Pal colours, no gradients, no pill shapes.

## 1. Site-wide banner, rebuilt as a live ticker
- Thin strip with a scrolling marquee: CYBER WEEK · 20% OFF · JANUARY PRODUCTION · ENDS DEC 6 ·, repeating.
- A live compact clock (DD:HH:MM:SS, ticking every second, mono digits) pinned at the right, with an "Explore the offer →" button.
- A small blinking "LIVE" dot.
- The marquee pauses on hover and stops entirely for people who've set their device to reduce motion.
- On phones, the marquee and the clock each get their own row.

## 2. `/new-year` countdown, rebuilt as the main visual
- Full-width section with a giant "20%" in display type. A flat offset copy sits behind it in a second Pal colour for the glitch look (solid, not a gradient).
- Four oversized flip-style digit cards (days, hours, minutes, seconds). Each digit flips when it changes.
- A mono label, "> REQUESTS CLOSE DEC 6 · 11:59 PM PACIFIC", typed out once when the section comes into view.
- A progress rail showing how much of the week has passed.
- Two clear buttons: "Plan my January production" and "See Studio offer".
- Ended state: the digits turn to "CLOSED" and the copy switches to the current "Let's plan your next production" message, so the page never sits at 00:00:00.

## 3. Studio and pricing mentions
- The Cyber Week line in Studio billing and on membership pricing gets the same compact live clock, so the deadline shows where people make the decision.

## Not changing
- Dates, the 20% / 3-month rules, the coupon, checkout, eligibility and all wording about terms.

## Technical details
- New `CyberCountdown` component with `full` and `compact` variants, driven by a 1-second interval. `januaryTimeRemaining` gains a `seconds` field. The values are client-only after mount to avoid hydration mismatch (render placeholders "--" on the server).
- Flip animation in CSS (`@keyframes` rotateX on the changed digit only), `prefers-reduced-motion` respected, and `aria-live` off on the ticking digits. A single `aria-label` holds the deadline text.
- Styles in `january-campaign.css` use existing Pal tokens and `-soft` variants. No `<alpha-value>`, no gradients, no `rounded-full` labels.
- Keep the existing `.ny-banner` hiding rule on `/new-year`.
- Check in the browser at desktop and phone sizes. Add a unit test for the seconds field and the ended state.
