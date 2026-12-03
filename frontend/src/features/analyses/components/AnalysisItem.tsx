import { useState } from "react";
import { Button } from "@/shared/components/Button";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { ExpansionPanel } from "@/shared/components/ExpansionPanel";
import { Markdown } from "@/shared/components/Markdown";
import { Notice } from "@/shared/components/Notice";
import { formatDateTime } from "@/shared/lib/format";
import { analysesApi } from "../api";
import type { Analysis } from "../types";

type AnalysisItemProps = {
  analysis: Analysis;
  caseId: string;
  isDefaultOpen: boolean;
  isDeleting: boolean;
  onDelete: () => void;
};

export function AnalysisItem({ analysis, caseId, isDefaultOpen, isDeleting, onDelete }: AnalysisItemProps) {
  const [pdfError, setPdfError] = useState<unknown>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  return (
    <li>
      <ExpansionPanel
        icon="gavel"
        isDefaultOpen={isDefaultOpen}
        summary={`${analysis.model_label || "—"} · ${formatDateTime(analysis.created_at)}`}
      >
        <div className="flex flex-col gap-3">
          {analysis.warnings.map((warning) => (
            <Notice key={warning} tone="warning" title={warning} />
          ))}
          <Markdown>{analysis.text}</Markdown>
          <div className="flex flex-wrap gap-1">
            <Button
              variant="text"
              icon="pictureAsPdf"
              onClick={() => void analysesApi.downloadPdf(caseId, analysis.id).catch(setPdfError)}
            >
              Save as PDF
            </Button>
            <Button variant="text" icon="delete" disabled={isDeleting} onClick={() => setIsConfirmOpen(true)}>
              Delete
            </Button>
          </div>
          <ErrorNotice error={pdfError} title="Could not create the PDF" />
        </div>
      </ExpansionPanel>
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Delete this analysis?"
        confirmLabel="Delete"
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          setIsConfirmOpen(false);
          onDelete();
        }}
      >
        The saved analysis is deleted. The judgement itself is kept. This cannot be undone.
      </ConfirmDialog>
    </li>
  );
}
