import { z } from "zod";

const id = z.string().uuid();
const date = z.string().datetime({ offset: true });
export const StudioJourneySchema = z.object({
  version: z.literal(1),
  conversationID: id,
  pal: z.string(),
  sourceID: id.optional(),
  sourceText: z.string(),
  goal: z.string(),
  audience: z.string(),
  message: z.string(),
  cta: z.string(),
  shots: z.array(z.string()),
  checkedShots: z.array(z.number().int().nonnegative()),
  caption: z.string(),
  stage: z.enum(["draft", "making", "review", "ready"]),
  media: z.array(
    z.object({
      id,
      name: z.string(),
      path: z.string(),
      createdAt: date,
      approvedAt: date.optional(),
    }),
  ),
  notes: z.array(
    z.object({ id, versionID: id, seconds: z.number().finite().nonnegative(), text: z.string() }),
  ),
  events: z.array(z.object({ id, title: z.string(), date })),
  productionRequestID: id.optional(),
  productionConfirmed: z.boolean().optional(),
});
export type StudioJourney = z.infer<typeof StudioJourneySchema>;
export function readJourney(metadata: unknown): StudioJourney | null {
  const candidate =
    metadata && typeof metadata === "object" && "studio_journey" in metadata
      ? metadata.studio_journey
      : undefined;
  const parsed = StudioJourneySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
export function journeyEvent(journey: StudioJourney, title: string): StudioJourney {
  return {
    ...journey,
    events: [
      ...journey.events,
      { id: crypto.randomUUID(), title, date: new Date().toISOString() },
    ].slice(-50),
  };
}
export function approveJourneyVersion(journey: StudioJourney, versionID: string): StudioJourney {
  if (journey.media.at(-1)?.id !== versionID)
    throw new Error("A new version is available. Review it before approving.");
  return journeyEvent(
    {
      ...journey,
      stage: "ready",
      media: journey.media.map((v) =>
        v.id === versionID ? { ...v, approvedAt: new Date().toISOString() } : v,
      ),
    },
    `Approved video version ${journey.media.length}`,
  );
}
