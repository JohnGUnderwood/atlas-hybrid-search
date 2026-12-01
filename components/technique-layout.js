import LoadingIndicator from "./LoadingIndicator";
import styles from "./shared.module.css";

const NEEDS_VECTOR_MSG = "No results. Press Enter or 'Search' to run the query.";

// Tunables sidebar next to the results. `header` stays visible while results load.
function TechniqueLayout({sidebar, header=null, loading, children}){
    return (
        <div className={styles.techniqueGrid}>
            <div>{sidebar}</div>
            <div>
                {header}
                {loading
                    ?<LoadingIndicator description="Loading..."/>
                    :children
                }
            </div>
        </div>
    )
}

export { NEEDS_VECTOR_MSG };
export default TechniqueLayout;
