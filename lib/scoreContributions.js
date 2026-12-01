// How much each fused pipeline contributed to a result's score, read from the
// scoreDetails returned by $scoreFusion / $rankFusion.
//
// What scoreDetails reports per input pipeline depends on the combination method:
// - rank ($rankFusion): rank (or "NA") and the pipeline weight; score = sum(weight / (60 + rank)).
// - avg: value is already multiplied by the pipeline weight; score = sum(value) / number of pipelines.
// - sum / max (weighted expression): value is unweighted; score = sum or max of (weight * value).
// A pipeline that did not return the document reports value 0 or rank "NA".

const RANK_CONSTANT = 60;

function numberOr0(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// Returns [{name, contribution, share}] in the order of `pipelines`, where share is
// the fraction of the result's score (0 when the score is 0).
function scoreContributions(result, {method, pipelines}) {
    const details = result.scoreDetails?.details || [];
    const detailsFor = name => details.find(d => d.inputPipelineName === name) || {};
    const score = numberOr0(result.score);

    let contributions;
    if (method === "rank") {
        contributions = pipelines.map(p => {
            const d = detailsFor(p.name);
            const weight = typeof d.weight === "number" ? d.weight : numberOr0(p.weight);
            return typeof d.rank === "number" && d.rank > 0 ? weight / (RANK_CONSTANT + d.rank) : 0;
        });
    } else if (method === "avg") {
        contributions = pipelines.map(p => numberOr0(detailsFor(p.name).value) / pipelines.length);
    } else {
        const weighted = pipelines.map(p => numberOr0(p.weight) * numberOr0(detailsFor(p.name).value));
        if (method === "max") {
            const best = Math.max(...weighted);
            const winners = weighted.filter(w => w === best).length;
            contributions = weighted.map(w => (best > 0 && w === best ? score / winners : 0));
        } else {
            contributions = weighted;
        }
    }

    return pipelines.map((p, i) => ({
        name: p.name,
        contribution: contributions[i],
        share: score > 0 ? contributions[i] / score : 0,
    }));
}

export { scoreContributions };
