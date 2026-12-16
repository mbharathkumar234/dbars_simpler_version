import InstallGuide from "./components/InstallGuide";
import { lazy, Suspense } from "react";
import { useLocation, BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { LanguageProvider } from "./contexts/LanguageContext";

// Pages
import ResetPassword from "./pages/ResetPassword";
import Login from "./pages/Login";
import Register from "./pages/Register";
const CommuterDashboard = lazy(() => import("./pages/CommuterDashboard"));
const VotePage = lazy(() => import("./pages/VotePage"));
const PredictPage = lazy(() => import("./pages/PredictPage"));
const SharedTripView = lazy(() => import("./pages/SharedTripView"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const DepotDashboard = lazy(() => import("./pages/DepotDashboard"));
import Navbar from "./components/Navbar";

// A simple wrapper to keep unauthorized users out of sensitive pages
function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loading, isAuthenticated } = useAuth();

  if (loading) return <div className="page-loader">Loading...</div>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (roles && user && !roles.includes(user.role)) return <Navigate to="/dashboard" />;

  return <>{children}</>;
}

// traffic cop component: sends you to the right dashboard based on your user role
function DashboardRouter() {
  const { user } = useAuth();
  if (user?.role === "admin") return <Navigate to="/admin" />;
  if (user?.role === "depot_manager") return <Navigate to="/depot" />;

  // default fallback is the commuter view
  return <CommuterDashboard />;
}

// Keep the draft mounted while the server verifies a returning commuter.
function VoteEntry() {
  const { token, loading, user } = useAuth();
  const { state } = useLocation();
  if (loading && token) return <VotePage />;
  if (!user) return <Navigate replace to="/login" state={{ vote: true, destination: state?.destination }} />;
  return user.role === "commuter" ? <VotePage /> : <Navigate replace to="/dashboard" />;
}

function AppRoutes() {
  const { isAuthenticated, user } = useAuth();
  const { state } = useLocation();
  const afterLogin = state?.vote && user?.role === "commuter" ? "/vote" : "/dashboard";

  return (
    <div className="app-shell">
      <Navbar />
      <main className="page-container">
        <Suspense fallback={<p role="status">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Navigate replace to={isAuthenticated ? "/dashboard" : "/vote"} />} />
          <Route path="/forgot-password" element={isAuthenticated ? <Navigate replace to="/dashboard" /> : <ResetPassword />} />
          <Route path="/login" element={isAuthenticated ? <Navigate replace to={afterLogin} state={state} /> : <Login />} />
          <Route path="/register" element={isAuthenticated ? <Navigate replace to={afterLogin} state={state} /> : <Register />} />
          {/* Public: a trusted contact viewing a shared trip may not have
              an app account -- see SharedTripView.tsx and
              safety_service.py's create_trip_share docstring. */}
          <Route path="/trip/:code" element={<SharedTripView />} />

          {/* Commuter routes - basic stuff */}
          <Route path="/dashboard" element={<ProtectedRoute><DashboardRouter /></ProtectedRoute>} />
          <Route path="/requests" element={<ProtectedRoute roles={["commuter"]}><VotePage key="history" historyOnly /></ProtectedRoute>} />
          <Route path="/vote" element={<VoteEntry />} />
          <Route path="/predict" element={<PredictPage />} />

          {/* Back-office admin views — admin only */}
          <Route path="/admin" element={<ProtectedRoute roles={["admin"]}><AdminDashboard /></ProtectedRoute>} />

          {/* Depot operations views — depot_manager only */}
          <Route path="/depot" element={<ProtectedRoute roles={["depot_manager"]}><DepotDashboard /></ProtectedRoute>} />

          {/* Catch-all to keep people from hitting 404s */}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LanguageProvider>
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 3000,
              style: { background: "var(--surface-2)", color: "var(--text-1)", border: "1px solid var(--border)" },
            }}
          />
          <AppRoutes />
          <InstallGuide />
        </LanguageProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
