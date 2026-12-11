/**
 * About how many chunks `chars` characters make at a chunk size and overlap: each chunk after
 * the first adds (size - overlap) new characters. The splitter breaks at paragraphs and
 * sentences, so real chunks run a little shorter and the count a little higher.
 */
export function estimateChunkCount(chars: number, size: number, overlap: number): number {
  if (chars <= 0) return 0;
  if (chars <= size) return 1;
  return 1 + Math.ceil((chars - size) / Math.max(size - overlap, 1));
}
