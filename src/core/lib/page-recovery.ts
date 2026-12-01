/** Erreurs de chargement d'un fichier de page (Chrome, Firefox, Safari) : réseau coupé ou version mise à jour. */
export function isLoadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|Failed to fetch|Load failed|NetworkError|network connection was lost|ChunkLoadError|Unable to preload|valid JavaScript MIME type/i.test(
    message,
  );
}

const RELOAD_KEY = "page-recovery";
const RELOAD_WINDOW_MS = 2 * 60_000;
/** Attente avant chaque relance automatique ; ensuite, le client garde la main avec « Réessayer ». */
const RELOAD_DELAYS_MS = [300, 2_500, 6_000];

/** Délai avant la prochaine relance automatique, ou null si on a déjà assez essayé (ou stockage indisponible). */
export function nextReloadDelay() {
  try {
    const now = Date.now();
    const past = (JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? "[]") as number[]).filter(
      (t) => now - t < RELOAD_WINDOW_MS,
    );
    const delay = RELOAD_DELAYS_MS[past.length];
    if (delay === undefined) return null;
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify([...past, now]));
    // Mémoire temporaire : perdue à chaque relance, donc pas de relance automatique (risque de boucle).
    return "__temp" in sessionStorage ? null : delay;
  } catch {
    return null;
  }
}

/**
 * Navigateurs qui bloquent le stockage (navigation privée stricte, navigateur intégré d'une application) : on le
 * remplace par une mémoire temporaire, sinon toute la page plante.
 */
export const SAFE_STORAGE_SCRIPT = `(function(){["localStorage","sessionStorage"].forEach(function(k){try{var s=window[k];var t="__t";s.setItem(t,"1");s.removeItem(t)}catch(e){var m={};var f={getItem:function(i){return Object.prototype.hasOwnProperty.call(m,i)?m[i]:null},setItem:function(i,v){m[i]=String(v)},removeItem:function(i){delete m[i]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length},__temp:true};try{Object.defineProperty(window,k,{configurable:true,value:f})}catch(e2){}}})})();`;
