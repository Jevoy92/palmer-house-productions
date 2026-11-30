import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useJanuaryCampaign } from "@/hooks/use-january-campaign";
import { CyberCountdown } from "./CyberCountdown";
import "./january-campaign.css";

const TICKER = ["CYBER WEEK", "20% OFF", "JANUARY PRODUCTION", "ENDS DEC 6"];

export function JanuaryCampaignBanner() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { phase, remaining } = useJanuaryCampaign();
  if (phase !== "active" || pathname === "/new-year") return null;
  const run = [...TICKER, ...TICKER, ...TICKER];
  return (
    <div className="cy-banner">
      <span className="cy-live">
        <i aria-hidden="true" /> LIVE
      </span>
      <div className="cy-marquee" aria-label="Cyber Week: save 20% on January production. Ends December 6.">
        <div className="cy-marquee-track" aria-hidden="true">
          {[0, 1].map((copy) => (
            <span key={copy}>
              {run.map((t, i) => (
                <span key={i}>
                  {t}
                  <b> · </b>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>
      <div className="cy-banner-end">
        <span className="cy-ends">ENDS IN</span>
        <CyberCountdown remaining={remaining} variant="compact" />
        <Link className="cy-banner-cta" to="/new-year">
          Explore the offer <ArrowRight size={15} />
        </Link>
      </div>
    </div>
  );
}
