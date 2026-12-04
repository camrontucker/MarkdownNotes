/** Parsing for the structured note kinds (JSON, YAML), shared by their editor and tree view. */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A note's parsed value, why it couldn't be parsed, or null when it's empty. */
export type Parsed = { value: Json } | { error: string } | null;

export type YamlModule = typeof import('yaml');

export function parseJson(text: string): Parsed {
  if (!text.trim()) return null;
  try {
    return { value: JSON.parse(text) as Json };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export function parseYaml(yaml: YamlModule, text: string): Parsed {
  if (!text.trim()) return null;
  const doc = yaml.parseDocument(text);
  if (doc.errors.length) return { error: doc.errors[0].message };
  try {
    return { value: toJson(doc.toJS({ maxAliasCount: 1000 })) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** YAML can hold values JSON can't (e.g. maps with non-text keys); these become their JSON equivalents. */
function toJson(value: unknown): Json {
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), toJson(v)]));
  if (value instanceof Set) return [...value].map(toJson);
  if (Array.isArray(value)) return value.map(toJson);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  if (typeof value === 'bigint') return Number(value);
  return (value ?? null) as Json;
}

/** The YAML library is only needed by YAML notes (and converting to YAML), so it loads on first use. */
let yamlLoading: Promise<YamlModule> | null = null;
export const loadYaml = () => (yamlLoading ??= import('yaml'));
