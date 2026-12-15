import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import Api from "@/routes/Api";
import Bulk from "@/routes/Bulk";
import Check from "@/routes/Check";
import History from "@/routes/History";
import NotFound from "@/routes/NotFound";
import Settings from "@/routes/Settings";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Check />} />
        <Route path="bulk" element={<Bulk />} />
        <Route path="history" element={<History />} />
        <Route path="api" element={<Api />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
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
