import {
  isProductionContractTerm,
  productionTermPrice,
  validCutMix,
  type CutMix,
  type ProductionContractTerm,
} from "./production-contracts";
import {
  ADD_ONS,
  DIY_DOWNLOADS,
  PACKAGE_PRICING_BASIS,
  computePackagePrice,
  getItemById,
  getPackageById,
  getPackageScope,
  validatePackageConfiguration,
  type SelectedMap,
} from "./pricing-catalog";
import {
  buildReceiptLines,
  cartSubtotal,
  getKitDurationSeconds,
  getKitCuts,
  getKitSessionCount,
  kitAddOnCountKey,
  normalizeCartState,
  type CartState,
  type PurchaseCadence,
  type VideoDurationSeconds,
} from "./cart-store";
import { offerUnitPrice, type OfferCode } from "./offer-catalog";

export type CheckoutConfiguration = {
  contractMonths?: ProductionContractTerm;
  cuts?: CutMix;
  id: string;
  qty: number;
  count?: number;
  sessions?: number;
  durationSeconds?: VideoDurationSeconds;
  cadence: PurchaseCadence;
  addOnIds: string[];
};

export type QuoteCustomer = {
  name: string;
  email: string;
  company?: string;
  city?: string;
  timing?: string;
  recipient?: string;
  note?: string;
  gift?: boolean;
  expandedScriptwriting?: boolean;
};

export type QuoteSnapshot = {
  contractMonths?: import("./production-contracts").ProductionContractTerm;
  reference: string;
  items: CheckoutConfiguration[];
  offerCode?: OfferCode;
  pricingBasis: typeof PACKAGE_PRICING_BASIS;
  subtotal: number;
  /** Legacy payment estimate: production deposit plus full digital-product cost. */
  deposit: number;
  cadenceMix: "one-time" | "monthly" | "mixed";
  customer?: QuoteCustomer;
};

const diyIds = new Set(DIY_DOWNLOADS.map((item) => item.id));

export function cartToCheckoutItems(input: CartState): CheckoutConfiguration[] {
  const cart = normalizeCartState(input);
  return Object.entries(cart.selected).map(([id, qty]) => {
    const pkg = getPackageById(id);
    if (pkg) {
      return {
        id,
        qty,
        count: cart.counts[id] ?? pkg.editable!.defaultCount,
        sessions: getKitSessionCount(cart.counts, id),
        cuts:
          pkg.lane === "evergreen"
            ? undefined
            : getKitCuts(cart.counts, id, cart.counts[id] ?? pkg.editable!.defaultCount),
        durationSeconds:
          pkg.lane === "evergreen" ? undefined : getKitDurationSeconds(cart.counts, id),
        cadence: "monthly",
        contractMonths: cart.contractMonths,
        addOnIds: ADD_ONS.filter(
          (a) =>
            cart.counts[kitAddOnCountKey(id, a.id)] &&
            (!a.applicablePals || a.applicablePals.includes(pkg.lane)),
        ).map((a) => a.id),
      };
    }
    return {
      id,
      qty,
      cadence: diyIds.has(id) ? ("one-time" as const) : cart.cadence,
      addOnIds: [],
    };
  });
}

export function getCadenceMix(
  items: Pick<CheckoutConfiguration, "cadence">[],
): QuoteSnapshot["cadenceMix"] {
  const hasMonthly = items.some((item) => item.cadence === "monthly");
  const hasOneTime = items.some((item) => item.cadence === "one-time");
  return hasMonthly && hasOneTime ? "mixed" : hasMonthly ? "monthly" : "one-time";
}

export function buildQuoteSnapshot({
  cart,
  reference,
  customer,
}: {
  cart: CartState;
  reference: string;
  customer?: QuoteCustomer;
}): QuoteSnapshot {
  const normalized = normalizeCartState(cart);
  const lines = buildReceiptLines(normalized);
  const items = cartToCheckoutItems(normalized);
  return {
    reference,
    contractMonths: normalized.contractMonths,
    items,
    offerCode: normalized.offerCode,
    pricingBasis: PACKAGE_PRICING_BASIS,
    subtotal: cartSubtotal(lines),
    deposit:
      Math.round(
        lines.reduce(
          (sum, line) => sum + line.price * line.qty * (diyIds.has(line.id) ? 1 : 0.5),
          0,
        ) * 100,
      ) / 100,
    cadenceMix: getCadenceMix(items),
    customer,
  };
}

export function selectedMapFromItems(items: CheckoutConfiguration[]): SelectedMap {
  return items.reduce<SelectedMap>((selected, item) => {
    selected[item.id] = (selected[item.id] ?? 0) + item.qty;
    return selected;
  }, {});
}

export type PricedCheckoutLine = {
  configuration: CheckoutConfiguration;
  name: string;
  description: string;
  scope: string;
  isDigital: boolean;
  unitPrice: number;
  total: number;
};

/** Authoritative validation and pricing, shared by the server and focused tests.
 * Never accepts client totals or allows arbitrary add-on IDs/copies to change a quote.
 */
export function priceCheckoutItems(
  items: CheckoutConfiguration[],
  offerCode?: OfferCode,
): PricedCheckoutLine[] {
  if (!Array.isArray(items) || items.length < 1 || items.length > 30)
    throw new Error("Choose 1–30 catalog items.");
  const selected = selectedMapFromItems(items.filter((item) => item.cadence === "one-time"));
  const seen = new Set<string>();
  return items.map((input) => {
    const item = getItemById(input.id);
    if (!item || item.id !== input.id)
      throw new Error(
        `Package has changed or is unavailable: ${input.id}. Review the current catalog.`,
      );
    if (seen.has(item.id)) throw new Error(`Duplicate catalog item: ${item.id}`);
    seen.add(item.id);
    if (!Number.isInteger(input.qty) || input.qty < 1 || input.qty > 20)
      throw new Error(`Invalid quantity: ${item.id}`);
    if (input.cadence !== "one-time" && input.cadence !== "monthly")
      throw new Error("Invalid purchase cadence.");
    if (
      !Array.isArray(input.addOnIds) ||
      input.addOnIds.length > 12 ||
      new Set(input.addOnIds).size !== input.addOnIds.length
    )
      throw new Error("Invalid or duplicate add-ons.");
    if (input.durationSeconds !== undefined && ![15, 30, 60].includes(input.durationSeconds))
      throw new Error("Invalid video duration.");
    const pkg = getPackageById(item.id);
    const isDigital = diyIds.has(item.id);
    if (
      !pkg &&
      (input.count !== undefined ||
        input.sessions !== undefined ||
        input.durationSeconds !== undefined ||
        input.addOnIds.length)
    )
      throw new Error(`This item does not accept production scope: ${item.id}`);
    if (isDigital && input.cadence !== "one-time")
      throw new Error("Digital products are one-time purchases.");
    if (pkg?.lane === "evergreen" && input.durationSeconds !== undefined)
      throw new Error("Episode runtime is configured in five-minute blocks.");
    const config = pkg ? validatePackageConfiguration(pkg, input.count, input.sessions) : undefined;
    if (input.cuts && (!pkg || pkg.lane === "evergreen" || !validCutMix(input.cuts, config!.count)))
      throw new Error("Cut mix exceeds the selected finished runtime or is invalid.");
    const addOns = input.addOnIds.map((id) => {
      const addOn = ADD_ONS.find((a) => a.id === id);
      if (!addOn || !pkg || (addOn.applicablePals && !addOn.applicablePals.includes(pkg.lane)))
        throw new Error(`Unavailable add-on for this package: ${id}`);
      return addOn;
    });
    const basePrice = pkg ? computePackagePrice(pkg, config!.count, config!.sessions) : item.price;
    const addOnPrice = addOns.reduce((sum, a) => sum + a.price, 0);
    if (
      input.contractMonths !== undefined &&
      (!pkg || !isProductionContractTerm(input.contractMonths))
    )
      throw new Error("Invalid production contract term.");
    const unitPrice = pkg
      ? productionTermPrice(basePrice, input.contractMonths) + addOnPrice
      : offerUnitPrice({
          code: offerCode,
          itemId: item.id,
          baseUnitPrice: basePrice,
          addOnUnitPrice: addOnPrice,
          qty: input.qty,
          selected,
        });
    const scope = [
      pkg ? getPackageScope(pkg, config!.count, config!.sessions) : "",
      pkg
        ? `Monthly production${input.contractMonths ? ` · ${input.contractMonths}-month contract` : " · contract term to choose"}`
        : input.cadence === "monthly"
          ? "Monthly"
          : "One-time",
      addOns.length ? `Add-ons: ${addOns.map((a) => a.name).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      configuration: { ...input, ...config },
      name: item.name,
      description: item.description,
      scope,
      isDigital,
      unitPrice,
      total: Math.round(unitPrice * input.qty * 100) / 100,
    };
  });
}
