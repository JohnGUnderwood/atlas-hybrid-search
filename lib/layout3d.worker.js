import { layoutHits, placeInLayout, alignTo } from './layout3d';
// Runs the cluster map layout off the main thread.
// In: {hits, labels, hitPositions, previousPositions, others}, embeddings as arrays;
// labels as for layoutHits. hitPositions is null unless these hits were laid out with
// these labels before; previousPositions, a layout of the same hits with other labels
// (or null), is the orientation a new layout is turned to match.
// Out: {hitPositions, others} or {error}.

self.onmessage = ({data}) => {
    try {
        const hitPositions = data.hitPositions || alignTo(layoutHits(data.hits, data.labels), data.previousPositions);
        self.postMessage({hitPositions, others: placeInLayout(data.others, data.hits, hitPositions)});
    } catch (error) {
        self.postMessage({error: String(error)});
    }
};
