import { useState } from "react";

// The sidebar edits `config`; searches run with `applied`, which only changes on
// apply() or reset(), so moving a slider or typing a filter doesn't search.
function useAppliedConfig(defaultConfig) {
    const [config, setConfig] = useState(defaultConfig);
    const [applied, setApplied] = useState(defaultConfig);

    const apply = () => setApplied(config);
    const reset = () => {
        setConfig(defaultConfig);
        setApplied(defaultConfig);
    };
    const dirty = JSON.stringify(config) !== JSON.stringify(applied);

    return {config, setConfig, applied, apply, reset, dirty};
}

export default useAppliedConfig;
