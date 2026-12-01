# Session Report - 2026-11-30

## Goal
Stop rerunning searches on every keystroke and slider adjustment, which is too expensive (an embedding call and one or more Atlas queries each time). Parameter changes wait for an Apply button at the bottom of the params.

## Query Submission
- Only Fulltext Search runs as you type. Every other tab, including Wormhole Vectors (which never embeds the query), searches when the query is submitted with Enter or the search button, which is renamed from "Vector Search" to "Search".
- The per-keystroke query-cache lookup is gone. On submit the query cache is checked first, falling back to the embedding API. The vector tabs receive the submitted text and its vector together, so a tab never searches one query with another query's vector.
- Submitting the query that is already shown sends nothing. A query whose embedding failed is retried.
- A slower reply for an earlier submission is ignored, as before.
- Empty states say "Press Enter or 'Search'" instead of naming the old button.

## Apply
- `hooks/useAppliedConfig.js` keeps two copies of a tab's config: the draft the sidebar edits and the applied one used by the search, the results message and Show Query. `dirty` compares the two, so moving a slider back to where it was disables Apply again.
- `components/apply-params.js` renders the Apply button and a hint ("Changes not applied yet" or "Results match these params"). It is sticky at the bottom of the sidebar, below the filters (after the feedback section on Steering, before the Clusters panel on Wormhole).
- Enter in a slider's number box, a text param, or a filter text box applies.
- Reset restores the defaults and searches right away. On Semantic Boosting it also resets the header's scalar slider, which is a draft param too.
- Steering feedback votes still search immediately, as they are deliberate one-click actions.
- Tabs are unmounted when another tab is selected, so a tab's params go back to their defaults when you return. This was already the case before this change.

## Reranking
The reranking query box called the rerank API on every keystroke while **Use Reranker** was on. It now reranks on Enter, and when the reranker is enabled with text that differs from the last rerank. New results are still reranked when they arrive.

## UI Fixes
- Toasts opened bottom-left over the sticky Apply button for 10 seconds after every query-cache hit. `ToastProvider` now gets a portal class that moves the stack bottom-right.
- In `next dev`, the Next.js dev-tools badge sat on the Apply button. `next.config.js` moves it bottom-right.

## Verification
Throwaway Playwright scripts against a dev server, counting `/api/search`, `/api/embed` and `/api/rerank` requests on every tab for typing, slider drags (including back to the start), Apply, Enter in number and filter boxes, Reset, clearing filters, resubmitting the same query, the Semantic Boosting header slider, Steering votes, the reranking query box, and a delayed embedding racing a newer submission. All passed, with no console errors. Lint, unit tests and `next build` are clean. No tests were added, as agreed.
