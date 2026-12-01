import { describe, expect, it } from 'vitest';
import { clusterHits, rankClusters, clusterCentroid, rankingMetric } from './wormhole';

const hit = (id, score, embedding) => ({_id: id, score, embedding});
const ids = cluster => cluster.members.map(m => m._id);

// Two tight groups pointing along different axes, plus an outlier.
const hits = [
    hit('a1', 10, [1, 0.05, 0]),
    hit('b1', 9, [0, 1, 0.05]),
    hit('a2', 8, [1, 0.1, 0]),
    hit('b2', 7, [0.05, 1, 0]),
    hit('a3', 6, [1, 0, 0.1]),
    hit('c1', 5, [0, 0, 1]),
];

describe('clusterHits', () => {
    it('finds the groups without being told how many there are', () => {
        const clusters = clusterHits(hits, {threshold: 0.9});
        expect(clusters.map(ids)).toEqual([['a1', 'a2', 'a3'], ['b1', 'b2'], ['c1']]);
    });

    it('summarises each cluster', () => {
        const [a, b] = clusterHits(hits, {threshold: 0.9});
        expect(a.size).toBe(3);
        expect(a.avgScore).toBeCloseTo(8, 12);
        expect(b.avgScore).toBeCloseTo(8, 12);
    });

    it('keeps every hit apart above the highest similarity and merges everything at -1', () => {
        expect(clusterHits(hits, {threshold: 1.01})).toHaveLength(hits.length);
        expect(clusterHits(hits, {threshold: -1})).toHaveLength(1);
        expect(clusterHits(hits, {threshold: -1})[0].size).toBe(hits.length);
    });

    it('chains with single linkage but not with complete linkage', () => {
        // x-y and y-z are close, x-z are not: single linkage merges all three.
        const chain = [
            hit('x', 3, [1, 0]),
            hit('y', 2, [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)]),
            hit('z', 1, [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)]),
        ];
        const threshold = Math.cos(Math.PI / 8) - 1e-9;
        expect(clusterHits(chain, {threshold, linkage: 'single'}).map(ids)).toEqual([['x', 'y', 'z']]);
        expect(clusterHits(chain, {threshold, linkage: 'complete'})).toHaveLength(2);
    });

    it('handles empty and single-hit input', () => {
        expect(clusterHits([], {threshold: 0.5})).toEqual([]);
        expect(clusterHits([hits[0]], {threshold: 0.5}).map(ids)).toEqual([['a1']]);
    });

    it('rejects an unknown linkage', () => {
        expect(() => clusterHits(hits, {threshold: 0.5, linkage: 'ward'})).toThrow(/linkage/);
    });
});

describe('rankClusters', () => {
    const clusters = clusterHits(hits, {threshold: 0.9});

    it('ranks by member count', () => {
        expect(rankClusters(clusters, {method: 'count'}).map(ids)).toEqual([['a1', 'a2', 'a3'], ['b1', 'b2'], ['c1']]);
    });

    it('ranks by average lexical score, breaking ties by count', () => {
        const ranked = rankClusters([
            {members: [hits[5]], size: 1, avgScore: 5},
            {members: [hits[1]], size: 1, avgScore: 9},
            {members: [hits[0], hits[2]], size: 2, avgScore: 9},
        ], {method: 'avgScore'});
        expect(ranked.map(c => c.avgScore)).toEqual([9, 9, 5]);
        expect(ranked[0].size).toBe(2);
    });

    it('drops clusters below the minimum size', () => {
        expect(rankClusters(clusters, {method: 'count', minClusterSize: 2}).map(c => c.size)).toEqual([3, 2]);
        expect(rankClusters(clusters, {method: 'count', minClusterSize: 4})).toEqual([]);
    });

    it('does not reorder its input', () => {
        const before = clusters.map(ids);
        rankClusters(clusters, {method: 'avgScore'});
        expect(clusters.map(ids)).toEqual(before);
    });

    it('rejects an unknown ranking', () => {
        expect(() => rankClusters(clusters, {method: 'median'})).toThrow(/ranking/);
    });
});

describe('clusterCentroid', () => {
    it('is the unit-length mean of the member embeddings', () => {
        const centroid = clusterCentroid({members: [hit('p', 1, [2, 0]), hit('q', 1, [0, 2])]});
        expect(centroid[0]).toBeCloseTo(Math.SQRT1_2, 12);
        expect(centroid[1]).toBeCloseTo(Math.SQRT1_2, 12);
    });

    it('is unit length for real clusters', () => {
        clusterHits(hits, {threshold: 0.9}).forEach(cluster => {
            const centroid = clusterCentroid(cluster);
            expect(Math.hypot(...centroid)).toBeCloseTo(1, 12);
        });
    });

    it('is null when the embeddings cancel out', () => {
        expect(clusterCentroid({members: [hit('p', 1, [1, 0]), hit('q', 1, [-1, 0])]})).toBeNull();
    });

    it('does not mutate member embeddings', () => {
        const members = [hit('p', 1, [2, 0]), hit('q', 1, [0, 2])];
        clusterCentroid({members});
        expect(members.map(m => m.embedding)).toEqual([[2, 0], [0, 2]]);
    });
});

describe('rankingMetric', () => {
    it('returns the size or the average score', () => {
        const cluster = {size: 3, avgScore: 7.5};
        expect(rankingMetric(cluster, 'count')).toBe(3);
        expect(rankingMetric(cluster, 'avgScore')).toBe(7.5);
    });
});
