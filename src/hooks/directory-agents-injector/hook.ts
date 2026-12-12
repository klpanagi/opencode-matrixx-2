import type { PostReadInjectorConfig } from "../../config/schema/post-read-injector";
import type { MatrixxContext } from "../../plugin/tool/context";
import { createPostReadInjectorHook } from "../post-read-injector/hook";

export function createDirectoryAgentsInjectorHook(
  ctx: MatrixxContext,
  postReadInjectorConfig?: PostReadInjectorConfig,
) {
  return createPostReadInjectorHook(ctx, {
    trackedTools: ["read"],
    injectorId: "directory-agents-injector",
    postReadInjectorConfig,
  });
}
