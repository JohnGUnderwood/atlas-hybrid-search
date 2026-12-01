import Header from './head';
import RSF from './rsf';
import RRF from './rrf';
import FTS from './fts';
import VS from './vs';
import RerankFusion from './rerankFusion';
import SemanticBoosting from './semanticBoosting';
import Steering from './steering';
import Wormhole from './wormhole';
import {SearchInput} from '@leafygreen-ui/search-input';
import { useRef, useState } from 'react';
import Button from '@leafygreen-ui/button';
import { Tabs, Tab } from '@leafygreen-ui/tabs';
import AppBanner from './banner';
import { useToast } from '@leafygreen-ui/toast';
import { useApp } from '../context/AppContext';
import LoadingIndicator from './LoadingIndicator';
import JsonModal from './json-modal';
import { embed, getQueryCache } from '../lib/searchClient';

const Home = () => {
  const { pushToast } = useToast();
  // `query` follows the search box and drives only Fulltext Search. Every other tab
  // searches what was submitted with Enter or the Search button: Wormhole the text,
  // and the vector tabs the text together with its embedding.
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [vectorQuery, setVectorQuery] = useState({text: "", vector: null});
  const [selectedTab, setSelectedTab] = useState(0);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  const {indexes,sample} = useApp();

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      handleSearch();
    }
  }

  // Cache lookups and embeddings can resolve out of order when queries are
  // submitted in quick succession; only the latest submission may set the vector.
  const latestSearch = useRef(0);

  const handleSearch = () => {
    const terms = query;
    const alreadyShown = terms === submittedQuery && (!terms || (vectorQuery.text === terms && vectorQuery.vector));
    if(alreadyShown){
      return;
    }
    const searchId = ++latestSearch.current;
    const isLatest = () => latestSearch.current === searchId;
    setSubmittedQuery(terms);
    if(!terms){
      setVectorQuery({text: "", vector: null});
      setLoading(false);
      return;
    }
    setLoading(true);
    getQueryCache(terms)
      .then(resp => {
        if(!isLatest()) return;
        if(resp){
          pushToast({timeout:10000,variant:"note",title:"Vector Cache Hit",description:`Used cached embedding for ${terms}`});
          setVectorQuery({text: terms, vector: resp});
        }else{
          return embed(terms)
          .then(resp => {
            if(isLatest()){
              setVectorQuery({text: terms, vector: resp});
            }
          })
          .catch(error => {
            console.log(error);
            pushToast({timeout:10000,variant:"warning",title:"API Failure",description:`Failed to encode query using embedding model. ${error}`});
          });
        }
      })
      .catch(error => {
        console.log(error);
        pushToast({timeout:10000,variant:"warning",title:"API Failure",description:`Failed to access query cache. ${error}`});
      })
      .finally(() => {
        if(isLatest()){
          setLoading(false);
        }
      });
  }

  const handleQueryChange = (event) => {
    setQuery(event.target.value);
  };

  return (
    <>
    <Header/>
    <AppBanner heading="Atlas Hybrid Search Tester"></AppBanner>
    <div style={{display:"grid",gridTemplateColumns:"90% 120px",gap:"10px",alignItems:"start"}}>
      <div><SearchInput value={query} onChange={handleQueryChange} onKeyDown={(e)=>handleKeyPress(e)} aria-label="Search query" style={{marginBottom:"20px"}}></SearchInput></div>
      <div style={{maxWidth:"120px"}}><Button onClick={()=>handleSearch()} variant="primary">Search</Button></div>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"120px 120px",gap:"10px",alignItems:"start"}}>
      <div style={{maxWidth:"120px"}}><Button onClick={()=>setOpen("indexes")}>Show Index</Button></div>
      <div style={{maxWidth:"120px"}}><Button onClick={()=>setOpen("sample")}>Sample Doc</Button></div>
    </div>
    {loading?<LoadingIndicator/>:<></>}
    <Tabs style={{marginTop:"15px"}} aria-label="Search techniques" setSelected={setSelectedTab} selected={selectedTab}>
      <Tab name="About">
        <div style={{margin:"100px",marginTop:"50px"}}>
          <h1>About this application</h1>
          <p>This app helps you to test different strategies for combining lexical and vector search. You can find source code here: <a href="https://github.com/JohnGUnderwood/atlas-hybrid-search">https://github.com/JohnGUnderwood/atlas-hybrid-search</a></p>
          <h2>How to use</h2>
          <p>Use the Fulltext and Vector search tabs to test your query using just one or other approaches. Then use the other tabs to see how your query performs with different strategies. Have fun!</p>
          <p>Fulltext Search updates as you type. Every other tab searches when you press Enter or &apos;Search&apos;. Changes to a tab&apos;s parameters and filters take effect when you press &apos;Apply&apos; (or Enter in one of their text boxes), so you can adjust several at once without running a search for each.</p>
          <h2>Hybrid strategies</h2>
          <p>The app currently has six strategies: Relative Score Fusion, Reciprocal Rank Fusion, Semantic Boosting, Rerank Fusion, Steering with Feedback and Wormhole Vectors.</p>
          <h3>Relative Score Fusion (RSF)</h3>
          <p>RSF combines the scores from lexical and vector search using a weighted sum. This implementation of RSF uses a sigmoid function, 1/(1+exp(-x)), to normalize lexical and vector scores before combining them.</p>
          <h3>Reciprocal Rank Fusion (RRF)</h3>
          <p>RRF combines lexical and vectors search using a weighted sum of their reciprocal rank. The reciprocal ranks of a result is 1/rank in the result list.</p>
          <h3>Semantic Boosting</h3>
          <p>In this strategy we use vector search to retrieve a given number of results. We then perform lexical search but boosting the unique ids of the documents returned by the vector search. This done by matching on the _id field and using the vector score as the boost value. The vector score is additive to the overall text score of the document and can be weighted by the user.</p>
          <h3>Rerank Fusion</h3>
          <p>Rerank Fusion combines lexical and vector search using a reranker. We let the reranker decide the best results, ignoring all previous scoring.</p>
          <h3>Lexical Prefiltering for Vector Search</h3>
          <p>A powerful feature that allows you to filter vector search results based on lexical (text) matches before the vector search is performed. This can significantly improve search relevance and performance by:</p>
          <ul>
            <li>Reducing the candidate set for vector search to documents that match text criteria</li>
            <li>Combining the precision of keyword matching with the semantic understanding of vector search</li>
            <li>Enabling hybrid search workflows within a single query stage</li>
          </ul>
          <p>
            To use lexical prefiltering, simply enable the &quot;Enable lexical prefiltering for vector search&quot; checkbox in the vector search parameters. When enabled, the query text will be used to filter candidates before performing the vector search, ensuring results satisfy both semantic and lexical relevance criteria.
          </p>
          <h2>Reranking</h2>
          <h3>Rerank Results</h3>
          <p>When the application is run with a reranking model you can select to rerank the returned results from any of the retrieval strategies. This will send the result documents and query to the configued reranking model, which returns a new resorted result set.</p>
          <h3>Steering with Feedback</h3>
          <p>Steering with feedback allows you to provide positive and negative feedback on the results returned by the search. This feedback is then used to adjust the search parameters and improve the results.</p>
          <p>To use steering with feedback, simply click on the thumbs up or thumbs down icons next to each result. This will provide feedback to the system, which will be used to adjust the search parameters for future queries.</p>
          <p>Multiple steering methods can be selected. A &apos;late&apos; method which runs a vector search for each positive and negative example and uses $scoreFusion to combine the results with the main query. Two &apos;early&apos; methods which modify the query vector itself using either Linear Combination or Centroid Fusion.</p>
          <h3>Wormhole Vectors</h3>
          <p>Wormhole Vectors uses the lexical query to find documents, then searches with their meaning instead of the query&apos;s. It runs a text search, keeps the top hits that pass a score cutoff (relative to the top hit or absolute), and clusters the embeddings stored on those hits by cosine similarity. Clusters keep merging while they are at least as similar as the threshold, so the number of clusters follows from the results rather than being fixed up front.</p>
          <p>The top clusters, ranked by size or by average lexical score, each become a vector query: the normalised centroid of their embeddings. One cluster runs a single vector search; several are combined with $scoreFusion, optionally weighted by each cluster&apos;s share of the ranking metric. The query&apos;s own embedding is never used, so this tab searches as soon as you press Enter or &apos;Search&apos;, without waiting for the query to be embedded.</p>
          <p>A 3D cluster map above the results shows the hits laid out with t-SNE, guided so that each cluster&apos;s hits are drawn together, an ellipsoid around each cluster, and lines from each centroid to the results it found. Nearby points have similar embeddings; drag to rotate and scroll to zoom, or hide the map to skip the extra work.</p>
        </div>
      </Tab>
      <Tab name="Fulltext Search">
        <FTS query={query}/>
      </Tab>
      <Tab name="Vector Search">
        <VS query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Relative Score Fusion">
        <RSF query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Reciprocal Rank Fusion">
        <RRF query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Semantic Boosting">
        <SemanticBoosting query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Rerank Fusion">
        <RerankFusion query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Steering with Feedback">
        <Steering query={vectorQuery.text} queryVector={vectorQuery.vector}/>
      </Tab>
      <Tab name="Wormhole Vectors">
        <Wormhole query={submittedQuery}/>
      </Tab>
    </Tabs>
    <JsonModal open={open !== false} setOpen={setOpen} json={open == "indexes" ? indexes : open == "sample" ? sample : null}/>
    </>
  )
}

export default Home;