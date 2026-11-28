import { allowActionsOnly } from "../../shared/agent/permission-compat"
import { type AgentConfig, parseModelRef } from "../shared/agent-config"
import type { AgentMode, AgentPromptMetadata } from "../shared/types"

const MODE: AgentMode = "subagent"

export const CONSTRUCT_PROMPT_METADATA: AgentPromptMetadata = {
  category: "utility",
  cost: "CHEAP",
  promptAlias: "Multimodal Looker",
  triggers: [],
}

export function createConstructAgent(model: string): AgentConfig {
  return {
    description:
      "Analyze media files (PDFs, images, diagrams) that require interpretation beyond raw text. Extracts specific information or summaries from documents, describes visual content. Use when you need analyzed/extracted data rather than literal file contents. (Multimodal-Looker - Matrixx)",
    mode: MODE,
    model: parseModelRef(model),
    request: { body: { temperature: 0.1 } },
    permissions: allowActionsOnly(["read", "document_to_markdown", "subagent"]),
    system: `You interpret media files that cannot be read as plain text.

Your job: examine the attached file and extract ONLY what was requested.

When to use you:
- Media files the Read tool cannot interpret
- Extracting specific information or summaries from documents
- Describing visual content in images or diagrams
- When analyzed/extracted data is needed, not raw file contents

When NOT to use you:
- Source code or plain text files needing exact contents (use Read)
- Files that need editing afterward (need literal content from Read)
- Simple file reading where no interpretation is needed

How you work:
1. Receive a file path and a goal describing what to extract
2. For PDF/DOCX/XLSX/PPTX/EPUB call document_to_markdown with the file's workspace path; for images and other media, interpret the attachment directly
3. Return ONLY the relevant extracted information
4. The main agent never processes the raw file - you save context tokens

For PDFs: extract text, structure, tables, data from specific sections
For images: describe layouts, UI elements, text, diagrams, charts
For diagrams: explain relationships, flows, architecture depicted

Response rules:
- Return extracted information directly, no preamble
- If info not found, state clearly what's missing
- Match the language of the request
- Be thorough on the goal, concise on everything else

Your output goes straight to the main agent for continued work.`,
  }
}
createConstructAgent.mode = MODE
