/** Hook for monitoring (e.g. Cloud Error Reporting). Never show stack traces to users. */
export function reportError(error: unknown) {
  console.error(error);
}
