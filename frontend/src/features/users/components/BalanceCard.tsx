import { Link } from "react-router";
import { Icon } from "@/shared/components/Icon";
import { cn } from "@/shared/lib/cn";
import { formatBalance } from "../format";
import { useUsage } from "../hooks";

/** What is left to spend, in rupees at today's rate; opens Payment to top up. */
export function BalanceCard() {
  const usage = useUsage();
  if (!usage.data) return null;
  const { balance_usd: balance, usd_to_inr_rate: rate } = usage.data;
  const isEmpty = balance <= 0;
  return (
    <Link
      to="/payment"
      className="flex flex-col items-center gap-1 rounded-medium bg-surface-container-highest px-3 py-3 hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary"
      aria-label={`Your balance ${formatBalance(balance, rate)}. Open Payment to top up.`}
    >
      <span className="flex items-center gap-1 text-label-small text-on-surface-variant">
        <Icon name="payments" className="size-4" />
        YOUR BALANCE
      </span>
      <span className={cn("text-title-large tabular-nums", isEmpty && "text-error")}>
        {formatBalance(balance, rate)}
      </span>
      {isEmpty ? <span className="text-body-small text-error">Top up to use AI</span> : null}
    </Link>
  );
}
