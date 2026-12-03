import type { IconName } from "@/shared/lib/iconPaths";
import { formatNumber } from "@/shared/lib/format";
import { Icon } from "@/shared/components/Icon";

export function UsageStat({ label, icon, value }: { label: string; icon: IconName; value: number }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 rounded-medium bg-surface-container-highest px-2 py-3">
      <span className="flex items-center gap-1 text-label-small text-on-surface-variant">
        <Icon name={icon} className="size-4" />
        {label}
      </span>
      <span className="max-w-full truncate text-title-medium tabular-nums">{formatNumber(value)}</span>
    </div>
  );
}
