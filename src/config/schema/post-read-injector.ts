import { z } from "zod"

export const PostReadInjectorConfigSchema = z.object({
  /** Cache parsed rule-file content per session instead of re-reading it on every
   * injection pass (default: true). MATRIXX_RULE_CONTENT_CACHE=0 disables it. */
  rule_content_cache: z.boolean().default(true),
})

export type PostReadInjectorConfig = z.infer<typeof PostReadInjectorConfigSchema>
