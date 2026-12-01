// Client-side calls to the app's API routes. Every technique talks to MongoDB through these.
import axios from "axios";

// Cancellations pass through untouched so callers can tell them apart from failures.
function normalizeError(error) {
    if (axios.isCancel(error)) {
        return error;
    }
    return error?.response?.data?.error ?? error;
}

async function request(send) {
    try {
        return await send();
    } catch (error) {
        throw normalizeError(error);
    }
}

// Runs an aggregation pipeline and resolves to {results, query, time}.
async function runPipeline(pipeline, {signal, boosts} = {}) {
    const body = boosts ? {pipeline, boosts} : {pipeline};
    const response = await request(() => axios.post('api/search', body, {signal}));
    return response.data;
}

async function embed(terms, {cache, signal} = {}) {
    const params = cache === undefined ? {terms} : {terms, cache};
    const response = await request(() => axios.get('api/embed', {params, signal}));
    return response.data;
}

// Resolves to the cached query embedding, or null on a cache miss.
async function getQueryCache(terms, {signal} = {}) {
    const response = await request(() => axios.get('api/embed/cache', {params: {terms}, signal}));
    return response.status === 204 ? null : response.data;
}

async function getDocuments(ids, projection, {signal} = {}) {
    const response = await request(() => axios.post('api/get', {ids, projection}, {signal}));
    return response.data;
}

// Resolves to {results, time}.
async function rerankDocuments(documents, query, {signal} = {}) {
    const response = await request(() => axios.post('api/rerank', {documents, query}, {signal}));
    return response.data;
}

function isCancel(error) {
    return axios.isCancel(error);
}

export { runPipeline, embed, getQueryCache, getDocuments, rerankDocuments, isCancel };
