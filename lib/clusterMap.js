import { scoreContributions } from './scoreContributions';
import { fitToView, symmetricEigen } from './layout3d';
// Data for the Wormhole Vectors cluster map: what a search found (clusterMapInput) and
// the drawable scene once every point has a 3D position (buildScene).

const UNCLUSTERED_COLOR = '#889397';

const SHAPES = {hit: 0, centroid: 1, result: 2, hitAndResult: 3};
const SIZES = {hit: 0.05, centroid: 0.09, result: 0.06};
const ELLIPSOID_PADDING = 0.06;
const MIN_AXIS_RATIO = 0.35;

// `ranked` are the clusters listed in the sidebar, in the same order, and `centroids`
// the searched ones ({cluster, name, label, color, vector}).
function clusterMapInput({hits, ranked, centroids}) {
    const clusterOf = new Map();
    ranked.forEach((cluster, index) => cluster.members.forEach(member => clusterOf.set(member, index)));
    return {
        clusters: ranked.map(cluster => {
            const centroid = centroids.find(c => c.cluster === cluster);
            return {label: centroid ? centroid.label : 'Not searched', color: centroid ? centroid.color : null, size: cluster.size};
        }),
        hits: hits.map(hit => ({
            id: String(hit._id),
            title: hit.title,
            score: hit.score,
            embedding: hit.embedding,
            cluster: clusterOf.has(hit) ? clusterOf.get(hit) : null
        })),
        centroids: centroids.map(c => ({name: c.name, label: c.label, color: c.color, vector: c.vector, cluster: ranked.indexOf(c.cluster)}))
    };
}

function hexToRgb(hex) {
    const value = parseInt(hex.replace('#', ''), 16);
    return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255];
}

const percent = share => `${Math.round(share * 100)}%`;

// Each searched centroid's share of a result's score, as in the score breakdown bars.
function centroidShares(result, centroids, breakdown) {
    if (centroids.length === 1) {
        return [1];
    }
    if (!breakdown) {
        return centroids.map(() => 0);
    }
    const contributions = scoreContributions(result, breakdown);
    return centroids.map(c => contributions.find(x => x.name === c.name)?.share ?? 0);
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// An ellipsoid shaped like the members' spread and scaled to contain all of them, as its
// center and semi-axes (world-space vectors). Axes are at least MIN_AXIS_RATIO of the
// longest so clusters of two or three hits don't turn into needles or discs.
function enclosingEllipsoid(members) {
    const center = [0, 1, 2].map(axis => members.reduce((acc, p) => acc + p[axis], 0) / members.length);
    const offsets = members.map(p => p.map((x, axis) => x - center[axis]));
    const covariance = new Float64Array(9);
    offsets.forEach(o => {
        for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) covariance[r * 3 + c] += o[r] * o[c] / members.length;
    });
    const {values, vectors} = symmetricEigen(covariance, 3);
    const directions = [0, 1, 2].map(k => [vectors[k], vectors[3 + k], vectors[6 + k]]);
    const spread = values.map(v => Math.sqrt(Math.max(v, 0)));
    const widest = Math.max(...spread);
    const sigma = spread.map(s => Math.max(s, widest * MIN_AXIS_RATIO, 1e-9));
    const reach = Math.max(0, ...offsets.map(o => Math.hypot(...directions.map((d, k) => dot3(o, d) / sigma[k]))));
    return {center, axes: directions.map((d, k) => d.map(x => x * (reach * sigma[k] + ELLIPSOID_PADDING)))};
}

// `positions` holds layout positions for `input.hits`, `input.centroids` and, keyed by
// id, the results that are not hits. `results` are the displayed search results.
// Returns {points, ellipsoids, links, counts}; positions are scaled so the hits fit a unit sphere.
function buildScene({input, positions, results = [], breakdown = null}) {
    const view = fitToView(positions.hits);
    const place = view.apply;
    const clusterLabel = index => index === null ? 'In a cluster below min_cluster_size' : input.clusters[index].label;
    const clusterColor = index => index === null || !input.clusters[index].color ? UNCLUSTERED_COLOR : input.clusters[index].color;

    const hitIndex = new Map(input.hits.map((hit, i) => [hit.id, i]));
    const resultInfo = new Map();
    let unplaced = 0;
    results.forEach(result => {
        const id = String(result._id);
        const position = hitIndex.has(id) ? positions.hits[hitIndex.get(id)] : positions.results.get(id);
        if (!position) {
            unplaced += 1;
            return;
        }
        resultInfo.set(id, {result, position: place(position), shares: centroidShares(result, input.centroids, breakdown)});
    });
    const sharesText = shares => input.centroids
        .map((c, i) => ({label: c.label, share: shares[i]}))
        .filter(s => s.share > 0)
        .map(s => `${percent(s.share)} from ${s.label}`)
        .join(', ') || 'no centroid share';
    const mainColor = shares => {
        const best = shares.reduce((top, share, i) => share > shares[top] ? i : top, 0);
        return shares[best] > 0 ? input.centroids[best].color : UNCLUSTERED_COLOR;
    };

    const points = input.hits.map((hit, i) => {
        const info = resultInfo.get(hit.id);
        return {
            kind: info ? 'hitAndResult' : 'hit',
            shape: info ? SHAPES.hitAndResult : SHAPES.hit,
            position: place(positions.hits[i]),
            color: hexToRgb(clusterColor(hit.cluster)),
            size: SIZES.hit,
            title: hit.title,
            details: [
                `Lexical hit, score ${hit.score.toFixed(2)}`,
                clusterLabel(hit.cluster),
                ...(info ? [`Also a result: ${sharesText(info.shares)}`] : [])
            ]
        };
    });
    const centroidPositions = input.centroids.map((c, i) => place(positions.centroids[i]));
    input.centroids.forEach((c, i) => points.push({
        kind: 'centroid',
        shape: SHAPES.centroid,
        position: centroidPositions[i],
        color: hexToRgb(c.color),
        size: SIZES.centroid,
        title: `${c.label} centroid`,
        details: [`Vector query for the ${input.clusters[c.cluster].size} hits of ${c.label}`]
    }));
    resultInfo.forEach((info, id) => {
        if (hitIndex.has(id)) {
            return;
        }
        points.push({
            kind: 'result',
            shape: SHAPES.result,
            position: info.position,
            color: hexToRgb(mainColor(info.shares)),
            size: SIZES.result,
            title: info.result.title,
            details: [`Result, score ${Number(info.result.score).toFixed(3)}`, sharesText(info.shares)]
        });
    });

    const ellipsoids = input.clusters.map((cluster, index) => {
        const members = input.hits.map((hit, i) => hit.cluster === index ? place(positions.hits[i]) : null).filter(Boolean);
        return {...enclosingEllipsoid(members), color: hexToRgb(clusterColor(index)), alpha: cluster.color ? 0.16 : 0.07, label: cluster.label};
    });

    const links = [];
    resultInfo.forEach(info => {
        info.shares.forEach((share, i) => {
            if (share > 0) {
                links.push({from: centroidPositions[i], to: info.position, color: hexToRgb(input.centroids[i].color), alpha: 0.15 + 0.55 * share});
            }
        });
    });

    return {
        points,
        ellipsoids,
        links,
        counts: {
            hits: input.hits.length,
            clusters: input.clusters.length,
            centroids: input.centroids.length,
            results: resultInfo.size,
            unplacedResults: unplaced
        }
    };
}

export { clusterMapInput, buildScene, UNCLUSTERED_COLOR };
