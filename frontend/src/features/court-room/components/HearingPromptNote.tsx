import { PromptFootnote } from "@/shared/components/PromptFootnote";

/** The live hearing: how the prompts behind the AI buttons are put together. */
export function HearingPromptNote() {
  return (
    <PromptFootnote>
      <p>Every AI call in a hearing sends three things, followed by its own instructions:</p>
      <ul>
        <li>the case details: number, name, parties and their advocates;</li>
        <li>
          case material from every folder of the case, chosen by your own Retrieval settings → Material:{" "}
          <em>Search</em> searches the embedded chunks of the original documents and of any embedded saved
          summaries together (they share folders); <em>Search the saved summaries</em> searches only the
          summaries; <em>Automatic</em> sends the documents whole when the case is small, else searches;{" "}
          <em>Send whole documents</em> works only in Ask the assistant, so here it searches. Your settings
          also set how many chunks, the search type and the Rank model. The model cites the material as [1],
          [2]…;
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
          first-person (&lsquo;My Lords&rsquo;), as said aloud, with no headings or lists. It is also given
          your side&rsquo;s earlier points (the first sentence of each paragraph) and told not to make them
          again, nor reuse an opening, but to answer what was said most recently and raise new points.
          Searched for: the case name and the other side&rsquo;s latest argument, so it finds new material.
          Your <strong>Points for the AI</strong> (only you see them) go in too, and it acts on them: a fact
          only there is put as &lsquo;I am instructed that…&rsquo;.
        </li>
        <li>
          <strong>AI judge</strong>: sit on the bench beside the judge who pressed it; put one short,
          conversational question to the advocate chosen in To (or to all counsel), aimed at what is unclear
          or unanswered; don&rsquo;t repeat a question already put; stay neutral; no citation numbers (it
          still reads the material; its Sources link lists it). Searched for: the case name, questions for
          counsel and the latest arguments, questions and replies.
        </li>
        <li>
          <strong>AI answer to the bench</strong> (advocates): answer the question directly in the first
          sentence, then support it briefly from the documents, in two to four sentences. Searched for: the
          question itself.
        </li>
        <li>
          <strong>Order</strong> (judges): draft today&rsquo;s order, with who appeared, what was argued and
          asked, the bench&rsquo;s observations and the directions (notice, replies, the next date); leave
          gaps such as [date] for what isn&rsquo;t known; numbered paragraphs. The judge edits it before
          saving. Searched for: the case name, order directions and the latest of the hearing.
        </li>
      </ul>
      <p>
        <strong>Review of your own argument</strong> (Points for the Human): after you make an argument
        yourself, the AI is given it, your notes, the hearing so far and passages found by searching for your
        argument, and told to act as your junior: keep your points, and add (marked AI) anything the documents
        contradict, points not yet answered or made, and what to check. Only you see the notes.
      </p>
      <p>
        The model and how much it thinks are the AI model and Thinking chosen in your Retrieval settings
        (Thinking: the model&rsquo;s own default until a level is chosen; drafts always use the default).{" "}
      </p>
    </PromptFootnote>
  );
}
