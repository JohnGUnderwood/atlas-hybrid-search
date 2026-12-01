import { NDArray, array, zeros } from 'vectorious';
// Vector helpers shared by query steering and clustering.
// Inputs are plain arrays (or NDArrays) and are never mutated; outputs are plain arrays.
// vectorious operations work in place on NDArray arguments, so every input is copied first.

function toNd(vector) {
    return vector instanceof NDArray ? vector.copy() : array(vector);
}

function dot(a, b) {
    return toNd(a).dot(toNd(b));
}

function norm(vector) {
    return toNd(vector).norm();
}

function addVectors(a, b) {
    return toNd(a).add(toNd(b)).toArray();
}

function subtractVectors(a, b) {
    return toNd(a).subtract(toNd(b)).toArray();
}

function scaleVector(vector, factor) {
    return toNd(vector).scale(factor).toArray();
}

// Sum of a list of vectors; an empty list sums to the zero vector of the given dimension.
function sumVectors(vectors, dimension) {
    if (vectors.length === 0) {
        return zeros(dimension).toArray();
    }
    const total = toNd(vectors[0]);
    vectors.slice(1).forEach(vector => total.add(toNd(vector)));
    return total.toArray();
}

function meanVector(vectors) {
    if (vectors.length === 0) {
        return null;
    }
    return scaleVector(sumVectors(vectors), 1 / vectors.length);
}

// Unit-length copy of the vector, or null when the vector has no direction.
function normalize(vector) {
    const length = norm(vector);
    if (!length) {
        return null;
    }
    return scaleVector(vector, 1 / length);
}

// Component of `vector` along `onto`.
function project(vector, onto) {
    const ontoNd = toNd(onto);
    const denominator = ontoNd.dot(ontoNd);
    if (!denominator) {
        return zeros(ontoNd.length).toArray();
    }
    return ontoNd.scale(toNd(vector).dot(ontoNd) / denominator).toArray();
}

function cosineSimilarity(a, b) {
    const aNd = toNd(a);
    const bNd = toNd(b);
    const denominator = aNd.norm() * bNd.norm();
    if (!denominator) {
        return 0;
    }
    return aNd.dot(bNd) / denominator;
}

function unitTypedArray(vector) {
    const values = vector instanceof NDArray ? vector.toArray() : vector;
    let sum = 0;
    for (let k = 0; k < values.length; k += 1) sum += values[k] * values[k];
    const length = Math.sqrt(sum);
    return length ? Float64Array.from(values, x => x / length) : null;
}

// Symmetric matrix of pairwise cosine similarities. Plain loops rather than vectorious,
// whose per-call copies cost over a millisecond per pair of 1024-dimension vectors.
function similarityMatrix(vectors) {
    const units = vectors.map(unitTypedArray);
    const matrix = vectors.map(() => new Array(vectors.length).fill(0));
    for (let i = 0; i < vectors.length; i += 1) {
        matrix[i][i] = units[i] ? 1 : 0;
        for (let j = i + 1; j < vectors.length; j += 1) {
            let similarity = 0;
            if (units[i] && units[j]) {
                const a = units[i], b = units[j];
                for (let k = 0; k < a.length; k += 1) similarity += a[k] * b[k];
            }
            matrix[i][j] = similarity;
            matrix[j][i] = similarity;
        }
    }
    return matrix;
}

export {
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
};
