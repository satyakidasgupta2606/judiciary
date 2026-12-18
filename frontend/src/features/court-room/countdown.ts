import { useEffect, useState } from "react";

/** Seconds left until `endsAt` (negative once it has passed), ticking every second; null with
 *  no end time. */
export function useCountdown(endsAt: string | null | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);
  if (!endsAt) return null;
  return Math.ceil((new Date(endsAt).getTime() - now) / 1000);
}

/** 754 → "12:34", 3725 → "1:02:05"; the time past the end for a negative number. */
export function formatCountdown(seconds: number): string {
  const total = Math.abs(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours
    ? `${String(hours)}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${String(minutes)}:${rest}`;
}

/** "4:59 left", "Time's up", "Time's up · 1:05 over" */
export function describeTimeLeft(seconds: number): string {
  if (seconds > 0) return `${formatCountdown(seconds)} left`;
  return seconds === 0 ? "Time's up" : `Time's up · ${formatCountdown(seconds)} over`;
}
