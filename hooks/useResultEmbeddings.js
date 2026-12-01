import { useEffect, useRef, useState } from "react";
import { useToast } from '@leafygreen-ui/toast';
import { getDocuments, isCancel } from "../lib/searchClient";
import { arrayFieldOrRemove } from "../lib/pipelineStages";

const NO_EMBEDDINGS = new Map();

// Fetches the embeddings of the documents with `ids` while `enabled`, as a Map of id to
// embedding; documents whose embedding isn't an array are left out. A request is aborted
// when the ids change or `enabled` turns off, and the ids last fetched aren't fetched again.
// Returns {embeddings, loading, failed}; `embeddings` is null until the current ids are fetched.
function useResultEmbeddings(ids, schema, {enabled}) {
    const { pushToast } = useToast();
    const key = JSON.stringify(ids);
    const [fetched, setFetched] = useState({key: null, embeddings: null, failed: false});
    const fetchedKey = useRef(null);
    const none = ids.length === 0;

    useEffect(() => {
        if (!enabled || none || fetchedKey.current === key) {
            return;
        }
        const controller = new AbortController();
        getDocuments(JSON.parse(key), {embedding: arrayFieldOrRemove(schema.vectorField)}, {signal: controller.signal})
        .then(documents => {
            fetchedKey.current = key;
            setFetched({key, embeddings: new Map(documents.filter(d => Array.isArray(d.embedding)).map(d => [String(d._id), d.embedding])), failed: false});
        })
        .catch(error => {
            if (isCancel(error)) {
                return;
            }
            console.log(error);
            fetchedKey.current = key;
            setFetched({key, embeddings: new Map(), failed: true});
            pushToast({timeout:10000,variant:"warning",title:"API Failure",description:`Loading the result embeddings for the cluster map failed. ${error}`});
        });
        return () => controller.abort();
    },[enabled, none, key, schema.vectorField, pushToast]);

    if (none) {
        return {embeddings: NO_EMBEDDINGS, loading: false, failed: false};
    }
    const current = fetched.key === key;
    return {
        embeddings: current ? fetched.embeddings : null,
        loading: enabled && !current,
        failed: current && fetched.failed
    };
}

export default useResultEmbeddings;
