import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { Card } from "@/shared/components/Card";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { LoadingState } from "@/shared/components/LoadingState";
import { Markdown } from "@/shared/components/Markdown";
import { SearchBar } from "@/shared/components/SearchBar";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { formatDateTime } from "@/shared/lib/format";
import { documentsApi } from "@/features/documents/api";
import { useDeleteWritPetition, useWritPetition, useWritPetitions } from "../hooks";
import type { WritPetitionSummary } from "../types";

const FOLDER = "writ-petition";

/** Blanks such as [____] stay blanks (markdown would read the underscores as bold). */
const keepBlanks = (text: string) => text.replace(/_{2,}/g, (run) => run.replace(/_/g, "\\_"));

function Sections({ caseId, petitionId }: { caseId: string; petitionId: string }) {
  const petition = useWritPetition(caseId, petitionId);
  if (petition.isPending) return <LoadingState label="Loading the petition…" />;
  if (petition.isError) return <ErrorNotice error={petition.error} title="Couldn't load the petition" />;
  return (
    <div className="flex flex-col gap-4">
      {petition.data.warnings.map((warning) => (
        <p key={warning} className="text-body-small text-on-surface-variant">
          {warning}
        </p>
      ))}
      {petition.data.sections.map((part) => (
        <section key={part.key} aria-label={part.title} className="flex flex-col gap-1">
          <h4 className="text-title-small text-primary">{part.title}</h4>
          <Markdown>{keepBlanks(part.text)}</Markdown>
        </section>
      ))}
    </div>
  );
}

function PetitionCard({
  caseId,
  petition,
  isDefaultOpen,
}: {
  caseId: string;
  petition: WritPetitionSummary;
  isDefaultOpen: boolean;
}) {
  const [isAsking, setIsAsking] = useState(false);
  const [isOpen, setIsOpen] = useState(isDefaultOpen);
  const deletePetition = useDeleteWritPetition(caseId);
  const showSnackbar = useSnackbar();
  return (
    <li>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-title-medium">{petition.title}</p>
            <p className="text-body-small text-on-surface-variant">
              {formatDateTime(petition.created_at)} · {petition.model_label} · {petition.filename}
            </p>
            <p className="text-body-small text-on-surface-variant">From: {petition.input_files.join(", ")}</p>
          </div>
          <Button
            variant="tonal"
            icon="openInNew"
            onClick={() => void documentsApi.open(caseId, FOLDER, petition.filename)}
          >
            Open PDF
          </Button>
          <Button
            variant="text"
            icon="download"
            onClick={() => void documentsApi.download(caseId, FOLDER, petition.filename)}
          >
            Download
          </Button>
          <Button
            variant="text"
            icon="delete"
            isLoading={deletePetition.isPending}
            onClick={() => setIsAsking(true)}
          >
            Delete
          </Button>
        </div>
        {petition.excerpt ? (
          <p className="text-body-medium text-on-surface-variant">{petition.excerpt}</p>
        ) : null}
        <ExpansionPanel
          summary="Sections"
          isDefaultOpen={isDefaultOpen}
          onToggle={(isNowOpen) => isNowOpen && setIsOpen(true)}
        >
          {isOpen ? <Sections caseId={caseId} petitionId={petition.id} /> : null}
        </ExpansionPanel>
        <ErrorNotice error={deletePetition.error} title="Couldn't delete the petition" />
      </Card>
      <ConfirmDialog
        isOpen={isAsking}
        title="Delete this writ petition?"
        confirmLabel="Delete"
        onCancel={() => setIsAsking(false)}
        onConfirm={() => {
          setIsAsking(false);
          deletePetition.mutate(petition.id, { onSuccess: () => showSnackbar("Writ petition deleted") });
        }}
      >
        Its PDF is removed from the Writ Petition folder too. This can&apos;t be undone.
      </ConfirmDialog>
    </li>
  );
}

/** The case's writ petitions, newest first, with a search (every word must appear). */
export function PetitionSearch({ caseId, newestId }: { caseId: string; newestId: string | null }) {
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query.trim());
  const petitions = useWritPetitions(caseId, search);
  return (
    <section aria-labelledby="writ-petitions-heading" className="flex flex-col gap-3">
      <h3 id="writ-petitions-heading" className="text-title-medium">
        Writ petitions of this case
      </h3>
      <SearchBar
        label="Search writ petitions"
        placeholder="Search by words in the title, input files or text…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {petitions.isPending ? <LoadingState label="Searching…" /> : null}
      <ErrorNotice error={petitions.error} title="Couldn't search the writ petitions" />
      {petitions.isSuccess && !petitions.data.length ? (
        <EmptyState>{search ? `No writ petition has “${search}”.` : "No writ petitions yet."}</EmptyState>
      ) : null}
      <ul className="flex flex-col gap-3">
        {petitions.data?.map((petition) => (
          <PetitionCard
            key={petition.id}
            caseId={caseId}
            petition={petition}
            isDefaultOpen={petition.id === newestId}
          />
        ))}
      </ul>
    </section>
  );
}
