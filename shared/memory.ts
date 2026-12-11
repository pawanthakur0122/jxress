/** One authoritative exponential model. Units are fractional days; never milliseconds. */
export const DAY = 86_400_000;
export const MEMORY = {
  initialStability: 2,
  minimumStability: 0.25,
  maximumStability: 365,
  target: 0.7,
} as const;
export function bounded(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}
export function validateStability(stability: number): number {
  if (!Number.isFinite(stability) || stability <= 0)
    throw new RangeError(
      "Stability must be a positive, finite number of days.",
    );
  return stability;
}
export function decay(
  elapsedDays: number,
  stability: number,
  initial = 1,
): number {
  validateStability(stability);
  if (!Number.isFinite(elapsedDays))
    throw new RangeError("Elapsed time must be finite.");
  return bounded(initial) * Math.exp(-Math.max(0, elapsedDays) / stability);
}
export function estimate(
  at: string,
  stability: number,
  now = Date.now(),
  initial = 1,
): number {
  const time = Date.parse(at);
  if (!Number.isFinite(time) || !Number.isFinite(now))
    throw new RangeError("Invalid memory timestamp.");
  return decay((now - time) / DAY, stability, initial);
}
export function nextReview(
  at: string,
  stability: number,
  initial = 1,
  target: number = MEMORY.target,
): string {
  validateStability(stability);
  if (!Number.isFinite(Date.parse(at)) || target <= 0 || target >= 1)
    throw new RangeError("Invalid review target or timestamp.");
  return new Date(
    Date.parse(at) +
      Math.max(0, stability * Math.log(Math.max(initial, 0.0001) / target)) *
        DAY,
  ).toISOString();
}
export function adapt(
  stability: number,
  score: number,
  hints = 0,
  revealed = false,
) {
  validateStability(stability);
  const result = bounded(score);
  // Reading a revealed answer is not independent retrieval evidence.
  const evidence = revealed
    ? Math.min(result, 0.25)
    : result * (hints ? Math.max(0.4, 1 - hints * 0.25) : 1);
  const multiplier =
    evidence >= 0.8
      ? 1.8 + evidence * 0.7
      : evidence >= 0.5
        ? 1 + (evidence - 0.5) * 0.8
        : 0.55 + evidence * 0.5;
  return {
    stability: bounded(
      stability * multiplier,
      MEMORY.minimumStability,
      MEMORY.maximumStability,
    ),
    initial: bounded(0.15 + evidence * 1.05, 0.15, 1),
    evidence,
  };
}
