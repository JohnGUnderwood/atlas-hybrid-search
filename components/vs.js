// Vector Search
import Results from "./results"
import SetParams from "./set-params";
import FilterFields from "./filter-fields";
import {useApp} from "../context/AppContext";
import {vectorSearchStage,vectorProjectStage} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {limitParam,numCandidatesParam} from "../lib/params";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import ApplyParams from "./apply-params";

function VS({query,queryVector}){
    const {schema} = useApp();
    
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params: {
            limit : limitParam(),
            numCandidates : numCandidatesParam()
        },
        filters: {}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const {response, loading} = useSearch(
        signal => search(queryVector,schema,applied,signal),
        {enabled: !!queryVector, deps: [queryVector, applied]}
    );

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                <SetParams loading={loading} config={config.params} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Vector Search Params"/>
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply} label="Filter Vector Search" description="Add metadata prefilters to vector search" />
                <ApplyParams dirty={dirty} onApply={apply}/>
            </>}
        >
            <Results queryText={query} response={response} msg={"numCandidates: "+(applied.params.numCandidates.val)} noResultsMsg={NEEDS_VECTOR_MSG}/>
        </TechniqueLayout>
    )
}

export default VS;

async function search(queryVector,schema,config,signal) {
    const pipeline = [
        vectorSearchStage(
            queryVector,
            schema,
            config
        ),
        vectorProjectStage(schema)
    ]
    return runPipeline(pipeline, {signal});
}
