export function EmbeddingStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-medium bg-surface-container px-2 py-4">
      <span className="text-label-medium text-on-surface-variant">{label}</span>
      <span className="text-headline-small tabular-nums">{value}</span>
    </div>
  );
}
