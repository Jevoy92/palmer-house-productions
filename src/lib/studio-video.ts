import type { StudioJourney } from "./studio-journey";

export const MAX_STUDIO_VIDEO_BYTES = 50 * 1024 * 1024;
export function validateStudioVideo(file: { type: string; size: number }) {
  if (file.type !== "video/mp4")
    throw new Error(
      "Choose an MP4 video. The iPhone app can prepare videos from Photos or your camera.",
    );
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_STUDIO_VIDEO_BYTES)
    throw new Error("Choose a non-empty MP4 up to 50 MB.");
}
export function approvedStudioVideo(journey: StudioJourney, workspaceId: string) {
  const video = journey.media.at(-1);
  if (!video?.approvedAt)
    throw new Error("Review and approve your latest video before preparing a post.");
  if (!video.path.startsWith(workspaceId + "/journey/") || video.path.includes(".."))
    throw new Error("Reopen this video in its original Studio workspace.");
  return video;
}
export function isDuplicateVideoUpload(error: { statusCode?: string | number; message: string }) {
  return (
    String(error.statusCode) === "409" ||
    (String(error.statusCode) === "400" && /already exists/i.test(error.message))
  );
}
