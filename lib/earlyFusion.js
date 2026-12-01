import { addVectors, subtractVectors, scaleVector, sumVectors, normalize, project } from './vectorMath';
// Methods for stearing a query vector using postive and negative inputs

// Weighted average fusion of vectors
function centroidFusion(queryVector, positiveVectors, negativeVectors, positiveWeight, negativeWeight){
    const dimension = queryVector.length;
    const weightedPositiveVector = scaleVector(sumVectors(positiveVectors, dimension), positiveWeight);
    const weightedNegativeVector = scaleVector(sumVectors(negativeVectors, dimension), negativeWeight);
    const numerator = subtractVectors(addVectors(queryVector, weightedPositiveVector), weightedNegativeVector);
    return normalize(numerator);
};

// Linear Combination with Projection
// Per-vector orthogonal add + per-vector projection removal (simple, intuitive)

function lcpFusion(queryVector, positiveVectors, negativeVectors, positiveWeight, negativeWeight){
    const dimension = queryVector.length;

    // Add positive projections
    const positivePart = sumVectors(positiveVectors.map((v) => {
        return scaleVector(subtractVectors(v, project(v, queryVector)), positiveWeight);
    }), dimension);

    const negativePart = sumVectors(negativeVectors.map((v) => {
        return scaleVector(project(queryVector, v), negativeWeight);
    }), dimension);

    const queryFused = addVectors(queryVector, subtractVectors(positivePart, negativePart));

    return normalize(queryFused);
}

export { centroidFusion , lcpFusion };
