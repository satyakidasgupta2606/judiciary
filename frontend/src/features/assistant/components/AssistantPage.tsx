import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/Button";
import { EmptyState } from "@/shared/components/EmptyState";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { useSnackbar } from "@/shared/hooks/useSnackbar";
import { useActiveCase } from "@/features/cases/hooks";
import { useFolders } from "@/features/documents/hooks";
import { usePreferences } from "@/features/preferences/hooks";
import { turnsApi } from "../api";
import { useDeleteTurn, useTurns, useTurnStream } from "../hooks";
import { Composer } from "./Composer";
import { PendingTurnView } from "./PendingTurnView";
import { SearchSettings } from "./SearchSettings";
import { TurnView } from "./TurnView";
import { AssistantPromptNote } from "./AssistantPromptNote";

/** Two panes from the expanded window class up: search settings beside the conversation. */
export function AssistantPage() {
  const legalCase = useActiveCase();
  const {
    modelId,
    modelLabel,
    thinkingLevel,
    chunkCount,
    rerankModelId,
    materialMode,
    documentSource,
    searchType,
    mmrVariety,
    maxOutputTokens,
  } = usePreferences();
  const turns = useTurns(legalCase.id);
  const deleteTurn = useDeleteTurn(legalCase.id);
  const stream = useTurnStream(legalCase.id);
  const showSnackbar = useSnackbar();
  const endOfConversation = useRef<HTMLDivElement>(null);

  const folders = useFolders(legalCase.id);
  const allCategories = (folders.data ?? []).map((folder) => folder.name);
  const [chosenCategories, setChosenCategories] = useState<string[] | null>(null);
  const selectedCategories = chosenCategories ?? allCategories;

  const history = (turns.data?.pages.flatMap((page) => page.items) ?? []).slice().reverse(); // oldest first
  const latestTurnId = history.at(-1)?.id;
  const pendingAnswer = stream.pendingTurn?.answer;

  useEffect(() => {
    if (stream.pendingTurn && "scrollIntoView" in (endOfConversation.current ?? {})) {
      endOfConversation.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    }
  }, [pendingAnswer, stream.pendingTurn]);

  const disabledReason = !modelId
    ? "Choose an available model in Settings."
    : !selectedCategories.length
      ? "Select at least one document folder."
      : materialMode === "documents" && selectedCategories.length > 1
        ? "Sending whole documents reads one folder at a time: select just one folder."
        : null;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Ask the assistant"
        supportingText={`Model: ${modelLabel || "—"} · Conversation for case ${legalCase.case_number}`}
      />
      {/* Full width, as in the Streamlit app: chosen folders run across, not down a column. */}
      <div className="flex flex-col gap-4">
        <SearchSettings
          legalCase={legalCase}
          folders={folders.data ?? []}
          selectedCategories={selectedCategories}
          onChangeCategories={setChosenCategories}
        />

        <section aria-labelledby="saved-turns-heading" className="flex min-w-0 flex-col gap-6">
          <h3 id="saved-turns-heading" className="text-title-medium text-on-surface">
            Saved Questions and Answers
          </h3>
          <ErrorNotice error={turns.error ?? deleteTurn.error} title="Conversation error" />
          {turns.hasNextPage ? (
            <Button
              variant="text"
              className="self-center"
              isLoading={turns.isFetchingNextPage}
              onClick={() => void turns.fetchNextPage()}
            >
              Load earlier questions
            </Button>
          ) : null}
          {turns.isPending ? <LoadingState label="Loading conversation…" /> : null}
          {turns.isSuccess && !history.length && !stream.pendingTurn ? (
            <EmptyState>No questions yet for this case.</EmptyState>
          ) : null}
          {history.map((turn) => (
            <TurnView
              key={turn.id}
              caseId={legalCase.id}
              turn={turn}
              isDefaultOpen={turn.id === latestTurnId}
              isDeleting={deleteTurn.isPending && deleteTurn.variables === turn.id}
              onDelete={() =>
                deleteTurn.mutate(turn.id, { onSuccess: () => showSnackbar("Question deleted") })
              }
              onDownloadPdf={() => turnsApi.downloadPdf(legalCase.id, turn.id)}
            />
          ))}
          {stream.pendingTurn ? (
            <PendingTurnView
              turn={stream.pendingTurn}
              modelLabel={modelLabel}
              isStreaming={stream.isStreaming}
              onDismiss={stream.dismiss}
            />
          ) : null}
          <div ref={endOfConversation} />
          <Composer
            isStreaming={stream.isStreaming}
            disabledReason={disabledReason}
            onStop={stream.stop}
            onAsk={(question) => {
              if (!modelId) return;
              void stream.ask({
                question,
                modelId,
                thinkingLevel,
                categories: selectedCategories,
                chunkCount,
                rerankModelId,
                materialMode,
                documentSource,
                searchType,
                mmrVariety,
                maxOutputTokens,
              });
            }}
          />
        </section>
      </div>
      <AssistantPromptNote />
    </div>
  );
}
