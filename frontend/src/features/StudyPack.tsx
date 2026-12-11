import ReactMarkdown from "react-markdown";
import type { StudyResource, VoiceStudyPack } from "../../../shared/voice";

const TYPE_LABEL: Record<StudyResource["type"], string> = {
  video: "Video",
  article: "Article",
  practice: "Practice",
};

/** Gemini-written restudy material for a topic the learner could not yet recall accurately. */
export function StudyPack({ pack }: { pack: VoiceStudyPack }) {
  return (
    <section className="study-pack" aria-label="Study material">
      {pack.summary && <p className="study-pack-summary">{pack.summary}</p>}
      {!!pack.corrections.length && (
        <div className="study-pack-block">
          <h3>Fix these first</h3>
          <ul>
            {pack.corrections.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="study-pack-explanation">
        <ReactMarkdown
          // Links in explanations are not trusted; resources below are built by the server.
          components={{ a: ({ children }) => <span>{children}</span> }}
        >
          {pack.explanation}
        </ReactMarkdown>
      </div>
      {!!pack.focusPoints.length && (
        <div className="study-pack-block">
          <h3>Remember</h3>
          <ul>
            {pack.focusPoints.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {!!pack.practiceQuestions.length && (
        <div className="study-pack-block">
          <h3>Check yourself aloud</h3>
          <ol>
            {pack.practiceQuestions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </div>
      )}
      {!!pack.resources.length && (
        <div className="study-pack-block">
          <h3>Resources</h3>
          <ul className="study-pack-resources">
            {pack.resources.map((r) => (
              <li key={r.url}>
                <span className="study-pack-type">{TYPE_LABEL[r.type]}</span>
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {r.title}
                </a>
              </li>
            ))}
          </ul>
          <p className="help-text">
            Links open a search for each suggestion. Check that what you read
            matches your course notes.
          </p>
        </div>
      )}
    </section>
  );
}
