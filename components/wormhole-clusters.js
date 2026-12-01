// Clusters found among the top lexical hits, shown in the Wormhole Vectors sidebar
import { useState } from "react";
import Card from '@leafygreen-ui/card';
import { Chip } from "@leafygreen-ui/chip";
import Button from '@leafygreen-ui/button';
import { Label } from '@leafygreen-ui/typography';
import JsonModal from "./json-modal";
import styles from "./shared.module.css";

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function WormholeClusters({wormhole}){
    const [open, setOpen] = useState(false);
    if(!wormhole){
        return <></>;
    }

    const lexicalHits = plural(wormhole.hits + wormhole.skippedHits, 'lexical hit');
    const clustering = `${plural(wormhole.clusterCount, 'cluster')}, searching with ${wormhole.searched}.`;
    const summary = [
        wormhole.skippedHits > 0
            ? `${lexicalHits}, ${wormhole.skippedHits} without an array embedding. ${wormhole.hits} clustered into ${clustering}`
            : `${lexicalHits} in ${clustering}`,
        wormhole.smallClusterHits > 0 ? `${plural(wormhole.smallClusterHits, 'hit')} in clusters below min_cluster_size.` : null
    ].filter(Boolean).join(' ');

    return (
        <div>
            <h2>Clusters</h2>
            <p className={styles['param-comment']}>{summary}</p>
            <Button size="small" onClick={() => setOpen(true)}>Show Lexical Query</Button>
            {wormhole.clusters.map((cluster, index) => (
                <Card key={index} className={styles.clusterCard} style={{borderLeftColor: cluster.used ? cluster.color : undefined}}>
                    <Label>{cluster.label}</Label>
                    <p className={styles['param-comment']}>
                        {`${plural(cluster.size, 'hit')}, avg score ${cluster.avgScore.toFixed(2)}${cluster.used && wormhole.weighted ? `, weight ${cluster.weight.toFixed(2)}` : ''}`}
                    </p>
                    <div className={styles.clusterMembers}>
                        {cluster.titles.map((title, i) => (
                            <Chip key={i} label={title} variant={cluster.used ? "green" : "gray"} chipTruncationLocation="end" chipCharacterLimit={28}/>
                        ))}
                    </div>
                </Card>
            ))}
            <JsonModal open={open} setOpen={setOpen} title="Lexical Search Pipeline" json={wormhole.lexicalQuery}/>
        </div>
    )
}

export default WormholeClusters;
