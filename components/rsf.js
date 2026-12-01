// Relative Score Fusion
import Results from "./results"
import SetParams from "./set-params";
import {searchStage,vectorSearchStage,fusionStages,weightedCombination} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {limitParam,numCandidatesParam,normalizationParam,combinationMethodParam} from "../lib/params";
import {useApp} from "../context/AppContext";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import {LEXICAL_COLOR, VECTOR_COLOR} from "./hybrid-score";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";


function RSF({query,queryVector}){
    const {schema} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params:{
            normalization: normalizationParam(),
            combination_method: combinationMethodParam(),
            vector_weight : {type:"range",val:1,range:[0,20],step:1,comment:"Weight the vector results"},
            fts_weight : {type:"range",val:1,range:[0,20],step:1,comment:"Weight the text results"}, 
            limit : limitParam(),
            numCandidates : numCandidatesParam()
        },
        filters:{}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const {response, loading} = useSearch(
        signal => search(query,queryVector,schema,applied,signal),
        {enabled: !!queryVector, deps: [queryVector, applied]}
    );

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                <SetParams loading={loading} config={config.params} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Relative Score Fusion Params"/>
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply}/>
                <ApplyParams dirty={dirty} onApply={apply}/>
            </>}
        >
            <Results queryText={query} response={response} msg={"numCandidates: "+(applied.params.numCandidates.val)} noResultsMsg={NEEDS_VECTOR_MSG}/>
        </TechniqueLayout>
    )
}

export default RSF;

async function search(query,queryVector,schema,config,signal) {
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
            {$limit: config.params.limit.val}
        ]
    };
    const combination = weightedCombination(config.params.combination_method.val, {
        vectorPipeline: config.params.vector_weight.val,
        fullTextPipeline: config.params.fts_weight.val
    });
    const pipeline = [
        ...fusionStages(pipelines, schema, {
            normalization: config.params.normalization.val,
            combination: combination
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
