import { useState } from "react";
import { useNavigate } from "react-router";
import { Card } from "@/shared/components/Card";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useCreateModel } from "../hooks";
import { ModelForm } from "./ModelForm";
import { RequireAdmin } from "./RequireAdmin";

export function AddModelPage() {
  const createModel = useCreateModel();
  const navigate = useNavigate();
  const showSnackbar = useSnackbar();
  const [formKey, setFormKey] = useState(0);
  return (
    <div className="flex max-w-6xl flex-col gap-4 pt-4">
      <SectionHeader
        title="Add Model"
        supportingText="Add an LLM that users can choose for Ask AI and Analyze Judgement."
      />
      <RequireAdmin>
        <Card>
          <ModelForm
            key={formKey}
            submitLabel="Add Model"
            isSaving={createModel.isPending}
            error={createModel.error}
            onSubmit={(body) =>
              createModel.mutate(body, {
                onSuccess: (created) => {
                  showSnackbar(`${created.label} added`);
                  setFormKey((key) => key + 1);
                  void navigate("/master/models");
                },
              })
            }
          />
        </Card>
      </RequireAdmin>
    </div>
  );
}
