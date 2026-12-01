// Fields every technique returns for display in the results list.
function resultFields(schema) {
    return {
        title:`$${schema.titleField}`,
        image:`$${schema.imageField}`,
        description:`$${schema.descriptionField}`,
        ...schema.searchFields.reduce((acc, f) => ({...acc, [f]: `$${f}`}), {})
    };
}

// Paths of the projected result fields that rerankers read.
function rerankPaths(schema) {
    return ['title', 'description', ...((schema && schema.searchFields) || [])];
}

function projectStage(schema) {
    return {
        $project: {
            score: {$meta: "searchScore"},
            ...resultFields(schema),
            highlights: { $meta: "searchHighlights" },
        }
    }            
}

function vectorProjectStage(schema) {
    return {
        $project: {
            score: {$meta: "searchScore"},
            ...resultFields(schema)
        }
    };
}

// The field's value when it is an array; otherwise the field is left out of the output.
function arrayFieldOrRemove(path) {
    return {$cond: [{$isArray: `$${path}`}, `$${path}`, "$$REMOVE"]};
}

// Text clauses for every filter field that has query text.
function filterClauses(filterConfig) {
    const clauses = [];
    if (filterConfig) {
        Object.entries(filterConfig).forEach(([fieldName, fieldConfig]) => {
            if (fieldConfig.query && fieldConfig.query.trim()) {
                clauses.push({
                    text: {
                        query: fieldConfig.query.trim(),
                        path: fieldName,
                        matchCriteria: fieldConfig.matchCriteria
                    }
                });
            }
        });
    }
    return clauses;
}

function lexicalCompound(query, schema) {
    return {
        compound: {
            should: [
                {
                    text: {
                        query: query, 
                        path: [
                            `${schema.titleField}`,
                            `${schema.descriptionField}`,
                            ...schema.searchFields
                        ]
                    }
                },
                {
                    text: {
                        query: query, 
                        path: [
                            `${schema.titleField}`,
                            ...schema.searchFields.map(f => ({'value':`${f}`,'multi':'keywordAnalyzer'}))
                        ],
                        score: {boost: {value: 2}}
                    }
                },
                {
                    phrase: {
                        query: query, 
                        path: `${schema.titleField}`,
                        slop: 0,
                        score: {boost: {value: 2}}
                    }
                },
                {
                    phrase: {
                        query: query, 
                        path: {'value':`${schema.descriptionField}`,'multi':'standardAnalyzer'},
                        slop: 1
                    }
                }
            ]
        }
    };
}

function searchStage(query, schema, config) {
    var operator = lexicalCompound(query, schema)

    const filterConfig = config.filters;
    const clauses = filterClauses(filterConfig);
    if (clauses.length > 0) {
        // Filters are added as a must clause for text searches.
        // The number of filters that must match depends on what the user selected('any' or 'all')
        operator.compound.must = {
            compound: {
                should: clauses,
                minimumShouldMatch: filterConfig.__operator === 'must'? clauses.length : 1
            }          
        }
    }    
    
    return {
        $search: {
            index: '',
            ...operator,
            highlight: {path: `${schema.descriptionField}`}
        }
    };
}

function vectorSearchStage(queryVector, schema, config) {
    const stage = {
        $search: {
            index: '',
            vectorSearch: {
                path: `${schema.vectorField}`,
                queryVector: queryVector,
                numCandidates: config.params.numCandidates.val,
                limit: config.params.limit.val
            }
        }
    };
    
    const filterConfig = config.filters;
    const clauses = filterClauses(filterConfig);
    
    // Add compound filter if there are any active filters
    if (clauses.length > 0) {
        stage.$search.vectorSearch.filter = {
            compound: {
                [filterConfig?.__operator || 'should']: clauses,
            }
        };
    }

    // If operator is 'should' and there are active filters, require at least one to match
    if (filterConfig?.__operator === 'should' && clauses.length > 0) {
        stage.$search.vectorSearch.filter.compound.minimumShouldMatch = 1;
    }
    return stage;
}

// $scoreFusion combination that weights each named pipeline.
// `avg` uses the native weights; `sum` and `max` combine weighted scores in an expression.
function weightedCombination(method, weights) {
    if (method === "avg") {
        return {method: "avg", weights: weights};
    }
    const weighted = Object.entries(weights).map(([name, weight]) => ({$multiply: [`$$${name}`, weight]}));
    return {
        method: "expression",
        expression: {[method === "max" ? "$max" : "$sum"]: weighted}
    };
}

// Exposes the fused score and its breakdown alongside the result fields.
function fusedProjectStages(schema) {
    return [
        {
            $addFields: {
                scoreDetails: { $meta: "scoreDetails" }
            }
        },
        {
            $project: {
                score: {$ifNull: ["$scoreDetails.value", {$meta: "searchScore"}]},
                scoreDetails: 1,
                ...resultFields(schema)
            }
        }
    ];
}

function fusionStages(pipelines, schema, {normalization = "none", combination}) {
    return [
        {
            $scoreFusion: {
                input: {
                    pipelines: pipelines,
                    normalization: normalization
                },
                combination: combination,
                scoreDetails: true
            }
        },
        ...fusedProjectStages(schema)
    ];
}

function rankFusionStages(pipelines, schema, weights) {
    return [
        {
            $rankFusion: {
                input: {
                    pipelines: pipelines
                },
                combination: {
                    weights: weights
                },
                scoreDetails: true
            }
        },
        ...fusedProjectStages(schema)
    ];
}

function rerankStage(query, path, modelName, numDocsToRerank) {
    return {
        $rerank: {
            query: { text: query },
            path: path,
            numDocsToRerank: numDocsToRerank,
            model: modelName
        }
    };
}

function rerankStages(query, path, modelName, numDocsToRerank) {
    return [
        rerankStage(query, path, modelName, numDocsToRerank),
        {
            $addFields: {
                rerank_score: { $meta: 'score' }
            }
        }
    ];
}

export {
    searchStage,
    projectStage,
    vectorSearchStage,
    vectorProjectStage,
    arrayFieldOrRemove,
    lexicalCompound,
    filterClauses,
    resultFields,
    rerankPaths,
    weightedCombination,
    fusionStages,
    rankFusionStages,
    rerankStage,
    rerankStages
};
