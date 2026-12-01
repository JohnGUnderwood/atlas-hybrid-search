// 3D layout of embeddings for the Wormhole Vectors cluster map.
//
// The lexical hits are laid out with exact t-SNE on their cosine distances, starting
// from their PCA projection; centroids and results are then placed into that fixed
// layout. Measured on the movies data, t-SNE kept the clusters together better than
// PCA, UMAP or a 2D layout. Affinities between hits of the same cluster are boosted
// (guided t-SNE), which roughly doubles the gap around clusters while keeping
// neighborhoods about as faithful; the price is that hits move when the clusters do.
// Everything is deterministic: the same hits and clusters give the same layout.
// Exact t-SNE is O(n^2) per iteration, which is fine for the at most 100 hits.

const DIMS = 3;
const ITERATIONS = 1000;
const EXAGGERATION_ITERATIONS = 250;
const EXAGGERATION = 12;
const PLACEMENT_ITERATIONS = 300;
// Larger boosts separate clusters more but make neighborhoods less faithful (4 kept
// trustworthiness at 0.893 against 0.899 unguided; 8 dropped it to 0.873).
const CLUSTER_BOOST = 4;
// The view is scaled to this quantile of the hits' distances from their center;
// beyond KNEE times that radius, points are pulled in smoothly to at most KNEE + SOFTNESS.
const VIEW_QUANTILE = 0.9;
const KNEE = 1.2;
const SOFTNESS = 0.5;

function dot(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
    return sum;
}

function unit(vector) {
    const length = Math.sqrt(dot(vector, vector)) || 1;
    return Float64Array.from(vector, x => x / length);
}

// Squared Euclidean distances between unit vectors, 2 * (1 - cosine similarity), as a flat a.length x b.length matrix.
function squaredDistances(a, b) {
    const distances = new Float64Array(a.length * b.length);
    a.forEach((x, i) => b.forEach((y, j) => { distances[i * b.length + j] = Math.max(0, 2 - 2 * dot(x, y)); }));
    return distances;
}

// Cyclic Jacobi eigendecomposition of a symmetric n x n matrix; eigenvectors are the columns of `vectors`.
function symmetricEigen(matrix, n) {
    const a = Float64Array.from(matrix);
    const vectors = new Float64Array(n * n);
    for (let i = 0; i < n; i += 1) vectors[i * n + i] = 1;
    for (let sweep = 0; sweep < 100; sweep += 1) {
        let offDiagonal = 0;
        for (let p = 0; p < n; p += 1) for (let q = p + 1; q < n; q += 1) offDiagonal += a[p * n + q] ** 2;
        if (offDiagonal < 1e-22) break;
        for (let p = 0; p < n; p += 1) {
            for (let q = p + 1; q < n; q += 1) {
                const apq = a[p * n + q];
                if (apq === 0) continue;
                const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
                const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
                const c = 1 / Math.sqrt(t * t + 1), s = t * c;
                for (let k = 0; k < n; k += 1) {
                    const akp = a[k * n + p], akq = a[k * n + q];
                    a[k * n + p] = c * akp - s * akq;
                    a[k * n + q] = s * akp + c * akq;
                }
                for (let k = 0; k < n; k += 1) {
                    const apk = a[p * n + k], aqk = a[q * n + k];
                    a[p * n + k] = c * apk - s * aqk;
                    a[q * n + k] = s * apk + c * aqk;
                }
                for (let k = 0; k < n; k += 1) {
                    const vkp = vectors[k * n + p], vkq = vectors[k * n + q];
                    vectors[k * n + p] = c * vkp - s * vkq;
                    vectors[k * n + q] = s * vkp + c * vkq;
                }
            }
        }
    }
    return {values: Array.from({length: n}, (_, i) => a[i * n + i]), vectors};
}

// Coordinates of the vectors on their top 3 principal components, through the n x n
// Gram matrix since there are far fewer vectors than dimensions.
function pcaCoordinates(vectors) {
    const n = vectors.length, d = vectors[0].length;
    const mean = new Float64Array(d);
    vectors.forEach(v => { for (let j = 0; j < d; j += 1) mean[j] += v[j] / n; });
    const centered = vectors.map(v => Float64Array.from(v, (x, j) => x - mean[j]));
    const gram = new Float64Array(n * n);
    for (let i = 0; i < n; i += 1) for (let j = i; j < n; j += 1) gram[i * n + j] = gram[j * n + i] = dot(centered[i], centered[j]);
    const {values, vectors: eigenvectors} = symmetricEigen(gram, n);
    const top = values.map((_, i) => i).sort((x, y) => values[y] - values[x]).slice(0, DIMS);
    return vectors.map((_, i) => Array.from({length: DIMS}, (_, c) =>
        c < top.length ? eigenvectors[i * n + top[c]] * Math.sqrt(Math.max(values[top[c]], 0)) : 0));
}

function perplexityFor(n) {
    return Math.max(2, Math.min(30, (n - 1) / 3));
}

// Conditional affinities of one point to the others, with the Gaussian width found by
// binary search so their perplexity matches `perplexity`. `skip` is the point itself.
function rowAffinities(distances, perplexity, skip = -1) {
    const target = Math.log(perplexity);
    let nearest = Infinity;
    for (let j = 0; j < distances.length; j += 1) if (j !== skip && distances[j] < nearest) nearest = distances[j];
    const p = new Float64Array(distances.length);
    let beta = 1, low = -Infinity, high = Infinity;
    for (let iteration = 0; iteration < 100; iteration += 1) {
        let sum = 0, weighted = 0;
        for (let j = 0; j < distances.length; j += 1) {
            p[j] = j === skip ? 0 : Math.exp(-(distances[j] - nearest) * beta);
            sum += p[j];
            weighted += (distances[j] - nearest) * p[j];
        }
        const entropy = Math.log(sum) + beta * weighted / sum;
        if (Math.abs(entropy - target) < 1e-5) break;
        if (entropy > target) {
            low = beta;
            beta = high === Infinity ? beta * 2 : (beta + high) / 2;
        } else {
            high = beta;
            beta = low === -Infinity ? beta / 2 : (beta + low) / 2;
        }
    }
    const sum = p.reduce((acc, x) => acc + x, 0) || 1;
    return p.map(x => x / sum);
}

// `labels` holds each hit's cluster, or null for hits outside any cluster.
function jointAffinities(distances, n, labels) {
    const perplexity = perplexityFor(n);
    const conditional = new Float64Array(n * n);
    for (let i = 0; i < n; i += 1) conditional.set(rowAffinities(distances.subarray(i * n, (i + 1) * n), perplexity, i), i * n);
    const joint = new Float64Array(n * n);
    for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) {
            joint[i * n + j] = i === j ? 0 : Math.max((conditional[i * n + j] + conditional[j * n + i]) / (2 * n), 1e-12);
        }
    }
    return labels?.some(label => label !== null) ? boostClusters(joint, n, labels) : joint;
}

// Multiplies the affinities between hits of the same cluster by CLUSTER_BOOST and
// renormalizes them to sum to 1.
function boostClusters(joint, n, labels) {
    const boosted = new Float64Array(n * n);
    let total = 0;
    for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) {
            const sameCluster = i !== j && labels[i] !== null && labels[i] === labels[j];
            boosted[i * n + j] = joint[i * n + j] * (sameCluster ? CLUSTER_BOOST : 1);
            total += boosted[i * n + j];
        }
    }
    return boosted.map(x => x / total);
}

// Adaptive per-coordinate gains (delta-bar-delta), as in the reference t-SNE implementation.
function step(position, update, gains, gradient, momentum, learningRate) {
    for (let k = 0; k < position.length; k += 1) {
        gains[k] = Math.sign(gradient[k]) !== Math.sign(update[k]) ? gains[k] + 0.2 : Math.max(gains[k] * 0.8, 0.01);
        update[k] = momentum * update[k] - learningRate * gains[k] * gradient[k];
        position[k] += update[k];
    }
}

function tsne(distances, n, init, labels) {
    const P = jointAffinities(distances, n, labels);
    const Y = new Float64Array(n * DIMS);
    const first = init.map(p => p[0]);
    const firstMean = first.reduce((acc, x) => acc + x, 0) / n;
    const firstStd = Math.sqrt(first.reduce((acc, x) => acc + (x - firstMean) ** 2, 0) / n) || 1;
    init.forEach((p, i) => p.forEach((x, c) => { Y[i * DIMS + c] = x * 1e-4 / firstStd; }));

    const learningRate = Math.max(n / EXAGGERATION / 4, 50);
    const gains = new Float64Array(n * DIMS).fill(1);
    const update = new Float64Array(n * DIMS);
    const gradient = new Float64Array(n * DIMS);
    const kernel = new Float64Array(n * n);
    for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
        const early = iteration < EXAGGERATION_ITERATIONS;
        const exaggeration = early ? EXAGGERATION : 1;
        let Z = 0;
        for (let i = 0; i < n; i += 1) {
            for (let j = i + 1; j < n; j += 1) {
                let d2 = 0;
                for (let c = 0; c < DIMS; c += 1) d2 += (Y[i * DIMS + c] - Y[j * DIMS + c]) ** 2;
                const q = 1 / (1 + d2);
                kernel[i * n + j] = kernel[j * n + i] = q;
                Z += 2 * q;
            }
        }
        gradient.fill(0);
        for (let i = 0; i < n; i += 1) {
            for (let j = 0; j < n; j += 1) {
                if (i === j) continue;
                const q = kernel[i * n + j];
                const force = 4 * (exaggeration * P[i * n + j] - q / Z) * q;
                for (let c = 0; c < DIMS; c += 1) gradient[i * DIMS + c] += force * (Y[i * DIMS + c] - Y[j * DIMS + c]);
            }
        }
        step(Y, update, gains, gradient, early ? 0.5 : 0.8, learningRate);
        for (let c = 0; c < DIMS; c += 1) {
            let mean = 0;
            for (let i = 0; i < n; i += 1) mean += Y[i * DIMS + c] / n;
            for (let i = 0; i < n; i += 1) Y[i * DIMS + c] -= mean;
        }
    }
    return Array.from({length: n}, (_, i) => Array.from(Y.subarray(i * DIMS, (i + 1) * DIMS)));
}

// Layout positions ([x, y, z]) for the hit embeddings. `labels`, when given, holds each
// hit's cluster (any comparable value, or null outside a cluster) to draw clusters together.
function layoutHits(embeddings, labels = null) {
    const vectors = embeddings.map(unit);
    const n = vectors.length;
    if (n < 3) {
        return vectors.map((_, i) => [i === 0 ? -0.5 : 0.5, 0, 0].map(x => n === 1 ? 0 : x));
    }
    return tsne(squaredDistances(vectors, vectors), n, pcaCoordinates(vectors), labels);
}

// Places more embeddings into a fixed hit layout: each point starts at the
// affinity-weighted mean of the hits and then minimizes its own t-SNE cost.
function placeInLayout(embeddings, hitEmbeddings, hitPositions) {
    const n = hitEmbeddings.length;
    if (embeddings.length === 0 || n === 0) {
        return embeddings.map(() => [0, 0, 0]);
    }
    const distances = squaredDistances(embeddings.map(unit), hitEmbeddings.map(unit));
    const perplexity = perplexityFor(n);
    return embeddings.map((_, i) => {
        const p = rowAffinities(distances.subarray(i * n, (i + 1) * n), perplexity);
        const y = new Float64Array(DIMS);
        hitPositions.forEach((h, j) => { for (let c = 0; c < DIMS; c += 1) y[c] += p[j] * h[c]; });
        const gains = new Float64Array(DIMS).fill(1), update = new Float64Array(DIMS), gradient = new Float64Array(DIMS);
        const q = new Float64Array(n);
        for (let iteration = 0; iteration < PLACEMENT_ITERATIONS; iteration += 1) {
            let Z = 0;
            hitPositions.forEach((h, j) => {
                let d2 = 0;
                for (let c = 0; c < DIMS; c += 1) d2 += (y[c] - h[c]) ** 2;
                q[j] = 1 / (1 + d2);
                Z += q[j];
            });
            gradient.fill(0);
            hitPositions.forEach((h, j) => {
                const force = 4 * (p[j] - q[j] / Z) * q[j];
                for (let c = 0; c < DIMS; c += 1) gradient[c] += force * (y[c] - h[c]);
            });
            step(y, update, gains, gradient, 0.8, 1);
        }
        return Array.from(y);
    });
}

// Rotates (or mirrors) and shifts `positions` to best match `reference` point for point
// (orthogonal Procrustes), so a new layout of the same hits keeps the old orientation.
// Positions are returned as they are when there is nothing to match or the fit is ambiguous.
function alignTo(positions, reference) {
    const n = positions.length;
    if (!reference || reference.length !== n || n < 4) {
        return positions;
    }
    const mean = points => [0, 1, 2].map(c => points.reduce((acc, p) => acc + p[c], 0) / n);
    const from = mean(positions), to = mean(reference);
    const cross = new Float64Array(9);
    positions.forEach((p, i) => {
        for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) cross[r * 3 + c] += (p[r] - from[r]) * (reference[i][c] - to[c]);
    });
    // The rotation is cross * (cross^T cross)^(-1/2), the orthogonal factor of `cross`.
    const gram = new Float64Array(9);
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) for (let k = 0; k < 3; k += 1) gram[r * 3 + c] += cross[k * 3 + r] * cross[k * 3 + c];
    const {values, vectors} = symmetricEigen(gram, 3);
    if (Math.min(...values) <= 1e-12 * Math.max(...values)) {
        return positions;
    }
    const inverseRoot = new Float64Array(9);
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) for (let k = 0; k < 3; k += 1) inverseRoot[r * 3 + c] += vectors[r * 3 + k] * vectors[c * 3 + k] / Math.sqrt(values[k]);
    const rotation = new Float64Array(9);
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) for (let k = 0; k < 3; k += 1) rotation[r * 3 + c] += cross[r * 3 + k] * inverseRoot[k * 3 + c];
    return positions.map(p => [0, 1, 2].map(c => {
        let x = to[c];
        for (let r = 0; r < 3; r += 1) x += (p[r] - from[r]) * rotation[r * 3 + c];
        return x;
    }));
}

// Centers the hits on the origin and scales them to fit a unit sphere; `apply` maps any
// layout position into that view. The scale follows the bulk of the hits, so a few far
// outliers don't shrink everything else: they are pulled in along their direction,
// keeping their order of distance from the center.
function fitToView(hitPositions) {
    const n = hitPositions.length || 1;
    const center = [0, 1, 2].map(c => hitPositions.reduce((acc, p) => acc + p[c], 0) / n);
    const radii = hitPositions.map(p => Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2])).sort((a, b) => a - b);
    const bulk = radii.length ? radii[Math.floor(VIEW_QUANTILE * (radii.length - 1))] : 0;
    const knee = KNEE * bulk, softness = SOFTNESS * bulk;
    const scale = bulk > 0 ? 1 / (knee + softness) : 1;
    const apply = p => {
        const offset = [0, 1, 2].map(c => p[c] - center[c]);
        const r = Math.hypot(...offset);
        const pulled = r > knee && softness > 0 ? (knee + softness * Math.tanh((r - knee) / softness)) / r : 1;
        return offset.map(x => x * pulled * scale);
    };
    return {center, scale, apply};
}

export { layoutHits, placeInLayout, alignTo, fitToView, symmetricEigen };
