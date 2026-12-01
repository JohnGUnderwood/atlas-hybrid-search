// Rerank Fusion
import Results from "./results"
import SetParams from "./set-params";
import {searchStage,vectorSearchStage,rerankStages,resultFields,rerankPaths} from "../lib/pipelineStages";
import {runPipeline,rerankDocuments} from "../lib/searchClient";
import {limitParam,numCandidatesParam} from "../lib/params";
import {useApp} from "../context/AppContext";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";

function RerankFusion({query,queryVector}){
    const {schema,model} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
      params:{    
        combination_method : {type:"hidden",val:"rerank"},  
        textLimit : {type:"range",val:20,range:[1,50],step:1,comment:"Number of text search results"},
        limit : limitParam({val:20,range:[1,50],comment:"Number of vector search results"}),
        show : {type:"range",val:10,range:[1,25],step:1,comment:"Number of user-facing results to return"},
        numCandidates : numCandidatesParam(),    
      },
      filters:{}
    }

    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const {response, loading} = useSearch(
        signal => search(query,queryVector,schema,applied,model,signal),
        {enabled: !!queryVector, deps: [queryVector, applied]}
    );

    return (
      <TechniqueLayout
          loading={loading}
          sidebar={<>
            <SetParams loading={loading} config={config.params} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Rerank Fusion Params"/>
            <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply}/>
            <ApplyParams dirty={dirty} onApply={apply}/>
          </>}
      >
          <Results queryText={query} schema={schema} response={response} msg={`Text Search: ${applied.params.textLimit.val} Vector Search: ${applied.params.limit.val}`} noResultsMsg={NEEDS_VECTOR_MSG} rerankOpt={false}/>
      </TechniqueLayout>
    )
}

export default RerankFusion;

async function search(query,queryVector,schema,config,model,signal) {
    
    const pipeline = [
        vectorSearchStage(
            queryVector,
            schema,
            config
        ),
        {
          $project: {
            _id: 1, 
            ...resultFields(schema)
          }
        },
        {
          $unionWith: {
            coll: '',
            pipeline: [
              searchStage(query,schema,config),
              {
                $limit: config.params.textLimit.val
              },
              {
                $project: {
                    _id: 1,
                    ...resultFields(schema)
                }
              }
            ]
          }
        },
        {
          $group: {
            _id: "$_id",
            title:{$first:"$title"},
            image:{$first:"$image"},
            description:{$first:"$description"},
            ...schema.searchFields.reduce((acc, f) => ({...acc, [f]: {$first:`$${f}`}}), {})
          }
        },
        {
          $project: {
            _id: 1,
            title: 1,
            image:1,
            description:1,
            ...schema.searchFields.reduce((acc, f) => ({...acc, [f]: `$${f}`}), {})
          }
        },
    ]

    // Reranked results are trimmed to the user-facing count and scored by the reranker.
    const toShownResults = results => results
        .slice(0,config.params.show.val)
        .map((doc) => ({...doc, score: doc.rerank_score}));

    if (model.reranking?.provider === "native") {
      // MongoDB-native reranking runs as a $rerank stage inside the query
      // pipeline itself, so it appears in the "Show Query" pipeline modal.
      pipeline.push(...rerankStages(query, rerankPaths(schema), model.reranking.model, config.params.numCandidates.val));
      const response = await runPipeline(pipeline, {signal});
      return {
          results: toShownResults(response.results),
          query: response.query,
          time: response.time
      };
    }

    const response = await runPipeline(pipeline, {signal});
    const rerankResponse = await rerankDocuments(response.results, query, {signal});
    return {
        results: toShownResults(rerankResponse.results),
        query: pipeline,
        time: response.time + rerankResponse.time
    };
}
