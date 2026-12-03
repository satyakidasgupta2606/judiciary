import { Button } from "@/shared/components/Button";
import { LinearProgress } from "@/shared/components/LinearProgress";
import { Notice } from "@/shared/components/Notice";
import { isJobActive, useCancelJob } from "../hooks";
import type { Job } from "../types";

function getWarnings(job: Job): string[] {
  const warnings = job.result?.warnings;
  return Array.isArray(warnings) ? warnings.filter((item): item is string => typeof item === "string") : [];
}

export function JobProgress({ job }: { job: Job }) {
  const cancelJob = useCancelJob();
  const { step, total, label } = job.progress;
  const warnings = getWarnings(job);

  if (isJobActive(job)) {
    const percent = total ? Math.round((step / total) * 100) : null;
    return (
      <div className="flex flex-col gap-2 rounded-medium bg-surface-container-high p-4" aria-live="polite">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-body-medium">{label || "Working…"}</span>
          <Button
            variant="text"
            icon="close"
            isLoading={cancelJob.isPending}
            onClick={() => cancelJob.mutate(job.id)}
          >
            Cancel
          </Button>
        </div>
        <LinearProgress label={label || "Progress"} percent={percent} />
      </div>
    );
  }
  if (job.status === "error") return <Notice tone="error" title={job.error?.message || "The job failed."} />;
  if (job.status === "cancelled") {
    return (
      <Notice tone="warning" title="Cancelled">
        {warnings.length ? warnings.join(" ") : null}
      </Notice>
    );
  }
  return warnings.length ? (
    <Notice tone="warning" title="Finished with warnings">
      <ul className="list-disc pl-5">
        {warnings.map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
    </Notice>
  ) : null;
}
