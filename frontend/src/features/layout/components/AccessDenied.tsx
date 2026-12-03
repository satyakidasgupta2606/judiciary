import { signOut } from "firebase/auth";
import { Button } from "@/shared/components/Button";
import { Notice } from "@/shared/components/Notice";
import { auth } from "@/shared/lib/firebase";

export function AccessDenied() {
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-16">
      <Notice tone="warning" title="Access not granted">
        This account is not on the court's list of allowed users. Ask an administrator to add your email
        address.
      </Notice>
      <Button variant="outlined" icon="logout" className="self-start" onClick={() => void signOut(auth)}>
        Log out
      </Button>
    </main>
  );
}
