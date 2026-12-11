import { describe, it, expect } from "vitest";
import {
  adapt,
  DAY,
  decay,
  estimate,
  nextReview,
  MEMORY,
} from "../../../shared/memory";
import { retentionOnDate } from "../../../frontend/src/lib/examPrep";
describe("shared memory model", () => {
  it("uses exact day units and exponential retention", () =>
    expect(decay(2, 2)).toBeCloseTo(Math.exp(-1), 12));
  it("decreases with elapsed time and increases with stability", () => {
    expect(decay(5, 2)).toBeLessThan(decay(1, 2));
    expect(decay(5, 8)).toBeGreaterThan(decay(5, 2));
  });
  it.each([0, -1, NaN, Infinity])("rejects invalid stability %s", (value) =>
    expect(() => decay(1, value)).toThrow(RangeError),
  );
  it("rejects invalid timestamps and elapsed days", () => {
    expect(() => estimate("invalid", 2)).toThrow();
    expect(() => decay(Infinity, 2)).toThrow();
    expect(() => nextReview("bad", 2)).toThrow();
  });
  it("bounds future timestamps and initial estimates", () => {
    expect(decay(-1, 2)).toBe(1);
    expect(decay(0, 2, 2)).toBe(1);
    expect(decay(0, 2, -1)).toBe(0);
  });
  it("schedules exactly at the chosen threshold", () => {
    const at = "2026-12-01T00:00:00Z";
    const next = nextReview(at, 7, 0.8, 0.6);
    expect(estimate(at, 7, Date.parse(next), 0.8)).toBeCloseTo(0.6, 8);
  });
  it("requests immediate relearning when already below threshold", () => {
    const at = "2026-12-01T00:00:00Z";
    expect(Date.parse(nextReview(at, 2, 0.2))).toBe(Date.parse(at));
  });
  it("strengthens independent recall and lowers stability after failure", () => {
    expect(adapt(4, 1).stability).toBeGreaterThan(4);
    expect(adapt(4, 0).stability).toBeLessThan(4);
  });
  it("penalizes hints and revealed notes without changing an understanding argument", () => {
    expect(adapt(4, 1, 1).stability).toBeLessThan(adapt(4, 1).stability);
    expect(adapt(4, 1, 0, true).evidence).toBe(0.25);
  });
  it("bounds long-term state", () => {
    expect(adapt(365, 1).stability).toBe(MEMORY.maximumStability);
    expect(adapt(0.25, 0).stability).toBe(0.25);
  });
  it("legacy exam forecasts delegate to the same prediction engine", () => {
    const now = Date.parse("2026-12-01T00:00:00Z"),
      exam = new Date(now + 7 * DAY).toISOString();
    expect(retentionOnDate({ retention: 0.8, stability: 4 }, exam, now)).toBe(
      decay(7, 4, 0.8),
    );
  });
});
