import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { SegmentedButton } from "@/shared/components/SegmentedButton";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { useMeta } from "@/shared/hooks/useMeta";
import { encodeSegment } from "@/shared/lib/api";
import { CaseForm } from "@/features/cases/components/CaseForm";
import { useActiveCase } from "@/features/cases/hooks";
import type { Case } from "@/features/cases/types";
import { documentsApi } from "@/features/documents/api";
import { UploadForm } from "@/features/documents/components/UploadForm";
import { useFolders } from "@/features/documents/hooks";
import { JobProgress } from "@/features/jobs/components/JobProgress";
import { isJobActive, useActiveJob, useJob } from "@/features/jobs/hooks";
import { storeCurrentCaseId, useCurrentCaseId } from "@/features/navigation/currentCase";
import { usePreferences } from "@/features/preferences/hooks";
import { userKeys } from "@/features/users/hooks";
import { useCreateWritPetition, useWritPrompts, writPetitionKeys } from "../hooks";
import { toInput } from "../inputs";
import type { WritPetitionCreate, WritSection } from "../types";
import { InputDocuments } from "./InputDocuments";
import { PetitionSearch } from "./PetitionSearch";
import { PromptEditor, type EditableSection } from "./PromptEditor";
import { QueuedFiles, type QueuedFile } from "./QueuedFiles";
import { ScanSettings } from "./ScanSettings";

const PETITION_FOLDER = "writ-petition";
const NEW_CASE_FORM_ID = "writ-petition-new-case";
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
type Mode = "new" | "case";

const toEditable = (sections: WritSection[]): EditableSection[] =>
  sections.map((section) => ({ ...section, isIncluded: true }));

function readPetitionId(result: Record<string, unknown> | null | undefined): string | null {
  return typeof result?.writ_petition_id === "string" ? result.writ_petition_id : null;
}

/** New / Existing case: New opens the new-case form; Existing the current case's page. */
function ModeSwitch({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const currentCaseId = useCurrentCaseId();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="w-80">
        <SegmentedButton<Mode>
          label="Petition for"
          value={mode}
          options={[
            { value: "new", label: "New Writ", icon: "add" },
            { value: "case", label: "Existing writ", icon: "article" },
          ]}
          onChange={(next) => {
            if (next === "new") void navigate("/writ-petition");
            else if (currentCaseId) void navigate(`/cases/${encodeSegment(currentCaseId)}/writ-petitions`);
          }}
        />
      </div>
      {mode === "new" && !currentCaseId ? (
        <span className="text-body-small text-on-surface-variant">
          For an existing case, choose it in the case box at the top first.
        </span>
      ) : null}
    </div>
  );
}

/** The prompts, the scan choice and the title: the same in both modes. */
function useDraftSettings() {
  const prompts = useWritPrompts();
  const [edited, setEdited] = useState<EditableSection[] | null>(null);
  const sections = edited ?? toEditable(prompts.data ?? []);
  const [isScanning, setIsScanning] = useState(true);
  const [title, setTitle] = useState("");
  const { modelId, modelLabel, thinkingLevel, readModelId } = usePreferences();
  const included = sections.filter((section) => section.isIncluded);
  const build = (inputs: WritPetitionCreate["inputs"]): WritPetitionCreate => ({
    title,
    model_id: modelId ?? "",
    thinking_level: thinkingLevel,
    read_model_id: isScanning ? readModelId : null,
    is_scanning: isScanning,
    inputs,
    sections: included.map((section) => ({
      key: section.key,
      title: section.title,
      role: section.role,
      task: section.task,
      inputs: section.inputs,
      rules: section.rules,
    })),
  });
  const disabledReason = !modelId
    ? "Choose an available model in Settings."
    : !included.length
      ? "Include at least one section."
      : null;
  const editor = (
    <>
      <Card className="flex flex-col gap-3">
        <h3 className="text-title-medium">Scan</h3>
        <ScanSettings isScanning={isScanning} onChange={setIsScanning} />
      </Card>
      <Card className="flex flex-col gap-3">
        <div>
          <h3 className="text-title-medium">Prompts</h3>
          <p className="text-body-small text-on-surface-variant">
            The petition is drafted section by section, in this order, each from its own prompt. Open a
            section to change its Role, Task, Inputs or Strict Rules; untick it to leave it out. Inputs in
            [brackets] are filled from the case details and the input documents; what isn&apos;t in them is
            left as a placeholder, never invented.
          </p>
        </div>
        {prompts.isPending ? <LoadingState label="Loading the prompts…" /> : null}
        <ErrorNotice error={prompts.error} title="Couldn't load the prompts" />
        <PromptEditor sections={sections} defaults={prompts.data ?? []} onChange={setEdited} />
      </Card>
      <TextField
        label="Title (optional)"
        value={title}
        maxLength={120}
        onChange={(event) => setTitle(event.target.value)}
        supportingText="Names the petition and its PDF; empty: “Writ Petition — <case number>”."
      />
    </>
  );
  return { editor, build, disabledReason, modelLabel };
}

/** Case -> New Writ Petition, for a case not saved yet: Create Petition saves the case first. */
export function NewWritPetitionPage() {
  const navigate = useNavigate();
  const meta = useMeta();
  const queryClient = useQueryClient();
  const settings = useDraftSettings();
  const createPetition = useCreateWritPetition();
  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [category, setCategory] = useState("orders");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const isCreating = useRef(false);
  // Saved by an earlier press whose upload or start failed: not created again.
  const [savedCase, setSavedCase] = useState<Case | null>(null);

  const disabledReason = !files.length ? "Add at least one input PDF." : settings.disabledReason;

  async function continueWith(saved: Case) {
    if (!isCreating.current) return;
    setSavedCase(saved);
    try {
      const inputs = [];
      for (const [index, item] of files.entries()) {
        setStep(`Uploading ${index + 1} of ${files.length}: ${item.file.name}`);
        const uploaded = await documentsApi.upload(saved.id, item.category, {
          file: item.file,
          filedBy: null,
          people: null,
          maxBytes: meta.data?.upload_max_bytes ?? DEFAULT_MAX_BYTES,
          onProgress: () => undefined,
          signal: new AbortController().signal,
        });
        inputs.push({ category: item.category, filename: uploaded.document.filename });
      }
      setStep("Starting the draft");
      const job = await createPetition.mutateAsync({ caseId: saved.id, body: settings.build(inputs) });
      storeCurrentCaseId(saved.id);
      void queryClient.invalidateQueries({ queryKey: ["documents", saved.id] });
      void navigate(`/cases/${encodeSegment(saved.id)}/writ-petitions`, { state: { jobId: job.id } });
    } catch (caught) {
      setError(caught);
      setStep(null);
    } finally {
      isCreating.current = false;
    }
  }

  return (
    <div className="flex max-w-5xl flex-col gap-4 pt-4">
      <SectionHeader
        title="New Writ Petition"
        supportingText="Upload the input documents, check the prompts, and press Create Petition: the AI drafts each section from the documents and saves the petition as a PDF in the case's Writ Petition folder."
      />
      <ModeSwitch mode="new" />
      <Card className="flex flex-col gap-3">
        <h3 className="text-title-medium">New case</h3>
        <p className="text-body-small text-on-surface-variant">
          Create Petition saves this case first, as a draft: enter the court and the parties.
        </p>
        {savedCase ? (
          <p className="text-body-medium">
            Saved: <strong>{savedCase.case_number}</strong> · {savedCase.case_name}
          </p>
        ) : (
          <CaseForm
            formId={NEW_CASE_FORM_ID}
            hasActions={false}
            isDraft
            onSaved={(saved) => void continueWith(saved)}
          />
        )}
      </Card>
      <Card className="flex flex-col gap-3">
        <h3 className="text-title-medium">Input documents</h3>
        <QueuedFiles files={files} onChange={setFiles} category={category} onCategoryChange={setCategory} />
      </Card>
      {settings.editor}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          icon="gavel"
          disabledReason={disabledReason}
          isLoading={step !== null}
          onClick={() => {
            setError(null);
            isCreating.current = true;
            if (savedCase) {
              void continueWith(savedCase);
              return;
            }
            // The case form checks its fields and saves the case, then continueWith goes on.
            const form = document.getElementById(NEW_CASE_FORM_ID);
            if (form instanceof HTMLFormElement) form.requestSubmit();
          }}
        >
          Create Petition
        </Button>
        <span className="text-body-small text-on-surface-variant">
          {step ?? disabledReason ?? `Model: ${settings.modelLabel}. Each section is one call to the model.`}
        </span>
      </div>
      <ErrorNotice error={error} title="Couldn't create the petition" />
    </div>
  );
}

/** Case -> New Writ Petition for the current case, with its petitions and their search. */
export function CaseWritPetitionPage() {
  const legalCase = useActiveCase();
  const meta = useMeta();
  const location = useLocation();
  const queryClient = useQueryClient();
  const settings = useDraftSettings();
  const createPetition = useCreateWritPetition();
  const folders = useFolders(legalCase.id);
  const [folderName, setFolderName] = useState("orders");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const startedJobId = (location.state as { jobId?: string } | null)?.jobId ?? null;
  const resumed = useActiveJob(legalCase.id, ["draft_writ_petition"]);
  const [jobId, setJobId] = useState<string | null>(startedJobId);
  const job = useJob(jobId ?? resumed.data?.id ?? null);
  const isRunning = isJobActive(job.data);
  const newestId = job.data?.status === "done" ? readPetitionId(job.data.result) : null;

  const finishedStatus = job.data && !isRunning ? job.data.status : null;
  useEffect(() => {
    if (finishedStatus === "done") {
      void queryClient.invalidateQueries({ queryKey: writPetitionKeys.all(legalCase.id) });
      void queryClient.invalidateQueries({ queryKey: ["documents", legalCase.id] });
      void queryClient.invalidateQueries({ queryKey: ["embeddings", legalCase.id] });
      void queryClient.invalidateQueries({ queryKey: userKeys.usage });
    }
  }, [finishedStatus, queryClient, legalCase.id]);

  const proceedings = meta.data?.court_proceedings_category ?? "court-proceedings";
  const uploadFolders = (folders.data ?? []).filter(
    (folder) => folder.name !== proceedings && folder.name !== PETITION_FOLDER,
  );
  const folder = uploadFolders.find((item) => item.name === folderName) ?? uploadFolders[0];
  const disabledReason = !chosen.size
    ? "Tick at least one input document."
    : isRunning
      ? "A petition is being drafted."
      : settings.disabledReason;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="New Writ Petition"
        supportingText="Upload or tick the input documents, check the prompts, and press Create Petition: the AI drafts each section from the documents and saves the petition as a PDF in this case's Writ Petition folder."
      />
      <ModeSwitch mode="case" />
      <Card className="flex flex-col gap-3">
        <h3 className="text-title-medium">Input documents</h3>
        {folder ? (
          <>
            <SelectField
              label="Upload to folder"
              className="max-w-xs"
              value={folder.name}
              onChange={(event) => setFolderName(event.target.value)}
            >
              {uploadFolders.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.label}
                </option>
              ))}
            </SelectField>
            <UploadForm
              caseId={legalCase.id}
              category={folder.name}
              label={`Upload a PDF to ${folder.label}`}
            />
          </>
        ) : null}
        <p className="text-body-medium">Tick the documents to draft the petition from:</p>
        <InputDocuments caseId={legalCase.id} chosen={chosen} onChange={setChosen} />
      </Card>
      {settings.editor}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            icon="gavel"
            disabledReason={disabledReason}
            isLoading={createPetition.isPending}
            onClick={() =>
              createPetition.mutate(
                { caseId: legalCase.id, body: settings.build([...chosen].map(toInput)) },
                { onSuccess: (started) => setJobId(started.id) },
              )
            }
          >
            Create Petition
          </Button>
          <span className="text-body-small text-on-surface-variant">
            {disabledReason ?? `Model: ${settings.modelLabel}. Each section is one call to the model.`}
          </span>
        </div>
        <ErrorNotice error={createPetition.error} title="Couldn't start the petition" />
        {job.data ? <JobProgress job={job.data} /> : null}
      </Card>
      <PetitionSearch caseId={legalCase.id} newestId={newestId} />
    </div>
  );
}
