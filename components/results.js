// React Packages
import { useState, useEffect, useRef } from "react";

// LeafyGreen UI
import {SearchResult} from '@leafygreen-ui/search-input';
import { Subtitle, Description, } from '@leafygreen-ui/typography';
import Card from '@leafygreen-ui/card';
import { palette } from '@leafygreen-ui/palette';
import Button from '@leafygreen-ui/button';
import Banner from '@leafygreen-ui/banner'
import Checkbox from '@leafygreen-ui/checkbox';
import { useToast } from '@leafygreen-ui/toast';
import Icon from '@leafygreen-ui/icon';
import TextInput from '@leafygreen-ui/text-input';

// App Components
import HybridScore from "./hybrid-score";
import JsonModal from "./json-modal";
import { useApp } from '../context/AppContext';
import createHighlighting from "../lib/highlighting";
import { rerankStages, rerankPaths } from "../lib/pipelineStages";
import { runPipeline, rerankDocuments, isCancel } from "../lib/searchClient";
import styles from "./shared.module.css";


const Bulb = () => <svg style={{width:"16px",flexShrink:0}} xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 16 16" role="img" aria-label="Bulb Icon"><path fill="currentColor" d="M12.331 8.5a5 5 0 1 0-8.612.086L5.408 11.5a1 1 0 0 0 .866.499H6.5V6a1.5 1.5 0 1 1 3 0v6h.224a1 1 0 0 0 .863-.496L12.34 8.5h-.009Z"></path><path fill="currentColor" d="M7.5 6v6h1V6a.5.5 0 0 0-1 0ZM10 14v-1H6v1a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1Z"></path></svg>;

function annotateRerankMovement(baseResults, rerankedResults) {
    const baseIndexes = new Map(baseResults.map((result, index) => [String(result._id), index]));
    return rerankedResults.map((result, index) => {
        const baseIndex = baseIndexes.get(String(result._id));
        let reranked = 'not reranked';
        if (baseIndex > index) {
            reranked = 'moved up';
        } else if (baseIndex < index) {
            reranked = 'moved down';
        }
        return {...result, reranked};
    });
}

// A response with `scoreBreakdown` ({method, pipelines}) shows each fused pipeline's share of the score.
function Results({queryText,response,msg,noResultsMsg,rerankOpt=true,feedback=null,setFeedback=null}){
    const [open, setOpen] = useState(false);
    const time = response? response.time : null;
    const {model,schema} = useApp();
    const [rerank, setRerank] = useState(false);
    const [rerankText, setRerankText] = useState(queryText || '');
    // Reranked results are kept, with the text they were reranked for, until the response changes,
    // so toggling the reranker doesn't call the API again unless the text was edited.
    const [reranked, setReranked] = useState(null);
    const [prevResponse, setPrevResponse] = useState(response);
    const rerankController = useRef(null);
    const { pushToast } = useToast();

    if(response !== prevResponse){
        setPrevResponse(response);
        setReranked(null);
        setRerank(false);
        setRerankText(queryText || '');
    }

    useEffect(() => {
        return () => rerankController.current?.abort();
    }, [response]);

    const runRerank = (text) => {
        rerankController.current?.abort();
        if(!(response?.results.length > 0 && queryText)){
            return;
        }
        const controller = new AbortController();
        rerankController.current = controller;
        const baseResults = response.results;
        const rerankRequest = model?.reranking?.provider === 'native'
            ? runPipeline(
                [...response.query, ...rerankStages(text, rerankPaths(schema), model.reranking.model, baseResults.length)],
                {signal: controller.signal}
            ).then(resp => ({results: resp.results, query: resp.query}))
            : rerankDocuments(baseResults, text, {signal: controller.signal})
                .then(resp => ({results: resp.results, query: null}));

        rerankRequest
            .then(resp => {
                if (controller.signal.aborted) return;
                setReranked({text, results: annotateRerankMovement(baseResults, resp.results), query: resp.query});
            })
            .catch(error => {
                if (controller.signal.aborted || isCancel(error)) return;
                console.log(error);
                setRerank(false);
                pushToast({timeout:10000,variant:"warning",title:"API Failure",description:`Reranking failed. ${error}`});
            });
    };

    const toggleRerank = () => {
        const enabled = !rerank;
        setRerank(enabled);
        if(enabled && reranked?.text !== rerankText){
            runRerank(rerankText);
        }else if(!enabled){
            rerankController.current?.abort();
        }
    };

    const rerankOnEnter = (event) => {
        if(event.key === 'Enter' && rerank && reranked?.text !== rerankText){
            runRerank(rerankText);
        }
    };

    const results = rerank && reranked ? reranked.results : response?.results;
    const displayedQuery = rerank && reranked?.query ? reranked.query : response?.query;

    //If feedback is selected we give option to thumbs up/down each result and store their ids in positive/negative arrays
    //These can then be used for steering the next query
    const Vote = ({ vote, ...props }) => {
        const clicked = {
            positive: feedback.positive.some(v => v.id === vote.id),
            negative: feedback.negative.some(v => v.id === vote.id)
        };
        return (
            <>
            <Icon 
                glyph="ThumbsUp"
                style={{ color: clicked.positive ? palette.green.base : undefined, cursor: "pointer" }}
                onClick={() => {
                    setFeedback(prev => {
                        if (clicked.positive) {
                            return {
                                ...prev,
                                positive: prev.positive.filter(_v => _v.id !== vote.id)
                            };
                        } else {
                            return {
                                ...prev,
                                positive: [...prev.positive, vote],
                                negative: prev.negative.filter(_v => _v.id !== vote.id)
                            };
                        }
                    });
                }}
                {...props}
            />
            {" "}
            <Icon
                glyph="ThumbsDown"
                style={{ color: clicked.negative ? palette.red.base : undefined, cursor: "pointer" }}
                onClick={() => {
                    setFeedback(prev => {
                        if (clicked.negative) {
                            return {
                                ...prev,
                                negative: prev.negative.filter(_v => _v.id !== vote.id)
                            };
                        } else {
                            return {
                                ...prev,
                                negative: [...prev.negative, vote],
                                positive: prev.positive.filter(_v => _v.id !== vote.id)
                            };
                        }
                    });
                }}
                {...props}
            />
            </>
        );
    };

    return (
        <div>
        {
        results && results.length > 0 ?
            <div style={{paddingLeft:"40px",paddingRight:"40px"}}>
                <div style={{paddingTop:"25px"}}>
                    <div className={styles.rerankToolbar}>
                        {(model?.reranking?.provider && rerankOpt)? <div className={styles.rerankOptions}>
                            <Checkbox checked={rerank} bold={true} label={"Use Reranker"} onChange={toggleRerank}/>
                            <div className={styles.rerankQueryRow}>
                                <label
                                    id="rerank-query-label"
                                    htmlFor="rerank-query"
                                    style={{ fontSize: "12px", whiteSpace: "nowrap" }}
                                >
                                    Reranking Query (Enter to rerank)
                                </label>
                                <TextInput
                                    id="rerank-query"
                                    className={styles.rerankQueryInput}
                                    aria-labelledby="rerank-query-label"
                                    value={rerankText}
                                    onChange={(event) => setRerankText(event.target.value)}
                                    onKeyDown={rerankOnEnter}
                                />
                            </div>
                        </div> : <></>}
                        <div style={{padding:"4px 16px"}}><span style={{borderRadius:"5px",backgroundColor:palette.blue.light3, padding:"2px 4px", float:"left"}}><em>{msg? `${msg}, query took ${time}ms`:`query took ${time}ms`}</em></span></div>
                        <div style={{padding:"4px 16px"}}><Button style={{float:"right"}} onClick={()=>setOpen(true)} variant="default">Show Query</Button></div>
                    </div>
                    {
                    results && results.length > 0
                    ?
                    <div>
                        {results.map(r => (
                            <SearchResult key={r._id}>
                                <Card>
                                    <Subtitle key={`${r._id}title`} style={{paddingBottom:"5px"}}>
                                        {r.title }
                                        {feedback ? <>{" "}<Vote vote={{id:r._id,label:r.title}} /></> : <></>}
                                    </Subtitle>
                                    <div style={{display:"grid",gridTemplateColumns:"60px 90%",gap:"5px",alignItems:"start"}}>
                                        <img src={r.image} alt={r.title || ""} style={{maxHeight:"75px",maxWidth:"60px"}} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}/>
                                        <div>
                                            <Description key={`${r._id}desc`}>
                                                {r.highlights?.length > 0
                                                    ?
                                                    <span dangerouslySetInnerHTML={createHighlighting(r.highlights,`${schema.descriptionField}`,r.description)} />
                                                    : 
                                                    r.description
                                                }
                                            </Description>
                                            {Object.keys(r).filter(k => !["_id","fts_score","vs_score","score","title","image","description","boost","highlights","vectorScore","rerank_score","reranked","scoreDetails"].includes(k)).map(k => (
                                                Array.isArray(r[k])
                                                ? (<p key={`${r._id}${k}`}>{k} : <span style={{fontWeight:"normal"}}>{r[k].join(", ")}</span></p>)
                                                : (<p key={`${r._id}${k}`}>{k} : <span style={{fontWeight:"normal"}}>{r[k]}</span></p>)
                                                
                                            ))}
                                            {response?.scoreBreakdown && r.scoreDetails ?
                                                <HybridScore result={r} breakdown={response.scoreBreakdown} key={`${r._id}scores`}/>
                                            :<p key={`${r._id}score`}>score : <span style={{fontWeight:"normal"}}>{r.score}</span></p>
                                            }
                                            {r.boost? <Banner style={{margin:"10px"}} variant="warning" image={<Bulb/>}>Semantically Boosted Result</Banner> : <></>}
                                            {r.reranked? <Banner style={{margin:"10px"}} variant="info">{`${r.reranked}`.toUpperCase()} (score: {r.rerank_score})</Banner> : <></>}
                                        </div>
                                    </div>
                                </Card>
                            </SearchResult>
                        ))}
                    </div>
                    :
                    <></>
                    }
                </div>
                <JsonModal open={open} setOpen={setOpen} title="MongoDB Aggregation Pipeline" json={displayedQuery}/>
            </div>
        :
            <div style={{padding:"16px 16px"}}><Banner variant="warning">{noResultsMsg}</Banner></div>
        }</div>
    )
}

export default Results;