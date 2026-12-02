/**
 * Resolve um asset de imagem do Roblox (rbxassetid://123 ou só 123) para uma URL de PNG
 * que o navegador consegue carregar como textura.
 *
 * A API thumbnails.roblox.com não libera CORS, então passa pelo proxy do `ng serve`
 * (proxy.conf.json → /rbx-thumbnails). A imagem final vem de tr.rbxcdn.com, que libera CORS.
 * A miniatura tem até 420 px: serve para pré-visualizar no lab; o Roblox usa o original.
 */

const cache = new Map<string, Promise<string | null>>();

/** Extrai o número do asset, ou null se o texto não for um ID do Roblox. */
export function parseRobloxAssetId(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  const m = /^(?:rbxassetid:\/\/)?(\d{3,20})$/.exec(v);
  return m ? m[1] : null;
}

export function isRobloxAssetTexture(value: string | null | undefined): boolean {
  return Boolean(value?.trim().startsWith('rbxassetid://') && parseRobloxAssetId(value));
}

async function fetchThumbnailUrl(id: string): Promise<string | null> {
  // A miniatura pode estar "Pending" logo após o upload: tenta algumas vezes.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`/rbx-thumbnails/v1/assets?assetIds=${id}&size=420x420&format=Png&isCircular=false`);
      if (!res.ok) return null;
      const data = await res.json();
      const entry = data?.data?.[0];
      if (entry?.state === 'Completed' && typeof entry.imageUrl === 'string') return entry.imageUrl;
      if (entry?.state !== 'Pending') return null;
    } catch {
      return null;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

/** URL do PNG (cacheada por ID) ou null se o asset não existir, não for imagem ou o proxy estiver fora. */
export function resolveRobloxImageUrl(value: string | null | undefined): Promise<string | null> {
  const id = parseRobloxAssetId(value);
  if (!id) return Promise.resolve(null);
  let pending = cache.get(id);
  if (!pending) {
    pending = fetchThumbnailUrl(id);
    cache.set(id, pending);
    // Falhas não ficam em cache para sempre: permite tentar de novo depois.
    void pending.then((url) => { if (!url) cache.delete(id); });
  }
  return pending;
}
