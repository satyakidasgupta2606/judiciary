import type { ReactNode } from "react";
import { Notice } from "@/shared/components/Notice";
import { useMe } from "@/features/users/hooks";

/** Admin pages: other users see why they can't use them (the API refuses them too). */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const me = useMe();
  if (!me.data?.is_admin) {
    return (
      <Notice tone="warning" title="Administrators only" className="mt-4">
        Only administrators can add or update models. Ask an administrator to add your email to
        AUTH_ADMIN_EMAILS.
      </Notice>
    );
  }
  return children;
}
