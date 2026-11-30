import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageHero, Section } from "@/components/site/PageShell";
import { ArrowRight } from "lucide-react";
import { ProductionContractPicker } from "@/components/collection/ProductionContractPicker";
import { cartStore, useCart } from "@/lib/cart-store";
import { PRODUCTION_CONTRACT_NOTE } from "@/lib/production-contracts";
import { QUICK_CHAT_BOOKING_URL } from "@/lib/booking-links";
import { createSeo } from "@/lib/seo";
import "@/components/collection/collection.css";
function OffersPage() {
  const cart = useCart();
  return (
    <PageShell>
      <PageHero
        eyebrow="Production partnerships"
        title="Build a library."
        highlight="Keep the momentum."
        subtitle="Choose a 3-, 6- or 12-month production commitment and save 10%, 15% or 20%. Build the scope around your business, then choose the cuts within your finished runtime."
        primary={{ label: "Build your plan", to: "/production-pricing" }}
        secondary={{ label: "January + Studio offers", to: "/new-year" }}
      />
      <Section>
        <div className="mx-auto max-w-3xl">
          <ProductionContractPicker
            value={cart.contractMonths}
            onChange={cartStore.setContractMonths}
          />
          <p className="my-6 leading-relaxed text-muted-foreground">
            {PRODUCTION_CONTRACT_NOTE} Custom builds, extra minutes and add-ons stay available in
            your cart. Term discounts do not stack with other production offers.
          </p>
          <Link to="/shop" className="ny-primary">
            Explore production packages <ArrowRight size={18} />
          </Link>
          <p className="mt-6">
            <a
              href={QUICK_CHAT_BOOKING_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ny-text-link"
            >
              Start with a free discovery call <ArrowRight size={16} />
            </a>
          </p>
        </div>
      </Section>
    </PageShell>
  );
}
export const Route = createFileRoute("/offers")({
  head: () =>
    createSeo({
      title: "Production Plans & Offers | Palmer House Productions",
      description:
        "Save 10%, 15% or 20% with 3-, 6- and 12-month production contracts. Choose your runtime, cuts and custom scope.",
      pathname: "/offers",
    }),
  component: OffersPage,
});
