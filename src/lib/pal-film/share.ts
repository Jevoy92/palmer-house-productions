/**
 * Hand the real MP4 to the device share sheet. Opening the sheet is not
 * publication: the member still chooses the destination and confirms the post.
 */
export type ShareOutcome = "sheet_completed" | "cancelled" | "file_only_needed" | "downloaded";
type ShareTarget = {
  canShare?: (data: { files?: File[]; text?: string }) => boolean;
  share?: (data: { files?: File[]; text?: string }) => Promise<void>;
};
export async function shareFilm(
  target: ShareTarget,
  file: File,
  caption: string | null,
  download: () => void,
): Promise<ShareOutcome> {
  if (!target.share || !target.canShare?.({ files: [file] })) {
    download();
    return "downloaded";
  }
  const withText = caption !== null && target.canShare({ files: [file], text: caption });
  try {
    await target.share(withText ? { files: [file], text: caption } : { files: [file] });
    return "sheet_completed";
  } catch (error) {
    if ((error as Error)?.name === "AbortError") return "cancelled";
    // Some destinations refuse a file with text. A second attempt needs a fresh tap.
    if (withText) return "file_only_needed";
    download();
    return "downloaded";
  }
}
export function filmFileName(business: string, pal: string, localDate: string) {
  const name =
    business
      .normalize("NFKD")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "film";
  return `${name}-${pal}-${localDate}.mp4`;
}
