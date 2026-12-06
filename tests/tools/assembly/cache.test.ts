/// <reference types="bun-types" />
import { beforeEach, describe, expect, test } from "bun:test"
import {
  _cacheSizeForTesting,
  _resetAssemblyCacheForTesting,
  assemblyCacheKey,
  cacheDelete,
  cacheGet,
  cacheSet,
} from "../../../src/tools/assembly/cache"
import { CACHE_MAX_ENTRIES } from "../../../src/tools/assembly/constants"

beforeEach(() => {
  _resetAssemblyCacheForTesting()
})

describe("assemblyCacheKey", () => {
  test("is stable across property order", () => {
    //#given / #when
    const a = assemblyCacheKey({ question: "q", mode: "consensus" })
    const b = assemblyCacheKey({ mode: "consensus", question: "q" })
    //#then
    expect(a).toBe(b)
  })
})

describe("cache", () => {
  test("expires entries after the ttl", async () => {
    //#given
    cacheSet("k", "v", 1)
    //#when
    await Bun.sleep(5)
    //#then
    expect(cacheGet("k")).toBeUndefined()
  })

  test("deletes corrupt or stale entries explicitly", () => {
    //#given
    cacheSet("k", "v", 60_000)
    //#when
    cacheDelete("k")
    //#then
    expect(cacheGet("k")).toBeUndefined()
  })

  test("caps the number of live entries", () => {
    //#given / #when
    for (let index = 0; index < CACHE_MAX_ENTRIES + 5; index++) {
      cacheSet(`k${index}`, "v", 60_000)
    }
    //#then
    expect(_cacheSizeForTesting()).toBe(CACHE_MAX_ENTRIES)
    expect(cacheGet("k0")).toBeUndefined()
    expect(cacheGet(`k${CACHE_MAX_ENTRIES + 4}`)).toBe("v")
  })
})
