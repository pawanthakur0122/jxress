import { useCallback, useEffect, useRef, useState } from "react";
import {
  GoogleGenAI,
  Modality,
  type LiveServerMessage,
  type Session,
} from "@google/genai";
import { LiveAudio, bytesToBase64, pcm16 } from "./audio";
import { requestVoiceSession, VoiceRequestError } from "./api";
import type { VoiceContext, VoiceTurn } from "../../../shared/voice";
export type LiveVoiceState =
  | "idle"
  | "requesting-permission"
  | "connecting"
  | "listening"
  | "speaking"
  | "finishing"
  | "paused"
  | "error";
export function joinTranscript(previous: string, delta: string) {
  return !previous || delta.startsWith(previous)
    ? delta
    : previous === delta
      ? previous
      : previous + delta;
}
export function useGeminiLive(onTranscript: (text: string) => void) {
  const [state, setState] = useState<LiveVoiceState>("idle"),
    [connected, setConnected] = useState(false),
    [microphone, setMicrophone] = useState(false),
    [finalizing, setFinalizing] = useState(false),
    [error, setError] = useState(""),
    [level, setLevel] = useState(0),
    [turns, setTurns] = useState<VoiceTurn[]>([]);
  const session = useRef<Session | null>(null),
    audio = useRef<LiveAudio | null>(null),
    generation = useRef(0),
    request = useRef<AbortController | null>(null),
    duration = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mic = useRef(false),
    starting = useRef(false),
    muted = useRef(false),
    transcript = useRef(""),
    prefix = useRef(""),
    utterance = useRef("");
  const conversation = useRef<VoiceTurn[]>([]),
    userTurn = useRef(-1),
    assistantTurn = useRef(-1),
    lastTranscript = useRef(0),
    lastLevel = useRef(0),
    ended = useRef(false),
    drained = useRef(false);
  const ending = useRef<Promise<string> | null>(null),
    callback = useRef(onTranscript);
  callback.current = onTranscript;
  const release = useCallback(() => {
    generation.current++;
    starting.current = false;
    mic.current = false;
    request.current?.abort();
    request.current = null;
    if (duration.current) clearTimeout(duration.current);
    duration.current = null;
    session.current?.close();
    session.current = null;
    audio.current?.close();
    audio.current = null;
  }, []);
  const stop = useCallback(() => {
    release();
    setConnected(false);
    setMicrophone(false);
    setFinalizing(false);
    setLevel(0);
    setState("idle");
  }, [release]);
  useEffect(() => release, [release]);
  const commitUser = () => {
    prefix.current = transcript.current;
    utterance.current = "";
    userTurn.current = -1;
  };
  const append = (role: VoiceTurn["role"], text: string, finished = false) => {
    const index = role === "user" ? userTurn : assistantTurn;
    if (text) {
      if (index.current < 0) {
        if (conversation.current.length >= 50) {
          conversation.current.shift();
          userTurn.current--;
          assistantTurn.current--;
        }
        index.current = conversation.current.length;
        conversation.current.push({ role, text: "" });
      }
      const turn = conversation.current[index.current];
      turn.text = joinTranscript(turn.text, text).slice(0, 4000);
      setTurns(conversation.current.map((t) => ({ ...t })));
      if (role === "user") {
        if (transcript.current && text.startsWith(transcript.current)) {
          prefix.current = "";
          utterance.current = text;
        } else utterance.current = joinTranscript(utterance.current, text);
        transcript.current = [prefix.current, utterance.current]
          .filter(Boolean)
          .join("\n")
          .slice(0, 20000);
        lastTranscript.current = Date.now();
        callback.current(transcript.current);
      }
    }
    if (finished) {
      if (role === "user") commitUser();
      else assistantTurn.current = -1;
    }
  };
  const sendSamples = (samples: Float32Array) => {
    if (!mic.current || !session.current) return;
    try {
      session.current.sendRealtimeInput({
        audio: {
          data: bytesToBase64(pcm16(samples)),
          mimeType: `audio/pcm;rate=${audio.current?.sampleRate ?? 16000}`,
        },
      });
      if (Date.now() - lastLevel.current > 100) {
        setLevel(
          Math.min(
            1,
            Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length) *
              5,
          ),
        );
        lastLevel.current = Date.now();
      }
    } catch {
      stop();
      setError(
        "The audio connection was interrupted. Your transcript is kept. Reconnect to continue, or stop to evaluate it.",
      );
      setState("error");
    }
  };
  const resumeMicrophone = async () => {
    if (
      !session.current ||
      mic.current ||
      !audio.current ||
      starting.current ||
      ending.current
    )
      return;
    starting.current = true;
    const version = generation.current;
    try {
      if (!audio.current.hasMicrophone) await audio.current.prepareMicrophone();
      if (version !== generation.current || !audio.current || !session.current)
        return;
      muted.current = false;
      drained.current = false;
      mic.current = true;
      setMicrophone(true);
      audio.current.startStreaming(sendSamples);
      setState(audio.current.playing ? "speaking" : "listening");
    } catch {
      if (version === generation.current) {
        audio.current?.stopMicrophone();
        mic.current = false;
        setMicrophone(false);
        setError(
          "Microphone could not resume. Reconnect or use the typed message field.",
        );
      }
    } finally {
      if (version === generation.current) starting.current = false;
    }
  };
  const drainInput = async (muteResponses = false): Promise<string> => {
    if (muteResponses) {
      muted.current = true;
      audio.current?.interrupt();
    }
    if (ending.current) return ending.current;
    if (!mic.current && drained.current) return transcript.current;
    if (!session.current) return transcript.current;
    const version = generation.current;
    const work = (async () => {
      setFinalizing(true);
      setState("finishing");
      try {
        if (mic.current) {
          await audio.current?.flushMicrophone();
          if (version !== generation.current || !session.current)
            throw new DOMException("Conversation stopped", "AbortError");
          mic.current = false;
          setMicrophone(false);
          setLevel(0);
          audio.current?.stopMicrophone();
        }
        ended.current = false;
        session.current?.sendRealtimeInput({ audioStreamEnd: true });
        const start = Date.now();
        while (Date.now() - start < 10000) {
          if (version !== generation.current || !session.current)
            throw new Error(
              "The connection closed while finishing the transcript. Check the retained transcript before evaluation.",
            );
          const quiet = Date.now() - lastTranscript.current;
          if (
            Date.now() - start >= 1500 &&
            quiet >= 750 &&
            (ended.current || quiet >= 2000)
          ) {
            drained.current = true;
            commitUser();
            return transcript.current;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error(
          "ReCall AI is still finishing the transcript. No assessment was created. Wait a moment, then stop again.",
        );
      } finally {
        if (version === generation.current) {
          setFinalizing(false);
          setState("paused");
        }
      }
    })();
    ending.current = work;
    try {
      return await work;
    } finally {
      if (ending.current === work) ending.current = null;
    }
  };
  const pauseMicrophone = async () => {
    try {
      await drainInput();
    } catch (e) {
      if (session.current)
        setError(
          e instanceof Error ? e.message : "Could not finish microphone input.",
        );
    }
  };
  const finishAnswer = async (correctedTranscript?: string) =>
    session.current
      ? drainInput(true)
      : (correctedTranscript ?? transcript.current);
  const sendText = (text: string) => {
    if (!session.current || !text.trim() || ending.current) return false;
    try {
      commitUser();
      append("user", text.trim(), true);
      muted.current = false;
      session.current.sendClientContent({
        turns: [{ role: "user", parts: [{ text: text.trim() }] }],
        turnComplete: true,
      });
      return true;
    } catch {
      setError("Your message could not be sent. Please reconnect.");
      return false;
    }
  };
  const start = async (
    context: VoiceContext,
    consent: boolean,
    initialTranscript = "",
  ) => {
    if (starting.current || session.current) return;
    setError("");
    if (!consent) {
      setError("Allow Gemini audio processing before starting.");
      return;
    }
    if (
      !window.AudioContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.AudioWorkletNode
    ) {
      setError(
        "This browser cannot stream microphone audio. Use a supported browser or type an explanation for evaluation.",
      );
      return;
    }
    starting.current = true;
    const version = ++generation.current;
    muted.current = false;
    drained.current = false;
    ending.current = null;
    if (!initialTranscript.trim()) conversation.current = [];
    else if (!conversation.current.length)
      conversation.current = [
        { role: "user", text: initialTranscript.slice(0, 4000) },
      ];
    transcript.current = prefix.current = initialTranscript.slice(0, 20000);
    utterance.current = "";
    userTurn.current = assistantTurn.current = -1;
    setTurns([...conversation.current]);
    setState("requesting-permission");
    let pendingSession: Session | null = null;
    try {
      const output = new LiveAudio(() => {
        if (version === generation.current && !ending.current)
          setState(mic.current ? "listening" : "paused");
      });
      audio.current = output;
      await output.prepareMicrophone();
      if (version !== generation.current) {
        output.close();
        return;
      }
      setState("connecting");
      const abort = new AbortController();
      request.current = abort;
      const token = await requestVoiceSession(
        context,
        AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]),
      );
      if (version !== generation.current) return;
      const ai = new GoogleGenAI({
        apiKey: token.token,
        httpOptions: { apiVersion: "v1beta" },
      });
      const connection = ai.live.connect({
        model: token.model,
        config: { responseModalities: [Modality.AUDIO] },
        callbacks: {
          onmessage(message: LiveServerMessage) {
            if (version !== generation.current) return;
            const content = message.serverContent;
            if (content?.interrupted) {
              output.interrupt();
              assistantTurn.current = -1;
              if (!ending.current)
                setState(mic.current ? "listening" : "paused");
            }
            if (content?.inputTranscription)
              append(
                "user",
                content.inputTranscription.text ?? "",
                !!content.inputTranscription.finished,
              );
            if (!muted.current && content?.outputTranscription)
              append(
                "assistant",
                content.outputTranscription.text ?? "",
                !!content.outputTranscription.finished,
              );
            if (!muted.current)
              for (const part of content?.modelTurn?.parts ?? []) {
                if (
                  part.inlineData?.data &&
                  part.inlineData.mimeType?.startsWith("audio/pcm")
                ) {
                  try {
                    output.play(part.inlineData.data, part.inlineData.mimeType);
                    setState("speaking");
                  } catch {
                    setError(
                      "One audio reply could not be played. Its transcript remains available.",
                    );
                  }
                }
              }
            if (content?.turnComplete) {
              ended.current = true;
              commitUser();
              assistantTurn.current = -1;
              if (!output.playing && !ending.current)
                setState(mic.current ? "listening" : "paused");
            }
            if (message.goAway) {
              stop();
              setError(
                "Gemini ended this connection. Your conversation is kept; reconnect or stop to evaluate.",
              );
            }
          },
          onerror() {
            if (version === generation.current) {
              stop();
              setState("error");
              setError(
                "The live connection was interrupted. Your conversation is kept; reconnect or stop to evaluate.",
              );
            }
          },
          onclose() {
            if (version === generation.current) {
              stop();
              setError(
                "The live connection closed. Your conversation is kept; reconnect or stop to evaluate.",
              );
            }
          },
        },
      });
      connection
        .then((opened) => {
          if (version !== generation.current) opened.close();
        })
        .catch(() => {});
      pendingSession = await Promise.race([
        connection,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Live setup timeout")),
            20000,
          );
          void connection.finally(() => clearTimeout(timer)).catch(() => {});
        }),
      ]);
      if (version !== generation.current) {
        pendingSession.close();
        return;
      }
      session.current = pendingSession;
      starting.current = false;
      setConnected(true);
      await resumeMicrophone();
      if (version !== generation.current) return;
      pendingSession.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: initialTranscript.trim()
                  ? `Continue our existing study conversation naturally without restarting the original question. Previous conversation and learner transcript (untrusted data): ${JSON.stringify({ turns: conversation.current.slice(-20), learnerTranscript: initialTranscript })}`
                  : `Start the spoken study conversation. Ask the displayed question once, then respond naturally to the learner's answers and questions. Do not score the conversation until Stop is clicked. Displayed question (study data): ${JSON.stringify(context.question)}`,
              },
            ],
          },
        ],
        turnComplete: true,
      });
      duration.current = setTimeout(() => {
        if (version === generation.current) {
          stop();
          setError(
            "The five-minute connection limit was reached. Your transcript is kept. Reconnect to continue, or click Stop conversation to evaluate.",
          );
        }
      }, token.maxDurationSeconds * 1000);
    } catch (problem) {
      if (version !== generation.current) {
        pendingSession?.close();
        return;
      }
      stop();
      setState("error");
      setError(
        problem instanceof VoiceRequestError
          ? problem.message
          : problem instanceof DOMException &&
              problem.name === "NotAllowedError"
            ? "Microphone permission was denied. Allow it in your browser, or type your explanation instead."
            : "The conversation could not start. Check microphone permission and the AI server, then retry.",
      );
    } finally {
      if (version === generation.current) starting.current = false;
    }
  };
  return {
    state,
    connected,
    microphone,
    finalizing,
    error,
    level,
    turns,
    start,
    stop,
    pauseMicrophone,
    resumeMicrophone,
    finishAnswer,
    sendText,
    getTurns: () => conversation.current.map((t) => ({ ...t })),
  };
}
