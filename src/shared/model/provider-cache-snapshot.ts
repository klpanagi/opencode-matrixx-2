import * as connectedProvidersCache from "./connected-providers-cache"

type ConnectedProviders = ReturnType<typeof connectedProvidersCache.readConnectedProvidersCache>
type ProviderModels = ReturnType<typeof connectedProvidersCache.readProviderModelsCache>

export interface ProviderCacheSnapshot {
	readConnected(): ConnectedProviders
	readProviderModels(): ProviderModels
}

/**
 * Create a short-lived snapshot for a single model-resolution pass.
 *
 * Each cache is read at most once per snapshot. The snapshot never outlives
 * the pass that created it and never sees writes made after its first read
 * for a cache; callers must create a fresh snapshot for every new pass.
 */
export function createProviderCacheSnapshot(): ProviderCacheSnapshot {
	let connectedRead = false
	let connected: ConnectedProviders = null
	let providerModelsRead = false
	let providerModels: ProviderModels = null

	return {
		readConnected() {
			if (!connectedRead) {
				connected = connectedProvidersCache.readConnectedProvidersCache()
				connectedRead = true
			}
			return connected
		},
		readProviderModels() {
			if (!providerModelsRead) {
				providerModels = connectedProvidersCache.readProviderModelsCache()
				providerModelsRead = true
			}
			return providerModels
		},
	}
}
