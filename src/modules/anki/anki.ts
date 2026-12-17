// AnkiConnect's supported version-6 API also works with older Desktop installations.
// Keep requests on loopback; vocabulary and API keys never go to a remote service.
export const ANKI_CONNECT_URL = "https://ankiweb.net/shared/info/2055492159";
export const ANKI_TIMEOUT_MS = 10_000;

export interface AnkiSettings {
  port?: string;
  apiKey?: string;
}

export interface VocabularyNote {
  deckName: string;
  modelName: string;
  fields: Record<string, string>;
  tags: string[];
  options: { allowDuplicate: false };
}

export function ankiEndpoint(port = "8765"): string {
  const value = port.trim() || "8765";
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error("AnkiConnect Port must be a number between 1 and 65535.");
  }
  return `http://127.0.0.1:${Number(value)}/`;
}

export function plainTextToHtml(text: string): string {
  return text.trim()
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;")
    .replace(/\r\n?|\n/g, "<br>");
}

export function parseTags(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/u).filter(Boolean))];
}

export function vocabularyNote(
  deckName: string,
  modelName: string,
  fieldNames: string[],
  values: Record<string, string>,
  tags: string,
): VocabularyNote {
  if (!deckName || !modelName || !fieldNames.length) {
    throw new Error("Choose a deck and note type with at least one field.");
  }
  const fieldText = (name: string) => Object.hasOwn(values, name) ? values[name] : "";
  if (!fieldText(fieldNames[0]).trim()) {
    throw new Error(`Enter a value for ${fieldNames[0]}.`);
  }
  return {
    deckName,
    modelName,
    fields: Object.fromEntries(fieldNames.map((name) => [name, plainTextToHtml(fieldText(name))])),
    tags: parseTags(tags),
    options: { allowDuplicate: false },
  };
}

export function savedSelection(raw?: string): { deckName?: string; modelName?: string } {
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const selection = value as Record<string, unknown>;
    return {
      ...(typeof selection.deckName === "string" ? { deckName: selection.deckName } : {}),
      ...(typeof selection.modelName === "string" ? { modelName: selection.modelName } : {}),
    };
  } catch {
    return {};
  }
}

export function chooseName(names: string[], saved: string | undefined, fallback: string): string {
  return saved && names.includes(saved) ? saved : names.includes(fallback) ? fallback : names[0] ?? "";
}

export function createAnkiClient(settings: AnkiSettings = {}) {
  async function invoke(action: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const endpoint = ankiEndpoint(settings.port);
    let body: unknown;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action, version: 6, params,
          ...(settings.apiKey ? { key: settings.apiKey } : {}),
        }),
        redirect: "error",
        signal: AbortSignal.timeout(ANKI_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      body = await response.json();
    } catch {
      const warning = action === "addNote" ? " The note may have been saved; check Anki before retrying." : "";
      throw new Error(`Cannot reach AnkiConnect. Open Anki, load a profile, and check the add-on and port.${warning}`);
    }
    if (!body || typeof body !== "object" || !("result" in body) || !("error" in body)) {
      throw new Error(`Invalid AnkiConnect response. Check the add-on and port.${action === "addNote" ? " Check Anki before retrying; the note may have been saved." : ""}`);
    }
    if (body.error !== null) {
      throw new Error(typeof body.error === "string" ? body.error : "AnkiConnect returned an error.");
    }
    return body.result;
  }

  async function names(action: string, params?: Record<string, unknown>): Promise<string[]> {
    const result = await invoke(action, params);
    if (!Array.isArray(result) || !result.every((name) => typeof name === "string" && name.trim())) {
      throw new Error("AnkiConnect returned an invalid list of names.");
    }
    return [...new Set(result)];
  }

  return {
    deckNames: () => names("deckNames"),
    modelNames: () => names("modelNames"),
    modelFieldNames: (modelName: string) => names("modelFieldNames", { modelName }),
    async addNote(note: VocabularyNote): Promise<number> {
      const result = await invoke("addNote", { note });
      if (typeof result !== "number" || !Number.isSafeInteger(result) || result <= 0) {
        throw new Error("Anki did not confirm a saved note. Check Anki before retrying.");
      }
      return result;
    },
    browseNote: (noteId: number) => invoke("guiBrowse", { query: `nid:${noteId}` }),
  };
}
