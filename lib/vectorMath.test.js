import { describe, expect, it } from 'vitest';
import { array } from 'vectorious';
import {
    dot,
    norm,
    addVectors,
    subtractVectors,
    scaleVector,
    sumVectors,
    meanVector,
    normalize,
    project,
    cosineSimilarity,
    similarityMatrix,
} from './vectorMath';

const expectVectorCloseTo = (actual, expected) => {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((x, i) => expect(x).toBeCloseTo(expected[i], 12));
};

describe('basic arithmetic', () => {
    it('computes dot products and norms', () => {
        expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
        expect(norm([3, 4])).toBe(5);
    });

    it('adds, subtracts and scales into plain arrays', () => {
        expect(addVectors([1, 2], [3, 4])).toEqual([4, 6]);
        expect(subtractVectors([1, 2], [3, 5])).toEqual([-2, -3]);
        expect(scaleVector([1, -2], 3)).toEqual([3, -6]);
        expect(Array.isArray(addVectors([1], [1]))).toBe(true);
    });
});

describe('sumVectors', () => {
    it('sums every vector', () => {
        expect(sumVectors([[1, 2], [3, 4], [5, 6]])).toEqual([9, 12]);
    });

    it('returns the zero vector of the given dimension for an empty list', () => {
        expect(sumVectors([], 3)).toEqual([0, 0, 0]);
    });
});

describe('meanVector', () => {
    it('averages vectors', () => {
        expect(meanVector([[1, 2], [3, 6]])).toEqual([2, 4]);
    });

    it('returns null for an empty list', () => {
        expect(meanVector([])).toBeNull();
    });
});

describe('normalize', () => {
    it('scales to unit length', () => {
        expectVectorCloseTo(normalize([3, 4]), [0.6, 0.8]);
    });

    it('returns null for the zero vector', () => {
        expect(normalize([0, 0, 0])).toBeNull();
    });
});

describe('project', () => {
    it('returns the component of a vector along another', () => {
        expectVectorCloseTo(project([1, 1], [0, 2]), [0, 1]);
    });

    it('returns the zero vector when projecting onto the zero vector', () => {
        expect(project([1, 1], [0, 0])).toEqual([0, 0]);
    });
});

describe('cosineSimilarity', () => {
    it('is 1 for parallel, 0 for orthogonal and -1 for opposite vectors', () => {
        expect(cosineSimilarity([1, 2], [2, 4])).toBeCloseTo(1, 12);
        expect(cosineSimilarity([1, 0], [0, 3])).toBeCloseTo(0, 12);
        expect(cosineSimilarity([1, 1], [-1, -1])).toBeCloseTo(-1, 12);
    });

    it('is 0 when either vector is zero', () => {
        expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    });
});

describe('similarityMatrix', () => {
    it('builds a symmetric matrix of pairwise cosine similarities', () => {
        const matrix = similarityMatrix([[1, 0], [0, 1], [1, 1]]);
        expect(matrix[0][0]).toBe(1);
        expect(matrix[0][1]).toBeCloseTo(0, 12);
        expect(matrix[0][2]).toBeCloseTo(Math.SQRT1_2, 12);
        expect(matrix[2][0]).toBe(matrix[0][2]);
        expect(matrix[1][2]).toBe(matrix[2][1]);
    });

    it('returns an empty matrix for no vectors', () => {
        expect(similarityMatrix([])).toEqual([]);
    });
});

describe('immutability', () => {
    it('never mutates plain-array or NDArray inputs', () => {
        const a = [1, 2, 3];
        const b = array([4, 5, 6]);
        addVectors(a, b);
        subtractVectors(a, b);
        scaleVector(b, 10);
        sumVectors([a, b, a]);
        meanVector([b, b]);
        normalize(b);
        project(a, b);
        cosineSimilarity(a, b);
        similarityMatrix([a, b]);
        expect(a).toEqual([1, 2, 3]);
        expect(b.toArray()).toEqual([4, 5, 6]);
    });
});
