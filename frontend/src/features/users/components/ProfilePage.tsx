import { useState, type SyntheticEvent } from "react";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { StatusChip } from "@/shared/components/StatusChip";
import { TextField } from "@/shared/components/TextField";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { PreferencesForm } from "@/features/preferences/components/PreferencesForm";
import { useMe, useUpdateProfile } from "../hooks";

export function ProfilePage() {
  const me = useMe();
  const updateProfile = useUpdateProfile();
  const showSnackbar = useSnackbar();
  const [fullName, setFullName] = useState(me.data?.full_name ?? "");
  const nameError = updateProfile.isError ? null : !fullName.trim() ? "Enter your name." : null;

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (!fullName.trim()) return;
    updateProfile.mutate({ full_name: fullName }, { onSuccess: () => showSnackbar("Profile saved") });
  }

  const user = me.data;
  return (
    <div className="flex max-w-2xl flex-col gap-4 pt-4">
      <SectionHeader title="Profile" supportingText="Your name and how the app works for you." />
      <Card>
        <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-2">
          <TextField
            label="Full name"
            value={fullName}
            maxLength={200}
            autoComplete="name"
            error={fullName ? null : nameError}
            onChange={(event) => setFullName(event.target.value)}
          />
          <TextField
            label="Email"
            value={user?.email ?? ""}
            readOnly
            supportingText="Your sign-in email; it can't be changed here."
          />
          <div className="flex flex-wrap items-center gap-2 py-2">
            {user?.role ? <StatusChip icon="person" label={`Role: ${user.role}`} /> : null}
            {user?.is_admin ? <StatusChip tone="success" icon="smartToy" label="Administrator" /> : null}
          </div>
          <ErrorNotice error={updateProfile.error} title="Could not save your profile" />
          <div className="flex justify-end">
            <Button type="submit" icon="save" isLoading={updateProfile.isPending} disabled={!fullName.trim()}>
              Save profile
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <h3 className="mb-2 text-title-medium">Preferences</h3>
        <PreferencesForm />
      </Card>
    </div>
  );
}
