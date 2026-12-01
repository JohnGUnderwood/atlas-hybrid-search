// Steering Vectors with Feedback
import { useState, useId } from "react";

// LeafyGreen
import { Chip } from "@leafygreen-ui/chip";
import { useToast } from '@leafygreen-ui/toast';
import Icon from '@leafygreen-ui/icon';
import TextInput from '@leafygreen-ui/text-input';

// App Components
import Results from "./results"
import SetParams from "./set-params";
import {useApp} from "../context/AppContext";
import { lcpFusion, centroidFusion } from "../lib/earlyFusion";
import {vectorSearchStage,vectorProjectStage,fusionStages} from "../lib/pipelineStages";
import {runPipeline,embed,getDocuments} from "../lib/searchClient";
import {limitParam,numCandidatesParam,pickParams} from "../lib/params";
import useSearch from "../hooks/useSearch";
import useAppliedConfig from "../hooks/useAppliedConfig";
import TechniqueLayout, {NEEDS_VECTOR_MSG} from "./technique-layout";
import FilterFields from "./filter-fields";
import ApplyParams from "./apply-params";
import styles from "./shared.module.css";

const SEARCH_PARAMS = ['limit','numCandidates'];
const FEEDBACK_PARAMS = ['positiveWeight','negativeWeight','fusionMethod'];

function VoteList({feedback, setFeedback}){
    return (
        <>
            {feedback.positive.length > 0 ? <><br/></> : null}
            {feedback.positive.map(vote => (<Chip baseFontSize={16} label={`${vote.label}`} variant="green" key={vote.id} style={{ marginRight: "4px" }} onDismiss={() => setFeedback(prev => ({...prev, positive: prev.positive.filter(_v => _v.id !== vote.id)}))}/>))}
            {feedback.positive.length > 0 && feedback.negative.length > 0 ? <><br/><br/></> : null}
            {feedback.negative.map(vote => (<Chip baseFontSize={16} label={`${vote.label}`} variant="red" key={vote.id} style={{ marginRight: "4px" }} onDismiss={() => setFeedback(prev => ({...prev, negative: prev.negative.filter(_v => _v.id !== vote.id)}))}/>))}
        </>
    );
}

function Steering({query,queryVector}){
    const { pushToast } = useToast();
    const {schema} = useApp();
    // CONFIGURATION PARAMETERS
    const defaultConfig = {
        params:{
            limit : limitParam(),
            numCandidates : numCandidatesParam(),
            positiveWeight : {type:"range",val:1.0,range:[0.1,1.0],step:0.1,comment:"Weighting for positive feedback"},
            negativeWeight : {type:"range",val:1.0,range:[0.1,1.0],step:0.1,comment:"Weighting for negative feedback"},
            fusionMethod : {type:"multi",val:"score (late)",options:["score (late)","centroid (early)","lcp (early)"],comment:"Fusion method to use"}
        },
        filters:{}
    }
    const {config, setConfig, applied, apply, reset, dirty} = useAppliedConfig(defaultConfig);

    const [feedback, setFeedback] = useState({positive:[],negative:[]});
    const [steeringText, setSteeringText] = useState("");
    const steeringHeadingId = useId();

    const addTextFeedback = async (type) => {
        const text = steeringText.trim();
        if(!text) return;
        try{
            const embedding = await embed(text, { cache: false });
            setFeedback(prev => ({
                ...prev,
                [type]: [...prev[type], { id: `text_${Date.now()}_${Math.random().toString(36).slice(2,8)}`, label: text, embedding: embedding }]
            }));
            setSteeringText("");
        }catch(error){
            pushToast({timeout:10000,variant:"warning",title:"Embedding Failure",description:`Steering text embedding failed. ${error}`});
        }
    }

    const {response, loading} = useSearch(
        signal => search(query,queryVector,schema,applied,feedback,signal),
        {enabled: !!queryVector, deps: [queryVector, applied, feedback.positive, feedback.negative]}
    );

    return (
        <TechniqueLayout
            loading={loading}
            sidebar={<>
                <SetParams loading={loading} config={pickParams(config.params, SEARCH_PARAMS)} query={query} resetConfig={reset} setConfig={setConfig} onApply={apply} heading="Vector Search Params"/>
                <FilterFields query={query} schema={schema} config={config} setConfig={setConfig} onApply={apply}/>
                <h2 id={steeringHeadingId}>Steering Feedback</h2>
                <div className={styles.steeringRow}>
                    <TextInput
                        className={styles.steeringLgInput}
                        aria-labelledby={steeringHeadingId}
                        value={steeringText}
                        onChange={(e) => setSteeringText(e.target.value)}
                        placeholder="Add free-text steering"
                        sizeVariant="small"
                    />
                    <div className={styles.steeringIcons}>
                        <Icon glyph="ThumbsUp" role="button" title="Add positive steering text" style={{cursor:"pointer",color:"#00684A"}} onClick={() => addTextFeedback('positive')} />
                        <Icon glyph="ThumbsDown" role="button" title="Add negative steering text" style={{cursor:"pointer",color:"#B45A3C"}} onClick={() => addTextFeedback('negative')} />
                    </div>
                </div>
                
                {feedback.positive.length > 0 || feedback.negative.length > 0 ? 
                    <>
                        <VoteList feedback={feedback} setFeedback={setFeedback} />
                        <br/>
                        <SetParams loading={loading} config={pickParams(config.params, FEEDBACK_PARAMS)} setConfig={setConfig} onApply={apply} heading=""/>
                    </>
                    : <></>
                }
                <ApplyParams dirty={dirty} onApply={apply}/>
            </>}
        >
            <Results feedback={feedback} setFeedback={setFeedback} queryText={query} response={response} msg={"numCandidates: "+(applied.params.numCandidates.val)} noResultsMsg={NEEDS_VECTOR_MSG}/>
        </TechniqueLayout>
    )
}

export default Steering;

async function getSteeringVectors(feedback,schema,signal){
    const positiveTextVectors = feedback.positive.filter(f => f.embedding).map(f => ({ _id: f.id, embedding: f.embedding }));
    const negativeTextVectors = feedback.negative.filter(f => f.embedding).map(f => ({ _id: f.id, embedding: f.embedding }));
    const positiveIds = feedback.positive.filter(f => !f.embedding).map(f => f.id);
    const negativeIds = feedback.negative.filter(f => !f.embedding).map(f => f.id);
    const projection = {embedding:`$${schema.vectorField}`};
    const positiveVectors = positiveIds.length > 0? await getDocuments(positiveIds, projection, {signal}) : [];
    const negativeVectors = negativeIds.length > 0? await getDocuments(negativeIds, projection, {signal}) : [];

    return {
        positive: [...positiveVectors, ...positiveTextVectors],
        negative: [...negativeVectors, ...negativeTextVectors]
    }
}

async function search(query,queryVector,schema,config,feedback,signal) {
    const fusionMethod = config.params.fusionMethod.val;
    if(!fusionMethod || (feedback.positive.length == 0 && feedback.negative.length == 0)){
        // If there's no feedback default to standard vector search
        return runPipeline([vectorSearchStage(queryVector, schema, config), vectorProjectStage(schema)], {signal});
    }

    const steering = await getSteeringVectors(feedback,schema,signal);
    if(fusionMethod == "score (late)"){
        // For late score fusion every feedback vector runs its own vector search, with the same filters,
        // and $scoreFusion adds the weighted steering scores to the query score
        const pipelines = {query: [vectorSearchStage(queryVector, schema, config)]};
        steering.positive.forEach(v => {
            pipelines[`positive_${v._id}`] = [vectorSearchStage(v.embedding, schema, config)];
        });
        steering.negative.forEach(v => {
            pipelines[`negative_${v._id}`] = [vectorSearchStage(v.embedding, schema, config)];
        });
        const combination = {
            method:"expression",
            expression: {
                $add: [
                    "$$query", 1,
                    ...steering.positive.map(_v => ({$multiply: [`$$positive_${_v._id}`, config.params.positiveWeight.val]})),
                    ...steering.negative.map(_v => ({$multiply: [`$$negative_${_v._id}`, -config.params.negativeWeight.val]}))
                ]
            }
        };
        return runPipeline([
            ...fusionStages(pipelines, schema, {normalization: "none", combination}),
            {$limit: config.params.limit.val}
        ], {signal});
    }

    // For early fusion we modify the query vector itself
    let fusedVector;
    if(fusionMethod == "lcp (early)"){
        // Using Linear Combination with Projection
        fusedVector = lcpFusion(queryVector, steering.positive.map(v => v.embedding), steering.negative.map(v => v.embedding), config.params.positiveWeight.val, config.params.negativeWeight.val);
    }
    else if(fusionMethod == "centroid (early)"){
        // Using Centroid geometry
        fusedVector = centroidFusion(queryVector, steering.positive.map(v => v.embedding), steering.negative.map(v => v.embedding), config.params.positiveWeight.val, config.params.negativeWeight.val);
    }
    return runPipeline([vectorSearchStage(fusedVector, schema, config), vectorProjectStage(schema)], {signal});
}
