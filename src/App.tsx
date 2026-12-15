import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/RequireAuth";
import { LoadingState } from "@/components/states/LoadingState";
import Check from "@/routes/Check";

// Check is the landing view and ships in the main bundle; the rest load on demand.
const Bulk = lazy(() => import("@/routes/Bulk"));
const History = lazy(() => import("@/routes/History"));
const Api = lazy(() => import("@/routes/Api"));
const Settings = lazy(() => import("@/routes/Settings"));
const NotFound = lazy(() => import("@/routes/NotFound"));
const Login = lazy(() => import("@/routes/Login"));

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingState label="Loading page…" />}>{children}</Suspense>;
}

/** A page only a signed-in admin can see. */
function Protected({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <Page>{children}</Page>
    </RequireAuth>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Check />} />
        <Route
          path="bulk"
          element={
            <Protected>
              <Bulk />
            </Protected>
          }
        />
        <Route
          path="history"
          element={
            <Protected>
              <History />
            </Protected>
          }
        />
        <Route
          path="api"
          element={
            <Protected>
              <Api />
            </Protected>
          }
        />
        <Route
          path="settings"
          element={
            <Protected>
              <Settings />
            </Protected>
          }
        />
        <Route
          path="login"
          element={
            <Page>
              <Login />
            </Page>
          }
        />
        <Route
          path="*"
          element={
            <Page>
              <NotFound />
            </Page>
          }
        />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
