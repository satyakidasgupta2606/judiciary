import { useQuery, useQueryClient } from "@tanstack/react-query";
import { joinApi, joinKeys, type CourtArguments, type Speaking } from "@/features/join/api";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import type { CrossExam } from "../types";
import { AiBriefField } from "./AiBriefField";
import { ComposerPane } from "./ComposerPane";
import { CrossExamTranscript } from "./CrossExamTranscript";
import { HumanAiComposer } from "./HumanAiComposer";

const QUESTION_MAX_CHARS = 20_000;
const SIDE_LABEL = { petitioner: "for the petitioner", respondent: "for the respondent", bench: "" } as const;

/**
 * The cross-examination pop-up, for everyone in the hearing: the questions and the witness's
 * answers as they come (and the AI's questions read aloud, like its arguments). Only the
 * advocate the Lead Judge chose asks: in their own words (Human) or the AI's (AI).
 */
export function CrossExamWindow({
  token,
  exam,
  viewerName,
  liveModelLabel,
  isOpen,
  onClose,
}: {
  token: string;
  exam: CrossExam;
  viewerName: string;
  liveModelLabel: string | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const recorded = useQuery({
    queryKey: joinKeys.arguments(token),
    queryFn: ({ signal }) => joinApi.arguments(token, signal),
  });
  const speaking = useQuery<Record<string, Speaking>>({
    queryKey: joinKeys.speaking(token),
    queryFn: () => ({}), // only pushed
    initialData: {},
    staleTime: Infinity,
  });
  const items = (recorded.data?.items ?? []).filter((item) => item.exam_id === exam.id);
  const isExaminer = viewerName === exam.examiner_name;
  const isRunning = !exam.ended_at;
  const now = speaking.data[exam.examiner_name];
  const live = now && !isExaminer ? { name: now.name, text: now.text, isAi: Boolean(now.is_ai) } : null;
  const setArguments = (data: CourtArguments) => queryClient.setQueryData(joinKeys.arguments(token), data);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Cross-examination of ${exam.witness_name}`}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-3">
          <span>
            By {exam.examiner_name}, {SIDE_LABEL[exam.examiner_side]}
          </span>
          {isRunning ? (
            <span className="inline-flex items-center gap-1 text-primary">
              <span className="size-2 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
              In progress
            </span>
          ) : (
            <span>Ended</span>
          )}
        </span>
      }
      variant="wide"
      actions={
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <ErrorNotice error={recorded.error} title="Couldn't load the cross-examination" />
        <section aria-label="Witness" className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-tertiary-container text-on-tertiary-container">
            <Icon name="person" className="size-6" />
          </span>
          <p className="text-title-medium">
            {exam.witness_name}
            <span className="block text-body-small text-on-surface-variant">
              Witness · answers in their own words, on their own link
            </span>
          </p>
        </section>
        <CrossExamTranscript
          items={items}
          live={live}
          emptyText={
            isExaminer
              ? "Put your first question to the witness below."
              : `No questions yet. ${exam.examiner_name}'s questions and the witness's answers appear here.`
          }
        />
        {isExaminer && isRunning ? (
          <HumanAiComposer
            token={token}
            liveModelLabel={liveModelLabel}
            textLabel="Your question"
            draftStyle="bubble"
            draftCaption="Type your question, or press the microphone and speak…"
            rows={2}
            supportingText=""
            maxLength={QUESTION_MAX_CHARS}
            isRecorded
            onLiveText={(text) => void joinApi.speaking(token, text).catch(() => undefined)}
            submitLabel="Ask"
            submitIcon="send"
            submitErrorTitle="Couldn't put the question"
            onSubmit={(text, audio) =>
              joinApi.askWitness(token, { id: crypto.randomUUID(), text, audio }).then(setArguments)
            }
            ai={{
              modelLabel: "Ask with",
              hasThinking: true,
              pendingLabel: "The AI is framing your question… (everyone hears it)",
              title: "Press AI: it puts your next question from the case documents and the answers so far.",
              errorTitle: "The AI couldn't ask",
              run: async (modelId, thinkingLevel) => {
                setArguments(
                  await joinApi.askWitnessWithAi(token, {
                    id: crypto.randomUUID(),
                    model_id: modelId,
                    ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
                  }),
                );
                return null; // put at once
              },
            }}
            layout={({ textBox, notices, aiBox, liveNote }) => (
              <div className="grid gap-3 expanded:grid-cols-2">
                <ComposerPane
                  title="Human advocate"
                  icon="person"
                  help={`Type, or press the microphone and speak; ↵ or Enter puts the question to the witness (everyone sees it; your voice is kept with it).${liveNote}`}
                >
                  {textBox}
                  {notices}
                </ComposerPane>
                <ComposerPane
                  title="AI advocate"
                  icon="smartToy"
                  help="The AI puts your next question from the case documents and the witness's answers so far, marked By AI, and reads it aloud to everyone (charged to the Lead Judge). Tell it what to ask about in Points for the AI."
                >
                  <AiBriefField token={token} />
                  {aiBox}
                </ComposerPane>
              </div>
            )}
          />
        ) : (
          <p className="text-body-small text-on-surface-variant">
            {isRunning
              ? `Only ${exam.examiner_name} puts questions. The AI's questions are read aloud here, like its arguments.`
              : "This cross-examination has ended."}{" "}
            It goes into the court proceedings when the hearing ends.
          </p>
        )}
      </div>
    </Dialog>
  );
}
