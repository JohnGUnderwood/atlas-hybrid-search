import { similarityMatrix, meanVector, normalize } from './vectorMath';
// Wormhole vectors: cluster the embeddings of the top lexical hits and use each
// cluster's centroid as a vector query, so the lexical query reaches documents
// that are semantically close to what it matched.

const LINKAGES = {
    // Mean similarity across all member pairs.
    average: similarities => similarities.reduce((acc, s) => acc + s, 0) / similarities.length,
    // Least similar pair: every member must be close to every other.
    complete: similarities => Math.min(...similarities),
    // Most similar pair: clusters chain through near neighbours.
    single: similarities => Math.max(...similarities),
};

function linkageSimilarity(matrix, a, b, linkage) {
    const similarities = [];
    a.forEach(i => b.forEach(j => similarities.push(matrix[i][j])));
    return linkage(similarities);
}

function summarize(members) {
    const scores = members.map(m => m.score);
    return {
        members: members,
        size: members.length,
        avgScore: scores.reduce((acc, s) => acc + s, 0) / members.length,
    };
}

// Agglomerative clustering of hits ({score, embedding, ...}) by cosine similarity.
// Clusters keep merging while their linkage similarity is at least `threshold`, so the
// number of clusters follows from the data. Members keep the order of `hits`; clusters
// are ordered by their best-ranked member.
function clusterHits(hits, {threshold, linkage = 'average'}) {
    if (!LINKAGES[linkage]) {
        throw new Error(`Unknown linkage '${linkage}'`);
    }
    const matrix = similarityMatrix(hits.map(hit => hit.embedding));
    let groups = hits.map((_, i) => [i]);

    while (groups.length > 1) {
        let best = {similarity: -Infinity, a: -1, b: -1};
        for (let a = 0; a < groups.length; a += 1) {
            for (let b = a + 1; b < groups.length; b += 1) {
                const similarity = linkageSimilarity(matrix, groups[a], groups[b], LINKAGES[linkage]);
                if (similarity > best.similarity) {
                    best = {similarity, a, b};
                }
            }
        }
        if (best.similarity < threshold) {
            break;
        }
        const merged = [...groups[best.a], ...groups[best.b]].sort((x, y) => x - y);
        groups = groups.filter((_, i) => i !== best.a && i !== best.b);
        groups.push(merged);
        groups.sort((x, y) => x[0] - y[0]);
    }

    return groups.map(group => summarize(group.map(i => hits[i])));
}

const RANKINGS = {
    count: (a, b) => b.size - a.size || b.avgScore - a.avgScore,
    avgScore: (a, b) => b.avgScore - a.avgScore || b.size - a.size,
};

// Clusters with at least `minClusterSize` members, best first by member count or
// average lexical score (the other metric breaks ties, then the original order).
function rankClusters(clusters, {method = 'count', minClusterSize = 1} = {}) {
    if (!RANKINGS[method]) {
        throw new Error(`Unknown cluster ranking '${method}'`);
    }
    return clusters
        .filter(cluster => cluster.size >= minClusterSize)
        .map((cluster, index) => ({cluster, index}))
        .sort((x, y) => RANKINGS[method](x.cluster, y.cluster) || x.index - y.index)
        .map(({cluster}) => cluster);
}

// Unit-length mean of the members' embeddings, or null when they cancel out.
function clusterCentroid(cluster) {
    const mean = meanVector(cluster.members.map(member => member.embedding));
    return mean ? normalize(mean) : null;
}

// The ranking metric of a cluster: its member count or its average lexical score.
function rankingMetric(cluster, method) {
    return method === 'avgScore' ? cluster.avgScore : cluster.size;
}

export { clusterHits, rankClusters, clusterCentroid, rankingMetric };
