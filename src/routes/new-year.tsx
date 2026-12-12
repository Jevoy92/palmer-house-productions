import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Check, Clock3, Film, CalendarDays } from "lucide-react";
import { useState } from "react";
import { PageShell } from "@/components/site/PageShell";
import { useJanuaryCampaign } from "@/hooks/use-january-campaign";
import { JANUARY_CAMPAIGN, studioJanuaryPrice } from "@/lib/january-campaign";
import {
  PRODUCTION_CONTRACT_TERMS,
  PRODUCTION_TERM_DISCOUNTS,
  productionTermPrice,
  type ProductionContractTerm,
} from "@/lib/production-contracts";
import { SESSION_PRICE, FINISHED_MINUTE_PRICE } from "@/lib/pricing-catalog";
import { cartStore } from "@/lib/cart-store";
import { money } from "@/components/collection/controls";
import { QUICK_CHAT_BOOKING_URL, QUICK_CHAT_DETAILS } from "@/lib/booking-links";
import { studioPlans } from "@/lib/studio-model";
import { rememberStudioIntent } from "@/lib/public-journey";
import { createSeo } from "@/lib/seo";
import founder from "@/assets/work/NonProfit-poster.jpg";
import market from "@/assets/work/FarmersMarket-poster.jpg";
import "@/components/site/january-campaign.css";

function NewYearPage() {
  const { phase, remaining } = useJanuaryCampaign();
  const [term, setTerm] = useState<ProductionContractTerm>(3);
  const navigate = useNavigate();
  const standard = SESSION_PRICE + FINISHED_MINUTE_PRICE;
  const monthly = productionTermPrice(standard, term);
  function requestPlan() {
    cartStore.configurePackage("social-content", { count: 1, sessions: 1 });
    cartStore.setContractMonths(term);
    cartStore.setCuts("social-content", { 15: 0, 30: 0, 60: 1 });
    cartStore.setCampaign(phase === "active" ? JANUARY_CAMPAIGN.code : undefined);
    void navigate({ to: "/checkout" });
  }
  return (
    <PageShell>
      <div className="ny-page">
        <section className="ny-hero">
          <div className="ny-hero-copy">
            <p className="ny-kicker">
              {phase === "ended" ? "YOUR NEXT CHAPTER" : "CYBER WEEK · JANUARY PRODUCTION"}
            </p>
            <h1>
              A new year.
              <br />A real content
              <br />
              <em>rhythm.</em>
            </h1>
            {phase !== "ended" && (
              <p className="ny-price-line">
                Monthly video content for your business from{" "}
                <strong>{money(productionTermPrice(standard, 12))}/month</strong>{" "}
                <s>{money(standard)}</s>
              </p>
            )}
            <p className="ny-lede">
              Less “we should post something.” More work ready to share. Build your video library
              with a production plan that keeps going.
            </p>
            <div className="ny-actions">
              <a className="ny-primary" href="#production">
                Find your production plan <ArrowRight size={18} />
              </a>
              <a className="ny-text-link" href="#studio">
                Explore Content Studio <ArrowUpRight size={17} />
              </a>
            </div>
            <p className="ny-small">
              Pacific Northwest filming. Content Studio, wherever you work.
            </p>
          </div>
          <div className="ny-films">
            <span className="ny-year" aria-hidden="true">
              2027
            </span>
            <figure>
              <img
                src={founder}
                alt="A nonprofit founder sharing her story in a Palmer House production"
                fetchPriority="high"
                width={960}
                height={540}
              />
              <figcaption>People worth listening to.</figcaption>
            </figure>
            <figure>
              <img
                src={market}
                alt="A Pacific Northwest farmers market filmed by Palmer House"
                width={960}
                height={540}
              />
              <figcaption>Work worth showing up for.</figcaption>
            </figure>
            <Link to="/work" className="ny-film-link">
              See what we make <ArrowUpRight size={17} />
            </Link>
          </div>
        </section>
        <section className="ny-deadline" aria-label="January campaign deadline">
          <div>
            <p className="ny-kicker">
              {phase === "ended"
                ? "THE CYBER WEEK WINDOW HAS CLOSED"
                : "START THE CONVERSATION THIS WEEK"}
            </p>
            <h2>
              {phase === "ended"
                ? "Let’s plan your next production."
                : `Monthly content for your business from ${money(productionTermPrice(standard, 12))}/month.`}
            </h2>
            <p>
              {phase === "ended"
                ? "Our regular contract plans are still available. Ask us about current filming dates."
                : `Send your January request by ${JANUARY_CAMPAIGN.deadlineLabel}. Dates are confirmed with our team.`}
            </p>
          </div>
          {phase === "active" && remaining ? (
            <div
              className="ny-countdown"
              aria-label={`Requests close ${JANUARY_CAMPAIGN.deadlineLabel}`}
            >
              <div aria-hidden="true">
                <strong key={remaining.days}>{String(remaining.days).padStart(2, "0")}</strong>
                <span>days</span>
              </div>
              <div aria-hidden="true">
                <strong key={remaining.hours}>{String(remaining.hours).padStart(2, "0")}</strong>
                <span>hours</span>
              </div>
              <div aria-hidden="true">
                <strong key={remaining.minutes}>
                  {String(remaining.minutes).padStart(2, "0")}
                </strong>
                <span>minutes</span>
              </div>
              <div aria-hidden="true" className="ny-countdown-sec">
                <strong key={remaining.seconds}>
                  {String(remaining.seconds).padStart(2, "0")}
                </strong>
                <span>seconds</span>
              </div>
            </div>
          ) : (
            <CalendarDays size={40} aria-hidden="true" />
          )}
        </section>
        <section id="production" className="ny-section">
          <div className="ny-section-heading">
            <p className="ny-kicker">01 / MADE WITH PALMER HOUSE</p>
            <h2>
              One minute.
              <br />
              Your choice of cuts.
            </h2>
            <p>
              Get monthly video content for your business: one filming session and one finished
              minute each month. Choose one 60-second video, two 30-second videos, four 15-second
              videos—or mix them. Need more? Add finished minutes and sessions in your custom plan.
            </p>
          </div>
          <div className="ny-production">
            <div className="ny-scope">
              <h3>A monthly starting point</h3>
              <ul>
                <li>
                  <Film size={20} />
                  <span>
                    <strong>One filming session</strong>Two hours on location, with lighting, audio
                    and direction.
                  </span>
                </li>
                <li>
                  <Clock3 size={20} />
                  <span>
                    <strong>One finished minute</strong>Edited, colored and sound-mixed. $150 per
                    finished minute; a one-minute minimum per session.
                  </span>
                </li>
                <li>
                  <CalendarDays size={20} />
                  <span>
                    <strong>A plan that keeps going</strong>Choose 3, 6 or 12 months. Kickoff and
                    optional strategy scheduling follow confirmation and the first deposit.
                  </span>
                </li>
              </ul>
              <p>
                Standard scope: {money(SESSION_PRICE)} session + {money(FINISHED_MINUTE_PRICE)}{" "}
                finished minute = {money(standard)}/month before your term discount.
              </p>
              <p>
                Entry-level Studio membership is included with ongoing production for brand planning
                and your content calendar.
              </p>
              <Link className="ny-text-link" to="/production-pricing">
                Build a different scope <ArrowUpRight size={17} />
              </Link>
            </div>
            <div className="ny-plan">
              <p className="ny-kicker">CHOOSE YOUR COMMITMENT</p>
              <div className="ny-terms" role="group" aria-label="Production contract length">
                {PRODUCTION_CONTRACT_TERMS.map((months) => (
                  <button
                    key={months}
                    aria-pressed={term === months}
                    onClick={() => setTerm(months)}
                  >
                    <strong>{months} months</strong>
                    <span>{PRODUCTION_TERM_DISCOUNTS[months] * 100}% off</span>
                  </button>
                ))}
              </div>
              <div className="ny-price" aria-live="polite">
                <p className="ny-price-pitch">
                  Get monthly video content for your business for <b>{money(monthly)}/month</b> on a{" "}
                  {term}-month plan
                  {phase === "active" ? " this Cyber Week." : "."}
                </p>
                <s>{money(standard)}</s>
                <strong>
                  {money(monthly)}
                  <small>/ month</small>
                </strong>
                <span>
                  {money(monthly * term)} over {term} months · before tax, travel and extras
                </span>
              </div>
              <div className="ny-payments">
                <span>
                  <b>{money(monthly / 2)}</b> upfront each month
                </span>
                <span>
                  <b>{money(monthly / 2)}</b> on monthly final-asset approval
                </span>
              </div>
              <button className="ny-primary" onClick={requestPlan}>
                Request this production plan <ArrowRight size={18} />
              </button>
              <p className="ny-small">
                Your request is not a booking or charge. Custom items already in your cart stay
                there; review your full estimate next.
              </p>
            </div>
          </div>
        </section>
        <section id="studio" className="ny-section ny-studio">
          <div className="ny-section-heading">
            <p className="ny-kicker">02 / YOUR EVERYDAY CONTENT STUDIO</p>
            <h2>
              The ideas keep coming.
              <br />
              So does the support.
            </h2>
            <p>
              Plan with your Pals. Develop your brand, write scripts and organize the calendar.
              Choose a membership for the tools and the level of human guidance you need.
            </p>
          </div>
          <div className="ny-memberships">
            {(["creator", "business", "partner"] as const).map((id) => {
              const plan = studioPlans[id];
              return (
                <article key={id} data-featured={id === "business"}>
                  <p className="ny-kicker">
                    {id === "creator"
                      ? "THE TOOLKIT"
                      : id === "business"
                        ? "TOOLS + MONTHLY GUIDANCE"
                        : "A CLOSER PARTNERSHIP"}
                  </p>
                  <h3>{plan.name}</h3>
                  <p className="ny-membership-price">
                    {money(
                      phase === "active" && id !== "creator"
                        ? studioJanuaryPrice(plan.price)
                        : plan.price,
                    )}
                    <span>/ month</span>
                  </p>
                  {phase === "active" && id !== "creator" && (
                    <p className="ny-small">
                      <strong>First 3 monthly payments, then {money(plan.price)}/month.</strong> New
                      first paid memberships only. Cancel before renewal.
                    </p>
                  )}
                  <ul>
                    <li>
                      <Check size={16} />
                      Brand DNA, Pals, roadmap and calendar
                    </li>
                    <li>
                      <Check size={16} />
                      {id === "creator"
                        ? "Member help desk"
                        : id === "business"
                          ? "One private strategy hour each month"
                          : "One private strategy session each week"}
                    </li>
                    <li>
                      <Check size={16} />
                      {id === "creator"
                        ? "25% off one filming session per project"
                        : id === "business"
                          ? "50% off one filming session per project"
                          : "One filming session included each month"}
                    </li>
                  </ul>
                  <Link
                    to="/studio/billing"
                    search={{ plan: id, interval: "month" }}
                    onClick={() => rememberStudioIntent({ plan: id, interval: "month" })}
                    className="ny-text-link"
                  >
                    Choose {plan.name} <ArrowRight size={17} />
                  </Link>
                </article>
              );
            })}
          </div>
          {phase === "active" && (
            <p className="ny-small">
              <strong>Cyber Week Studio offer:</strong> 20% off the first three monthly payments on
              a workspace’s first paid Guided or Partner membership. Open checkout by{" "}
              {JANUARY_CAMPAIGN.deadlineLabel} and complete it within 30 minutes. Annual plans,
              existing memberships, the $99 Studio plan and other purchases are excluded. No
              stacking with other offers.
            </p>
          )}
          <p className="ny-small">
            Guided and Partner memberships and production are billed separately. Ongoing production
            includes entry-level Studio membership. Filming benefits apply to the session fee;
            finished runtime, editing, travel and extras are separate. Filming requires a confirmed
            production contract and availability. Membership benefits and term discounts are not
            stacked on the same charge; we confirm the applicable benefit in your quote.
          </p>
          <Link to="/membership/pricing" className="ny-text-link">
            Compare all inclusions, credits and annual billing <ArrowUpRight size={17} />
          </Link>
        </section>
        <section className="ny-next">
          <div>
            <p className="ny-kicker">A HUMAN CONVERSATION IS ALWAYS AN OPTION</p>
            <h2>Not sure what you need yet?</h2>
            <p>Bring the goal. We’ll help you choose the right scope before you commit.</p>
            <a
              href={QUICK_CHAT_BOOKING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ny-primary"
            >
              Book a free discovery call <ArrowUpRight size={18} />
            </a>
            <p className="ny-small">{QUICK_CHAT_DETAILS}. Choose an available time.</p>
          </div>
          <ol>
            <li>
              <b>01</b>
              <span>
                <strong>Shape the plan</strong>Choose the runtime, cuts and contract—or start with a
                discovery call.
              </span>
            </li>
            <li>
              <b>02</b>
              <span>
                <strong>Confirm and kick off</strong>Approve the scope and contract, pay the first
                50%, then arrange your kickoff.
              </span>
            </li>
            <li>
              <b>03</b>
              <span>
                <strong>Film, approve, repeat</strong>Approve each month’s final assets and pay the
                remaining 50%.
              </span>
            </li>
          </ol>
        </section>
        <div className="ny-terms-copy">
          <h2>The details, clearly.</h2>
          <p>
            Production discounts are 10% for 3 months, 15% for 6 months and 20% for 12 months. The
            example covers one filming session and one finished minute per month. Extra finished
            minutes are {money(FINISHED_MINUTE_PRICE)} each before the term discount. Add-ons,
            travel and applicable taxes are extra. Discounts are not cumulative. Existing signed
            agreements are unchanged.
          </p>
          <p>
            Cyber Week is the January planning window, not an additional discount on top of contract
            savings. Regular term discounts remain available after the window closes. January dates,
            filming location, deliverable mix and scope must be confirmed in writing. Sending a
            request does not reserve a date; payment and scheduling follow the accepted proposal.
          </p>
        </div>
      </div>
    </PageShell>
  );
}
export const Route = createFileRoute("/new-year")({
  head: () =>
    createSeo({
      title: "Plan Your 2027 Content | Palmer House Productions",
      description:
        "Build your video library with 3-, 6- or 12-month production plans. Save 10%, 15% or 20%, choose your finished runtime and cuts, and explore Content Studio.",
      pathname: "/new-year",
    }),
  component: NewYearPage,
});
