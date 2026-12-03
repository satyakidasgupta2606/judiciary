import { signOut } from "firebase/auth";
import { Button } from "@/shared/components/Button";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Region } from "@/shared/components/Region";
import { auth } from "@/shared/lib/firebase";
import { useAuth } from "@/features/auth/hooks";
import { PreferencesForm } from "@/features/preferences/components/PreferencesForm";
import { BalanceCard } from "@/features/users/components/BalanceCard";
import { UsagePanel } from "@/features/users/components/UsagePanel";

/** Supplementary content: token usage, settings and the account. */
export function SidePanelContent() {
  const { user } = useAuth();
  return (
    <div className="flex flex-col gap-4">
      <Region>
        <ExpansionPanel summary="Token Usage" icon="dataUsage" isDefaultOpen>
          <UsagePanel />
        </ExpansionPanel>
        <BalanceCard />
      </Region>
      <ExpansionPanel summary="Settings" icon="settings" isDefaultOpen>
        <PreferencesForm />
      </ExpansionPanel>
      <div className="flex flex-col gap-2 px-1">
        {user?.email ? (
          <p className="truncate text-body-small text-on-surface-variant">Signed in as {user.email}</p>
        ) : null}
        <Button variant="outlined" icon="logout" onClick={() => void signOut(auth)}>
          Log out
        </Button>
      </div>
    </div>
  );
}
