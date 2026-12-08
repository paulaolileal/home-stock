import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "@/store/authStore";
import { useSpreadsheetStore } from "@/store/spreadsheetStore";

export function SpreadsheetRoute() {
  const user = useAuthStore((s) => s.user);
  const spreadsheetId = useSpreadsheetStore((s) => (user ? s.getSpreadsheetId(user) : undefined));

  if (!user) return <Navigate to="/login" replace />;
  if (!spreadsheetId) return <Navigate to="/setup" replace />;

  return <Outlet />;
}
