export const HOOK_NAME = "document-reader-guard"

export const BINARY_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".doc",
  ".xlsx",
  ".xls",
  ".pptx",
  ".ppt",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".mp3",
  ".wav",
] as const

export const BLOCKED_PATTERNS: RegExp[] = [
  /\bpdftotext\b/,
  /\bpdfinfo\b/,
  /\bpandoc\b.*\.(pdf|docx?|xlsx?|pptx?)/,
  /\blibreoffice\b|\bsoffice\b/,
  /\bcat\s+[^|&;]*\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp3|wav)/,
  /\bhead\s+[^|&;]*\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp3|wav)/,
  /\btail\s+[^|&;]*\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp3|wav)/,
  /\bless\s+[^|&;]*\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp3|wav)/,
  /\bpython3?\b.*(fitz|pymupdf|pdfminer|pdfplumber|python-pptx|\bdocx\b|openpyxl|pillow|\bPIL\b)/,
  /\bpython3?\b[^|&;]*\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|gif|webp|mp3|wav)/,
  /\bmarkitdown\b/,
]

export const READ_BLOCK_MESSAGE =
  "[document-reader-guard] BLOCKED: use document_to_markdown (native tool, path-based) for PDF/Office/binary documents — Read bypasses the untrusted-content labelling and the containment/size limits. Pass a workspace-relative or absolute path, e.g. {\"path\":\"docs/spec.pdf\"}. A document outside the workspace root is rejected unless its directory is listed in `tool_gating.documents_extra_roots`. Delegate to construct for summarization to keep context clean."

export const BASH_BLOCK_MESSAGE =
  "[document-reader-guard] BLOCKED: do not read documents via bash CLIs (pdftotext, pdfinfo, pandoc, libreoffice, cat/head/tail, python fitz/pypdf/pdfminer/pdfplumber, markitdown). Use document_to_markdown with a filesystem path; add outside-workspace directories to `tool_gating.documents_extra_roots` to read them."
