/** Daily study activity for the streak calendar: one mark per day with any review or test. */
/** Local calendar day, e.g. 2026-12-12. */
export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0"),
    d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** 0 for no activity, then 1..4 as the day gets busier. */
export function activityLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  return count <= 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4;
}

export function dailyCounts(times: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const at of times) {
    const ms = Date.parse(at);
    if (Number.isNaN(ms)) continue;
    const key = dayKey(new Date(ms));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Years with any activity, newest first, for the range picker. */
export function activeYears(counts: Map<string, number>): number[] {
  return [
    ...new Set([...counts.keys()].map((k) => Number(k.slice(0, 4)))),
  ].sort((a, b) => b - a);
}

export interface StreakDay {
  key: string;
  date: Date;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  today: boolean;
}

export interface StreakMonth {
  label: string;
  /** Week columns, each with seven weekday slots (Sunday first); null outside the month or range. */
  weeks: (StreakDay | null)[][];
}

export interface StreakSummary {
  months: StreakMonth[];
  /** Reviews and tests in the range. */
  total: number;
  activeDays: number;
  /** Longest run of consecutive active days in the range. */
  maxStreak: number;
  /** Consecutive active days up to today; alive until a whole day passes without a review. */
  current: number;
  activeToday: boolean;
}

/**
 * Lays out a range as month blocks, like LeetCode: "current" is the past year
 * ending today; a number is that calendar year.
 */
export function streakSummary(
  counts: Map<string, number>,
  range: "current" | number = "current",
  now = new Date(),
): StreakSummary {
  const today = startOfDay(now),
    todayKey = dayKey(today),
    start = range === "current" ? addDays(today, -364) : new Date(range, 0, 1),
    yearEnd = range === "current" ? today : new Date(range, 11, 31),
    end = yearEnd.getTime() > today.getTime() ? today : yearEnd;
  const months: StreakMonth[] = [];
  let total = 0,
    activeDays = 0,
    maxStreak = 0,
    run = 0;
  for (
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    cursor.getTime() <= yearEnd.getTime();
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
  ) {
    const offset = cursor.getDay(),
      length = new Date(
        cursor.getFullYear(),
        cursor.getMonth() + 1,
        0,
      ).getDate(),
      weeks: (StreakDay | null)[][] = Array.from(
        { length: Math.ceil((offset + length) / 7) },
        () => Array<StreakDay | null>(7).fill(null),
      );
    for (let n = 1; n <= length; n++) {
      const date = new Date(cursor.getFullYear(), cursor.getMonth(), n);
      if (date.getTime() < start.getTime() || date.getTime() > end.getTime())
        continue;
      const key = dayKey(date),
        count = counts.get(key) ?? 0;
      if (count) {
        total += count;
        activeDays++;
        run++;
        maxStreak = Math.max(maxStreak, run);
      } else run = 0;
      const slot = offset + n - 1;
      weeks[Math.floor(slot / 7)][slot % 7] = {
        key,
        date,
        count,
        level: activityLevel(count),
        today: key === todayKey,
      };
    }
    // Leave out columns with no day in range (the start of the first month).
    const kept = weeks.filter((w) => w.some(Boolean));
    if (kept.length)
      months.push({
        label: cursor.toLocaleDateString(undefined, { month: "short" }),
        weeks: kept,
      });
  }
  const activeToday = (counts.get(todayKey) ?? 0) > 0;
  let current = 0;
  for (
    let day = activeToday ? today : addDays(today, -1);
    counts.get(dayKey(day));
    day = addDays(day, -1)
  )
    current++;
  return { months, total, activeDays, maxStreak, current, activeToday };
}
