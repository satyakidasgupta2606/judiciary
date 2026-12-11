/** What an uploaded court proceeding records about its hearing. */
export type ProceedingPeople = {
  /** YYYY-MM-DD, or "" to read it from the document's text. */
  hearingDate: string;
  judges: string[];
  petitionerAdvocates: string[];
  respondentAdvocates: string[];
};
export const NO_PEOPLE: ProceedingPeople = {
  hearingDate: "",
  judges: [],
  petitionerAdvocates: [],
  respondentAdvocates: [],
};
