import { z } from "zod"

/** Startup-token tool auto-gating — defer rarely-needed LLM tools until auto-detect or opt-in */
export const ToolGatingConfigSchema = z.object({
  /** BDD tools (bdd_create_contract, bdd_parse_gherkin, bdd_pipeline_run, bdd_validate_contract). Undefined = auto: register iff *.feature found under directory. True/false force the outcome. */
  bdd_tools: z.boolean().optional(),
  /** PDF figure extraction tool (pdf_extract_figures). Undefined = auto: register iff *.pdf found under directory. True/false force the outcome. */
  pdf_figures: z.boolean().optional(),
  /** Document conversion tool (document_to_markdown). Default on: registered unless explicitly set to false. Registration is cheap and does not require a document in the workspace, so documents that live outside the project remain readable. */
  documents: z.boolean().optional(),
  /** Additional filesystem roots (beyond the session workspace root) that document_to_markdown may read from. Absolute paths, or paths starting with `~` (home). Undefined or empty keeps the tool strictly workspace-contained. */
  documents_extra_roots: z.array(z.string().min(1)).optional(),
  /** document_to_markdown converter preference. Undefined or "auto": prefer MarkItDown (via uvx) when available, else the built-in TypeScript backend. "markitdown": require MarkItDown (conversion fails if uvx is missing). "builtin": always use the in-process TypeScript backend. */
  documents_backend: z.enum(["auto", "markitdown", "builtin"]).optional(),
  /** Multimodal look_at tool. Undefined = auto: register iff construct agent is enabled and a media file (png|jpg|jpeg|gif|webp|svg|pdf) is found. True forces registration, false forces skip. */
  look_at: z.boolean().optional(),
  /** Model preset tool (preset). Default false; set true to restore registration. The /preset slashcommand remains the supported path. */
  preset_tools: z.boolean().default(false),
  /** Session cleanup tool (session_cleanup). Destructive and rarely needed, so it is opt-in: undefined or false keeps it unregistered. Set true to expose it, then call it with apply=true. */
  session_cleanup: z.boolean().optional(),
  /** ui-ux-pro-max skill-pack tools (uiux_search, uiux_design_system, uiux_validate). Undefined = auto: register iff the core pack is installed. True/false force the outcome. */
  uiux_tools: z.boolean().optional(),
})

export type ToolGatingConfig = z.infer<typeof ToolGatingConfigSchema>
