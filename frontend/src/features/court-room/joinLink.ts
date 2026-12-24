/** The advocates' join page for a hearing: /join/<token> on this site. */
export const buildJoinLink = (token: string) => `${window.location.origin}/join/${token}`;
/** The witness's page in a cross-examination: /witness/<token> (opened without signing in). */
export const buildWitnessLink = (token: string) => `${window.location.origin}/witness/${token}`;
