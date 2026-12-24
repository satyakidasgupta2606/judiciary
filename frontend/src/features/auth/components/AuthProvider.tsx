import { useQueryClient } from "@tanstack/react-query";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useState, type ReactNode } from "react";
import { auth } from "@/shared/lib/firebase";
import { setSignedOutHandler } from "@/shared/lib/token";
import { storeCurrentCaseId } from "@/features/navigation/currentCase";
import { AuthContext, type AuthState } from "../authContext";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, isLoading: true });
  const queryClient = useQueryClient();

  useEffect(() => {
    // A dead session (second 401) signs out; the user change below routes to /login.
    setSignedOutHandler(() => queryClient.clear());
    return onAuthStateChanged(auth, (user) => {
      if (!user) {
        queryClient.clear(); // never show one user's cached data to the next
        storeCurrentCaseId(null); // and start with no case chosen
      }
      setState({ user, isLoading: false });
    });
  }, [queryClient]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
