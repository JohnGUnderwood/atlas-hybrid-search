import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = defineConfig([
    ...nextVitals,
    {
        rules: {
            // Result images come from arbitrary external hosts defined by the dataset,
            // which next/image cannot optimise without a per-host allowlist.
            "@next/next/no-img-element": "off",
        },
    },
    globalIgnores([".next/**", "node_modules/**", "public/**"]),
]);

export default eslintConfig;
