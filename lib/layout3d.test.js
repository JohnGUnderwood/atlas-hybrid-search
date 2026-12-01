import { describe, expect, it } from 'vitest';
import { layoutHits, alignTo, fitToView } from './layout3d';

// Deterministic pseudo-random numbers in [-0.5, 0.5).
function random(seed) {
    let state = seed;
    return () => (state = (state * 16807) % 2147483647) / 2147483647 - 0.5;
}

// Two groups of 15 embeddings in 16 dimensions whose spread makes them overlap.
const next = random(11);
const centers = [0, 1].map(() => Array.from({length: 16}, next));
const embeddings = Array.from({length: 30}, (_, i) => centers[i % 2].map(x => x + next() * 1.5));
const labels = embeddings.map((_, i) => i % 2);

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// Mean distance within the groups over the mean distance between them.
function groupTightness(positions) {
    const within = [], between = [];
    positions.forEach((a, i) => positions.forEach((b, j) => {
        if (i < j) (labels[i] === labels[j] ? within : between).push(distance(a, b));
    }));
    const mean = xs => xs.reduce((acc, x) => acc + x, 0) / xs.length;
    return mean(within) / mean(between);
}

describe('layoutHits', () => {
    it('gives the same layout for the same hits and clusters', () => {
        expect(layoutHits(embeddings, labels)).toEqual(layoutHits(embeddings, labels));
    });

    it('is unguided when no hit is in a cluster', () => {
        expect(layoutHits(embeddings, embeddings.map(() => null))).toEqual(layoutHits(embeddings));
    });

    it('draws the hits of each cluster closer together', () => {
        const unguided = groupTightness(layoutHits(embeddings));
        const guided = groupTightness(layoutHits(embeddings, labels));
        expect(guided).toBeLessThan(unguided * 0.8);
    });

    it('places one or two hits without t-SNE', () => {
        expect(layoutHits([[1, 0]])).toEqual([[0, 0, 0]]);
        expect(layoutHits([[1, 0], [0, 1]], [0, 0])).toEqual([[-0.5, 0, 0], [0.5, 0, 0]]);
    });
});

describe('alignTo', () => {
    const reference = layoutHits(embeddings);
    // The reference rotated 0.7 radians about z, mirrored in x and shifted.
    const turned = reference.map(([x, y, z]) => [
        -(Math.cos(0.7) * x - Math.sin(0.7) * y) + 3,
        Math.sin(0.7) * x + Math.cos(0.7) * y - 1,
        z + 2
    ]);

    it('turns a rotated, mirrored and shifted copy back onto the reference', () => {
        alignTo(turned, reference).forEach((p, i) => p.forEach((x, c) => expect(x).toBeCloseTo(reference[i][c], 9)));
    });

    it('keeps the distances between hits', () => {
        const guided = layoutHits(embeddings, labels);
        const aligned = alignTo(guided, reference);
        guided.forEach((a, i) => guided.forEach((b, j) => expect(distance(aligned[i], aligned[j])).toBeCloseTo(distance(a, b), 9)));
    });

    it('leaves positions as they are without a matching reference', () => {
        expect(alignTo(turned, null)).toBe(turned);
        expect(alignTo(turned, reference.slice(1))).toBe(turned);
    });
});

describe('fitToView', () => {
    // 20 hits on a sphere of radius 2 around (5, 5, 5), plus outliers at distance 10 and 20.
    const ring = Array.from({length: 20}, (_, i) => {
        const angle = (i / 20) * 2 * Math.PI;
        return [5 + 2 * Math.cos(angle), 5 + 2 * Math.sin(angle), 5 + (i % 2 ? 0.5 : -0.5)];
    });
    const center = [0, 1, 2].map(c => ring.reduce((acc, p) => acc + p[c], 0) / ring.length);
    const outliers = [[center[0] + 10, center[1], center[2]], [center[0], center[1] - 20, center[2]]];
    const view = fitToView([...ring, ...outliers]);
    const length = p => Math.hypot(...p);

    it('scales the bulk of the hits proportionally', () => {
        const [a, b] = [ring[0], ring[7]].map(view.apply);
        expect(distance(a, b) / distance(ring[0], ring[7])).toBeCloseTo(view.scale, 12);
    });

    it('pulls far outliers inside the unit sphere, keeping their direction and order', () => {
        const [near, far] = outliers.map(view.apply);
        expect(length(far)).toBeLessThanOrEqual(1);
        expect(length(near)).toBeLessThan(length(far));
        outliers.forEach((outlier, i) => {
            const offset = outlier.map((x, c) => x - view.center[c]);
            const placed = [near, far][i];
            [0, 1, 2].forEach(c => expect(placed[c] / length(placed)).toBeCloseTo(offset[c] / length(offset), 12));
        });
        expect(Math.max(...ring.map(view.apply).map(length))).toBeLessThan(length(near));
    });

    it('maps a single hit to the origin', () => {
        expect(fitToView([[3, 4, 5]]).apply([3, 4, 5])).toEqual([0, 0, 0]);
    });
});
