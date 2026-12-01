// Semantic Boosting - boost lexical search with vector search results
import { useState } from "react";
import Results from "./results"
import SetParams from "./set-params";
import {searchStage,projectStage,vectorSearchStage} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {limitParam,numCandidatesParam} from "../lib/params";
import ScalarSlider from "./scalarSlider";
import { useApp } from "../context/AppContext";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";


function SemanticBoosting({query,queryVector}){
    const {schema} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params:{
            vector_results : {type:"range",val:20,range:[1,100],step:1,comment:"How many vector results to fetch"},
            limit : limitParam(),
            numCandidates : numCandidatesParam(),
            vector_weight : {type:"range",val:1,range:[1,9],step:1,comment:"Weight the vector score before boosting"},
            vector_score_cutoff : {type:"range",val:0.7,range:[0,0.99],step:0.01,comment:"Minimum vector score for result to be boosted"}
        },
        filters:{}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);
    const [scalar, setScalar] = useState(1);
    const numCandidates = Math.min(applied.params.numCandidates.val,10000);
    const resetConfig = () => {
        reset();
        setScalar(1);
    }
    
    const handleScalarChange = (value) => {
        value = parseFloat(value);
        setScalar(value);
        const vector_results = value*10;
        const numCandidates = defaultConfig.params.numCandidates.val*vector_results;
        const vector_weight = value;
        const vector_score_cutoff = (1-value/10);
        setConfig(prevConfig =>({
            ...prevConfig,
            params: {
                ...prevConfig.params,
                vector_results: {...prevConfig.params.vector_results,val:vector_results},
                numCandidates: {...prevConfig.params.numCandidates,val:numCandidates},
                vector_weight: {...prevConfig.params.vector_weight,val:vector_weight},
                vector_score_cutoff: {...prevConfig.params.vector_score_cutoff,val:vector_score_cutoff}
            }
        }));
    };

    const {response, loading} = useSearch(
        signal => search(query,queryVector,schema,applied,signal),
        {enabled: !!queryVector, deps: [queryVector, applied]}
    );

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                <SetParams loading={loading} config={config.params} query={query} resetConfig={resetConfig} setConfig={setConfig} onApply={apply} heading="Semantic Boosting Params"/>
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply}/>
                <ApplyParams dirty={dirty} onApply={apply}/>
            </>}
            header={<>
                <br/>
                <ScalarSlider value={scalar} handleSliderChange={handleScalarChange} labels={['Search for just these words','Search for similar meanings (semantic search)']} step={0.1} minMax={[1,10]}/>
            </>}
        >
            <Results queryText={query} response={response} msg={"numCandidates: "+numCandidates} noResultsMsg={queryVector ? "No results." : NEEDS_VECTOR_MSG}/>
        </TechniqueLayout>
    )
}

export default SemanticBoosting;

async function search(query,queryVector,schema,config,signal) {
    // Atlas rejects a vector search limit above numCandidates.
    const vectorConfig = {
        ...config,
        params: {
            ...config.params,
            limit: {val: Math.min(config.params.vector_results.val, config.params.numCandidates.val)}
        }
    };
    const vector_pipeline = [
        vectorSearchStage(
            queryVector,
            schema,
            vectorConfig
        ),
        {
            $project: {
                _id:0,
                field:"_id",
                value:"$_id",
                score: {$meta: "searchScore"}
            }
        },
        {
            $match:{
                score:{$gte:config.params.vector_score_cutoff.val}
            }
        }
    ];
    const vector_results = await runPipeline(vector_pipeline, {signal});
    const vector_boosts = vector_results.results.map(r => {
        return {
            field: r.field,
            value: r.value,
            score: r.score*config.params.vector_weight.val
        }
    });
    const boost_scores = Object.fromEntries(vector_results.results.map(b => [b.value,b.score]));
    const boost_ids = vector_results.results.map(b => b.value);

    var project =  projectStage(schema);
    project.$project.boost = {$in:[{$toString:"$_id"},boost_ids]};         
    const lexical_pipeline = [
        searchStage(query,schema,config),
        project,
        {$limit: config.params.limit.val}
    ];
    const response = await runPipeline(lexical_pipeline, {signal, boosts: vector_boosts});
    const modifiedResults = response.results.map(r => ({...r, vectorScore: boost_scores[r._id]}));
    return {...response, results: modifiedResults};
}
