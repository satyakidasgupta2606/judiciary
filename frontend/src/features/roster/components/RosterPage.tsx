import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { Button } from "@/shared/components/Button";
import { IconButton } from "@/shared/components/IconButton";
import { SectionHeader } from "@/shared/components/SectionHeader";
import { SegmentedButton } from "@/shared/components/SegmentedButton";
import { addDays, addMonths, formatLongDate, formatMonth, getToday, isIsoDate, isIsoMonth } from "../dates";
import { useCase } from "@/features/cases/hooks";
import { CaseField } from "./CaseField";
import { CaseHearings } from "./CaseHearings";
import { DayView } from "./DayView";
import { MonthView } from "./MonthView";

type View = "month" | "day";

/**
 * Roster: /roster?month=YYYY-MM (month view), /roster/YYYY-MM-DD (day view, to schedule cases)
 * and /roster?case=<case id> (every hearing of one case, found with Search by Case No).
 */
export function RosterPage() {
  const { date } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const today = getToday();
  const searchedCaseId = date ? null : searchParams.get("case");
  const searchedCase = useCase(searchedCaseId ?? "", { isEnabled: Boolean(searchedCaseId) });

  if (date !== undefined && !isIsoDate(date)) return <Navigate to="/roster" replace />;
  const view: View = date ? "day" : "month";
  const requestedMonth = searchParams.get("month");
  const month = date ? date.slice(0, 7) : isIsoMonth(requestedMonth) ? requestedMonth : today.slice(0, 7);

  const goToMonth = (target: string) => void navigate(`/roster?month=${target}`);
  const goToDay = (target: string) => void navigate(`/roster/${target}`);
  const step = (by: number) => (date ? goToDay(addDays(date, by)) : goToMonth(addMonths(month, by)));
  const unit = view === "day" ? "day" : "month";

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Roster"
        supportingText="Hearings by date. Open a date to schedule a case, reschedule or delete one."
      />
      <CaseField
        label="Search by Case No"
        required={false}
        className="medium:max-w-md"
        supportingText="Lists every hearing of the case, on any date."
        value={searchedCaseId ? (searchedCase.data ?? null) : null}
        onChange={(picked) =>
          void navigate(picked ? `/roster?case=${encodeURIComponent(picked.id)}` : "/roster")
        }
      />
      {searchedCaseId ? null : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56">
              <SegmentedButton<View>
                label="View"
                value={view}
                options={[
                  { value: "month", label: "Month", icon: "calendarMonth" },
                  { value: "day", label: "Day", icon: "viewDay" },
                ]}
                onChange={(next) => {
                  if (next === "month") goToMonth(month);
                  else goToDay(month === today.slice(0, 7) ? today : `${month}-01`);
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <IconButton icon="chevronLeft" label={`Previous ${unit}`} onClick={() => step(-1)} />
              <Button
                variant="outlined"
                icon="today"
                onClick={() => (date ? goToDay(today) : goToMonth(today.slice(0, 7)))}
              >
                Today
              </Button>
              <IconButton icon="chevronRight" label={`Next ${unit}`} onClick={() => step(1)} />
              <h2 className="text-title-large" aria-live="polite">
                {date ? formatLongDate(date) : formatMonth(month)}
              </h2>
            </div>
          </div>
        </>
      )}
      {searchedCaseId ? (
        <CaseHearings caseId={searchedCaseId} caseNo={searchedCase.data?.case_number ?? "this case"} />
      ) : date ? (
        <DayView date={date} />
      ) : (
        <MonthView month={month} />
      )}
    </div>
  );
}
