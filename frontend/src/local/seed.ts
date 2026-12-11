import { adapt, DAY, nextReview } from "../../../shared/memory";
import { DEFAULT_PREFERENCES, type Workspace } from "./types";
const MATERIAL: Record<string, [string, string][]> = {
  "Database Management Systems": [
    [
      "Database indexing",
      "An index is a separate search structure that locates rows without scanning the whole table. B-tree indexes support range queries. Indexes need additional storage and add work to inserts, updates and deletes.",
    ],
    [
      "ACID transactions",
      "A transaction groups changes into one logical unit. Atomicity means all operations commit or none do. Consistency preserves constraints. Isolation controls concurrent transactions. Durability preserves committed data after a crash.",
    ],
    [
      "Normalization",
      "Normalization organizes relational tables to reduce redundancy and update anomalies. Functional dependencies describe which attributes determine others. Decomposition should preserve information through lossless joins.",
    ],
    [
      "Query optimization",
      "Query optimization chooses an execution plan for a SQL query. The optimizer estimates costs from cardinality and statistics. Join order and access paths affect the amount of work.",
    ],
  ],
  "Computer Networks": [
    [
      "TCP reliability",
      "TCP provides an ordered byte stream. Sequence numbers identify bytes, acknowledgements confirm delivery, and retransmission recovers lost data. Flow control protects the receiver while congestion control protects the network.",
    ],
    [
      "DNS resolution",
      "DNS maps domain names to records such as IP addresses. A resolver follows cached or authoritative answers. Time to live limits how long a DNS record may be cached.",
    ],
    [
      "HTTP caching",
      "HTTP caching reuses responses to reduce latency and repeated server work. Cache-Control defines freshness. ETag validation can reuse a stored response after a conditional request.",
    ],
    [
      "Network routing",
      "Routing chooses a path for packets between networks. Routers use forwarding tables and prefixes. A routing protocol exchanges reachability information and reacts to failures.",
    ],
  ],
  "Operating Systems": [
    [
      "Virtual memory",
      "Virtual memory gives each process its own address space. Page tables map virtual pages to physical frames. A page fault occurs when a required page is not resident and must be loaded.",
    ],
    [
      "Deadlock",
      "Deadlock occurs when processes wait indefinitely for resources held by one another. Necessary conditions are mutual exclusion, hold and wait, no preemption, and circular wait. Breaking a condition can prevent deadlock.",
    ],
    [
      "Process scheduling",
      "A scheduler selects runnable processes to use the CPU. Round robin uses time slices. Scheduling balances response time, fairness, throughput and context switching overhead.",
    ],
    [
      "Synchronization",
      "Synchronization coordinates concurrent access to shared state. A mutex protects a critical section. A race condition occurs when a result depends on uncontrolled execution order.",
    ],
  ],
  "Backend Engineering": [
    [
      "Idempotency keys",
      "An idempotency key identifies a logical request across retries. The server stores the result for the key and returns it for a duplicate request. A unique database constraint and atomic transaction prevent concurrent duplicate work.",
    ],
    [
      "Redis caching",
      "Redis can store frequently accessed database query results in memory. A time to live determines expiration. Cache invalidation keeps cached data consistent with updated database records.",
    ],
    [
      "Rate limiting",
      "Rate limiting bounds requests in a time window to protect resources. A token bucket permits controlled bursts. A client exceeding the limit receives an explicit retry indication.",
    ],
    [
      "Message queues",
      "A message queue decouples producers and consumers. Consumers acknowledge processed messages. At-least-once delivery requires idempotent processing because a message can be delivered again.",
    ],
  ],
};
/** Small deterministic PRNG so the sample streak looks the same on every reset. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mock study history for the sample workspace's streak calendar: about a year
 * of self-reviews with a live 16-day streak ending yesterday (so reviewing
 * today extends it) and a 33-day best streak a few months back.
 * Self-reviews stay out of the calibration and recall-success figures.
 */
function mockStreakHistory(
  userId: string,
  conceptIds: string[],
  now: number,
): Workspace["reviews"] {
  const random = mulberry32(20261212),
    today = new Date(now),
    reviews: Workspace["reviews"] = [];
  for (let back = 364; back >= 1; back--) {
    const day = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - back,
      ),
      weekend = day.getDay() === 0 || day.getDay() === 6,
      currentRun = back <= 16,
      bestRun = back >= 120 && back <= 152,
      gap = back === 17 || back === 119 || back === 153,
      active =
        !gap &&
        (currentRun || bestRun || random() < (weekend ? 0.3 : 0.55));
    if (!active) continue;
    const roll = random(),
      count = roll < 0.35 ? 1 : roll < 0.65 ? 2 : roll < 0.85 ? 4 : 7;
    for (let n = 0; n < count; n++) {
      const at = new Date(day);
      at.setHours(8 + Math.floor(random() * 13), Math.floor(random() * 60));
      reviews.push({
        id: `sample-streak-${back}-${n}`,
        userId,
        conceptId: conceptIds[Math.floor(random() * conceptIds.length)],
        method: "self-review",
        at: at.toISOString(),
        score: 0.55 + Math.round(random() * 40) / 100,
        hints: 0,
        revealed: false,
        previousStability: 2,
        updatedStability: 2,
        predicted: 0.5,
        evaluation: "self-assessed",
        evidenceConfidence: 0.5,
        duration: 60,
        answer: "Sample history: learner self-review.",
      });
    }
  }
  return reviews;
}
export function emptyWorkspace(id: string, demo = false): Workspace {
  return {
    version: 1,
    id,
    demo,
    courses: [],
    concepts: [],
    edges: [],
    sources: [],
    reviews: [],
    voiceSessions: [],
    exams: [],
    questions: [],
    captures: [],
    draft: "",
    deferrals: {},
    preferences: { ...DEFAULT_PREFERENCES },
  };
}
export function seedWorkspace(id: string): Workspace {
  const ws = emptyWorkspace(id, true),
    now = Date.now();
  ws.preferences.goal = "College examinations";
  Object.entries(MATERIAL).forEach(([name, material], ci) => {
    const courseId = `sample-course-${ci}`,
      sourceId = `sample-source-${ci}`;
    ws.courses.push({
      id: courseId,
      name,
      conceptCount: material.length,
      status: "ready",
      industrySkills: [],
      skillsSummary: "",
      error: null,
      semester: "Sample term",
      createdAt: new Date(now - 14 * DAY).toISOString(),
    });
    ws.sources.push({
      id: sourceId,
      name: `${name} · sample notes`,
      text: material.map(([t, d]) => `# ${t}\n${d}`).join("\n\n"),
      type: "text/markdown",
      createdAt: new Date(now - 14 * DAY).toISOString(),
    });
    material.forEach(([title, description], i) => {
      const cid = `sample-concept-${ci}-${i}`,
        score = [0.9, 0.25, 0.6, 0.8][(ci + i) % 4];
      let stability = 2;
      for (let r = 0; r < 2; r++) {
        const update = adapt(stability, score);
        ws.reviews.push({
          id: `sample-review-${cid}-${r}`,
          userId: id,
          conceptId: cid,
          method: "typed-recall",
          at: new Date(now - (r === 0 ? 9 + i : 1 + i * 2) * DAY).toISOString(),
          score,
          hints: 0,
          revealed: false,
          previousStability: stability,
          updatedStability: update.stability,
          predicted: 0.5,
          evaluation: "self-assessed",
          evidenceConfidence: 0.5,
          duration: 80,
          answer: "Sample history: learner self-assessment.",
        });
        stability = update.stability;
      }
      const initial = adapt(stability, score).initial,
        at = new Date(now - (1 + i * 2) * DAY).toISOString();
      ws.concepts.push({
        id: cid,
        courseId,
        label: title,
        lastReviewed: at,
        stability,
        retention: 1,
        confidence: i === 3 ? null : score,
        confidenceSource: null,
        connectionCount: 1,
        description,
        keyIdeas: description.split(/(?<=[.!?])\s+/).slice(0, 4),
        sourceId,
        excerpt: description,
        initial,
        createdAt: new Date(now - 14 * DAY).toISOString(),
        nextReview: nextReview(at, stability, initial),
      });
    });
    for (let i = 1; i < material.length; i++)
      ws.edges.push({
        source: `sample-concept-${ci}-0`,
        target: `sample-concept-${ci}-${i}`,
        relationType: "related",
        isCrossCourse: false,
      });
  });
  ws.edges.push({
    source: "sample-concept-0-1",
    target: "sample-concept-3-0",
    relationType: "cross-course",
    isCrossCourse: true,
  });
  // Older mock history goes first so each concept's latest review stays the seeded one.
  ws.reviews.unshift(
    ...mockStreakHistory(
      id,
      ws.concepts.map((c) => c.id),
      now,
    ),
  );
  ws.exams.push({
    id: "sample-exam",
    title: "Database systems internal",
    category: "CIE",
    date: new Date(now + 7 * DAY).toISOString(),
    courseIds: ["sample-course-0"],
    syllabus: "Indexing, transactions, normalization and query optimization",
    dailyMinutes: 20,
  });
  ws.questions = [
    {
      id: "sample-q1",
      text: "Explain how database indexing changes query performance. [8 marks]",
      conceptId: "sample-concept-0-0",
      confidence: 1,
      confirmed: true,
      year: 2025,
      marks: 8,
      source: "Sample past paper 2025",
    },
    {
      id: "sample-q2",
      text: "Discuss the storage and update costs of database indexing. [5 marks]",
      conceptId: "sample-concept-0-0",
      confidence: 1,
      confirmed: true,
      year: 2024,
      marks: 5,
      source: "Sample past paper 2024",
    },
    {
      id: "sample-q3",
      text: "Explain serializable schedules and conflict graphs. [8 marks]",
      conceptId: null,
      confidence: 0,
      confirmed: false,
      year: 2025,
      marks: 8,
      source: "Sample past paper 2025",
    },
  ];
  return ws;
}
