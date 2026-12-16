/** Cliente de Overpass con reintentos y servidores espejo (el servidor principal a veces da 502/504). */
const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
  geometry?: { lat: number; lon: number }[];
}

export async function overpass(query: string, label = 'consulta'): Promise<{ elements: OsmElement[]; osm3s?: unknown }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of MIRRORS) {
      try {
        process.stdout.write(`  ${label}: ${new URL(url).host} ... `);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'palermista-map-builder' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(240_000),
        });
        const text = await res.text();
        if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`HTTP ${res.status}: ${text.slice(0, 80)}`);
        const json = JSON.parse(text);
        if (json.remark && /runtime error/i.test(json.remark)) throw new Error(json.remark);
        console.log(`ok (${json.elements.length} elementos)`);
        return json;
      } catch (e) {
        lastErr = e;
        console.log(`falló (${(e as Error).message})`);
      }
    }
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  throw lastErr;
}
