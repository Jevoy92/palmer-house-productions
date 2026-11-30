import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useJanuaryCampaign } from "@/hooks/use-january-campaign";
import "./january-campaign.css";
export function JanuaryCampaignBanner() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { phase } = useJanuaryCampaign();
  if (phase !== "active" || pathname === "/new-year") return null;
  return (
    <Link className="ny-banner" to="/new-year">
      <span>CYBER WEEK · PLAN YOUR JANUARY</span>
      <strong>Save up to 20% on your production commitment.</strong>
      <span>
        Explore the plans <ArrowUpRight size={16} />
      </span>
    </Link>
  );
}
