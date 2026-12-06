/** Assembly tool description for LLM consumption */
export const TOOL_DESCRIPTION = `
Runs a multi-model vote: several models answer a question independently, their structured verdicts are aggregated deterministically in code, and a separate narrator model explains the result.

## When to use
- Critical decisions that benefit from independent perspectives
- Evaluating complex tradeoffs where bias reduction matters
- Validating architectural choices across model families
- When you want a confidence score grounded in agreement, not one model's opinion

## How it works
1. Voters: N models (configured by the user) answer independently and return a short canonical verdict plus confidence and notes.
2. Aggregation: verdicts are grouped deterministically; agreement and confidence are computed from the vote, not guessed by an LLM.
3. Narration: a separate model explains the decided verdict, lists genuine disagreements, and notes caveats. It cannot override the vote.
4. Escalation: a debate round runs only when agreement is low, bounded by \`rounds\`.

## Important
- Failed or timed-out voters are abstentions; a simple majority of requested voters (minimum 2) is required to trust a result.
- Voters run read-only and cannot modify the repository.
- Models are config-only; if the tool is unavailable, the user must configure \`assembly.providers\` and \`assembly.synthesizer\`.

## Output
A markdown report with the verdict, confidence, agreement, vote breakdown, narrated consensus, disagreements, and abstentions.
`
