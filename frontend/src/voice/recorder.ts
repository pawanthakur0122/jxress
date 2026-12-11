import { useCallback, useEffect, useRef, useState } from "react";
import {
  VOICE_MAX_RECORDING_SECONDS,
  VOICE_RECORDING_SAMPLE_RATE,
  type VoiceLanguage,
} from "../../../shared/voice";
import { LiveAudio, bytesToBase64, downsample, encodeWav } from "./audio";
import { transcribeRecording } from "./api";

export type RecorderState =
  | "idle"
  | "requesting-permission"
  | "recording"
  | "transcribing"
  | "error";

/**
 * Records one spoken answer and transcribes it with Gemini through the AI server.
 * Raw audio stays in memory only for the single transcription request.
 */
export function useGeminiTranscriber(
  onText: (text: string) => void,
  hint: { language: VoiceLanguage; title?: string; keyTerms?: string[] },
) {
  const [state, setState] = useState<RecorderState>("idle"),
    [error, setError] = useState(""),
    [level, setLevel] = useState(0),
    [seconds, setSeconds] = useState(0);
  const audio = useRef<LiveAudio | null>(null),
    chunks = useRef<Float32Array[]>([]),
    count = useRef(0),
    rate = useRef(VOICE_RECORDING_SAMPLE_RATE),
    request = useRef<AbortController | null>(null),
    generation = useRef(0),
    finishing = useRef(false),
    mounted = useRef(true);
  const callback = useRef(onText),
    context = useRef(hint);
  callback.current = onText;
  context.current = hint;

  const release = () => {
    audio.current?.close();
    audio.current = null;
    setLevel(0);
  };
  const cancel = useCallback(() => {
    generation.current++;
    request.current?.abort();
    finishing.current = false;
    release();
    chunks.current = [];
    count.current = 0;
    if (mounted.current) {
      setSeconds(0);
      setState("idle");
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      request.current?.abort();
      audio.current?.close();
    };
  }, []);

  const finish = useCallback(async () => {
    const recorder = audio.current;
    if (!recorder || finishing.current) return;
    finishing.current = true;
    const token = generation.current;
    try {
      await recorder.flushMicrophone().catch(() => {});
      release();
      if (token !== generation.current) return;
      const total = new Float32Array(count.current);
      let offset = 0;
      for (const chunk of chunks.current) {
        total.set(chunk, offset);
        offset += chunk.length;
      }
      chunks.current = [];
      count.current = 0;
      const samples = downsample(total, rate.current);
      if (samples.length < VOICE_RECORDING_SAMPLE_RATE / 2) {
        setState("error");
        setError("That recording was too short. Record again or type.");
        return;
      }
      setState("transcribing");
      request.current = new AbortController();
      const result = await transcribeRecording(
        {
          audio: bytesToBase64(
            encodeWav(
              samples,
              Math.min(rate.current, VOICE_RECORDING_SAMPLE_RATE),
            ),
          ),
          ...context.current,
        },
        request.current.signal,
      );
      if (token !== generation.current || !mounted.current) return;
      if (result.transcript) callback.current(result.transcript);
      setState(result.transcript ? "idle" : "error");
      setError(
        !result.transcript
          ? "Gemini could not hear any speech. Check your microphone and record again, or type."
          : result.clarity === "clear"
            ? ""
            : "Some words were unclear. Check the transcript and correct it before checking.",
      );
    } catch (e) {
      if (token !== generation.current || !mounted.current) return;
      setState("error");
      setError(
        e instanceof Error
          ? `${e.message} You can type your answer instead.`
          : "Transcription failed. Record again or type.",
      );
    } finally {
      finishing.current = false;
      if (mounted.current) setSeconds(0);
    }
  }, []);

  const start = useCallback(
    async (consent: boolean) => {
      cancel();
      setError("");
      if (!consent) {
        setState("error");
        setError("Allow Gemini speech processing first, or type your answer.");
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
        setState("error");
        setError("Recording is unavailable in this browser. Type instead.");
        return;
      }
      const token = ++generation.current;
      setState("requesting-permission");
      const recorder = new LiveAudio(() => {});
      audio.current = recorder;
      try {
        await recorder.prepareMicrophone();
        if (token !== generation.current) return;
        rate.current = recorder.sampleRate;
        const max = VOICE_MAX_RECORDING_SECONDS * rate.current;
        let lastTick = 0;
        recorder.startStreaming((samples) => {
          if (token !== generation.current || count.current >= max) return;
          const room = Math.min(samples.length, max - count.current);
          chunks.current.push(samples.slice(0, room));
          count.current += room;
          let sum = 0;
          for (const s of samples) sum += s * s;
          const now = performance.now();
          if (now - lastTick > 100) {
            lastTick = now;
            setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 6));
            setSeconds(Math.floor(count.current / rate.current));
          }
          if (count.current >= max) void finish();
        });
        setState("recording");
      } catch (e) {
        if (token !== generation.current) return;
        release();
        setState("error");
        setError(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Microphone permission was denied. Type your answer instead."
            : "The microphone could not be opened. Check permission or type.",
        );
      }
    },
    [cancel, finish],
  );

  return {
    state,
    error,
    level,
    seconds,
    maxSeconds: VOICE_MAX_RECORDING_SECONDS,
    start,
    finish,
    cancel,
  };
}
