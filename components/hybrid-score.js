import { palette } from '@leafygreen-ui/palette';
import { scoreContributions } from '../lib/scoreContributions';
import styles from "./shared.module.css";

const LEXICAL_COLOR = palette.blue.light1;
const VECTOR_COLOR = palette.green.dark1;
// Distinct colors for techniques that fuse more than two pipelines, used in order.
const PIPELINE_COLORS = [
    palette.green.dark1,
    palette.blue.base,
    palette.purple.base,
    palette.yellow.dark2,
    palette.red.base,
    palette.gray.dark1,
    palette.blue.dark2,
    palette.green.base,
];

const percent = share => `${Math.round(share*100)}%`;

// Breaks a fused score down by input pipeline.
// `breakdown` is {method, pipelines: [{name, label, weight, color}]}.
function HybridScore({result,breakdown}) {
    const contributions = scoreContributions(result, breakdown)
        .map((c, i) => ({...c, label: breakdown.pipelines[i].label, color: breakdown.pipelines[i].color}));
    const score = typeof result.score === "number" ? result.score : 0;

    return (
        <div style={{paddingTop:"5px"}}>
            <em style={{fontSize:"smaller"}}>Scoring for this result: {`${contributions.map(c => c.contribution.toFixed(3)).join(" + ")} = ${score.toFixed(3)}`}</em>
            <div className={styles.scoreBar}>
                {contributions.filter(c => c.share > 0).map(c => (
                    <span key={c.name} style={{width:percent(c.share),backgroundColor:c.color}}></span>
                ))}
            </div>
            <div className={styles.scoreLegend}>
                {contributions.map(c => (
                    <span key={c.name} style={{color:c.color}}>{`${c.label} ${percent(c.share)}`}</span>
                ))}
            </div>
        </div>
    )
}

export { LEXICAL_COLOR, VECTOR_COLOR, PIPELINE_COLORS };
export default HybridScore;
