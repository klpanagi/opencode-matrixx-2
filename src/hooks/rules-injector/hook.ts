import type { PostReadInjectorConfig } from "../../config/schema/post-read-injector";
import type { MatrixxContext } from "../../plugin/tool/context";
import { createPostReadInjectorHook } from "../post-read-injector/hook";

export function createRulesInjectorHook(
  ctx: MatrixxContext,
  postReadInjectorConfig?: PostReadInjectorConfig,
) {
  return createPostReadInjectorHook(ctx, {
    trackedTools: ["read", "write", "edit", "multiedit"],
    postReadInjectorConfig,
  });
}
