import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it, expect } from "vitest";
describe("microphone sample delivery", () => {
  it("flushes every remaining sample before acknowledging answer completion", () => {
    const messages: unknown[] = [];
    let Processor: any;
    runInNewContext(
      readFileSync(
        new URL(
          "../../../frontend/public/voice-capture-worklet.js",
          import.meta.url,
        ),
        "utf8",
      ),
      {
        AudioWorkletProcessor: class {
          port = {
            onmessage: null,
            postMessage: (data: unknown) => messages.push(data),
          };
        },
        registerProcessor: (_: string, constructor: any) => {
          Processor = constructor;
        },
      },
    );
    const worklet = new Processor();
    const samples = Float32Array.from({ length: 717 }, (_, i) => i / 1000);
    worklet.process([[samples.subarray(0, 640)]]);
    worklet.process([[samples.subarray(640)]]);
    expect(messages).toHaveLength(1);
    worklet.port.onmessage({ data: { type: "flush", id: 42 } });
    expect(messages).toHaveLength(3);
    const actual = [
      ...new Float32Array(messages[0] as ArrayBuffer),
      ...new Float32Array(messages[1] as ArrayBuffer),
    ];
    expect(actual).toEqual([...samples]);
    expect(messages[2]).toEqual({ type: "flushed", id: 42 });
    worklet.process([[new Float32Array(640)]]);
    expect(messages).toHaveLength(3);
  });
});
