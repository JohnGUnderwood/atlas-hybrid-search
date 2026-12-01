import { useEffect, useRef, useState } from "react";

// Lays out the cluster map in a Web Worker. `request` is {hitKey, alignKey, hits, labels,
// others, data}: hit embeddings and their clusters (see layoutHits), other embeddings, and
// whatever the caller needs back with the positions. `hitKey` must change whenever the
// hits or their clusters do; while it stays the same the hit layout is reused and only
// `others` are placed again. `alignKey` identifies the hits alone: a new layout of the
// same hits is turned to match the previous one. A newer request terminates a layout
// still running for an older one.
// Returns {layout: {data, hitPositions, others}, pending, error}; `layout` is the last
// finished one, which may be for an older request while `pending`.
function useLayout3d(request) {
    const [settled, setSettled] = useState({request: null, layout: null, error: null});
    const worker = useRef(null);
    const hitLayout = useRef({hitKey: null, alignKey: null, positions: null});

    useEffect(() => () => worker.current?.terminate(), []);

    useEffect(() => {
        if (!request || request.hits.length === 0) {
            return;
        }
        if (!worker.current) {
            worker.current = new Worker(new URL('../lib/layout3d.worker.js', import.meta.url));
        }
        const current = worker.current;
        let running = true;
        current.onmessage = ({data: reply}) => {
            running = false;
            if (reply.error) {
                setSettled(prev => ({...prev, request, error: reply.error}));
                return;
            }
            hitLayout.current = {hitKey: request.hitKey, alignKey: request.alignKey, positions: reply.hitPositions};
            setSettled({request, layout: {data: request.data, hitPositions: reply.hitPositions, others: reply.others}, error: null});
        };
        current.onerror = (event) => {
            running = false;
            setSettled(prev => ({...prev, request, error: event.message || 'The layout failed.'}));
        };
        const previous = hitLayout.current;
        current.postMessage({
            hits: request.hits,
            labels: request.labels,
            hitPositions: previous.hitKey === request.hitKey ? previous.positions : null,
            previousPositions: previous.alignKey === request.alignKey ? previous.positions : null,
            others: request.others
        });
        return () => {
            if (running) {
                current.terminate();
                worker.current = null;
            }
        };
    }, [request]);

    const pending = Boolean(request?.hits.length) && settled.request !== request;
    return {layout: settled.layout, pending, error: settled.error};
}

export default useLayout3d;
