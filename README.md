# Atlas Hybrid Search
This is a simple NextJS app that allows you to run Fulltext Search (FTS) and Vector Search queries against a MongoDB Atlas instance using a unified `$search` stage.

## About Hybrid Search
The app is set up so that you can run hybrid search queries that combine text search (or lexical retrieval) alongside vector search (or semantic retrieval) and return a single merged result set. This merged set is created by using a rank fusion algorithm.

All searches now use MongoDB's unified `$search` stage:
- **Text Search**: Uses the `compound` operator for lexical matching
- **Vector Search**: Uses the `vectorSearch` operator for semantic similarity
- **Hybrid Search**: Combines both approaches using `$rankFusion` or `$scoreFusion`
- **Prefiltered Vector Search**: Uses `vectorSearch` with a `filter` containing lexical criteria

![Compare search methods](screenshots/hybrid_search.png)

## MongoDB Compatability
Compatability matrix
|   App   | MongoDB |
| ------- | ------- |
|   <5.1  |  >7.0.2 |
|   5.1+  |   8.0+  |
|    >6   |   8.2+  |

## Configuring the algorithms
For the hybrid search algorithms you can modify the behaviour by changing the parameters using the sliders on the left.

## Scoring
For the fused techniques (RSF, RRF and Wormhole Vectors with more than one cluster) each result shows how its score was built from the input pipelines, and what proportion of the final score each pipeline contributed. The breakdown follows the selected combination method: weighted sum, average, or the pipeline that set the max.

## Wormhole Vectors
Wormhole Vectors never embeds the query text. It runs a lexical search, and uses the embeddings already stored on the best lexical hits as the vector queries:

1. Run the text search and keep the top `lexical_topN` hits whose score passes the cutoff, either a fraction of the top hit's score (`relative`) or a fixed score (`absolute`).
2. Cluster the hits' embeddings by cosine similarity with agglomerative clustering. There is no number of clusters to choose: clusters keep merging while their similarity is at least `similarity_threshold`, using `average`, `complete` or `single` linkage.
3. Drop clusters smaller than `min_cluster_size`, rank the rest by size (`count`) or average lexical score (`avgScore`), and take the normalized centroid of the top `top_clusters`.
4. Run one vector search per centroid. A single centroid is a plain vector search; several are combined with `$scoreFusion`, optionally weighted by each cluster's share of the ranking metric (`weight_by_cluster`).

The sidebar lists the clusters, color-matched to the score breakdown of each result, and shows the lexical pipeline. The query is not embedded, so the tab searches as soon as you press Enter or 'Search', without waiting for the embedding API.

### Cluster map
Above the results, a 3D map shows the lexical hits, the searched centroids and the results, drawn with WebGL2 and no extra dependencies:

- The hits are laid out with 3D t-SNE on the cosine distances of their embeddings, started from PCA and guided by the clusters: affinities between hits of the same cluster are boosted, so each cluster's hits are drawn together. The same hits and clusters always get the same layout. Centroids and results are then placed into it without moving the hits.
- When the clusters change, the hits are laid out again and the new layout is turned to match the previous one, so only the hits that regroup move. Changes that keep the clusters, such as `top_clusters` or the fusion params, reuse the layout.
- Each cluster gets a translucent ellipsoid, shaped like its hits' spread and scaled to contain all of them. Searched clusters use the same colors as the sidebar and the score breakdowns; the others are gray. Lines connect each centroid to the results it scored, more opaque the larger its share of the result's score.
- Positions are approximate: nearby points are similar, but distances between far-apart groups mean little. The view is scaled to the bulk of the hits, and the farthest points are pulled in.
- The layout runs in a Web Worker, off the main thread. Results that aren't among the hits have their embeddings fetched with `/api/get`, only while the map is shown; hidden, the map costs no requests or layout work. The search pipelines, and so 'Show Query', are unchanged.
- Drag to rotate, scroll or pinch to zoom, double-click to reset. With the map focused, arrow keys rotate, `+` and `-` zoom, and `0` resets. The map turns slowly until you interact with it, unless the system asks for reduced motion.

t-SNE was chosen by comparing PCA, UMAP and t-SNE, in 2D and 3D, on the hits of real queries, and the cluster guidance by comparing ways of drawing clusters together; see the [session report](ai-docs/session-report-2026-11-30-cluster-map.md) for the measurements.

Requirements:
- Document embeddings must be stored as arrays in the schema's vector field. Hits whose embedding is stored another way (for example as BSON binary vectors) are counted and skipped, since their centroid can't be computed in the app.
- More than one cluster uses `$scoreFusion`, which needs MongoDB 8.2+.

## Lexical Prefiltering for Vector Search
This version introduces lexical prefiltering, a powerful feature that allows you to filter vector search results based on lexical (text) matches before the vector search is performed. This can significantly improve search relevance and performance by:

- Reducing the candidate set for vector search to documents that match text criteria
- Combining the precision of keyword matching with the semantic understanding of vector search
- Enabling hybrid search workflows within a single query stage

To use lexical prefiltering, simply enable the "Enable lexical prefiltering for vector search" checkbox in the vector search parameters. When enabled, the query text will be used to filter candidates before performing the vector search, ensuring results satisfy both semantic and lexical relevance criteria.

**Note:** Lexical prefiltering uses the consolidated search index with vector fields.

## Embeddings
In order to perform vector search the input text query must be encoded (turned into a vector) using an embedding model. By default this is done using OpenAI's ada-002 model and the API key provided in the `.env` file. This is because the default sample data (see below) has been encoded using this same model. The model used for document and query embeddings must be the same.

At the moment the app is set so you can switch between [OpenAI](https://platform.openai.com/docs/guides/embeddings), [Azure OpenAI](https://learn.microsoft.com/en-us/azure/ai-services/openai/concepts/understand-embeddings), [Nomic](https://docs.nomic.ai/reference/endpoints/nomic-embed-text), [Mistral](https://docs.mistral.ai/capabilities/embeddings/) and [Voyage AI](https://docs.voyageai.com/reference/embeddings-api). To use Azure simply set your `OPENAIDEPLOYMENT` and `OPENAIENDPOINT` variables in the `.env` file. 
You can also use an Ollama configuration with a local embedding model.


If you are confident with code you could add another embedding API by modifying the [app's API layer](pages/api/embed/index.js) and the [embedding model](middleware/models).

### In the application
Only Fulltext Search runs as you type. Every other tab searches when you press Enter or 'Search', and that is also the only time the query is embedded. Submitting the query that is already shown does nothing, and a query embedded earlier is reused from the cache.

Parameter and filter changes in the sidebar take effect only when you click **Apply** at the bottom of the params, or press Enter in a number or text box. Until then the results still match the previous params. **Reset** restores the defaults and searches right away. Selecting a tab runs its search with its default params, and the query vector is not regenerated. Steering feedback votes apply immediately.

The reranking query box under **Use Reranker** reranks when you press Enter, not on every keystroke.

![Hybrid scoring](screenshots/hybrid_scoring.png)

## Reranking
Reranking applies a model to an initial set of search results and reorders them by relevance to the query. Configure it with `RERANK_PROVIDER` and `RERANK_MODEL` in `.env`. The supported providers are `voyageai`, `atlas`, and `native`.

The `voyageai` and `atlas` providers send results to a reranking API and require `RERANK_APIKEY`. In the application, enable **Use Reranker** to rerank and cache the current result set. Results display the reranker score and whether each document moved up or down from its original position.

The `native` provider uses MongoDB's `$rerank` aggregation stage and does not require `RERANK_APIKEY`. Search views expose an **Apply MongoDB $rerank stage in the query pipeline** option, while Rerank Fusion applies the stage directly. The pipeline tracks each document's position before and after reranking so the results display the same movement indicator and reranker score as the API-based providers.

Native reranking requires a MongoDB deployment that supports `$rerank` and access to the configured reranking model.

## Prerequisites
1. You will need access to an Atlas Cluster.
2. [Node installed](https://nodejs.org/en/learn/getting-started/how-to-install-nodejs)
3. Load sample data into Atlas (optional to make the default examples work)
4. Create search indexes

## Install the app packages and build the app
Go to the route of the project (where the `package.json` file is) and run:

```
npm install --legacy-peer-deps
```

## Load MongoDB Sample Data (optional)
To get the default setup to work you need to [load sample data](https://www.mongodb.com/docs/atlas/sample-data/) into your Atlas Cluster.

If you opt not to use the sample data you will need to modify the variables in [`config.mjs`](config.mjs) to work with your schema and make sure you have embedded data (see below). You can setup multiple schemas and then select which one to run the app with using the `SCHEMA` environment variable. This defaults to `default`.

You will also need to make sure that the `MDB_SEARCHIDX`, and `MDB_VECTORIDX` schema variables are set appropriately. These variables are used when running searches and for hybrid search to join vector results with text search results.

## Embed Data (optional)
If not using the sample embedded data provided by MongoDB you will need to use data embedded using one of the [supported providers](middleware/models/). You can do this by using the supplied script to embed data in an existing Atlas Collection. The script is designed to work with the search application by using the same [schema configuration](config.mjs) and [environment variables](example.env).

Once you have set you `.env` file and `config.mjs` you will need to start the app. This hosts a local embedding API that uses the model provider corresponding to the supplied API key.

Read your environment variables in each terminal window where you execute commands.

Run
```
source .env
npm run build
npm start
```

Now you can start the embedding process. NOTE - this process could be long running, we recommend only using this script for small sample datasets. For larger datasets choose a more scalable embedding approach. For example: [Pat Wendorf's VectorStream](https://github.com/patw/VectorStream).

Run
```
source .env
node embed-data.mjs
```

## Create search indexes
You must have created your `.env` by copying and renaming the `example.env` provided as the `create-search-indexes.mjs` script uses these values. 

**Important:** This version uses a consolidated search index that includes both text and vector fields. The script creates a single index (by default named "searchIndex") that contains:
- Text fields with various analyzers for lexical search
- A vector field for semantic search
- Support for lexical prefiltering on vector searches

The index is created based on the schema defined in `config.mjs` and selected using the `SCHEMA` environment variable. If you are not using the `sample_mflix.embedded_movies` data, you may need to modify the search index definitions in the script to match your schema.

**Note:** The `MDB_VECTORIDX` environment variable is no longer used as vector fields are now part of the consolidated text search index specified by `MDB_SEARCHIDX`.

N.B. if you make changes to the text search index you may need to also modify the text [search stage defintion](lib/pipelineStages.js)

Run
```
source .env
node create-search-indexes.mjs
```

## Run the app in development mode
```
source .env
npm run dev
```

## Build for deployment and start the app
```
source .env
npm run build
npm start
```

## Lint and unit tests
```
npm run lint
npm test
```

