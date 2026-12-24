import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useWitnesses } from "@/features/witnesses/hooks";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { SelectField } from "@/shared/components/SelectField";
import { TextField } from "@/shared/components/TextField";
import { courtRoomApi } from "../api";
import { courtRoomKeys } from "../hooks";
import { buildWitnessLink } from "../joinLink";
import type { CourtRoomHearing, CrossExam } from "../types";

/**
 * The Lead Judge's Cross Exam pop-up: choose the witness (Court Room -> Witness) and the
 * advocate who cross-examines, then Start Cross Exam. While it runs: the witness's link to
 * send them, and End cross exam.
 */
export function CrossExamStartDialog({
  hearing,
  onClose,
  onOpenWindow,
}: {
  hearing: CourtRoomHearing;
  onClose: () => void;
  /** Shows the cross-examination pop-up again. */
  onOpenWindow: () => void;
}) {
  const caseId = hearing.hearing.case_id ?? "";
  const witnesses = useWitnesses(caseId);
  const queryClient = useQueryClient();
  const [witnessId, setWitnessId] = useState("");
  const [examiner, setExaminer] = useState("");
  const [isCopied, setIsCopied] = useState(false);
  const [copyError, setCopyError] = useState<unknown>(null);
  const exam = hearing.cross_exam && !hearing.cross_exam.ended_at ? hearing.cross_exam : null;
  const keep = (exam: CrossExam | null) =>
    queryClient.setQueryData<CourtRoomHearing>(courtRoomKeys.hearing(hearing.hearing.id), (current) =>
      current ? { ...current, cross_exam: exam } : current,
    );
  const start = useMutation({
    mutationFn: () =>
      courtRoomApi.startCrossExam(hearing.hearing.id, { witness_id: witnessId, examiner_name: examiner }),
    onSuccess: (result) => {
      keep(result);
      setIsCopied(false);
      onOpenWindow();
    },
  });
  const end = useMutation({
    mutationFn: () => courtRoomApi.endCrossExam(hearing.hearing.id),
    onSuccess: keep,
  });
  const link = exam?.witness_link_token ? buildWitnessLink(exam.witness_link_token) : "";
  const list = witnesses.data ?? [];
  const advocates = [
    ...hearing.petitioner_advocates.map((name) => ({ name, side: "Petitioner" })),
    ...hearing.respondent_advocates.map((name) => ({ name, side: "Respondent" })),
  ];
  const reason = !witnessId
    ? "Choose the witness"
    : !examiner
      ? "Choose the advocate who cross-examines"
      : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setIsCopied(true);
      setCopyError(null);
    } catch (error) {
      setCopyError(error);
    }
  }

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Cross Exam"
      subtitle={
        exam ? `${exam.witness_name}, by ${exam.examiner_name}` : "Choose the witness and who cross-examines"
      }
      variant="wide"
      actions={
        <>
          {exam ? (
            <>
              <Button variant="text" icon="stop" isLoading={end.isPending} onClick={() => end.mutate()}>
                End cross exam
              </Button>
              <Button variant="tonal" icon="openInNew" onClick={onOpenWindow}>
                Open cross-examination
              </Button>
            </>
          ) : null}
          <Button variant="text" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ErrorNotice error={witnesses.error} title="Couldn't load the witnesses" />
        {exam ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-start gap-2">
              <TextField
                label="Witness's link"
                className="flex-1"
                value={link}
                readOnly
                onFocus={(event) => event.target.select()}
                supportingText={`Send this to ${exam.witness_name} only. It opens their page without signing in, today, while this cross-examination runs; they answer there in their own words.`}
              />
              <Button
                variant="tonal"
                icon={isCopied ? "check" : "contentCopy"}
                className="mt-2"
                onClick={() => void copy()}
              >
                {isCopied ? "Copied" : "Copy"}
              </Button>
            </div>
            <ErrorNotice error={copyError} title="Couldn't copy: select the link and copy it instead" />
          </div>
        ) : null}
        <div className="grid gap-3 expanded:grid-cols-2">
          <SelectField
            label="Witness"
            value={witnessId}
            onChange={(event) => setWitnessId(event.target.value)}
            supportingText={
              witnesses.isSuccess && list.length === 0
                ? "No witnesses on this case yet: add them in Court Room -> Witness."
                : ""
            }
          >
            <option value="">Choose a witness</option>
            {list.map((witness) => (
              <option key={witness.id} value={witness.id}>
                {witness.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Cross-examined by"
            value={examiner}
            onChange={(event) => setExaminer(event.target.value)}
            supportingText="Only this advocate puts questions, in their own words or with AI."
          >
            <option value="">Choose an advocate</option>
            {["Petitioner", "Respondent"].map((side) => (
              <optgroup key={side} label={`${side}'s advocates`}>
                {advocates
                  .filter((advocate) => advocate.side === side)
                  .map((advocate) => (
                    <option key={advocate.name} value={advocate.name}>
                      {advocate.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </SelectField>
        </div>
        <ErrorNotice error={start.error} title="Couldn't start the cross-examination" />
        <ErrorNotice error={end.error} title="Couldn't end the cross-examination" />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="filled"
            icon="playArrow"
            isLoading={start.isPending}
            disabled={reason !== null}
            title={reason ?? undefined}
            onClick={() => start.mutate()}
          >
            Start Cross Exam
          </Button>
          <p className="text-body-small text-on-surface-variant">
            {exam
              ? "Starting another ends this one: its questions and answers are kept."
              : "A pop-up opens for the witness and everyone in the hearing; it all goes into the court proceedings."}
          </p>
        </div>
      </div>
    </Dialog>
  );
}
