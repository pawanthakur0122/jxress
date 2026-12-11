import { useEffect, useRef, useState } from "react";
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: { resultIndex: number; results: RecognitionResult[] }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;
export type SpeechState =
  | "idle"
  | "requesting-permission"
  | "listening"
  | "reviewing-transcript"
  | "speaking"
  | "paused"
  | "error";
export function useSpeech(
  onText: (text: string) => void,
  language = "en-US",
  rate = 1,
) {
  const [state, setState] = useState<SpeechState>("idle"),
    [error, setError] = useState(""),
    [interim, setInterim] = useState("");
  const recognition = useRef<Recognition | null>(null),
    stream = useRef<MediaStream | null>(null),
    context = useRef<AudioContext | null>(null),
    frame = useRef(0),
    canvas = useRef<HTMLCanvasElement>(null),
    generation = useRef(0),
    pendingText = useRef("");
  const callback = useRef(onText);
  callback.current = onText;
  const getCtor = () => {
    const w = window as unknown as {
      SpeechRecognition?: RecognitionCtor;
      webkitSpeechRecognition?: RecognitionCtor;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition;
  };
  const stop = () => {
    if (pendingText.current) {
      callback.current(pendingText.current);
      pendingText.current = "";
    }
    generation.current++;
    recognition.current?.abort();
    recognition.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void context.current?.close();
    context.current = null;
    cancelAnimationFrame(frame.current);
    window.speechSynthesis?.cancel();
    setInterim("");
    setState("reviewing-transcript");
  };
  useEffect(
    () => () => {
      generation.current++;
      recognition.current?.abort();
      stream.current?.getTracks().forEach((t) => t.stop());
      void context.current?.close();
      cancelAnimationFrame(frame.current);
      window.speechSynthesis?.cancel();
    },
    [],
  );
  const start = async (consent: boolean) => {
    stop();
    setError("");
    if (!consent) {
      setError("Allow browser speech processing first, or type your answer.");
      setState("error");
      return;
    }
    const Ctor = getCtor();
    if (!Ctor) {
      setError(
        "Speech recognition is unavailable in this browser. Type your response instead.",
      );
      setState("error");
      return;
    }
    const token = ++generation.current;
    setState("requesting-permission");
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (token !== generation.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const audio = new AudioContext();
      context.current = audio;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 128;
      audio.createMediaStreamSource(media).connect(analyser);
      const draw = () => {
        const el = canvas.current;
        if (el) {
          const c = el.getContext("2d");
          if (c) {
            const data = new Uint8Array(analyser.frequencyBinCount);
            analyser.getByteFrequencyData(data);
            c.clearRect(0, 0, el.width, el.height);
            c.fillStyle = getComputedStyle(el).color;
            data.forEach((v, i) =>
              c.fillRect(
                (i * el.width) / data.length,
                el.height / 2 - ((v / 255) * el.height) / 2,
                Math.max(1, el.width / data.length - 2),
                Math.max(1, (v / 255) * el.height),
              ),
            );
          }
        }
        frame.current = requestAnimationFrame(draw);
      };
      draw();
      const r = new Ctor();
      recognition.current = r;
      r.lang = language;
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (event) => {
        if (token !== generation.current) return;
        let partial = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            callback.current(event.results[i][0].transcript);
            pendingText.current = "";
          } else partial += event.results[i][0].transcript;
        }
        pendingText.current = partial;
        setInterim(partial);
      };
      r.onerror = (e) => {
        if (token !== generation.current) return;
        stop();
        setError(
          e.error === "not-allowed"
            ? "Microphone permission was denied. Type your response instead."
            : `Recognition stopped (${e.error}). Your transcript is preserved; you can edit it or type.`,
        );
        setState("error");
      };
      r.onend = () => {
        if (token === generation.current) stop();
      };
      r.start();
      setState("listening");
    } catch {
      stop();
      setState("error");
      setError(
        "The microphone could not be opened. Check permission or use typing.",
      );
    }
  };
  const speak = (text: string) => {
    stop();
    if (!window.speechSynthesis) {
      setError("Speech playback is unavailable; read the question on screen.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = rate;
    utterance.onend = () => setState("idle");
    utterance.onerror = () => setState("idle");
    setState("speaking");
    speechSynthesis.speak(utterance);
  };
  return {
    state,
    error,
    interim,
    canvas,
    supported: !!getCtor(),
    start,
    stop,
    speak,
    pause: () => {
      stop();
      setState("paused");
    },
  };
}
