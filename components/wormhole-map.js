// 3D map of the Wormhole Vectors hits, clusters, centroids and results, shown above the results
import { useEffect, useMemo, useRef, useState } from "react";
import Button from '@leafygreen-ui/button';
import { useApp } from "../context/AppContext";
import useResultEmbeddings from "../hooks/useResultEmbeddings";
import useLayout3d from "../hooks/useLayout3d";
import { buildScene, UNCLUSTERED_COLOR } from "../lib/clusterMap";
import ClusterMapRenderer from "../lib/clusterMapRenderer";
import styles from "./shared.module.css";

const ROTATE_PER_PIXEL = 0.008;
const KEY_ROTATE = 0.12;
const KEY_ZOOM = 1.15;
const WHEEL_ZOOM = 0.0015;
const TOOLTIP_WIDTH = 260;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function MapCanvas({scene}) {
    const canvasRef = useRef(null);
    const rendererRef = useRef(null);
    const pointers = useRef(new Map());
    const [unsupported, setUnsupported] = useState(false);
    const [hovered, setHovered] = useState(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        let renderer;
        try {
            renderer = new ClusterMapRenderer(canvas, {autoRotate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches});
        } catch (error) {
            console.log(error);
            // Only creating the context on this canvas shows whether WebGL2 and the shaders work.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setUnsupported(true);
            return;
        }
        rendererRef.current = renderer;
        const observer = new ResizeObserver(([entry]) => renderer.resize(entry.contentRect.width, entry.contentRect.height));
        observer.observe(canvas);
        // React's wheel handlers are passive, so they can't stop the page from scrolling.
        const onWheel = (event) => {
            event.preventDefault();
            renderer.setAutoRotate(false);
            renderer.zoom(Math.exp(event.deltaY * WHEEL_ZOOM));
        };
        canvas.addEventListener('wheel', onWheel, {passive: false});
        return () => {
            observer.disconnect();
            canvas.removeEventListener('wheel', onWheel);
            // In development React re-runs effects on the same canvas, which must stay usable.
            renderer.dispose({releaseContext: !canvas.isConnected});
            rendererRef.current = null;
        };
    }, []);

    useEffect(() => {
        rendererRef.current?.setScene(scene);
    }, [scene]);

    const stopRotating = () => rendererRef.current?.setAutoRotate(false);

    const onPointerDown = (event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
        stopRotating();
    };

    const onPointerMove = (event) => {
        const renderer = rendererRef.current;
        if (!renderer) return;
        const previous = pointers.current.get(event.pointerId);
        if (previous) {
            if (pointers.current.size === 1) {
                renderer.rotate(-(event.clientX - previous.x) * ROTATE_PER_PIXEL, (event.clientY - previous.y) * ROTATE_PER_PIXEL);
            } else if (pointers.current.size === 2) {
                const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)[1];
                const before = Math.hypot(previous.x - other.x, previous.y - other.y);
                const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
                if (before > 0 && after > 0) renderer.zoom(before / after);
            }
            pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
            renderer.setHover(-1);
            setHovered(null);
            return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - rect.left, y = event.clientY - rect.top;
        const index = renderer.pick(x, y);
        renderer.setHover(index);
        setHovered(index >= 0 ? {scene, index, x, y, width: rect.width} : null);
    };

    const onPointerUp = (event) => {
        pointers.current.delete(event.pointerId);
    };

    const onPointerLeave = () => {
        if (pointers.current.size === 0) {
            rendererRef.current?.setHover(-1);
            setHovered(null);
        }
    };

    const onKeyDown = (event) => {
        const renderer = rendererRef.current;
        if (!renderer) return;
        const actions = {
            ArrowLeft: () => renderer.rotate(KEY_ROTATE, 0),
            ArrowRight: () => renderer.rotate(-KEY_ROTATE, 0),
            ArrowUp: () => renderer.rotate(0, KEY_ROTATE),
            ArrowDown: () => renderer.rotate(0, -KEY_ROTATE),
            '+': () => renderer.zoom(1 / KEY_ZOOM),
            '=': () => renderer.zoom(1 / KEY_ZOOM),
            '-': () => renderer.zoom(KEY_ZOOM),
            '0': () => renderer.resetView(),
            Home: () => renderer.resetView(),
        };
        if (actions[event.key]) {
            event.preventDefault();
            stopRotating();
            actions[event.key]();
        }
    };

    if (unsupported) {
        return <div className={styles.clusterMapPlaceholder}>This browser doesn&apos;t support WebGL2, so the cluster map can&apos;t be shown.</div>;
    }

    const hover = hovered?.scene === scene ? hovered : null;
    const point = hover ? scene.points[hover.index] : null;
    const {counts} = scene;
    return (
        <>
            <canvas
                ref={canvasRef}
                className={styles.clusterMapCanvas}
                role="img"
                tabIndex={0}
                aria-label={`3D map of ${plural(counts.hits, 'lexical hit')} in ${plural(counts.clusters, 'cluster')}, ${plural(counts.centroids, 'searched centroid')} and ${plural(counts.results, 'result')}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onPointerLeave={onPointerLeave}
                onDoubleClick={() => { stopRotating(); rendererRef.current?.resetView(); }}
                onKeyDown={onKeyDown}
            />
            {point ?
                <div
                    className={styles.clusterMapTooltip}
                    style={{top: hover.y + 14, left: Math.min(hover.x + 14, hover.width - TOOLTIP_WIDTH - 8), maxWidth: TOOLTIP_WIDTH}}
                >
                    <strong>{point.title}</strong>
                    {point.details.map((detail, i) => <div key={i}>{detail}</div>)}
                </div>
            : null}
        </>
    );
}

function Legend({input, scene, resultsFailed}) {
    const searched = input.clusters.filter(c => c.color);
    const {counts} = scene;
    let resultsNote = null;
    if (resultsFailed) {
        resultsNote = "The result embeddings couldn't be loaded, so results aren't shown.";
    } else if (counts.unplacedResults > 0) {
        resultsNote = `${plural(counts.unplacedResults, 'result')} without an array embedding ${counts.unplacedResults === 1 ? "isn't" : "aren't"} shown.`;
    }
    return (
        <div>
            <div className={styles.clusterMapLegend}>
                {searched.map(cluster => (
                    <span key={cluster.label}><i aria-hidden="true" className={styles.legendSwatch} style={{backgroundColor: cluster.color}}/>{`${cluster.label} (${plural(cluster.size, 'hit')})`}</span>
                ))}
                <span><i aria-hidden="true" className={styles.legendSwatch} style={{backgroundColor: UNCLUSTERED_COLOR}}/>Not searched or below min_cluster_size</span>
                <span><i aria-hidden="true" className={styles.legendDisc}/>Lexical hit</span>
                <span><i aria-hidden="true" className={styles.legendRing}/>Centroid</span>
                <span><i aria-hidden="true" className={styles.legendSquare}/>Result</span>
                <span><i aria-hidden="true" className={styles.legendHitResult}/>Hit that is also a result</span>
            </div>
            <p className={styles['param-comment']}>
                {`t-SNE of the hits' embeddings, drawing each cluster's hits together; centroids and results are placed into it, and lines connect each centroid to the results it scored. Positions are approximate: nearby points are similar, but distances between far-apart groups don't mean much, and the farthest points are pulled in. `}
                {resultsNote ? `${resultsNote} ` : ''}
                Drag to rotate, scroll or pinch to zoom, double-click to reset. With the map focused, arrow keys rotate, + and - zoom, and 0 resets.
            </p>
        </div>
    );
}

// Clusters numbered by first appearance, so re-ranking the same clusters keeps the layout.
function partitionLabels(clusters) {
    const numbers = new Map();
    return clusters.map(cluster => {
        if (cluster === null) return null;
        if (!numbers.has(cluster)) numbers.set(cluster, numbers.size);
        return numbers.get(cluster);
    });
}

function WormholeMap({map, results, breakdown, loading}){
    const {schema} = useApp();
    const [expanded, setExpanded] = useState(true);
    const resultIds = useMemo(() => {
        const hitIds = new Set((map?.hits || []).map(hit => hit.id));
        return (results || []).map(r => String(r._id)).filter(id => !hitIds.has(id));
    }, [map, results]);
    const {embeddings, loading: embeddingsLoading, failed} = useResultEmbeddings(resultIds, schema, {enabled: expanded && !!map});

    // Laid out once the result embeddings are in, so each search is laid out once.
    const request = useMemo(() => {
        if (!expanded || !map || map.hits.length === 0 || !embeddings) {
            return null;
        }
        const placed = resultIds.filter(id => embeddings.has(id));
        const labels = partitionLabels(map.hits.map(hit => hit.cluster));
        const alignKey = JSON.stringify(map.hits.map(hit => hit.id));
        return {
            hitKey: JSON.stringify([alignKey, labels]),
            alignKey,
            hits: map.hits.map(hit => hit.embedding),
            labels,
            others: [...map.centroids.map(c => c.vector), ...placed.map(id => embeddings.get(id))],
            data: {map, results, breakdown, placed, failed}
        };
    }, [expanded, map, results, breakdown, resultIds, embeddings, failed]);
    const {layout, pending, error} = useLayout3d(request);

    const scene = useMemo(() => {
        if (!layout) {
            return null;
        }
        const {map: input, results: shown, breakdown: shownBreakdown, placed} = layout.data;
        const centroidCount = input.centroids.length;
        return buildScene({
            input,
            positions: {
                hits: layout.hitPositions,
                centroids: layout.others.slice(0, centroidCount),
                results: new Map(placed.map((id, i) => [id, layout.others[centroidCount + i]]))
            },
            results: shown,
            breakdown: shownBreakdown
        });
    }, [layout]);

    if (!map) {
        return <></>;
    }
    const updating = loading || embeddingsLoading || pending;
    return (
        <section className={styles.clusterMap} aria-labelledby="cluster-map-heading">
            <div className={styles.clusterMapHeader}>
                <h2 id="cluster-map-heading">Cluster Map</h2>
                <Button size="xsmall" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="cluster-map-body">
                    {expanded ? "Hide" : "Show"}
                </Button>
            </div>
            {expanded ?
                <div id="cluster-map-body">
                    <div className={styles.clusterMapStage}>
                        {scene ? <MapCanvas scene={scene}/> : <div className={styles.clusterMapPlaceholder}>{error ? "" : "Laying out the hits..."}</div>}
                        {updating && scene ? <span className={styles.clusterMapUpdating}>Updating...</span> : null}
                    </div>
                    {error ? <p className={styles['param-comment']}>{`The cluster map layout failed: ${error}`}</p> : null}
                    {scene ? <Legend input={layout.data.map} scene={scene} resultsFailed={layout.data.failed}/> : null}
                </div>
            : null}
        </section>
    );
}

export default WormholeMap;
