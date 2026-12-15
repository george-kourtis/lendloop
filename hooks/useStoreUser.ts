import { useEffect, useState } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

export type StoreUserState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "error"; message: string };

/**
 * Makes sure the signed-in Clerk user has a row in Convex (`users.store`).
 * Pages wait for "ready" before querying. "error" is shown to the user
 * instead of an endless loading state.
 */
export function useStoreUser(): StoreUserState {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [state, setState] = useState<StoreUserState>({ status: "loading" });

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store({}).then(
      () => !cancelled && setState({ status: "ready" }),
      (err: unknown) => {
        console.error("Could not create user profile", err);
        if (!cancelled)
          setState({ status: "error", message: errorMessage(err) });
      },
    );
    return () => {
      cancelled = true;
      setState({ status: "loading" });
    };
  }, [isAuthenticated, store]);

  return isAuthenticated ? state : { status: "loading" };
}
