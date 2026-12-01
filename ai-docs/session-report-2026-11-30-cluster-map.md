# Session Report - 2026-11-30: Wormhole Cluster Map

## Goal
Show the Wormhole Vectors clusters as a 3D map, with as few dependencies as possible and good performance: the lexical hits, an enclosing shape per cluster, the searched centroids, and the results with lines to the centroids that found them. The reduction to 3D should be the one that best shows the clusters in our data.

## Choosing the Reduction
Throwaway evaluation on real data: 10 queries ('vampire', 'space adventure', 'heist', 'haunted house', 'pirate treasure', 'robot uprising', 'world war', 'love story paris', 'superhero', 'dragon'), each with `lexical_topN` 20 and 100 and `similarity_threshold` 0.5, 0.6 and 0.7, clustered with the app's own code. That gave 54 datasets of 8 to 108 points (hits, centroids and results) after skipping those with fewer than 6 hits.

Measures:
- **Silhouette (3D)** of the app's cluster labels in the layout: how well the clusters are colocated and separated. The same measure on the original cosine distances is 0.31, so higher values exaggerate separation and the ranking between methods is what matters.
- **Trustworthiness@10**: whether the layout's nearest neighbors are true neighbors in the embedding space, for all points and for the hits alone.
- **Hit movement**: how far hits move between thresholds for the same query (0 means changing only clustering params leaves every hit in place).

Two ways of fitting: on the hits only, then placing centroids and results into the fixed layout ("hits"), or on everything at once ("all").

| Method | Fit | Silhouette | Trust (all) | Trust (hits) | Hit movement | Mean / max ms |
|---|---|---|---|---|---|---|
| **3D t-SNE, shipped** | hits | **0.475** | **0.885** | 0.863 | **0** | 43 / 299 |
| 3D t-SNE, eval implementation | hits | 0.505 | 0.890 | 0.876 | 0 | 37 / 187 |
| 3D t-SNE, start nudged by 1e-6 (3 runs) | hits | 0.471-0.481 | 0.880-0.887 | 0.861-0.870 | 0 | 36 / 203 |
| 3D PCA | hits | 0.392 | 0.879 | 0.876 | 0 | 10 / 49 |
| 3D UMAP | hits | 0.316 | 0.816 | 0.826 | 0 | 91 / 305 |
| 2D t-SNE | hits | 0.471 | 0.835 | 0.814 | 0 | 31 / 197 |
| 2D PCA | hits | 0.387 | 0.846 | 0.840 | 0 | 10 / 49 |
| 3D t-SNE guided by cluster labels | hits | 0.736 | 0.884 | 0.870 | 0.24 | 36 / 185 |
| 3D t-SNE | all | 0.520 | 0.872 | 0.853 | 0.23 | 42 / 219 |
| 3D PCA | all | 0.458 | 0.861 | 0.859 | 0.15 | 12 / 63 |
| 3D UMAP | all | 0.344 | 0.816 | 0.813 | 0.28 | 101 / 337 |
| 2D t-SNE | all | 0.501 | 0.826 | 0.807 | 0.39 | 36 / 181 |
| 3D t-SNE guided by cluster labels | all | 0.753 | 0.855 | 0.857 | 0.31 | 44 / 265 |

Times are from Node on the development machine; in the app the layout runs in a Web Worker.

Findings:
- **3D over 2D**: 2D keeps similar silhouettes but loses neighborhood trustworthiness (0.835 against 0.885 for t-SNE), so 2D maps put dissimilar hits next to each other more often.
- **t-SNE over PCA and UMAP**: PCA's first three components explain only about 34% of the hits' variance, and its clusters overlap more (0.39). UMAP is worse on every measure at these sizes.
- **Fit on the hits only**: fitting everything together scores slightly higher but moves the hits whenever the clustering changes, which makes the map jump between Apply clicks. Centroids and results are placed afterwards, like openTSNE's `transform`: each starts at the affinity-weighted mean of its neighboring hits and is then optimized against the fixed hits.
- **No label guidance** (superseded, see the follow-up below): boosting affinities within clusters separates them best (0.74) but draws the app's clusters into the layout rather than showing them, overstates how distinct they are, and moves hits when the threshold changes.
- **t-SNE is sensitive to tiny input changes.** The shipped port and the evaluation implementation match to 4e-18 after one iteration and then diverge chaotically. Nudging the PCA start by 1e-6 gives 0.471 to 0.481, so the evaluation's 0.505 was a lucky draw and about 0.48 is the realistic figure. Keeping the best of three runs by KL divergence reached 0.482 at three times the cost (1.5s worst case) and wasn't adopted.
- The layout is deterministic: started from PCA, no random numbers are needed, so the same hits always produce the same picture.

Shipped settings: exact O(n²) t-SNE in 3D, perplexity `max(2, min(30, (n - 1) / 3))`, early exaggeration 12 for 250 of 1000 iterations, learning rate `max(n / 48, 50)` with gains, on cosine distances of the unit-normalized embeddings.

## Follow-up (2026-12-01): Drawing Clusters Together
On real queries the unguided map looked like one even cloud. For 'anime ghost movie' with `lexical_topN` 100 the hits are barely clustered (median pairwise cosine 0.40, 61 clusters at threshold 0.6, 41 of them single hits), and t-SNE spread the small clusters evenly. The goal changed to showing the clusters in clearly stronger visual proximity.

Compared on 20 datasets from 11 queries (`lexical_topN` 20 and 100, thresholds 0.5/0.6/0.7). Gap: distance from a clustered hit to the nearest hit outside its cluster over its distance to the farthest hit inside it (above 1 is visible space). Trust and continuity at k = min(10, n/4). Outliers: largest over median distance from the center.

| Layout | Silhouette | Gap | Trust | Continuity | Hit movement | Outliers |
|---|---|---|---|---|---|---|
| Unguided t-SNE (before) | 0.465 | 1.24 | 0.899 | 0.912 | 0 | 1.52 |
| Perplexity sqrt(n) | 0.513 | 1.38 | 0.884 | 0.900 | 0 | - |
| Sustained exaggeration 2 / 4 | 0.170 / -0.113 | - | 0.798 / 0.616 | 0.772 / 0.597 | 0 | - |
| kNN graph affinities | 0.050 | - | 0.743 | 0.737 | 0 | - |
| Two-level (clusters, then members) | 0.498 | 1.68 | 0.889 | 0.896 | 0.35 | - |
| Hits pulled 50% / 70% to their cluster's center | 0.719 / 0.830 | 2.61 / 4.43 | 0.903 / 0.900 | 0.914 / 0.912 | 0.14 / 0.24 | - / 2.07 |
| Guided, boost 3 | 0.676 | 2.25 | 0.899 | 0.905 | 0.23 | 2.19 |
| **Guided, boost 4 (shipped)** | **0.707** | **2.58** | **0.893** | **0.898** | 0.25 | 2.44 |
| Guided, boost 8 | 0.747 | 3.53 | 0.873 | 0.881 | 0.37 | 3.53 |
| Guided without renormalizing | 0.39-0.54 | - | 0.79-0.85 | 0.77-0.83 | 0.40-0.65 | 3.0-8.4 |
| Guided, boost paid for by cross-cluster pairs | 0.78-0.85 | 2.7-4.8 | 0.86-0.88 | 0.86-0.88 | 0.37-0.44 | 2.3-3.1 |

Guided t-SNE was picked. Same-cluster joint affinities are multiplied by 4 and renormalized; boost 4 keeps trustworthiness within 0.006 of the unguided layout. Clusters are the map's own (those passing `min_cluster_size`); hits outside them are unguided. Sustained exaggeration and kNN affinities collapse at these sizes, and not renormalizing collapses whole clusters onto a point.

Two fixes came with it:
- **Outliers**: renormalizing leaves less attraction for unclustered hits, so a few drift far out and the view, scaled to the farthest hit, squeezed the rest ('vampire' was the worst case). `fitToView` now scales to the 90th percentile radius and pulls points beyond 1.2 times it in smoothly (`tanh`), to at most 1.7 times, keeping their direction and order.
- **Orientation**: a new t-SNE run for new clusters can come out rotated or mirrored. Hits moved 0.53 view radii on average between thresholds 0.6 and 0.7, but only 0.21 after the best rotation. `alignTo` turns a new layout of the same hits onto the previous one (orthogonal Procrustes), so only the 0.21 is left.

The layout is laid out again only when the clusters change; the cache key is the hit ids plus the partition numbered by first appearance, so `top_clusters`, `cluster_ranking` and the fusion params reuse it. Unit tests in `lib/layout3d.test.js` cover the guidance (unguided without clusters, closer clusters, deterministic), `alignTo` and `fitToView`.

Verified in the browser: the three searched 'anime ghost movie' clusters, spread across the cloud before, now show as separate knots; all 37 map checks pass, including the layout being reused for `top_clusters` and laid out again and turned for `similarity_threshold`; no long task at `lexical_topN` 100; lint, unit tests and `next build` are clean. The dev server's console shows `[HMR] Invalid message: {"action":"isrManifest"...}` on most loads once it is warm: Next 15.5.29's pages hot reloader reads `window.next.router` before the router exists. It happens only in dev, is unrelated to the map, and is still present in the latest Next 15 release.

## Follow-up (2026-12-01): Next.js 16
On branch `next-16`, stacked on `wormhole-vectors`, to fix the `isrManifest` dev error above.
- Reproduced on `main` with Next 15.5.29 (4 of 6 loads); 15.5.19 never showed it, and 16.4.6 still does (5 of 8). The fix, [vercel/next.js#100095](https://github.com/vercel/next.js/pull/100095), is only in 16.5.0 canaries, so `next` and `eslint-config-next` are pinned exactly to `16.5.0-canary.75` (0 of 12 loads). Move to 16.5.0 once it is released.
- `package-lock.json` on `wormhole-vectors` had been out of sync with `package.json` since the ESLint and Vitest setup, so `npm ci` failed; synced on `wormhole-vectors` itself.
- `eslint-config-next` 16 is a native flat config, so `FlatCompat` and `@eslint/eslintrc` are gone. Its React Compiler rules found six problems, fixed rather than disabled: `useSearch`, `useLayout3d`, `useResultEmbeddings` and the map tooltip derive loading and reset state during render instead of setting it in effects, and `VoteList` moved out of `Steering`, which re-created it on every render. The WebGL2 fallback keeps its `setState` in the effect, since only creating the context shows whether WebGL2 works.
- `next dev` now writes `AGENTS.md` and restores it if removed; committed. `agentRules: false` and `experimental.agentUpgrade: false` in `next.config.js` turn its two blocks off.
- Next 16 deprecates React 18 and Next 17 drops it; React 19 removes `findDOMNode`, which the LeafyGreen versions in use still call.
- Verified on the canary: lint, unit tests and the Turbopack build are clean; with the `isrManifest` warning no longer ignored, all 37 map checks and 12 new Steering checks (vote, free-text steering, dismissing chips, clearing the query) pass without console errors.

## Implementation
- `lib/clusterMap.js` (pure): `clusterMapInput` turns a Wormhole search into map input in `search()` next to the clusters, and `buildScene` turns layout positions into points, ellipsoids and links. Each cluster's ellipsoid follows its hits' covariance (axes at least 0.35 of the longest) and is scaled to contain every hit. Links come from the same `scoreContributions` as the score breakdown bars.
- `lib/layout3d.js` (pure): the t-SNE layout, out-of-sample placement and scaling to the view. `lib/layout3d.worker.js` runs it off the main thread; `hooks/useLayout3d.js` owns the worker, cancels superseded jobs, and caches the hit layout so a change that keeps the clusters only places the centroids and results.
- `hooks/useResultEmbeddings.js`: results that aren't hits have their embeddings fetched with `getDocuments` (`/api/get`) only while the map is shown, with the `arrayFieldOrRemove` projection now shared with the lexical pipeline. The search pipelines are unchanged, so 'Show Query' and result cards are too.
- `lib/mat4.js` and `lib/clusterMapRenderer.js`: a WebGL2 renderer with no React or MongoDB knowledge. Points are sprites shaped in the fragment shader (disc for hits, ring for centroids, square for results, ringed disc for hits that are also results); ellipsoids are translucent with a brighter rim, sorted back to front; links are lines. It draws on demand, auto-rotates only until the user interacts (and not under reduced motion), frames the camera to the scene and the canvas's aspect ratio, survives WebGL context loss, and picks points on the CPU for the tooltip.
- `components/wormhole-map.js`: the collapsible panel above the results, with legend, tooltip, an 'Updating...' badge while a new layout is computed, keyboard controls, and a message where WebGL2 is unavailable.
- README and the About tab describe the map.

## Existing Problem Fixed
`similarityMatrix` in `lib/vectorMath.js` used vectorious for every pairwise dot product, which copies both 1024-dimension vectors per call. Clustering 100 lexical hits froze the page for about 6.6 seconds per search in the browser, about 0.3 seconds at the default 20. It now uses plain loops: 7.5 seconds to 13 ms in Node for 100 hits, and no long tasks in the browser. Requests and clusters are byte-identical to before at 20 and 100 hits.

## Verification
Throwaway Playwright scripts against a dev server:
- Every `/api/search` and rerank request and both 'Show Query' modals are byte-identical to the previous commit; the only new request is one `/api/get` when a result isn't a hit. No result card shows an embedding, including with the native `$rerank` path (forced by rewriting `/api/model`).
- The canvas draws, hovering a point shows its tooltip, and arrow keys, `+`, `0`, the wheel (without scrolling the page), dragging and double-click behave as described.
- Changing only `similarity_threshold` reused the cached hit layout (since the follow-up, only changes that keep the clusters do). Hidden, the map stays hidden across searches and costs no request or layout job; showing it fetches once.
- Losing and restoring the WebGL context redraws the same picture; 24 hide/show toggles leave a working map.
- No long tasks at `lexical_topN` 100, with the map hidden or shown; auto-rotation holds 60 fps.
- Other tabs show no map and send no `/api/get`. No console errors beyond the known LeafyGreen `findDOMNode` warning.
- Lint, unit tests and `next build` are clean. No tests were added, as agreed.
