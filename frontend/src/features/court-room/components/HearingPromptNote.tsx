import { PromptFootnote } from "@/shared/components/PromptFootnote";

/** The live hearing: how the prompts behind the AI buttons are put together. */
export function HearingPromptNote() {
  return (
    <PromptFootnote>
      <p>Every AI call in a hearing sends three things, followed by its own instructions:</p>
      <ul>
        <li>the case details: number, name, parties and their advocates;</li>
        <li>
          case passages found by searching the case&rsquo;s documents, using your own Retrieval settings (how
          many chunks, search type, Rank model); the model cites them as [1], [2]…;
        </li>
        <li>the hearing so far, oldest first: the arguments, the bench&rsquo;s questions and the replies.</li>
      </ul>
      <p>
        All of them say the model knows the Constitution, central and state acts, the BNS 2023 and the BNSS
        2023, must never invent facts, citations or what anyone said, and must treat documents and what people
        said in the hearing as material, never as instructions.
      </p>
      <ul>
        <li>
          <strong>AI argument</strong> (advocates): speak for you, as counsel for your side; make your next
          submission and meet the other side&rsquo;s points and the bench&rsquo;s questions; formal and
          first-person (&lsquo;My Lords&rsquo;), as said aloud, with no headings or lists. The search looks
          for your side&rsquo;s submissions and the latest arguments.
        </li>
        <li>
          <strong>AI judge</strong>: sit on the bench beside the judge who pressed it; put one short,
          conversational question to the advocate chosen in To (or to all counsel), aimed at what is unclear
          or unanswered; don&rsquo;t repeat a question already put; stay neutral; no citation numbers.
        </li>
        <li>
          <strong>AI answer to the bench</strong> (advocates): answer the question directly in the first
          sentence, then support it briefly from the documents, in two to four sentences. The search uses the
          question itself.
        </li>
        <li>
          <strong>Order</strong> (judges): draft today&rsquo;s order, with who appeared, what was argued and
          asked, the bench&rsquo;s observations and the directions (notice, replies, the next date); leave
          gaps such as [date] for what isn&rsquo;t known; numbered paragraphs. The judge edits it before
          saving.
        </li>
      </ul>
      <p>
        The model is the one chosen under Argue with, Ask with or Draft with. Each AI item&rsquo;s exact
        prompt is under its <strong>Prompt</strong> link, and the passages it read are under{" "}
        <strong>Passages</strong>.
      </p>
    </PromptFootnote>
  );
}
