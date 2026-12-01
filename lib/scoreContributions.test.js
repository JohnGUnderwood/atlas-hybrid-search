import { describe, expect, it } from 'vitest';
import { scoreContributions } from './scoreContributions';

// scoreDetails shapes as returned by Atlas for the RSF/RRF pipelines (vector weight 3, lexical weight 2).
const lexicalAndVector = (weights = {fts: 2, vector: 3}) => [
    {name: 'fullTextPipeline', weight: weights.fts},
    {name: 'vectorPipeline', weight: weights.vector},
];
const result = (score, details) => ({score, scoreDetails: {value: score, details}});
const contributionsOf = (r, breakdown) => scoreContributions(r, breakdown).map(c => c.contribution);

describe('scoreContributions with two pipelines', () => {
    it('rank: weight / (60 + rank) per pipeline, 0 for a pipeline that missed the document', () => {
        const r = result(2 / 62 + 3 / 61, [
            {inputPipelineName: 'fullTextPipeline', rank: 2, weight: 2, value: 14.7},
            {inputPipelineName: 'vectorPipeline', rank: 1, weight: 3, value: 0.81},
        ]);
        const [lexical, vector] = contributionsOf(r, {method: 'rank', pipelines: lexicalAndVector()});
        expect(lexical).toBeCloseTo(2 / 62, 12);
        expect(vector).toBeCloseTo(3 / 61, 12);

        const missed = result(2 / 67, [
            {inputPipelineName: 'fullTextPipeline', rank: 7, weight: 2, value: 9.2},
            {inputPipelineName: 'vectorPipeline', rank: 'NA'},
        ]);
        expect(contributionsOf(missed, {method: 'rank', pipelines: lexicalAndVector()})).toEqual([2 / 67, 0]);
    });

    it('avg: the already weighted values divided by the number of pipelines', () => {
        const r = result(2.039191849511053, [
            {inputPipelineName: 'fullTextPipeline', weight: 2, value: 1.9999991754566675},
            {inputPipelineName: 'vectorPipeline', weight: 3, value: 2.078384523565438},
        ]);
        const contributions = scoreContributions(r, {method: 'avg', pipelines: lexicalAndVector()});
        expect(contributions[0].contribution).toBeCloseTo(1.9999991754566675 / 2, 12);
        expect(contributions[1].contribution).toBeCloseTo(2.078384523565438 / 2, 12);
        expect(contributions[0].share + contributions[1].share).toBeCloseTo(1, 12);
    });

    it('sum: weight * value per pipeline', () => {
        const r = result(4.078383699022106, [
            {inputPipelineName: 'fullTextPipeline', weight: 1, value: 0.9999995877283337},
            {inputPipelineName: 'vectorPipeline', weight: 1, value: 0.6927948411884792},
        ]);
        const [lexical, vector] = contributionsOf(r, {method: 'sum', pipelines: lexicalAndVector()});
        expect(lexical).toBeCloseTo(2 * 0.9999995877283337, 12);
        expect(vector).toBeCloseTo(3 * 0.6927948411884792, 12);
        expect(lexical + vector).toBeCloseTo(r.score, 12);
    });

    it('sum: a zero weight contributes nothing instead of failing', () => {
        const r = result(3 * 0.69, [
            {inputPipelineName: 'fullTextPipeline', weight: 1, value: 0.99},
            {inputPipelineName: 'vectorPipeline', weight: 1, value: 0.69},
        ]);
        const [lexical, vector] = contributionsOf(r, {method: 'sum', pipelines: lexicalAndVector({fts: 0, vector: 3})});
        expect(lexical).toBe(0);
        expect(vector).toBeCloseTo(r.score, 12);
    });

    it('max: credits the pipeline with the largest weighted value', () => {
        // Unweighted the lexical value is larger, but 3 * 0.693 > 2 * 1.0 so the vector pipeline set the score.
        const r = result(2.078384523565438, [
            {inputPipelineName: 'fullTextPipeline', weight: 1, value: 0.9999995877283337},
            {inputPipelineName: 'vectorPipeline', weight: 1, value: 0.6927948411884792},
        ]);
        expect(contributionsOf(r, {method: 'max', pipelines: lexicalAndVector()})).toEqual([0, r.score]);
    });

    it('max: splits the score between tied pipelines', () => {
        const r = result(1, [
            {inputPipelineName: 'fullTextPipeline', value: 0.5},
            {inputPipelineName: 'vectorPipeline', value: 0.5},
        ]);
        expect(contributionsOf(r, {method: 'max', pipelines: lexicalAndVector({fts: 2, vector: 2})})).toEqual([0.5, 0.5]);
    });
});

describe('scoreContributions with N pipelines', () => {
    const clusters = [
        {name: 'cluster_0', weight: 5},
        {name: 'cluster_1', weight: 3},
        {name: 'cluster_2', weight: 1},
    ];
    const details = [
        {inputPipelineName: 'cluster_0', value: 0.9},
        {inputPipelineName: 'cluster_1', value: 0.8},
        {inputPipelineName: 'cluster_2', value: 0},
    ];

    it('sums weighted contributions for every pipeline in order', () => {
        const contributions = scoreContributions(result(5 * 0.9 + 3 * 0.8, details), {method: 'sum', pipelines: clusters});
        expect(contributions.map(c => c.name)).toEqual(['cluster_0', 'cluster_1', 'cluster_2']);
        expect(contributions.map(c => c.contribution)).toEqual([5 * 0.9, 3 * 0.8, 0]);
        expect(contributions.reduce((acc, c) => acc + c.share, 0)).toBeCloseTo(1, 12);
    });

    it('averages over all pipelines, including ones that missed the document', () => {
        const contributions = contributionsOf(result((0.9 + 0.8) / 3, details), {method: 'avg', pipelines: clusters});
        expect(contributions).toEqual([0.9 / 3, 0.8 / 3, 0]);
    });

    it('treats missing pipelines and a zero score as no contribution', () => {
        const contributions = scoreContributions(result(0, []), {method: 'sum', pipelines: clusters});
        expect(contributions.map(c => [c.contribution, c.share])).toEqual([[0, 0], [0, 0], [0, 0]]);
    });
});
