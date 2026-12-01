import { describe, expect, it } from 'vitest';
import { limitParam, numCandidatesParam, normalizationParam, combinationMethodParam, pickParams } from './params';

describe('param factories', () => {
    it('return the shared defaults', () => {
        expect(limitParam()).toEqual({type:"range",val:10,range:[1,25],step:1,comment:"Number of results to return"});
        expect(numCandidatesParam()).toEqual({type:"range",val:100,range:[1,625],step:1,comment:"How many candidates to retrieve from the vector search"});
        expect(normalizationParam()).toMatchObject({type:"multi",val:"sigmoid",options:["none","sigmoid","minMaxScaler"]});
        expect(combinationMethodParam()).toMatchObject({type:"multi",val:"sum",options:["sum","avg","max"]});
    });

    it('apply overrides on top of the defaults', () => {
        expect(limitParam({val:20,range:[1,50],comment:"Vector results"})).toEqual({type:"range",val:20,range:[1,50],step:1,comment:"Vector results"});
        expect(normalizationParam({val:"none"}).val).toBe("none");
        expect(combinationMethodParam({dependsOn:"top_clusters"}).dependsOn).toBe("top_clusters");
    });

    it('return a fresh object on every call', () => {
        const a = limitParam();
        a.val = 99;
        expect(limitParam().val).toBe(10);
    });
});

describe('pickParams', () => {
    const params = {limit: limitParam(), numCandidates: numCandidatesParam(), normalization: normalizationParam()};

    it('returns the requested params in the order of the keys', () => {
        const picked = pickParams(params, ['normalization', 'limit']);
        expect(Object.keys(picked)).toEqual(['normalization', 'limit']);
        expect(picked.limit).toBe(params.limit);
    });

    it('skips keys that are not defined', () => {
        expect(Object.keys(pickParams(params, ['limit', 'missing']))).toEqual(['limit']);
    });
});
