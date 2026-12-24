import { Link, useSearchParams } from "react-router";
import { buttonStyles } from "@/shared/components/buttonStyles";
import { Icon } from "@/shared/components/Icon";
import { Notice } from "@/shared/components/Notice";
import { CaseSearch } from "./CaseSearch";
import { SectionHeader } from "@/shared/components/SectionHeader";

// Sections a menu item can continue to after a case is chosen (?next=…).
const NEXT_SECTIONS: Record<string, string> = {
  proceedings: "Court Proceedings",
  analyses: "Analyze Judgement",
  documents: "Documents",
  assistant: "Ask AI",
  embeddings: "Embed/Manage",
  witnesses: "Witness",
};

export function CasesPage() {
  const [searchParams] = useSearchParams();
  const nextParam = searchParams.get("next") ?? "";
  const nextSection = nextParam in NEXT_SECTIONS ? nextParam : "";

  return (
    <div className="flex flex-col gap-6 pt-4">
      <SectionHeader
        title="Cases"
        supportingText="Open a case to work on it, or create a new one."
        actions={
          <Link to="/cases/new" className={buttonStyles({ variant: "filled", className: "pl-4" })}>
            <Icon name="add" className="size-4.5" />
            New case
          </Link>
        }
      />
      {nextSection ? (
        <Notice tone="info" title={`Choose a case to open ${NEXT_SECTIONS[nextSection]}.`} />
      ) : null}
      <CaseSearch isShowingAllInitially variant="cards" section={nextSection} />
    </div>
  );
}
