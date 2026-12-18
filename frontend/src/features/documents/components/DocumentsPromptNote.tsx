import { PromptFootnote } from "@/shared/components/PromptFootnote";

/** Documents and Court Proceedings: the AI calls behind Summary, cleaning (Read pages) and
 *  transcription. */
export function DocumentsPromptNote() {
  return (
    <PromptFootnote>
      <p>
        <strong>Summary.</strong> Instructions: write a detailed, section-by-section account for a judge,
        following the document&rsquo;s own order (synopsis, list of dates, facts, grounds, prayer, each
        annexure and application). Copy names, provisions (Rule 21A is not Section 21A), dates and figures
        exactly. List every judgment relied on, with its citation and the point it is used for. Attribute
        every claim to the party making it, and add no opinions. The document&rsquo;s cleaned text follows. A
        long document is cut into parts, each written up the same way; one more call then writes a short
        overview of the whole (what it is, who filed it, what is asked, the main grounds), which is placed
        above the parts. Uses the LLM model chosen in Settings, with Chunking settings → Thinking for summary.
      </p>
      <p>
        <strong>Cleaning (Read pages with).</strong> Only pages that are scans, photos, handwriting or garbled
        text go to the model, one page image per call. Instructions: transcribe everything exactly in reading
        order, keeping Hindi and other Indian languages in their own script with an [English: …] translation;
        write tables row by row; describe photos, stamps and signatures in one bracketed line; mark unreadable
        words [illegible]; note the page number printed on the page; never guess or summarise.
      </p>
      <p>
        <strong>Transcribing a recording.</strong> No written instructions. The audio is sent with a list of
        the case&rsquo;s names (advocates, parties, the short case name) so that they are spelled right, and
        Gemini Transcribe marks each change of speaker.
      </p>
      <p>
        To see a summary&rsquo;s exact prompt, use <strong>Prompt</strong> in the Summary window, or the
        prompt icon on a saved summary.
      </p>
    </PromptFootnote>
  );
}
