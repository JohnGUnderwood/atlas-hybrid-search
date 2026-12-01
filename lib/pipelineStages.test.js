import { describe, expect, it } from 'vitest';
import {
    searchStage,
    vectorSearchStage,
    vectorProjectStage,
    projectStage,
    filterClauses,
    resultFields,
    rerankPaths,
    weightedCombination,
    fusionStages,
    rankFusionStages,
} from './pipelineStages';

const schema = {
    titleField: 'title',
    descriptionField: 'plot',
    imageField: 'poster',
    vectorField: 'embedding',
    searchFields: ['genres', 'cast'],
};

const params = {limit: {val: 10}, numCandidates: {val: 100}};
const genresFilter = {query: ' Comedy ', matchCriteria: 'any'};
const castFilter = {query: 'Tom Hanks', matchCriteria: 'all'};

describe('resultFields and rerankPaths', () => {
    it('maps schema fields to display names', () => {
        expect(resultFields(schema)).toEqual({
            title: '$title', image: '$poster', description: '$plot', genres: '$genres', cast: '$cast',
        });
    });

    it('lists the projected fields a reranker reads', () => {
        expect(rerankPaths(schema)).toEqual(['title', 'description', 'genres', 'cast']);
        expect(rerankPaths(undefined)).toEqual(['title', 'description']);
    });

    it('builds the text and vector projections from the same fields', () => {
        expect(projectStage(schema).$project).toEqual({
            score: {$meta: 'searchScore'}, ...resultFields(schema), highlights: {$meta: 'searchHighlights'},
        });
        expect(vectorProjectStage(schema).$project).toEqual({score: {$meta: 'searchScore'}, ...resultFields(schema)});
    });
});

describe('filterClauses', () => {
    it('builds a trimmed text clause per filter field with query text', () => {
        expect(filterClauses({genres: genresFilter, cast: castFilter, __operator: 'must'})).toEqual([
            {text: {query: 'Comedy', path: 'genres', matchCriteria: 'any'}},
            {text: {query: 'Tom Hanks', path: 'cast', matchCriteria: 'all'}},
        ]);
    });

    it('skips fields without query text and tolerates missing config', () => {
        expect(filterClauses({genres: {query: '  ', matchCriteria: 'any'}})).toEqual([]);
        expect(filterClauses(undefined)).toEqual([]);
    });
});

describe('searchStage filters', () => {
    it('requires any filter to match by default', () => {
        const must = searchStage('q', schema, {params, filters: {genres: genresFilter, cast: castFilter}}).$search.compound.must;
        expect(must.compound.should).toHaveLength(2);
        expect(must.compound.minimumShouldMatch).toBe(1);
    });

    it('requires every filter to match for the all operator', () => {
        const must = searchStage('q', schema, {params, filters: {genres: genresFilter, cast: castFilter, __operator: 'must'}}).$search.compound.must;
        expect(must.compound.minimumShouldMatch).toBe(2);
    });

    it('adds no filter without filter config', () => {
        expect(searchStage('q', schema, {params, filters: {}}).$search.compound.must).toBeUndefined();
    });

    it('adds no filter when every filter field is empty', () => {
        const filters = {genres: {query: '', matchCriteria: 'any'}, __operator: 'must'};
        expect(searchStage('q', schema, {params, filters}).$search.compound.must).toBeUndefined();
    });
});

describe('vectorSearchStage filters', () => {
    it('adds no filter without filter text', () => {
        expect(vectorSearchStage([1], schema, {params, filters: {genres: {query: ''}}}).$search.vectorSearch.filter).toBeUndefined();
    });

    it('uses the selected operator', () => {
        const should = vectorSearchStage([1], schema, {params, filters: {genres: genresFilter, __operator: 'should'}}).$search.vectorSearch.filter;
        expect(should).toEqual({compound: {should: filterClauses({genres: genresFilter}), minimumShouldMatch: 1}});
        const must = vectorSearchStage([1], schema, {params, filters: {genres: genresFilter, __operator: 'must'}}).$search.vectorSearch.filter;
        expect(must).toEqual({compound: {must: filterClauses({genres: genresFilter})}});
    });
});

describe('weightedCombination', () => {
    const weights = {cluster_0: 3, cluster_1: 2, cluster_2: 1};

    it('passes weights to the native avg method', () => {
        expect(weightedCombination('avg', weights)).toEqual({method: 'avg', weights});
    });

    it('sums weighted pipeline scores', () => {
        expect(weightedCombination('sum', weights)).toEqual({
            method: 'expression',
            expression: {$sum: [
                {$multiply: ['$$cluster_0', 3]},
                {$multiply: ['$$cluster_1', 2]},
                {$multiply: ['$$cluster_2', 1]},
            ]},
        });
    });

    it('takes the maximum weighted pipeline score', () => {
        expect(weightedCombination('max', {a: 1, b: 2}).expression).toEqual({
            $max: [{$multiply: ['$$a', 1]}, {$multiply: ['$$b', 2]}],
        });
    });
});

describe('fusion stages', () => {
    const pipelines = {a: [{$limit: 1}], b: [{$limit: 2}]};
    const fusedProject = [
        {$addFields: {scoreDetails: {$meta: 'scoreDetails'}}},
        {$project: {score: {$ifNull: ['$scoreDetails.value', {$meta: 'searchScore'}]}, scoreDetails: 1, ...resultFields(schema)}},
    ];

    it('builds $scoreFusion with score details and the fused projection', () => {
        const combination = weightedCombination('avg', {a: 1, b: 1});
        expect(fusionStages(pipelines, schema, {normalization: 'sigmoid', combination})).toEqual([
            {$scoreFusion: {input: {pipelines, normalization: 'sigmoid'}, combination, scoreDetails: true}},
            ...fusedProject,
        ]);
    });

    it('defaults to no normalization', () => {
        expect(fusionStages(pipelines, schema, {combination: {}})[0].$scoreFusion.input.normalization).toBe('none');
    });

    it('builds $rankFusion with weights and the fused projection', () => {
        expect(rankFusionStages(pipelines, schema, {a: 2, b: 1})).toEqual([
            {$rankFusion: {input: {pipelines}, combination: {weights: {a: 2, b: 1}}, scoreDetails: true}},
            ...fusedProject,
        ]);
    });
});
