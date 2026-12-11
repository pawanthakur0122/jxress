import { USE_LOCAL, USE_SUPABASE } from "../config";
import { Link } from "react-router-dom";
import { AuthShell } from "../components/AuthShell";

/** What ReCall stores, where, and how to delete it. Plain description of how the app actually works. */
export function PrivacyPage() {
  if (USE_SUPABASE)
    return (
      <AuthShell wide>
        <h1>Privacy</h1>
        <p>
          Your email and authentication session are managed by Supabase Auth.
          Notes, extracted source text, concepts, examination plans, captures
          and assessment answers are stored in your Supabase workspace. Database
          access is restricted to your authenticated user.
        </p>
        <p>
          Supabase mode requires a connection to load and save your workspace.
          It does not keep an offline copy of private notes in IndexedDB. The
          browser stores your sign-in session; sign out on shared devices.
        </p>
        <p>
          By default, text, PDF extraction and OCR run in your browser. An
          explicitly configured AWS reader uploads course files to S3 and uses
          Textract for PDF/image text. Browser speech recognition may send audio
          to its speech provider with your consent. ReCall does not retain raw
          audio.
        </p>
        <p>
          Export or delete your workspace in Settings. Deleting a workspace
          removes its saved document, not your Supabase login. Contact the
          project administrator to delete your login and discuss database backup
          retention.
        </p>
        <p>
          Building a course map sends the uploaded source text and existing
          course concept summaries to the configured Gemini project. Optional
          enhanced review sends the selected source and answer when enabled in
          Settings. Free-tier Gemini data may be used to improve Google's
          products. Course mapping requires the local AI server; a static
          deployment alone uses the manual workflow. A configured AWS bucket has
          its own retention; deleting a workspace does not delete its S3
          uploads.
        </p>
        <p>
          Voice Studio sends your selected topics’ notes to Gemini and streams
          microphone audio directly to Google after you give consent. It uses a
          short-lived session token; your server API key stays private. After you click Stop conversation, evaluation
          sends your transcript and conversation context to Gemini. ReCall keeps
          no audio recording. When you stop, Voice Studio stores assessed answers, scores, preparation
          categories and topics covered in your workspace so that Progress can
          show the session. Gemini’s explanations are distinguished from your
          own answers; asking a question is not counted as demonstrating
          understanding. The temporary live conversation itself is not saved.
        </p>
        <Link to="/app/settings">Workspace settings</Link>
      </AuthShell>
    );
  if (USE_LOCAL)
    return (
      <AuthShell wide>
        <h1>Privacy</h1>
        <p>
          ReCall device mode stores notes, sources, concepts, typed transcripts,
          assessments and examination plans in IndexedDB in your browser. No
          cloud account or password is created. Anyone with the same browser
          profile can access that material; it is not encrypted by this app.
        </p>
        <h2>What leaves your device</h2>
        <p>
          The separate Upload Course workflow sends extracted course notes and
          existing concept summaries to Gemini after you click Build my map. An
          explicitly configured AWS reader uploads raw files to S3 and uses
          Textract. Its objects follow the configured bucket lifecycle.
        </p>
        <p>
          Plain text and PDF extraction run locally. Optional OCR downloads
          open-source engine and language files; the document is processed
          locally. Browser speech recognition may send audio to your browser’s
          speech provider and requires explicit consent before recording. Raw
          audio is never retained by ReCall.
        </p>
        <p>
          Optional enhanced evaluation sends the selected source and answer to a
          separately configured server provider only after you opt in through
          Settings. Gemini free-tier data may be used by Google to improve its
          products. Missing configuration and quota errors use approximate local
          evaluation.
        </p>
        <p>
          Voice Studio sends your selected topics’ notes to Gemini and streams
          microphone audio directly to Google after you give consent. It uses a
          short-lived session token; your server API key stays private. After you click Stop conversation, evaluation
          sends your transcript and conversation context to Gemini. ReCall keeps
          no audio recording. When you stop, Voice Studio stores assessed answers, scores, preparation
          categories and topics covered in your workspace so that Progress can
          show the session. Gemini’s explanations are distinguished from your
          own answers; asking a question is not counted as demonstrating
          understanding. The temporary live conversation itself is not saved.
        </p>
        <h2>Local data and deletion</h2>
        <p>
          Personal and fictional sample workspaces have separate storage. Leave
          workspace ends the local session; it does not delete your notes.
          Export or delete your workspace in Settings. Clear browser storage to
          remove all device workspaces and cached application files. Browser
          storage can be evicted; keep backups of important notes.
        </p>
        <h2>Offline and notifications</h2>
        <p>
          The production service worker caches only the public app shell and
          static assets, not private server responses. Local data does not
          synchronize to another device. Browser reminders operate only while
          the application is open and enabled. No background Web Push or
          WhatsApp service is configured.
        </p>
        <h2>Foundation</h2>
        <p>
          ReCall is built on the MIT-licensed Synapse project. The optional
          inherited cloud mode uses separate Cognito and cloud storage
          configuration; device mode does not connect to those services.
        </p>
      </AuthShell>
    );
  return (
    <AuthShell wide>
      <h1>Privacy</h1>
      <p className="muted">How ReCall handles your notes and your account.</p>

      <h2>What ReCall stores</h2>
      <ul>
        <li>
          Your email address and a hashed password. Sign-in is handled by Amazon
          Cognito; ReCall never sees your password.
        </li>
        <li>
          The notes and quiz files you upload. Uploaded files are deleted
          automatically after 30 days.
        </li>
        <li>
          What ReCall extracts from your notes: concepts, how they connect,
          short summaries and the explanations it generates for you.
        </li>
        <li>
          Your review and quiz history (scores and timestamps) and the memory
          estimates calculated from it.
        </li>
        <li>
          A short learner profile that summarises how you are doing, used to
          tailor explanations and quizzes.
        </li>
        <li>
          The semester label you type when you add a course, if you give one.
        </li>
      </ul>

      <h2>Where it is processed</h2>
      <ul>
        <li>
          Amazon Web Services (us-east-2): sign-in, file storage, the
          application itself, and text recognition (Amazon Textract) for photos
          and PDFs.
        </li>
        <li>MongoDB Atlas: your courses, concepts and links.</li>
        <li>Tiger Data: your review history.</li>
        <li>Supermemory: your learner profile.</li>
        <li>
          Google Gemini API: the text of your notes and the concept names are
          sent to it to extract concepts and write explanations and quizzes.
          When you choose &ldquo;Use ReCall AI to read the paper&rdquo; in Exam
          Prep, the question paper (its text, or the PDF itself if it is
          scanned) and your course and concept names are sent to it to find
          the concepts the paper tests. Google&rsquo;s terms for that service
          apply to that processing.
        </li>
      </ul>

      <h2>What ReCall does not do</h2>
      <ul>
        <li>No advertising, no analytics trackers and no selling of data.</li>
        <li>
          Your browser keeps only what is needed to stay signed in and to
          remember light or dark mode.
        </li>
        <li>
          Your email is used to sign you in and to send confirmation and
          password-reset codes, nothing else.
        </li>
      </ul>

      <h2>Deleting your data</h2>
      <p>
        Open <Link to="/app/account">Account</Link> and choose &ldquo;Delete
        account and data&rdquo;. This removes your courses, concepts, quiz and
        review history, uploaded files, learner profile and your login
        immediately. It cannot be undone. Anything Google has already processed
        under its own terms is outside ReCall&rsquo;s control.
      </p>

      <h2>Please note</h2>
      <p>
        ReCall is a student project with no uptime guarantee. Do not upload
        documents that contain sensitive personal information such as IDs,
        health or financial records.
      </p>
    </AuthShell>
  );
}
