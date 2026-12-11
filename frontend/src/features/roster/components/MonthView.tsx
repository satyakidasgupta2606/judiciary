import { Link } from "react-router";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { cn } from "@/shared/lib/cn";
import { formatLongDate, formatTime, getMonthWeeks, getToday, WEEKDAYS } from "../dates";
import { useRosterMonth } from "../hooks";
import type { Hearing } from "../types";

const SHOWN_PER_DAY = 3;

/** The month as a Monday-first grid; each date opens its day page. */
export function MonthView({ month }: { month: string }) {
  const hearings = useRosterMonth(month);
  const today = getToday();
  const byDate = new Map<string, Hearing[]>();
  for (const hearing of hearings.data ?? []) {
    byDate.set(hearing.hearing_date, [...(byDate.get(hearing.hearing_date) ?? []), hearing]);
  }

  return (
    <div className="flex flex-col gap-2">
      <ErrorNotice error={hearings.error} title="Couldn't load the roster" />
      <div role="grid" aria-label="Roster" aria-busy={hearings.isPending} className="flex flex-col gap-1">
        <div role="row" className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((weekday) => (
            <div
              key={weekday}
              role="columnheader"
              className="py-1 text-center text-label-medium text-on-surface-variant"
            >
              {weekday}
            </div>
          ))}
        </div>
        {getMonthWeeks(month).map((week) => (
          <div key={week[0]} role="row" className="grid grid-cols-7 gap-1">
            {week.map((day) => {
              const dayHearings = byDate.get(day) ?? [];
              const scheduled = dayHearings;
              const isOtherMonth = !day.startsWith(month);
              const isToday = day === today;
              return (
                <div key={day} role="gridcell" className="min-w-0">
                  <Link
                    to={`/roster/${day}`}
                    aria-label={`${formatLongDate(day)}${isToday ? ", today" : ""}: ${
                      scheduled.length ? `${scheduled.length} scheduled` : "nothing scheduled"
                    }`}
                    className={cn(
                      "state-layer flex h-full min-h-16 flex-col gap-1 rounded-medium border border-outline-variant p-1 medium:min-h-28 medium:p-2",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      isOtherMonth ? "bg-surface text-on-surface-variant/60" : "bg-surface-container-low",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-7 items-center justify-center self-center rounded-full text-label-large medium:self-start",
                        isToday && "bg-primary text-on-primary",
                      )}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {/* Compact screens: a count; wider: the first few hearings. */}
                    {scheduled.length ? (
                      <span className="self-center rounded-full bg-secondary-container px-2 text-label-small text-on-secondary-container medium:hidden">
                        {scheduled.length}
                      </span>
                    ) : null}
                    <ul className="hidden min-w-0 flex-col gap-0.5 medium:flex">
                      {dayHearings.slice(0, SHOWN_PER_DAY).map((hearing) => (
                        <li
                          key={hearing.id}
                          title={`${formatTime(hearing.start_time)} · Court No ${hearing.court_no} · ${hearing.case_no}`}
                          className="truncate rounded-extra-small bg-secondary-container px-1 text-label-small text-on-secondary-container"
                        >
                          {formatTime(hearing.start_time)} {hearing.case_no}
                        </li>
                      ))}
                      {dayHearings.length > SHOWN_PER_DAY ? (
                        <li className="px-1 text-label-small text-primary">
                          +{dayHearings.length - SHOWN_PER_DAY} more
                        </li>
                      ) : null}
                    </ul>
                  </Link>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
