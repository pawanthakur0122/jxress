import { Link } from "react-router-dom";
import { Brand } from "../components/Brand";
import { ThemeToggle } from "../components/ThemeToggle";
import { DemoButton } from "../components/DemoButton";
const STEPS = [
  {
    title: "Map",
    body: "Notes, PDFs or a quick voice memo become a map of concepts.",
  },
  {
    title: "Predict",
    body: "Each concept fades on its own curve. You see what’s slipping.",
  },
  {
    title: "Plan",
    body: "Set your exam date. Get a short, ranked plan with reasons.",
  },
  {
    title: "Recall",
    body: "Explain it back, typed or spoken. That’s what makes it stick.",
  },
];
export function Landing() {
  return (
    <div className="landing reference-landing">
      <header className="reference-public-nav">
        <Brand to="/" />
        <div className="public-nav-actions">
          <ThemeToggle />
          <Link to="/login">Log in</Link>
        </div>
      </header>
      <main>
        <section className="reference-hero">
          <h1>
            Know what you’ll still
            <br />
            remember on exam day.
          </h1>
          <p>Learn once. Remember when it matters.</p>
          <div className="reference-hero-actions">
            <Link className="btn btn-primary" to="/signup">
              Start building your knowledge map
            </Link>
            <DemoButton className="btn btn-quiet" />
          </div>
        </section>
        <div className="reference-orbit" aria-hidden="true">
          <i className="orb orb-green" />
          <i className="orb orb-amber" />
          <i className="orb orb-red" />
          <i className="orb orb-green small" />
          <i className="orb orb-orange" />
        </div>
        <section className="reference-steps" aria-label="How ReCall works">
          {STEPS.map((step) => (
            <article key={step.title}>
              <h2>{step.title}</h2>
              <p>{step.body}</p>
            </article>
          ))}
        </section>
      </main>
      <footer className="reference-public-footer">
        Built on the open-source{" "}
        <a
          href="https://github.com/Ojas-Patil26/synapse"
          target="_blank"
          rel="noreferrer"
        >
          Synapse project (MIT)
        </a>
        . Retention figures are estimates, not guarantees.{" "}
        <Link to="/privacy">Privacy</Link>
      </footer>
    </div>
  );
}
