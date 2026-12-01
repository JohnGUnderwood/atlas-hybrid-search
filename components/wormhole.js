// Wormhole Vectors - vector queries derived from the embeddings of the top lexical hits
import Results from "./results"
import SetParams from "./set-params";
import FilterFields from "./filter-fields";
import WormholeClusters from "./wormhole-clusters";
import WormholeMap from "./wormhole-map";
import {useApp} from "../context/AppContext";
import {searchStage,vectorSearchStage,vectorProjectStage,fusionStages,weightedCombination,arrayFieldOrRemove} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {limitParam,numCandidatesParam,normalizationParam,combinationMethodParam,pickParams} from "../lib/params";
import {clusterHits,rankClusters,clusterCentroid,rankingMetric} from "../lib/wormhole";
import {clusterMapInput} from "../lib/clusterMap";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout from "./technique-layout";
import ApplyParams from "./apply-params";
import {PIPELINE_COLORS} from "./hybrid-score";

const CLUSTER_PARAMS = ['similarity_threshold','linkage','min_cluster_size','cluster_ranking','top_clusters'];
const FUSION_PARAMS = ['normalization','combination_method','weight_by_cluster'];

function Wormhole({query}){
    const {schema} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params:{
            lexical_topN : {type:"range",val:20,range:[1,100],step:1,comment:"Number of top lexical hits to cluster"},
            cutoff_mode : {type:"multi",val:"relative",options:["relative","absolute"],comment:"Drop hits scoring below a fraction of the top hit's score, or below a fixed score"},
            relative_cutoff : {type:"range",val:0.25,range:[0,1],step:0.05,comment:"Minimum lexical score as a fraction of the top hit's score"},
            absolute_cutoff : {type:"range",val:0,range:[0,50],step:0.5,comment:"Minimum lexical score"},
            similarity_threshold : {type:"range",val:0.6,range:[0,1],step:0.01,comment:"Clusters keep merging while their cosine similarity is at least this"},
            linkage : {type:"multi",val:"average",options:["average","complete","single"],comment:"Similarity between clusters: the mean, least or most similar pair of hits"},
            min_cluster_size : {type:"range",val:2,range:[1,20],step:1,comment:"Ignore clusters with fewer hits"},
            cluster_ranking : {type:"multi",val:"count",options:["count","avgScore"],comment:"Rank clusters by number of hits or by average lexical score"},
            top_clusters : {type:"range",val:3,range:[1,10],step:1,comment:"Number of cluster centroids to run vector searches with"},
            limit : limitParam(),
            numCandidates : numCandidatesParam(),
            normalization : normalizationParam({val:"none"}),
            combination_method : combinationMethodParam(),
            weight_by_cluster : {type:"checkbox",val:false,comment:"Weight each centroid's results by its cluster's share of the ranking metric"}
        },
        filters:{}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const lexicalParams = ['lexical_topN','cutoff_mode',config.params.cutoff_mode.val === 'absolute' ? 'absolute_cutoff' : 'relative_cutoff'];
    const vectorParams = ['limit','numCandidates',...(config.params.top_clusters.val > 1 ? FUSION_PARAMS : [])];

    const {response, loading} = useSearch(
        signal => search(query,schema,applied,signal),
        {enabled: !!query, deps: [query, applied]}
    );
    const wormhole = query ? response?.wormhole : null;

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                <SetParams loading={loading} config={pickParams(config.params, lexicalParams)} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Lexical Search Params"/>
                <SetParams config={pickParams(config.params, CLUSTER_PARAMS)} query={query} setConfig={setConfig} onApply={apply} heading="Clustering Params"/>
                <SetParams config={pickParams(config.params, vectorParams)} query={query} setConfig={setConfig} onApply={apply} heading="Vector Search Params"/>
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply} description="Add filters to the lexical and vector searches"/>
                <ApplyParams dirty={dirty} onApply={apply}/>
                <WormholeClusters wormhole={wormhole}/>
            </>}
            header={<WormholeMap map={wormhole?.map} results={response?.results} breakdown={response?.scoreBreakdown} loading={loading}/>}
        >
            <Results queryText={query} response={response} msg={`clusters searched: ${wormhole?.searched ?? 0}, numCandidates: ${applied.params.numCandidates.val}`} noResultsMsg={noResultsMessage(query, wormhole, schema, applied)}/>
        </TechniqueLayout>
    )
}

export default Wormhole;

function noResultsMessage(query, wormhole, schema, config){
    if(!query){
        return "No results. Type a query and press Enter or 'Search'.";
    }
    switch(wormhole?.reason){
        case "no-hits":
            return "No lexical hits passed the score cutoff. Lower the cutoff or check the filters.";
        case "no-embeddings":
            return `None of the lexical hits has an embedding stored as an array in '${schema.vectorField}'.`;
        case "no-clusters":
            return `No cluster has at least ${config.params.min_cluster_size.val} hits. Lower min_cluster_size or the similarity threshold.`;
        default:
            return "No results.";
    }
}

function lexicalPipeline(query,schema,config){
    const pipeline = [
        searchStage(query,schema,config),
        {$limit: config.params.lexical_topN.val},
        {
            $project: {
                score: {$meta: "searchScore"},
                title: `$${schema.titleField}`,
                // Only array embeddings can be averaged; hits stored otherwise are counted and skipped.
                embedding: arrayFieldOrRemove(schema.vectorField)
            }
        }
    ];
    if(config.params.cutoff_mode.val === 'absolute'){
        pipeline.push({$match: {score: {$gte: config.params.absolute_cutoff.val}}});
    }else{
        pipeline.push(
            {$setWindowFields: {sortBy: {score: -1}, output: {topScore: {$max: "$score", window: {documents: ["unbounded","unbounded"]}}}}},
            {$match: {$expr: {$gte: ["$score", {$multiply: ["$topScore", config.params.relative_cutoff.val]}]}}},
            {$unset: "topScore"}
        );
    }
    return pipeline;
}

// Vector search with one centroid, or $scoreFusion over one vector search per centroid.
function vectorPipeline(centroids,schema,config){
    if(centroids.length === 1){
        return [
            vectorSearchStage(centroids[0].vector, schema, config),
            vectorProjectStage(schema),
            {$limit: config.params.limit.val}
        ];
    }
    const pipelines = Object.fromEntries(centroids.map(c => [c.name, [vectorSearchStage(c.vector, schema, config)]]));
    const weights = Object.fromEntries(centroids.map(c => [c.name, c.weight]));
    return [
        ...fusionStages(pipelines, schema, {
            normalization: config.params.normalization.val,
            combination: weightedCombination(config.params.combination_method.val, weights)
        }),
        {$limit: config.params.limit.val}
    ];
}

async function search(query,schema,config,signal) {
    const lexical = await runPipeline(lexicalPipeline(query,schema,config), {signal});
    const hits = lexical.results.filter(hit => Array.isArray(hit.embedding));
    const wormhole = {
        lexicalQuery: lexical.query,
        hits: hits.length,
        skippedHits: lexical.results.length - hits.length,
        clusterCount: 0,
        clusters: [],
        smallClusterHits: 0,
        searched: 0,
        weighted: false
    };
    const empty = reason => ({results: [], query: lexical.query, time: lexical.time, wormhole: {...wormhole, reason}});

    if(lexical.results.length === 0){
        return empty("no-hits");
    }
    if(hits.length === 0){
        return empty("no-embeddings");
    }

    const method = config.params.cluster_ranking.val;
    const clusters = clusterHits(hits, {threshold: config.params.similarity_threshold.val, linkage: config.params.linkage.val});
    const ranked = rankClusters(clusters, {method, minClusterSize: config.params.min_cluster_size.val});
    wormhole.clusterCount = clusters.length;
    wormhole.smallClusterHits = hits.length - ranked.reduce((acc, c) => acc + c.size, 0);

    const candidates = ranked.slice(0, config.params.top_clusters.val)
        .map(cluster => ({cluster, vector: clusterCentroid(cluster)}))
        .filter(c => c.vector);
    const totalMetric = candidates.reduce((acc, c) => acc + rankingMetric(c.cluster, method), 0);
    const centroids = candidates.map((c, i) => ({
        ...c,
        name: `cluster_${i+1}`,
        label: `Cluster ${i+1}`,
        color: PIPELINE_COLORS[i % PIPELINE_COLORS.length],
        weight: config.params.weight_by_cluster.val && totalMetric > 0 ? rankingMetric(c.cluster, method) / totalMetric : 1
    }));

    wormhole.searched = centroids.length;
    wormhole.weighted = centroids.length > 1 && config.params.weight_by_cluster.val;
    wormhole.clusters = ranked.map(cluster => {
        const centroid = centroids.find(c => c.cluster === cluster);
        return {
            label: centroid ? centroid.label : "Not searched",
            color: centroid?.color,
            used: !!centroid,
            size: cluster.size,
            avgScore: cluster.avgScore,
            weight: centroid?.weight,
            titles: cluster.members.map(m => m.title)
        };
    });
    wormhole.map = clusterMapInput({hits, ranked, centroids});

    if(centroids.length === 0){
        return empty("no-clusters");
    }

    const vector = await runPipeline(vectorPipeline(centroids,schema,config), {signal});
    return {
        results: vector.results,
        query: vector.query,
        time: lexical.time + vector.time,
        scoreBreakdown: centroids.length > 1 ? {
            method: config.params.combination_method.val,
            pipelines: centroids.map(c => ({name: c.name, label: c.label, weight: c.weight, color: c.color}))
        } : undefined,
        wormhole: wormhole
    };
}
