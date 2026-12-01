import { useEffect, useMemo, useState } from "react";
import { useToast } from '@leafygreen-ui/toast';
import { isCancel } from "../lib/searchClient";

const sameDeps = (a, b) => a !== null && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

// Runs a technique's search whenever `deps` change, cancelling the previous run.
// `searchFn(signal)` resolves to the response passed to <Results>; while `enabled`
// is false the results are emptied instead.
function useSearch(searchFn, {enabled, deps}) {
    const { pushToast } = useToast();
    const key = [enabled, ...deps];
    const [settled, setSettled] = useState({key: null, response: null});
    const emptied = useMemo(() => ({...settled.response, results: []}), [settled.response]);

    useEffect(() => {
        if(!enabled){
            return;
        }

        const controller = new AbortController();
        let active = true;
        searchFn(controller.signal)
        .then(result => {
            if(active){
                setSettled({key, response: result});
            }
        })
        .catch(error => {
            if(!active || isCancel(error)){
                return;
            }
            console.log(error);
            setSettled(prev => ({key, response: prev.response}));
            pushToast({timeout:10000,variant:"warning",title:"API Failure",description:`Search query failed. ${error}`});
        });

        return () => {
            active = false;
            controller.abort();
        };
    // searchFn is a fresh closure every render; the caller lists what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    },[enabled, ...deps]);

    if(!enabled){
        return {response: emptied, loading: false};
    }
    return {response: settled.response, loading: !sameDeps(settled.key, key)};
}

export default useSearch;
