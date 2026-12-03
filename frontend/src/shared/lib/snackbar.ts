import { createContext } from "react";

export type SnackbarMessage = { id: number; text: string };
export type ShowSnackbar = (text: string) => void;

export const SnackbarContext = createContext<ShowSnackbar>(() => undefined);
