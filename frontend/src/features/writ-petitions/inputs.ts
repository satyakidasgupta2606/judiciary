import type { WritInput } from "./types";

/** One input document as a set key: "category/filename". */
export const inputKey = (category: string, filename: string) => `${category}/${filename}`;

export function toInput(key: string): WritInput {
  const at = key.indexOf("/");
  return { category: key.slice(0, at), filename: key.slice(at + 1) };
}

/** Folders a new case's input files can go into (as Documents shows them). */
export const INPUT_FOLDERS = [
  { name: "orders", label: "Orders" },
  { name: "affidavit", label: "Affidavit" },
  { name: "acts", label: "Acts" },
  { name: "previous-judgements", label: "Previous Judgements" },
  { name: "judgement", label: "Judgement" },
  { name: "constitution", label: "Constitution" },
] as const;
