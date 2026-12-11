import { Card } from "@/shared/components/Card";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { LoadingState } from "@/shared/components/LoadingState";
import { useRosterDay } from "../hooks";
import { HearingForm } from "./HearingForm";
import { HearingList } from "./HearingList";

/** One date: schedule a case, and the day's hearings by time. */
export function DayView({ date }: { date: string }) {
  const hearings = useRosterDay(date);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        {/* Keyed by date: moving to another day starts a fresh form. */}
        <HearingForm key={date} date={date} />
      </Card>
      <ErrorNotice error={hearings.error} title="Couldn't load the day's hearings" />
      {hearings.isPending ? (
        <LoadingState label="Loading the day's hearings…" />
      ) : hearings.data?.length ? (
        <section aria-labelledby="day-hearings-heading" className="flex flex-col gap-2">
          <h3 id="day-hearings-heading" className="text-title-small">
            {hearings.data.length} scheduled
          </h3>
          <HearingList hearings={hearings.data} />
        </section>
      ) : (
        <p className="text-body-medium text-on-surface-variant">Nothing scheduled on this date yet.</p>
      )}
    </div>
  );
}
