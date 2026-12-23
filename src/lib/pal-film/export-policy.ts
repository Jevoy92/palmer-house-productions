/** No active export provider: disabling stays available; enabling must not strand jobs. */
export function filmRolloutChangeAllowed(enabled: boolean) {
  return enabled === false;
}