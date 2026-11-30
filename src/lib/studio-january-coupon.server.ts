import type Stripe from "stripe";
import { JANUARY_CAMPAIGN, STUDIO_JANUARY_INTRO } from "./january-campaign";

/** Server-applied coupon only; no public code, stacking or alternate prices. */
export async function ensureStudioJanuaryCoupon(stripe: Pick<Stripe, "coupons">): Promise<string> {
  const promo = STUDIO_JANUARY_INTRO;
  const redeemBy =
    Math.floor(Date.parse(JANUARY_CAMPAIGN.endsAt) / 1000) + promo.checkoutWindowMinutes * 60;
  let coupon: Stripe.Coupon;
  try {
    coupon = await stripe.coupons.retrieve(promo.couponId);
  } catch (error) {
    if ((error as { code?: string }).code !== "resource_missing") throw error;
    coupon = await stripe.coupons.create(
      {
        id: promo.couponId,
        name: "Cyber Week · 20% off first 3 months",
        percent_off: promo.percentOff,
        duration: "repeating",
        duration_in_months: promo.months,
        redeem_by: redeemBy,
      },
      { idempotencyKey: promo.couponId },
    );
  }
  if (
    !coupon.valid ||
    coupon.percent_off !== promo.percentOff ||
    coupon.duration !== "repeating" ||
    coupon.duration_in_months !== promo.months ||
    coupon.redeem_by !== redeemBy ||
    coupon.amount_off != null ||
    coupon.applies_to?.products?.length
  )
    throw new Error(
      "The Studio introduction offer needs a billing check. No payment was taken. Please contact Palmer House.",
    );
  return coupon.id;
}
