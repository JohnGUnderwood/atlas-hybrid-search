// Reciprocal Rank Fusion
import Results from "./results"
import SetParams from "./set-params";
import { useApp } from "../context/AppContext";
import {searchStage,vectorSearchStage,rankFusionStages} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {limitParam,numCandidatesParam} from "../lib/params";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import {LEXICAL_COLOR, VECTOR_COLOR} from "./hybrid-score";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";

function RRF({query,queryVector}){
    const {schema} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
      params:{
        combination_method : {type:"hidden",val:"rank"},
        vector_weight : {type:"range",val:1,range:[0,20],step:1,comment:"Weight the vector results"},
        fts_weight : {type:"range",val:1,range:[0,20],step:1,comment:"Weight the text results"}, 
        limit : limitParam(),
        numCandidates : numCandidatesParam()
      },
      filters:{}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const {response, loading} = useSearch(
        signal => search(query,queryVector,applied,schema,signal),
        {enabled: !!queryVector, deps: [queryVector, applied]}
    );

    return (
      <TechniqueLayout
          loading={loading}
          sidebar={<>
            <SetParams loading={loading} config={config.params} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Reciprocal Rank Fusion Params"/>
            <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply}/>
            <ApplyParams dirty={dirty} onApply={apply}/>
          </>}
      >
          <Results queryText={query} response={response} msg={"numCandidates: "+(applied.params.numCandidates.val)} noResultsMsg={NEEDS_VECTOR_MSG}/>
      </TechniqueLayout>
    )
}

export default RRF;

async function search(query,queryVector,config,schema,signal) {
    const pipelines = {
      vectorPipeline:[
        vectorSearchStage(
          queryVector,
          schema,
          config
        )
      ],
      fullTextPipeline:[
        searchStage(query,schema,config),
        {
          $limit: config.params.limit.val
        }
      ]
    };
    const pipeline = [
      ...rankFusionStages(pipelines, schema, {
        vectorPipeline: config.params.vector_weight.val,
        fullTextPipeline: config.params.fts_weight.val
      }),
      {$limit: config.params.limit.val}
    ];

    const response = await runPipeline(pipeline, {signal});
    return {
        ...response,
        scoreBreakdown: {
            method: config.params.combination_method.val,
            pipelines: [
                {name: "fullTextPipeline", label: "Lexical", weight: config.params.fts_weight.val, color: LEXICAL_COLOR},
                {name: "vectorPipeline", label: "Vector", weight: config.params.vector_weight.val, color: VECTOR_COLOR}
            ]
        }
    };
}
