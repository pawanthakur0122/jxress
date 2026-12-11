# Voice Studio

Choose a preparation category (exam, viva, technical interview or revision), an uploaded subject and up to five topics. Click **Begin practice**, allow Gemini processing, then **Start conversation**. The starting question stays visible, and spoken questions and replies appear in the conversation transcript. Gemini follows English, Hindi, Kannada, Telugu and mixed-language speech without a language selector on this page.

## Real-time conversation

Gemini asks a question, listens to your answer, then responds to what you said and asks a relevant follow-up. You can ask your own questions and get short explanations from the selected notes. The conversation continues across the selected topics until you stop. Correct answers, thinking pauses, speaker turns and microphone pauses do not trigger an assessment. There is no per-answer submission button or compulsory closing check.

The Live API uses automatic voice activity detection with a 1.5-second silence window and 300ms prefix padding. The microphone stays active during replies so you can interrupt; an interruption stops queued playback while retaining the transcript. Browser echo cancellation is enabled; headphones reduce speaker feedback. **Pause microphone** releases microphone tracks without evaluating. **Resume microphone** continues the same conversation. A typed **Message to Gemini** also gets a conversational reply.

## Stop and evaluate

Click **Stop conversation** when finished. The app flushes the last microphone samples, signals the audio stream end, collects late transcription, closes the live connection, and sends one final assessment request. That request includes the learner-only transcript, role-labelled conversation context and sources for all selected topics. Temporary live turns are not persisted as a separate conversation history.

Gemini evaluates only topics for which the learner attempted an explanation. Topics never attempted are not given zero scores. Requests for an explanation and ideas spoken only by Gemini do not count as understanding. Substantive teaching or hints are marked as assistance. Returned evidence excerpts must come from the learner’s actual transcript and refer to selected topic IDs. A clarification-only conversation can finish with **Not assessed**, without a fabricated percentage.

The final report shows 0–100% understanding, topic percentages, covered ideas, gaps and misconceptions, plus an overall conversation summary. The overall percentage averages assessed topics once each. Your category, subject, status and results appear in **Progress**. Older practice records remain readable. Transcription and grading can make mistakes; after a connection or evaluation failure, review and correct the retained learner transcript before retrying.

Beginning practice saves an in-progress session. Assessment scores and answers are saved after Stop, not while talking. A failed assessment keeps the transcript and creates no substitute score. A failed save offers **Retry saving results**, reusing the same report and stable review IDs without another Gemini assessment or duplicate memory updates. If some topic saves succeeded before a failure, the session remains in progress until the completion save succeeds. Leaving the page stops microphone capture and leaves the started session in Progress.

## Local configuration

Use the existing server-only root `.env`: `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL` for the final structured assessment, `GEMINI_LIVE_MODEL=gemini-3.8-live` for conversation, and the existing `GEMINI_FREE_TIER_ACK=true` setting. Availability and quotas depend on the Gemini project. Do not expose the API key in any frontend or `VITE_` setting.

Run `npm run dev:ai` and `npm run dev` in separate terminals. Restart the AI server to load the conversation protocol and `/api/v1/voice/conversation/evaluate` endpoint, then refresh the frontend. The frontend detects an older server’s input mode and asks for a restart. Voice streaming requires internet and localhost or HTTPS in a browser with AudioWorklet support. If microphone permission is unavailable, a typed explanation can still be evaluated by Stop.

The authenticated backend creates one-use ephemeral tokens locked to the selected notes, system prompt, automatic audio activity settings, model and no tools. The browser streams mono PCM directly to Google and plays returned PCM; the long-lived Gemini key remains on the server. No raw audio recording is saved. Google processes the selected notes, audio and final conversation context under its API terms. Saved assessed answers and reports follow the workspace’s Supabase or device storage.

Live connections have a five-minute limit. When reached, the transcript remains available: reconnect to continue, or click Stop to evaluate. The backend defaults to ten connection starts and 25 assessments per owner per UTC day; `VOICE_DAILY_SESSION_LIMIT` and `AI_DAILY_LIMIT` can reduce these caps. Counters are in process memory and reset on server restart; they are development guards, not persistent billing limits.

## Verification

`npm run test:voice` checks continuous spoken turns in all four languages, questions and clarifications, interruption, typed messages, pause/resume, no assessment before Stop, delayed final words, microphone release, saved reports, clarification-only sessions and error recovery through the real frontend SDK with mocked Gemini responses. `npm test` validates selected-topic and learner-evidence boundaries. `npm run test:supabase` covers final assessment authentication, database conflicts and failed-save retries without regrading or duplicates. Product, accessibility, type and build checks cover the rest of the application. Separate real-service probes verify synthetic speech transcription, a spoken conversational reply and the final structured assessment; human speech accuracy still needs testing with actual speakers.
