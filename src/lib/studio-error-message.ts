/** Keep actionable product errors; don't show runtime internals to members. */
export function studioErrorMessage(
  error: unknown,
  fallback = "Studio couldn’t finish that step. Try again, or return to Today and continue with your saved work.",
): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (!message.trim()) return fallback;
  if (
    /__extends|__toESM|Cannot destructure|Cannot read properties|is not a function|ReferenceError|SyntaxError|stack trace|node_modules|\.server\.[cm]?[jt]s/i.test(
      message,
    )
  )
    return fallback;
  if (
    /failed to fetch|fetch failed|NetworkError|network request failed|ECONN|timed?\s*out|TimeoutError/i.test(
      message,
    )
  )
    return "The connection didn’t finish. Check your connection, then refresh to see whether your work completed before trying again. You can return to Today at any time.";
  if (/^\s*[\[{]/.test(message))
    return "Some details weren’t accepted. Review the fields and try again, or return to Today.";
  return message.length > 600 ? fallback : message;
}
