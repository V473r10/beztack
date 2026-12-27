import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { authClient } from "@/lib/auth-client";
import { getPostSignInTarget } from "@/lib/auth-redirect";

/**
 * The auth pages, for visitors only: whoever has a session goes to the safe
 * `?next=`, or home. The auth page is replaced in the history, so Back does not
 * return to a page that would only send them forward again.
 */
export function PublicRoute({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  const navigate = useNavigate();
  const { search } = useLocation();

  useEffect(() => {
    if (!isPending && data) {
      navigate(getPostSignInTarget(search), { replace: true });
    }
  }, [data, isPending, navigate, search]);

  if (isPending) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!data) {
    return <>{children}</>;
  }

  return null;
}
