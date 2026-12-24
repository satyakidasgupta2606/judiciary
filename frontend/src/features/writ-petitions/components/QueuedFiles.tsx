import { useId, useRef } from "react";
import { IconButton } from "@/shared/components/IconButton";
import { SelectField } from "@/shared/components/SelectField";
import { formatBytes } from "@/shared/lib/format";
import { INPUT_FOLDERS } from "../inputs";

export type QueuedFile = { file: File; category: string };

/**
 * Input PDFs for a case not saved yet: chosen here, uploaded into the chosen folder when Create
 * Petition saves the case (then scanned, as the scanner icon does, before drafting).
 */
export function QueuedFiles({
  files,
  onChange,
  category,
  onCategoryChange,
}: {
  files: QueuedFile[];
  onChange: (files: QueuedFile[]) => void;
  category: string;
  onCategoryChange: (category: string) => void;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const label = (name: string) => INPUT_FOLDERS.find((folder) => folder.name === name)?.label ?? name;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid items-start gap-3 medium:grid-cols-[minmax(0,16rem)_1fr]">
        <SelectField
          label="Upload to folder"
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {INPUT_FOLDERS.map((folder) => (
            <option key={folder.name} value={folder.name}>
              {folder.label}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-body-medium text-on-surface-variant">
            Upload a PDF to {label(category)}
          </label>
          <input
            id={inputId}
            ref={input}
            type="file"
            multiple
            accept="application/pdf,.pdf"
            className="min-h-12 text-body-medium file:mr-3 file:h-10 file:rounded-full file:border file:border-outline file:bg-transparent file:px-4 file:text-label-large file:text-primary"
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? []).map((file) => ({ file, category }));
              const names = new Set(chosen.map((item) => `${item.category}/${item.file.name}`));
              onChange([
                ...files.filter((item) => !names.has(`${item.category}/${item.file.name}`)),
                ...chosen,
              ]);
              if (input.current) input.current.value = "";
            }}
          />
        </div>
      </div>
      {files.length ? (
        <ul aria-label="Files to upload" className="flex flex-col gap-1">
          {files.map((item, index) => (
            <li
              key={`${item.category}/${item.file.name}`}
              className="flex items-center gap-2 rounded-small bg-surface-container px-3 py-1 text-body-medium"
            >
              <span className="min-w-0 flex-1 truncate">{item.file.name}</span>
              <span className="text-body-small text-on-surface-variant">
                {label(item.category)} · {formatBytes(item.file.size)}
              </span>
              <IconButton
                icon="close"
                label={`Remove ${item.file.name}`}
                onClick={() => onChange(files.filter((_, at) => at !== index))}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-small text-on-surface-variant">
          No files yet. PDFs only; choose several at once if you like. They are uploaded when you press Create
          Petition.
        </p>
      )}
    </div>
  );
}
