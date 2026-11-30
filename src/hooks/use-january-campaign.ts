import { useEffect, useState } from "react";
import { januaryCampaignPhase, januaryCampaignProgress, januaryTimeRemaining } from "@/lib/january-campaign";
export function useJanuaryCampaign() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return {
    phase: now === null ? null : januaryCampaignPhase(now),
    remaining: now === null ? null : januaryTimeRemaining(now),
    progress: now === null ? 0 : januaryCampaignProgress(now),
  };
}
