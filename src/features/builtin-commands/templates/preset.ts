export const PRESET_TEMPLATE = `You are managing the active model preset.

This command is provided by the Matrixx plugin. It uses the built-in \`preset\` tool to list, show, or switch model presets — no external scripts or direct config edits needed.

## Usage

\`\`\`
/preset                  → Pick a preset interactively (opens a selection prompt)
/preset list             → List available presets and mark the active one
/preset show [<name>]    → Show a preset's agent/category model assignments (defaults to active)
/preset set <name>       → Switch the active preset for the current session (live)
/preset set <name> --save [--global|--project] → Also persist active_preset to config
\`\`\`

## Step 1: Determine the action

Parse the arguments passed to this command:

- No arguments → go to Step 2 (interactive selection).
- \`list\` → call \`preset\` with \`action: "list"\`.
- \`show\` → call \`preset\` with \`action: "show"\` (optionally \`name\`).
- \`set <name>\` → call \`preset\` with \`action: "set"\`, \`name: "<name>"\`.
- \`set <name> --save\` → also pass \`save: true\`; \`--global\` → \`scope: "global"\`, \`--project\` (default) → \`scope: "project"\`.

## Step 2: Interactive selection (no argument only)

When the user runs \`/preset\` with no preset name, let them select one instead of listing:

1. Call the \`preset\` tool with \`action: "list"\` to resolve the available preset names (it marks the active one).
2. If the \`question\` tool is available, call it with a single question and one option per preset:
   - \`header\`: a short label such as \`"Active preset"\` (max 30 chars).
   - \`question\`: e.g. \`"Select a model preset"\`.
   - \`options\`: one \`{ label: "<preset name>", description: "switch to <preset name>" }\` per preset, with the active preset first and \`" (Recommended)"\` appended to its label.
   The tool returns the chosen preset name in its answers.
3. Switch to the chosen preset by calling the \`preset\` tool with \`action: "set"\`, \`name: "<chosen>"\` (no \`save\` unless the user asked to persist).
4. Continue at Step 4 to confirm.

If the \`question\` tool is NOT available, fall back to calling \`preset\` with \`action: "list"\` and asking the user to run \`/preset set <name>\`.

## Step 3: Call the built-in \`preset\` tool

Use the \`preset\` tool with the resolved arguments. The tool validates the preset name, applies the session overlay (delegation categories switch immediately), and — with \`--save\` — persists \`active_preset\` to the project (\`.opencode/matrixx.jsonc\`) or global (\`~/.config/opencode/matrixx.jsonc\`) config.

The tool handles all validation and file operations — do NOT edit config files directly.

## Step 4: Confirm and instruct

After a successful switch:

1. Report the tool's output to the user.
2. Note that delegation categories use the new preset immediately (session-scoped live switch).
3. If \`--save\` was used, tell the user the persisted \`active_preset\` takes effect for builtin agents on the next session.

## Important constraints

- Use the built-in \`preset\` tool. Do NOT bypass it by editing config files directly.
- For interactive selection, use the \`question\` tool — do NOT dump a numbered list into chat and wait for free-form text.
- Do not invent preset names — if the requested name is unknown, report the available presets and stop.
- \`--save\` without a scope defaults to project scope.`
