import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { formatShortDate, getToday } from "../dates";
import { useRosterCase } from "../hooks";
import { HearingList } from "./HearingList";

/** Every hearing of one case, on any date, earliest first. */
export function CaseHearings({ caseId, caseNo }: { caseId: string; caseNo: string }) {
  const hearings = useRosterCase(caseId);
  const today = getToday();
  const all = hearings.data ?? [];
  const upcoming = all.filter((hearing) => hearing.hearing_date >= today);
  const next = upcoming[0];

  if (hearings.isPending) return <LoadingState label="Finding the case's hearings…" />;
  return (
    <section aria-labelledby="case-hearings-heading" className="flex flex-col gap-2">
      <ErrorNotice error={hearings.error} title="Couldn't load the case's hearings" />
      <h3 id="case-hearings-heading" className="text-title-small">
        {all.length
          ? `${all.length} ${all.length === 1 ? "hearing" : "hearings"} of ${caseNo} · ${upcoming.length} coming up`
          : `No hearings of ${caseNo} on the roster yet. Open a date to schedule one.`}
      </h3>
      {next ? (
        <p className="text-body-medium text-on-surface-variant">
          Next: <span className="text-on-surface">{formatShortDate(next.hearing_date)}</span>
        </p>
      ) : null}
      {all.length ? <HearingList hearings={all} isShowingDate /> : null}
    </section>
  );
}
