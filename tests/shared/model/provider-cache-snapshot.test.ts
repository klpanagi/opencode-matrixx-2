import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test"
import * as fs from "node:fs"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
	updateConnectedProvidersCache,
	writeProviderModelsCache,
} from "../../../src/shared/model/connected-providers-cache"
import {
	fetchAvailableModels,
	isAnyFallbackModelAvailable,
	isAnyProviderConnected,
} from "../../../src/shared/model/model-availability"
import { resolveModelPipeline } from "../../../src/shared/model/model-resolution-pipeline"
import * as logger from "../../../src/shared/runtime/logger"

interface FsCounter {
	readonly existsSync: number
	readonly readFileSync: number
}

describe("provider-cache-snapshot", () => {
	let tempDir: string
	let originalXdgCache: string | undefined
	const restores: Array<() => void> = []

	beforeEach(() => {
		tempDir = mkdtempSync(join(tmpdir(), "matrixx-provider-snapshot-test-"))
		originalXdgCache = process.env.XDG_CACHE_HOME
		process.env.XDG_CACHE_HOME = tempDir
		const logSpy = spyOn(logger, "log").mockImplementation(() => {})
		restores.push(() => logSpy.mockRestore())
	})

	afterEach(() => {
		for (const restore of restores.splice(0)) restore()
		mock.restore()
		if (originalXdgCache !== undefined) process.env.XDG_CACHE_HOME = originalXdgCache
		else delete process.env.XDG_CACHE_HOME
		rmSync(tempDir, { recursive: true, force: true })
	})

	function cacheDir(): string {
		const dir = join(tempDir, "matrixx")
		mkdirSync(dir, { recursive: true })
		return dir
	}

	function writeConnectedFile(connected: string[]): void {
		writeFileSync(
			join(cacheDir(), "connected-providers.json"),
			JSON.stringify({ connected, updatedAt: "2026-01-01T00:00:00.000Z" }),
		)
	}

	function writeProviderModelsFile(data: { models: Record<string, string[]>; connected: string[] }): void {
		writeFileSync(
			join(cacheDir(), "provider-models.json"),
			JSON.stringify({ ...data, updatedAt: "2026-01-01T00:00:00.000Z" }),
		)
	}

	function writeModelsJson(data: Record<string, unknown>): void {
		const dir = join(tempDir, "opencode")
		mkdirSync(dir, { recursive: true })
		writeFileSync(join(dir, "models.json"), JSON.stringify(data))
	}

	function spyOnFs(): {
		counts: () => FsCounter
		stop: () => FsCounter
	} {
		const existsSpy = spyOn(fs, "existsSync")
		const readSpy = spyOn(fs, "readFileSync")
		restores.push(() => existsSpy.mockRestore())
		restores.push(() => readSpy.mockRestore())
		const read = (): FsCounter => ({
			existsSync: existsSpy.mock.calls.length,
			readFileSync: readSpy.mock.calls.length,
		})
		return {
			counts: read,
			stop: () => {
				const result = read()
				existsSpy.mockRestore()
				readSpy.mockRestore()
				return result
			},
		}
	}

	it("#given connected cache #when resolveModelPipeline runs one pass with category default and fallback chain #then reads the cache at most once", () => {
		writeConnectedFile(["openai"])
		const fsSpy = spyOnFs()

		const result = resolveModelPipeline({
			intent: { categoryDefaultModel: "anthropic/claude-opus-4-6" },
			constraints: { availableModels: new Set() },
			policy: {
				fallbackChain: [{ providers: ["openai"], model: "gpt-5.2" }],
				systemDefaultModel: "system/default",
			},
		})

		const counts = fsSpy.stop()
		expect(result?.model).toBe("openai/gpt-5.2")
		expect(result?.provenance).toBe("provider-fallback")
		expect(counts.existsSync).toBeLessThanOrEqual(1)
		expect(counts.readFileSync).toBeLessThanOrEqual(1)
	})

	it("#given provider-models cache #when fetchAvailableModels runs one pass #then reads the cache at most once", async () => {
		writeProviderModelsFile({ models: { openai: ["gpt-5.2"] }, connected: ["openai"] })
		const fsSpy = spyOnFs()

		const result = await fetchAvailableModels(undefined, { connectedProviders: ["openai"] })

		const counts = fsSpy.stop()
		expect([...result]).toEqual(["openai/gpt-5.2"])
		expect(counts.existsSync).toBeLessThanOrEqual(1)
		expect(counts.readFileSync).toBeLessThanOrEqual(1)
	})

	it("#given connected cache #when isAnyFallbackModelAvailable and isAnyProviderConnected run #then each pass reads the cache at most once", () => {
		writeConnectedFile(["openai"])
		const fsSpy = spyOnFs()

		const fallbackAvailable = isAnyFallbackModelAvailable(
			[{ providers: ["openai"], model: "gpt-5.2" }],
			new Set(),
		)
		const afterFallback = fsSpy.counts()
		const providerConnected = isAnyProviderConnected(["openai"], new Set())
		const counts = fsSpy.stop()

		expect(fallbackAvailable).toBe(true)
		expect(providerConnected).toBe(true)
		expect(afterFallback.existsSync).toBeLessThanOrEqual(1)
		expect(afterFallback.readFileSync).toBeLessThanOrEqual(1)
		expect(counts.existsSync - afterFallback.existsSync).toBeLessThanOrEqual(1)
		expect(counts.readFileSync - afterFallback.readFileSync).toBeLessThanOrEqual(1)
	})

	it("#given both cache files #when snapshot reads each cache twice #then each cache is read once", async () => {
		const { createProviderCacheSnapshot } = await import("../../../src/shared/model/provider-cache-snapshot")
		writeConnectedFile(["openai", "anthropic"])
		writeProviderModelsFile({ models: { openai: ["gpt-5.2"] }, connected: ["openai"] })
		const fsSpy = spyOnFs()

		const snapshot = createProviderCacheSnapshot()
		const connectedFirst = snapshot.readConnected()
		const connectedSecond = snapshot.readConnected()
		const modelsFirst = snapshot.readProviderModels()
		const modelsSecond = snapshot.readProviderModels()

		const counts = fsSpy.stop()
		expect(connectedFirst).toEqual(["openai", "anthropic"])
		expect(connectedSecond).toEqual(["openai", "anthropic"])
		expect(modelsFirst?.models).toEqual({ openai: ["gpt-5.2"] })
		expect(modelsSecond?.models).toEqual({ openai: ["gpt-5.2"] })
		expect(counts.existsSync).toBe(2)
		expect(counts.readFileSync).toBe(2)
	})

	it("#given missing connected cache #when snapshot reads twice #then null is memoized without a second existsSync", async () => {
		const { createProviderCacheSnapshot } = await import("../../../src/shared/model/provider-cache-snapshot")
		const fsSpy = spyOnFs()

		const snapshot = createProviderCacheSnapshot()
		expect(snapshot.readConnected()).toBeNull()
		expect(snapshot.readConnected()).toBeNull()

		const counts = fsSpy.stop()
		expect(counts.existsSync).toBe(1)
		expect(counts.readFileSync).toBe(0)
	})

	it("#given provider-models cache written between passes #when a new fetchAvailableModels pass runs #then it observes the new models", async () => {
		writeProviderModelsFile({ models: { openai: ["gpt-5.2"] }, connected: ["openai"] })
		const firstPass = await fetchAvailableModels(undefined, { connectedProviders: ["openai"] })
		expect([...firstPass]).toEqual(["openai/gpt-5.2"])

		writeProviderModelsCache({
			models: { anthropic: ["claude-opus-4-6"] },
			connected: ["anthropic"],
		})

		const secondPass = await fetchAvailableModels(undefined, { connectedProviders: ["anthropic"] })
		expect([...secondPass]).toEqual(["anthropic/claude-opus-4-6"])
	})

	it("#given connected cache written between passes #when a new resolveModelPipeline pass runs #then it observes the new providers", async () => {
		writeConnectedFile(["openai"])
		const firstPass = resolveModelPipeline({
			intent: {},
			constraints: { availableModels: new Set() },
			policy: {
				fallbackChain: [{ providers: ["openai"], model: "gpt-5.2" }],
				systemDefaultModel: "system/default",
			},
		})
		expect(firstPass?.model).toBe("openai/gpt-5.2")

		await updateConnectedProvidersCache({
			provider: {
				list: async () => ({
					data: {
						connected: ["google"],
						all: [{ id: "google", models: { "gemini-3-pro": {} } }],
					},
				}),
			},
		})

		const secondPass = resolveModelPipeline({
			intent: {},
			constraints: { availableModels: new Set() },
			policy: {
				fallbackChain: [{ providers: ["google"], model: "gemini-3-pro" }],
				systemDefaultModel: "system/default",
			},
		})
		expect(secondPass?.model).toBe("google/gemini-3-pro")
	})

	it("#given two snapshots created across passes #when the cache is rewritten #then only the fresh snapshot observes the update", async () => {
		const { createProviderCacheSnapshot } = await import("../../../src/shared/model/provider-cache-snapshot")
		writeConnectedFile(["openai"])

		const firstSnapshot = createProviderCacheSnapshot()
		expect(firstSnapshot.readConnected()).toEqual(["openai"])

		writeConnectedFile(["anthropic"])
		const secondSnapshot = createProviderCacheSnapshot()

		expect(secondSnapshot).not.toBe(firstSnapshot)
		expect(secondSnapshot.readConnected()).toEqual(["anthropic"])
		expect(firstSnapshot.readConnected()).toEqual(["openai"])
	})

	it("#given a snapshot already read in a pass #when fetchAvailableModels receives it #then it reuses the snapshot without another cache read", async () => {
		const { createProviderCacheSnapshot } = await import("../../../src/shared/model/provider-cache-snapshot")
		writeProviderModelsFile({ models: { openai: ["gpt-5.2"] }, connected: ["openai"] })
		const snapshot = createProviderCacheSnapshot()
		const fsSpy = spyOnFs()

		snapshot.readProviderModels()
		const beforeFetch = fsSpy.counts()
		const result = await fetchAvailableModels(undefined, {
			connectedProviders: ["openai"],
			providerCacheSnapshot: snapshot,
		})
		const counts = fsSpy.stop()

		expect([...result]).toEqual(["openai/gpt-5.2"])
		expect(counts.existsSync - beforeFetch.existsSync).toBe(0)
		expect(counts.readFileSync - beforeFetch.readFileSync).toBe(0)
	})

	it("#given provider-models cache with providerCount 0 #when fetchAvailableModels runs #then it still falls back to models.json", async () => {
		writeProviderModelsFile({ models: {}, connected: ["google"] })
		writeModelsJson({ google: { models: { "gemini-3-pro": {} } } })

		const result = await fetchAvailableModels(undefined, { connectedProviders: ["google"] })

		expect(result.has("google/gemini-3-pro")).toBe(true)
	})
})
