import { useState } from "react";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { FilterChip } from "@/shared/components/FilterChip";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useMeta } from "@/shared/hooks/useMeta";
import { useActiveCase } from "@/features/cases/hooks";
import { useFolders } from "../hooks";
import { DocumentList } from "./DocumentList";
import { NewFolderForm } from "./NewFolderForm";
import { ChunkingSettingsPanel } from "@/features/preferences/components/ChunkingSettings";
import { UploadForm } from "./UploadForm";
import { DocumentsPromptNote } from "./DocumentsPromptNote";

export function DocumentsPage() {
  const legalCase = useActiveCase();
  const meta = useMeta();
  const folders = useFolders(legalCase.id);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  if (folders.isPending) return <LoadingState label="Loading folders…" />;
  if (folders.isError) {
    return (
      <ErrorNotice
        error={folders.error}
        title="Could not load the folders"
        onRetry={() => void folders.refetch()}
      />
    );
  }
  // Court proceedings have their own tab.
  const proceedingsName = meta.data?.court_proceedings_category ?? "court-proceedings";
  const options = folders.data.filter((folder) => folder.name !== proceedingsName);
  const folder = options.find((option) => option.name === selectedName) ?? options[0];
  if (!folder) return <LoadingState />;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title="Documents" supportingText="Upload PDFs for the assistant to search." />
      <div role="group" aria-label="Document folder" className="flex flex-wrap gap-2 py-2">
        {options.map((option) => (
          <FilterChip
            key={option.name}
            label={option.label}
            isSelected={option.name === folder.name}
            onToggle={() => setSelectedName(option.name)}
          />
        ))}
      </div>
      <Card>
        <NewFolderForm caseId={legalCase.id} onCreated={(created) => setSelectedName(created.name)} />
      </Card>
      <Card>
        <UploadForm caseId={legalCase.id} category={folder.name} label={`Upload a PDF to ${folder.label}`} />
      </Card>
      <ChunkingSettingsPanel />
      <DocumentList
        caseId={legalCase.id}
        category={folder.name}
        emptyText="No documents in this folder yet."
      />
      <DocumentsPromptNote />
    </div>
  );
}
