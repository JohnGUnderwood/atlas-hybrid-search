import Button from '@leafygreen-ui/button';
import styles from "./shared.module.css";

// Runs the search with the edited params; stays in view at the bottom of the sidebar while it scrolls.
function ApplyParams({dirty, onApply}){
    return (
        <div className={styles.applyParams}>
            <Button variant="primary" disabled={!dirty} onClick={onApply}>Apply</Button>
            <span className={styles['param-comment']}>{dirty ? "Changes not applied yet" : "Results match these params"}</span>
        </div>
    )
}

export default ApplyParams;
