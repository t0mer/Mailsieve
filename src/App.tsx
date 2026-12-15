import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { LoadingState } from "@/components/states/LoadingState";
import Check from "@/routes/Check";

// Check is the landing view and ships in the main bundle; the rest load on demand.
const Bulk = lazy(() => import("@/routes/Bulk"));
const History = lazy(() => import("@/routes/History"));
const Api = lazy(() => import("@/routes/Api"));
const Settings = lazy(() => import("@/routes/Settings"));
const NotFound = lazy(() => import("@/routes/NotFound"));

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingState label="Loading page…" />}>{children}</Suspense>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Check />} />
        <Route
          path="bulk"
          element={
            <Page>
              <Bulk />
            </Page>
          }
        />
        <Route
          path="history"
          element={
            <Page>
              <History />
            </Page>
          }
        />
        <Route
          path="api"
          element={
            <Page>
              <Api />
            </Page>
          }
        />
        <Route
          path="settings"
          element={
            <Page>
              <Settings />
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
