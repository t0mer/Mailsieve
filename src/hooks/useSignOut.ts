import { useCallback } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { logout } from "./useSession";

/** Signs out, then returns to the public Check page. */
export function useSignOut(): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    logout().then(
      () => {
        toast.success("Signed out");
        void navigate("/", { replace: true });
      },
      () => toast.error("Couldn't sign out. Check your connection and try again."),
    );
  }, [navigate]);
}
