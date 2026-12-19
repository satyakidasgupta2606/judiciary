import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
/** What Case Details shows: the Lead Judge's hearing, or the hearing page of advocates and
 *  the other judges. */
export type CaseDetails = {
  caseNo: string;
  caseName: string;
  petitioners: string;
  respondents: string;
  keyIssues: string[];
  description: string;
};

type CaseDetailsDialogProps = { detail: CaseDetails; isOpen: boolean; onClose: () => void };

/** Court Room -> Case Details: the parties, key issues and description of the case being heard. */
export function CaseDetailsDialog({ detail, isOpen, onClose }: CaseDetailsDialogProps) {
  const sections = [
    { title: "Petitioner", body: detail.petitioners },
    { title: "Respondent", body: detail.respondents },
  ];
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Case Details · ${detail.caseNo}`}
      variant="wide"
      actions={
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="flex flex-col gap-5 text-on-surface">
        {detail.caseName ? <p className="text-title-medium">{detail.caseName}</p> : null}
        <div className="grid gap-5 medium:grid-cols-2">
          {sections.map(({ title, body }) => (
            <section key={title} aria-label={title} className="flex flex-col gap-1">
              <h3 className="text-title-small text-on-surface-variant">{title}</h3>
              <p
                className={
                  body ? "text-body-large whitespace-pre-line" : "text-body-large text-on-surface-variant"
                }
              >
                {body || "Not recorded on the case."}
              </p>
            </section>
          ))}
        </div>
        <section aria-label="Key Issues" className="flex flex-col gap-1">
          <h3 className="text-title-small text-on-surface-variant">Key Issues</h3>
          {detail.keyIssues.length ? (
            <ol className="list-decimal space-y-1 pl-6 text-body-large">
              {detail.keyIssues.map((issue, index) => (
                <li key={index}>{issue}</li>
              ))}
            </ol>
          ) : (
            <p className="text-body-large text-on-surface-variant">None recorded on the case.</p>
          )}
        </section>
        <section aria-label="Description" className="flex flex-col gap-1">
          <h3 className="text-title-small text-on-surface-variant">Description</h3>
          <p
            className={
              detail.description
                ? "text-body-large whitespace-pre-line"
                : "text-body-large text-on-surface-variant"
            }
          >
            {detail.description || "No description on the case."}
          </p>
        </section>
      </div>
    </Dialog>
  );
}
