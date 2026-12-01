# Session Report - 2026-11-27

## Goal
Add a Wormhole Vectors technique tab that follows the existing techniques (separation of concerns, MongoDB client usage, UI and tunables layout), and first consolidate the logic and UI the tabs had duplicated so the new tab is built from shared pieces. Bugs found along the way were reproduced end to end in the browser before being fixed, each in its own commit.

## Wormhole Vectors
The query text is never embedded. The lexical search supplies documents, and their stored embeddings become the vector queries:

1. Text search, keeping the top `lexical_topN` hits that pass a `relative` (fraction of the top score) or `absolute` score cutoff. The cutoff runs in the pipeline (`$setWindowFields` + `$match`), and the projection returns only the score, the title and the embedding when it is an array.
2. Agglomerative clustering of the hits' embeddings by cosine similarity (`average`, `complete` or `single` linkage), merging while similarity is at least `similarity_threshold`. The number of clusters is not a tunable.
3. Clusters smaller than `min_cluster_size` are dropped; the rest are ranked by `count` or `avgScore` and the top `top_clusters` are searched with their normalized centroids.
4. One centroid runs a plain vector search. Several run `$scoreFusion` over one vector search per centroid, with the shared normalization and combination tunables, and optional `weight_by_cluster` weights (each cluster's share of the ranking metric).

The sidebar has the usual three parameter sections (Lexical with Reset, Clustering, Vector Search), the filter fields (applied to the lexical search and every centroid search), and a Clusters panel: a summary, a Show Lexical Query button, and one card per cluster whose border color matches that cluster's color in the score breakdown. Fusion tunables are hidden when only one cluster is searched. Every empty state says which tunable to change: no hits past the cutoff, no hit with an array embedding, no cluster large enough.

Files: `lib/wormhole.js` (clustering, ranking, centroid; pure), `components/wormhole.js` (tab, pipelines), `components/wormhole-clusters.js` (panel), registered after Steering in `components/home.js` with an About entry.

## Shared Pieces
| Module | Replaces |
| --- | --- |
| `lib/vectorMath.js` | in-place vectorious arithmetic in `lib/earlyFusion.js`; all helpers copy their inputs and return plain arrays |
| `lib/pipelineStages.js` additions (`filterClauses`, `resultFields`, `vectorProjectStage`, `weightedCombination`, `fusionStages`, `rankFusionStages`, `rerankPaths`) | per-tab copies of the projection, filter, fusion and rerank stages |
| `lib/searchClient.js` | per-tab axios calls and error handling |
| `lib/params.js` | per-tab copies of `limit`, `numCandidates`, `normalization`, `combination_method` |
| `lib/scoreContributions.js` + `components/hybrid-score.js` | the two-pipeline HybridScore with hard-coded RSF weight params |
| `hooks/useSearch.js` | per-tab search effects |
| `components/technique-layout.js`, `components/json-modal.js` | per-tab layout grid and JSON modals |

Unit tests (vitest) cover every new pure lib module: `vectorMath`, `earlyFusion` (characterization), `pipelineStages`, `params`, `scoreContributions`, `wormhole`. ESLint now runs through the ESLint CLI with `eslint-config-next`, as `next lint` is deprecated and was never configured.

## Bug Fixes
All were reproduced in the browser first.

- **Steering, lcp with only negative feedback:** the empty positive sum was a 1-element array, so the negative projection collapsed to a scalar subtracted from every dimension. The fused vector kept a 0.62 dot product with the down-voted document; it is now 0.
- **Empty filter text:** adding a filter field and clearing its text sent an empty `compound.must`, which Atlas rejects, so every text-based technique failed. The clause is now added only when a filter has text.
- **Unencoded embed URLs:** `rock & roll #1` was embedded and cached as `rock `. The embed and query-cache requests now pass the query as an encoded parameter.
- **Stuck spinners:** a failed search left the spinner on in every tab except Fulltext, and a failed embedding or cache lookup left the Vector Search button spinner on. Both are cleared in `finally`.
- **Stale results:** a slow query-cache reply for an earlier prefix could set the query vector last, so `space adventure` ran with the `space` embedding. Replies now apply only to the text still in the search box, and superseded tab searches are aborted.
- **JSON modals:** initial focus landed on the copy button, whose tooltip swallowed the first click and disabled Escape. Focus now goes to the close button.
- **Semantic Boosting `vector_results`:** had no effect, as the vector search used the lexical limit. It now sets the vector search limit, capped at `numCandidates`.
- **HybridScore with weight 0 and `sum`:** crashed the whole page.
- **HybridScore with `max`:** credited the pipeline with the larger unweighted value (Lexical 100% for a score set by the vector pipeline). Contributions now come from the weighted values that actually produced the score.
- **Steering filters:** the positive and negative feedback pipelines ignored metadata filters (10 of 20 results were not comedies with a `genres: Comedy` filter).
- **Fused result count:** RSF, RRF and Steering late fusion returned 15 to 17 results with `limit` 10. A final `$limit` caps them.

## Documented Behavior Changes
Each tab's Show Query pipeline and result ids were captured before the refactor and diffed afterwards. Apart from the fixes above, these are the only differences:

- The fused techniques (RSF, RRF, Steering late fusion) share one `$project`: `score` falls back from `scoreDetails.value` to the search score, and `scoreDetails` is always included. Steering now returns `scoreDetails` too.
- Rerank Fusion projects result fields as `field: 1` rather than `field: "$field"`. The output documents are identical.
- The HybridScore labels moved below the bar as a legend, so it scales to any number of pipelines.
- `normalize` returns `null` for a zero vector instead of a vector of `NaN`s. Wormhole doesn't search a cluster whose centroid is zero. Steering's early fusion can only produce a zero vector when the feedback exactly cancels the query; Atlas rejects that search and the tab shows the usual failure toast, as it did with the `NaN` vector.

## Cleanup
- Removed the unused `lib/getResults.js`, the `pages/test-steering-layout.js` scratch page (it shipped as a public route), duplicate and unused steering CSS rules, and fixed two broken README links.
- Accessibility and React warnings: Tabs, the search box, the Select and text params, the steering text box and the filter inputs now have accessible names (the steering box used `aria-label`, which TextInput ignores). The filter segmented controls name the inputs they control, the About tab no longer nests a `<ul>` in a `<p>`, and `Chip`/`IconButton` get valid prop values. A poster that fails to load is hidden instead of showing a broken image.
- `components/results.js` runs reranking from its event handlers and derives the displayed results, which clears the last two lint warnings. The reranker behaves as before: results are cached until the rerank text or response changes, and pending reranks are aborted when they are superseded.
- Dependencies: `npm audit` reported 1 critical and 4 high production advisories (next, axios, follow-redirects, sharp, postcss). All are patched within the current majors (next 15.5.29, axios 1.21.1); an `overrides` entry lifts the `postcss` pinned by next to 8.5. `npm audit` now reports 0 vulnerabilities.

## Known Issues (not caused by the app)
- The sample data's poster URL for "Blade" returns 404, so the browser still logs one failed resource.
- In development, LeafyGreen's Toast logs a React `findDOMNode` deprecation warning (it uses react-transition-group without `nodeRef`). The latest `@leafygreen-ui/toast` (8.1.4) still does, so upgrading wouldn't help; production builds don't log it.
- `sample_mflix` has duplicate movies with identical embeddings (for example "Hellsing Ultimate"), which appear twice in vector results and always form a cluster at any similarity threshold.
- The rerank API is not fully deterministic: identical requests return scores that differ by about 0.0007, which can swap near-tied results.

## Validation
- `npm test` (70 unit tests, stable over repeated runs), `npm run lint` (no problems) and `next build` pass.
- In the production build, every tab's Show Query pipeline and results match the pre-cleanup capture, and every bug above stays fixed in its end-to-end reproduction.
- An end-to-end browser pass of the Wormhole tab exercised every tunable, all four empty states, filters, both modals, the reranker, fast typing, and hits with and without array embeddings.
