import {
  DEFAULT_DOD_COMMANDS,
  DOD_DESCRIPTION,
  resolveDefinitionOfDone,
} from "../../process-contract"

const DOD = resolveDefinitionOfDone()
const DOD_COMMAND = DEFAULT_DOD_COMMANDS.join(" && ")
const DOD_LSP_GATE = DOD.requireLspClean
  ? "- lsp_diagnostics clean (0 errors) required on the generated files."
  : "- lsp_diagnostics advisory on the generated files."

export const BDD_PIPELINE_TEMPLATE = `# /bdd-pipeline

Full BDD pipeline: parse one or more .feature files, generate a Contract, run
the 3 parallel subagents (tests, frontend, backend), and write a per-feature
ANALYSIS.md. The pipeline is implemented as a tool — same input produces the
same task shape every run.

## Usage

\`\`\`
/bdd-pipeline <feature-path|dir|glob> --out <out-dir> [--force]
\`\`\`

Examples:
- Single file: \`/bdd-pipeline features/auth/login.feature --out ./generated\`
- Directory: \`/bdd-pipeline features/auth --out ./generated\`
- Glob: \`/bdd-pipeline "features/**/*.feature" --out ./generated\`

## What to do

1. Call the \`bdd_pipeline_run\` tool with the resolved inputs:

   \`\`\`json
   {
     "featurePaths": ["<absolute path(s) or glob(s)>"],
     "outDir": "<absolute output dir>",
     "force": false
   }
   \`\`\`

   The tool returns \`{ success, count, passed, failed, results[] }\`. Each
   \`result\` contains \`status\`, per-stage \`tests_passed\`/\`tests_failed\`,
   \`filesCreated\`, \`missingOutputs\`, and \`error\`.

2. Report the aggregated result. PASS means every feature has \`status: "PASS"\`
   (all 3 subagent stages completed + the file-existence gate passed). FAIL
   otherwise — list the failing features, failing stages, and missing outputs.

3. Do NOT spawn subagents, parse .feature files, generate components, or write
   ANALYSIS.md yourself — the tool does all of that.

4. Verify the generated output against the shared definition-of-done gate:
   - Shared gate command: \`${DOD_COMMAND}\`
   - ${DOD_DESCRIPTION}
   ${DOD_LSP_GATE}

5. Git scope depends on the target project:

   - **Generated demo projects** (output under a demo/out directory):
     NEVER run \`git commit\`, \`git add\`, \`git push\`, \`git rebase\`,
     \`git reset\`, \`git tag\`, or any other git command. The pipeline runner is
     responsible for version control for demo projects.
   - **Matrixx repository contributions**: follow repo law — branch from \`dev\`,
     open a PR targeting \`dev\` (never \`master\`), and merge with a merge commit ONLY
     (squash merge is disabled and forbidden). Never \`--no-verify\` and
     never force-push. The pipeline performs no git automation itself; a
     human or outer flow ships the branch → PR → merge.
`
