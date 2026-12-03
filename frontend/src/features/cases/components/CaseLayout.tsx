import { Outlet, useParams } from "react-router";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { Icon } from "@/shared/components/Icon";
import { LoadingState } from "@/shared/components/LoadingState";
import { Notice } from "@/shared/components/Notice";
import { Region } from "@/shared/components/Region";
import { ApiError } from "@/shared/lib/apiError";
import { useCase } from "../hooks";

export function CaseLayout() {
  const { caseId = "" } = useParams();
  const caseQuery = useCase(caseId);

  if (caseQuery.isPending) return <LoadingState label="Loading case…" />;
  if (caseQuery.error instanceof ApiError && caseQuery.error.status === 404) {
    return <Notice tone="warning" title="Case not found." />;
  }
  if (caseQuery.isError) {
    return (
      <ErrorNotice
        error={caseQuery.error}
        title="Could not load the case"
        onRetry={() => void caseQuery.refetch()}
      />
    );
  }
  const legalCase = caseQuery.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="pt-2">
        <h1 className="text-headline-small">{legalCase.case_number}</h1>
        {legalCase.case_name ? (
          <p className="text-body-large text-on-surface-variant">{legalCase.case_name}</p>
        ) : null}
        <p className="mt-1 flex items-center gap-1 text-body-small text-on-surface-variant">
          <Icon name="gavel" className="size-4" />
          {legalCase.court} · {legalCase.short_case_name}
        </p>
      </div>
      <Region resetKey={legalCase.id}>
        <Outlet context={legalCase} />
      </Region>
    </div>
  );
}
