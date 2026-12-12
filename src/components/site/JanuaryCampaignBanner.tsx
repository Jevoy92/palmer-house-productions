import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useJanuaryCampaign } from "@/hooks/use-january-campaign";
import { productionTermPrice } from "@/lib/production-contracts";
import { SESSION_PRICE, FINISHED_MINUTE_PRICE } from "@/lib/pricing-catalog";
import "./january-campaign.css";

const FROM_PRICE = productionTermPrice(SESSION_PRICE + FINISHED_MINUTE_PRICE, 12).toLocaleString(
  "en-US",
);
export function JanuaryCampaignBanner() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { phase, remaining } = useJanuaryCampaign();
  if (phase !== "active" || pathname === "/new-year") return null;
  return (
    <Link className="ny-banner" to="/new-year">
      <span>
        <i className="ny-live-dot" aria-hidden="true" />
        CYBER WEEK · PLAN YOUR JANUARY
      </span>
      <strong>Monthly video content for your business from ${FROM_PRICE}/month.</strong>
      {remaining && (
        <span className="ny-banner-time" aria-label="Time left in the offer">
          {remaining.days}d {String(remaining.hours).padStart(2, "0")}h{" "}
          {String(remaining.minutes).padStart(2, "0")}m {String(remaining.seconds).padStart(2, "0")}
          s left
        </span>
      )}
      <span>
        Explore the plans <ArrowUpRight size={16} />
      </span>
    </Link>
  );
}
