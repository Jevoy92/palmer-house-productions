import type { FilmBrand, FilmFact } from "../planner.ts";

/**
 * Fictional test business from the brief. These facts stand in for an owner's
 * approved inventory in tests and local renders. Never served to a real workspace.
 */
export const oatWorkspaceId = "0a7c0de0-0000-4000-8000-000000000a7c";
export const oatBrand: FilmBrand = {
  name: "Oat & Co.",
  colors: { primary: "#2B2A33", secondary: "#F2D9A0", accent: "#B4472E" },
};
const fact = (id: string, value: Omit<FilmFact, "id" | "workspaceId" | "status">): FilmFact => ({
  id,
  workspaceId: oatWorkspaceId,
  status: "approved",
  ...value,
});
export const oatFacts: FilmFact[] = [
  fact("11111111-1111-4111-8111-111111111111", {
    kind: "process",
    topic: "Granola cup",
    audience: "Takeaway breakfast customers",
    question: "Why the tiny cup?",
    statement: "Granola rides separately.",
    reason: "So it stays crunchy.",
    payoff: "Pour when you’re ready.",
    offer: "Takeaway yogurt + granola",
    takeaway: "Separate packing helps preserve crunch.",
    caption:
      "The little cup has a job. We pack the granola separately so you get to decide when the crunch goes in.",
    parts: [
      { label: "Granola cup", glyph: "cup" },
      { label: "Yogurt bowl", glyph: "bowl" },
    ],
    sourceNote: "Menu item 17 and packing note 4",
    sourceDate: "2026-06-01",
    expiresOn: null,
  }),
  fact("22222222-2222-4222-8222-222222222222", {
    kind: "event",
    topic: "Side door pickup",
    audience: "Customers collecting a preorder",
    question: "Picking up a preorder?",
    statement: "Use the side door.",
    reason: "It opens onto the packing bench.",
    payoff: "Your order is waiting there.",
    offer: "Preorder pickup, 7 to 11",
    takeaway: "Preorders are collected at the side door.",
    caption: "Preorder pickup is at the side door, right by the packing bench. Open 7 to 11.",
    parts: [
      { label: "Side door", glyph: "door" },
      { label: "Packing bench", glyph: "box" },
      { label: "Your order", glyph: "bag" },
    ],
    sourceNote: "Pickup instructions on the order confirmation",
    sourceDate: "2026-05-20",
    expiresOn: null,
  }),
  fact("33333333-3333-4333-8333-333333333333", {
    kind: "offer",
    topic: "Loaf sizes",
    audience: "People hosting dinner",
    question: "Half loaf or whole?",
    statement: "A half loaf serves four.",
    reason: "A whole loaf serves eight.",
    payoff: "Order the size that fits.",
    offer: "Sourdough, half or whole",
    takeaway: "A half loaf serves four and a whole loaf serves eight.",
    caption: "Hosting? A half sourdough serves four, a whole loaf serves eight.",
    parts: [
      { label: "Half loaf", glyph: "tag" },
      { label: "Whole loaf", glyph: "bag" },
    ],
    sourceNote: "Bread menu serving guide",
    sourceDate: "2026-05-28",
    expiresOn: null,
  }),
];
