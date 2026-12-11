import { lazy, Suspense } from "react";
import { USE_WORKSPACE } from "./config";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
const Account = lazy(() =>
  import("./pages/Account").then((m) => ({ default: m.Account })),
);
import { AppIndex, AppShell } from "./pages/AppShell";
import { AuthPage } from "./pages/AuthPage";
const ExamPrep = lazy(() =>
  import("./pages/ExamPrep").then((m) => ({ default: m.ExamPrep })),
);
const ForgotPage = lazy(() =>
  import("./pages/ForgotPage").then((m) => ({ default: m.ForgotPage })),
);
const Guide = lazy(() =>
  import("./pages/Guide").then((m) => ({ default: m.Guide })),
);
const GuideEntryPage = lazy(() =>
  import("./pages/GuideEntry").then((m) => ({ default: m.GuideEntryPage })),
);
const Home = lazy(() =>
  import("./pages/Home").then((m) => ({ default: m.Home })),
);
import { Landing } from "./pages/Landing";
const PrivacyPage = lazy(() =>
  import("./pages/PrivacyPage").then((m) => ({ default: m.PrivacyPage })),
);
const Upload = lazy(() =>
  import("./pages/Upload").then((m) => ({ default: m.Upload })),
);
const VerifyPage = lazy(() =>
  import("./pages/VerifyPage").then((m) => ({ default: m.VerifyPage })),
);

const Dashboard = lazy(() =>
  import("./features/Dashboard").then((m) => ({ default: m.Dashboard })),
);
const KnowledgeMap = lazy(() =>
  import("./features/KnowledgeMap").then((m) => ({ default: m.KnowledgeMap })),
);
const Capture = lazy(() =>
  import("./features/Capture").then((m) => ({ default: m.Capture })),
);
const CourseUpload = lazy(() =>
  import("./features/CourseUpload").then((m) => ({ default: m.CourseUpload })),
);
const Exams = lazy(() =>
  import("./features/Exams").then((m) => ({ default: m.Exams })),
);
const Review = lazy(() =>
  import("./features/Review").then((m) => ({ default: m.Review })),
);
const VoiceStudio = lazy(() =>
  import("./features/VoiceStudio").then((m) => ({ default: m.VoiceStudio })),
);
const Library = lazy(() =>
  import("./features/Library").then((m) => ({ default: m.Library })),
);
const Progress = lazy(() =>
  import("./features/Progress").then((m) => ({ default: m.Progress })),
);
const Settings = lazy(() =>
  import("./features/Settings").then((m) => ({ default: m.Settings })),
);
const AskAI = lazy(() =>
  import("./features/AskAI").then((m) => ({ default: m.AskAI })),
);
export function App() {
  const location = useLocation();
  // Group /app/* under one key so AppShell stays mounted while top-level routes transition smoothly.
  const routeKey = location.pathname.startsWith("/app")
    ? "/app"
    : location.pathname;

  return (
    <div key={routeKey} className="page-transition">
      <Suspense
        fallback={
          <div className="page-center" role="status">
            Loading your workspace…
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/forgot" element={<ForgotPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/app" element={<AppShell />}>
            <Route index element={<AppIndex />} />
            <Route
              path="upload"
              element={USE_WORKSPACE ? <CourseUpload /> : <Upload />}
            />
            <Route
              path="home"
              element={USE_WORKSPACE ? <Dashboard /> : <Home />}
            />
            <Route
              path="guide"
              element={USE_WORKSPACE ? <Library /> : <Guide />}
            />
            <Route
              path="exams"
              element={USE_WORKSPACE ? <Exams /> : <ExamPrep />}
            />
            <Route
              path="guide/:conceptId"
              element={
                USE_WORKSPACE ? (
                  <Navigate to="/app/library" replace />
                ) : (
                  <GuideEntryPage />
                )
              }
            />
            {USE_WORKSPACE && (
              <>
                <Route path="notes" element={<Capture />} />
                <Route path="map" element={<KnowledgeMap />} />
                <Route path="review" element={<Review />} />
                <Route path="voice" element={<VoiceStudio />} />
                <Route path="ask" element={<AskAI />} />
                <Route path="capture" element={<Capture voice />} />
                <Route path="library" element={<Library />} />
                <Route path="progress" element={<Progress />} />
                <Route path="settings" element={<Settings />} />
              </>
            )}
            <Route
              path="account"
              element={USE_WORKSPACE ? <Settings /> : <Account />}
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
