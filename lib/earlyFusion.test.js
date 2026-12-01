import { describe, expect, it } from 'vitest';
import { centroidFusion, lcpFusion } from './earlyFusion';

// Independent reference implementations of the steering formulas, used to pin behaviour.
const add = (a, b) => a.map((x, i) => x + b[i]);
const scale = (a, s) => a.map(x => x * s);
const dot = (a, b) => a.reduce((acc, x, i) => acc + x * b[i], 0);
const unit = a => scale(a, 1 / Math.sqrt(dot(a, a)));
const sum = (vectors, dim) => vectors.reduce(add, new Array(dim).fill(0));
const project = (v, onto) => scale(onto, dot(v, onto) / dot(onto, onto));

const query = [1, 0, 0, 0];
const positives = [[0, 1, 0, 0], [0.5, 0.5, 0.5, 0]];
const negatives = [[0, 0, 0, 1]];

describe('centroidFusion', () => {
    it('returns the normalised weighted sum of query, positives and negatives', () => {
        const expected = unit(add(add(query, scale(sum(positives, 4), 0.8)), scale(sum(negatives, 4), -0.5)));
        const actual = centroidFusion(query, positives, negatives, 0.8, 0.5);
        actual.forEach((x, i) => expect(x).toBeCloseTo(expected[i], 12));
    });

    it('returns the normalised query when there is no feedback', () => {
        const fused = centroidFusion([3, 4], [], [], 1, 1);
        expect(fused[0]).toBeCloseTo(0.6, 12);
        expect(fused[1]).toBeCloseTo(0.8, 12);
    });

    it('handles positive-only and negative-only feedback', () => {
        const pos = centroidFusion(query, [positives[0]], [], 1, 1);
        unit([1, 1, 0, 0]).forEach((x, i) => expect(pos[i]).toBeCloseTo(x, 12));
        const neg = centroidFusion(query, [], negatives, 1, 1);
        unit([1, 0, 0, -1]).forEach((x, i) => expect(neg[i]).toBeCloseTo(x, 12));
    });

    it('does not mutate its inputs', () => {
        const q = [...query], p = positives.map(v => [...v]), n = negatives.map(v => [...v]);
        centroidFusion(q, p, n, 0.7, 0.3);
        expect(q).toEqual(query);
        expect(p).toEqual(positives);
        expect(n).toEqual(negatives);
    });
});

describe('lcpFusion', () => {
    it('adds orthogonal positive components and removes negative projections', () => {
        const positivePart = sum(positives.map(p => scale(add(p, scale(project(p, query), -1)), 0.8)), 4);
        const negativePart = sum(negatives.map(n => scale(project(query, n), 0.5)), 4);
        const expected = unit(add(query, add(positivePart, scale(negativePart, -1))));
        const actual = lcpFusion(query, positives, negatives, 0.8, 0.5);
        actual.forEach((x, i) => expect(x).toBeCloseTo(expected[i], 12));
    });

    it('returns the normalised query when there is no feedback', () => {
        const fused = lcpFusion([3, 4], [], [], 1, 1);
        expect(fused[0]).toBeCloseTo(0.6, 12);
        expect(fused[1]).toBeCloseTo(0.8, 12);
    });

    it('removes the component of the query that points towards a negative example with no positives', () => {
        const fused = lcpFusion([1, 1], [], [[0, 1]], 1, 1);
        expect(fused[0]).toBeCloseTo(1, 12);
        expect(fused[1]).toBeCloseTo(0, 12);
    });

    it('does not mutate its inputs', () => {
        const q = [...query], p = positives.map(v => [...v]), n = negatives.map(v => [...v]);
        lcpFusion(q, p, n, 0.7, 0.3);
        expect(q).toEqual(query);
        expect(p).toEqual(positives);
        expect(n).toEqual(negatives);
    });
});
