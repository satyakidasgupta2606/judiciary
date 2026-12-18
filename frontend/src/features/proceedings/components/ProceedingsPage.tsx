import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useMeta } from "@/shared/hooks/useMeta";
import { useActiveCase } from "@/features/cases/hooks";
import { DocumentList } from "@/features/documents/components/DocumentList";
import { UploadForm } from "@/features/documents/components/UploadForm";
import { ChunkingSettingsPanel } from "@/features/preferences/components/ChunkingSettings";
import { AudioRecorder } from "./AudioRecorder";
import { DocumentsPromptNote } from "@/features/documents/components/DocumentsPromptNote";

export function ProceedingsPage() {
  const legalCase = useActiveCase();
  const meta = useMeta();
  const category = meta.data?.court_proceedings_category ?? "court-proceedings";

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title="Court proceedings" />
      <ExpansionPanel summary="Upload a court proceeding (PDF)" icon="uploadFile">
        <UploadForm caseId={legalCase.id} category={category} label="Choose a PDF" />
      </ExpansionPanel>
      <ExpansionPanel summary="Record or upload a hearing and transcribe it" icon="mic">
        <AudioRecorder caseId={legalCase.id} />
      </ExpansionPanel>
      <ChunkingSettingsPanel />
      <DocumentList
        caseId={legalCase.id}
        category={category}
        emptyText="No court proceedings yet."
        getTitle={(document) => document.header || document.filename || "Untitled proceeding"}
        renderDetails={(document) => (
          <>
            <span>Judges: {document.judges.length ? document.judges.join(", ") : "—"}</span>
            <span>Hearing date: {document.hearing_date || "—"}</span>
            {document.petitioner_advocates.length ? (
              <span>For the petitioner: {document.petitioner_advocates.join(", ")}</span>
            ) : null}
            {document.respondent_advocates.length ? (
              <span>For the respondent: {document.respondent_advocates.join(", ")}</span>
            ) : null}
          </>
        )}
      />
      <DocumentsPromptNote />
    </div>
  );
}
