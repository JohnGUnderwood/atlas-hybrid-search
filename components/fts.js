// Full Text Search
import Results from "./results"
import SetParams from "./set-params";
import {searchStage,projectStage} from "../lib/pipelineStages";
import {runPipeline} from "../lib/searchClient";
import {useApp} from "../context/AppContext";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout from "./technique-layout";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";

function FTS({query}){
    const {schema} = useApp();

    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params: {},
        filters: {}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    // The only search that runs as you type; its filters still wait for Apply.
    const {response, loading} = useSearch(
        signal => search(query,schema,applied,signal),
        {enabled: !!query, deps: [query, applied]}
    );

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                {Object.keys(config.params).length > 0
                    ? <SetParams loading={loading} config={config.params} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Text Search Params"/>
                    : <></>
                }
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply} label="Filter Text Search" description="Add search filters on metadata"/>
                <ApplyParams dirty={dirty} onApply={apply}/>
            </>}
        >
            <Results queryText={query} response={response} noResultsMsg={`No results. ${query == '' || !query ? 'Type something in the search box.' : ''}`}/>
        </TechniqueLayout>
    )
}

export default FTS;

async function search(query,schema,config,signal) {
    // CONFIGURATION PARAMETERS
    const k = 10

    const pipeline = [
        searchStage(query,schema,config),
        projectStage(schema),
        {$limit: k}
    ]
    return runPipeline(pipeline, {signal});
}
