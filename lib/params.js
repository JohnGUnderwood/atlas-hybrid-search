// Tunable definitions shared by several techniques, rendered by SetParams.
// Each factory accepts overrides for any field (val, range, comment, ...).

function limitParam(overrides = {}) {
    return {type:"range",val:10,range:[1,25],step:1,comment:"Number of results to return", ...overrides};
}

function numCandidatesParam(overrides = {}) {
    return {type:"range",val:100,range:[1,625],step:1,comment:"How many candidates to retrieve from the vector search", ...overrides};
}

function normalizationParam(overrides = {}) {
    return {type:"multi",val:"sigmoid",options:["none","sigmoid","minMaxScaler"],comment:"Method to normalize result scores", ...overrides};
}

function combinationMethodParam(overrides = {}) {
    return {type:"multi",val:"sum",options:["sum","avg","max"],comment:"Method to use to combine scores", ...overrides};
}

// Subset of params in the order of `keys`, for rendering params as separate sections.
function pickParams(params, keys) {
    return Object.fromEntries(keys.filter(key => key in params).map(key => [key, params[key]]));
}

export { limitParam, numCandidatesParam, normalizationParam, combinationMethodParam, pickParams };
