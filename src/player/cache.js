// Tiny Map-based caches: parsed scenes and decoded assets.

export function createCacheStore() {
    const sceneCache = new Map();   // url -> { definition, warnings }
    const assetCache = new Map();   // url -> decoded asset

    return {
        sceneCache,
        assetCache,

        getScene(url) {
            return sceneCache.get(url);
        },
        putScene(url, parsed) {
            sceneCache.set(url, parsed);
            return parsed;
        },

        getAsset(url) {
            return assetCache.get(url);
        },
        putAsset(url, decoded) {
            assetCache.set(url, decoded);
            return decoded;
        },

        clear() {
            sceneCache.clear();
            assetCache.clear();
        }
    };
}
