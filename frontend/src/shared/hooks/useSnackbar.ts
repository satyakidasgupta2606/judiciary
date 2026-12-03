import { useContext } from "react";
import { SnackbarContext } from "@/shared/lib/snackbar";

/** Short status messages ("Saved") at the bottom of the screen; not for errors needing action. */
export function useSnackbar() {
  return useContext(SnackbarContext);
}
