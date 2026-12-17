import {
  Action, ActionPanel, Form, getPreferenceValues, Icon, LaunchProps, LocalStorage,
  openCommandPreferences, showToast, Toast,
} from "@raycast/api";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ANKI_CONNECT_URL, AnkiSettings, chooseName, createAnkiClient, savedSelection, vocabularyNote,
} from "./anki";

const STORAGE_KEY = "anki-vocabulary.selection.v1";

export default function AddVocabularyForm(props: LaunchProps<{ arguments: { word?: string } }>) {
  const { port, apiKey } = getPreferenceValues<AnkiSettings>();
  const client = useMemo(() => createAnkiClient({ port, apiKey }), [port, apiKey]);
  const [refresh, setRefresh] = useState(0);
  const [catalog, setCatalog] = useState<{ decks: string[]; models: string[] }>();
  const [deckName, setDeckName] = useState("");
  const [modelName, setModelName] = useState("");
  const [fields, setFields] = useState<{ model: string; names: string[] }>();
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [tags, setTags] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [fieldError, setFieldError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const [lastNoteId, setLastNoteId] = useState<number>();
  const selection = useRef({ deckName: "", modelName: "" });
  selection.current = { deckName, modelName };
  const initialWord = props.arguments.word?.trim() ?? "";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    void (async () => {
      try {
        const [decks, models, raw] = await Promise.all([
          client.deckNames(), client.modelNames(),
          LocalStorage.getItem<string>(STORAGE_KEY).catch(() => undefined),
        ]);
        if (cancelled) return;
        if (!decks.length || !models.length) throw new Error("Create a deck and note type in Anki, then retry.");
        const saved = savedSelection(raw);
        setCatalog({ decks, models });
        setDeckName(chooseName(decks, selection.current.deckName || saved.deckName, "Default"));
        setModelName(chooseName(models, selection.current.modelName || saved.modelName, "Basic"));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not connect to Anki.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [client, refresh]);

  useEffect(() => {
    if (!modelName) return;
    let cancelled = false;
    setFields(undefined);
    setFieldError(undefined);
    void (async () => {
      try {
        const names = await client.modelFieldNames(modelName);
        if (cancelled) return;
        if (!names.length) throw new Error("This note type has no fields. Choose another note type.");
        setFields({ model: modelName, names });
      } catch (e) {
        if (!cancelled) setFieldError(e instanceof Error ? e.message : "Could not load note fields.");
      }
    })();
    return () => { cancelled = true; };
  }, [client, modelName, refresh]);

  const ready = !loading && !error && !fieldError && fields?.model === modelName;
  const values = Object.hasOwn(drafts, modelName) ? drafts[modelName] : fields ? { [fields.names[0]]: initialWord } : {};

  function editField(name: string, value: string) {
    if (saving.current) return;
    setDrafts((current) => ({
      ...current, [modelName]: { ...(Object.hasOwn(current, modelName) ? current[modelName] : values), [name]: value },
    }));
  }

  async function submit() {
    if (!ready || !fields || saving.current) return;
    let note;
    try {
      note = vocabularyNote(deckName, modelName, fields.names, values, tags);
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Check the Vocabulary", message: (e as Error).message });
      return;
    }
    saving.current = true;
    setIsSaving(true);
    try {
      const id = await client.addNote(note);
      setLastNoteId(id);
      setDrafts((current) => ({ ...current, [modelName]: {} }));
      let message = `Saved to ${deckName}. Ready for another word.`;
      try {
        await LocalStorage.setItem(STORAGE_KEY, JSON.stringify({ deckName, modelName }));
      } catch {
        message = `Saved to ${deckName}, but could not remember your deck and note type.`;
      }
      await showToast({ style: Toast.Style.Success, title: "Vocabulary Added to Anki", message });
    } catch (e) {
      await showToast({
        style: Toast.Style.Failure, title: "Could Not Add Vocabulary",
        message: e instanceof Error ? e.message : "Check Anki before retrying. Your text is still here.",
      });
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  async function browseLastNote() {
    if (!lastNoteId) return;
    try {
      await client.browseNote(lastNoteId);
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Could Not Open Note", message: (e as Error).message });
    }
  }

  return (
    <Form
      navigationTitle="Add Vocabulary to Anki"
      isLoading={loading || isSaving || (!error && !!modelName && !fields && !fieldError)}
      actions={
        <ActionPanel>
          {ready && <Action.SubmitForm title="Add Vocabulary to Anki" icon={Icon.Plus} onSubmit={submit} />}
          <Action
            title="Reload Decks and Note Types" icon={Icon.ArrowClockwise}
            shortcut={{ modifiers: ["cmd"], key: "r" }}
            onAction={() => { if (!saving.current) setRefresh((value) => value + 1); }}
          />
          {lastNoteId && <Action title="Show Last Added Note in Anki" icon={Icon.Book} onAction={browseLastNote} />}
          <Action.OpenInBrowser title="AnkiConnect Setup Guide" url={ANKI_CONNECT_URL} />
          <Action
            title="Configure AnkiConnect" icon={Icon.Gear}
            shortcut={{ modifiers: ["cmd"], key: "," }} onAction={openCommandPreferences}
          />
        </ActionPanel>
      }
    >
      <Form.Description
        title={error ? "Cannot Connect to Anki" : "Anki Desktop"}
        text={error ?? "Keep Anki open with AnkiConnect installed. Choose a deck and note type, then enter a word, meaning, and examples in its fields. Nothing is added until you submit."}
      />
      {catalog && (
        <>
          <Form.Dropdown id="anki-deck" title="Deck" value={deckName} onChange={(value) => { if (!saving.current) setDeckName(value); }}>
            {catalog.decks.map((name) => <Form.Dropdown.Item key={name} value={name} title={name} />)}
          </Form.Dropdown>
          <Form.Dropdown id="anki-model" title="Note Type" value={modelName} onChange={(value) => { if (!saving.current) setModelName(value); }}>
            {catalog.models.map((name) => <Form.Dropdown.Item key={name} value={name} title={name} />)}
          </Form.Dropdown>
        </>
      )}
      {fieldError && <Form.Description title="Could Not Load Fields" text={fieldError} />}
      {fields?.model === modelName && (
        <>
          <Form.Separator />
          {fields.names.map((name, index) => (
            <Form.TextArea
              key={`${modelName}:${name}`} id={`anki-field-${index}`} title={name}
              placeholder={index === 0 ? "Word or phrase (required)" : index === 1 ? "Meaning, translation, or example sentences" : `Optional ${name}`}
              value={Object.hasOwn(values, name) ? values[name] : ""} onChange={(value) => editField(name, value)}
              autoFocus={index === 0}
            />
          ))}
          <Form.TextField
            id="anki-tags" title="Tags" placeholder="vocabulary english, phrases"
            info="Separate tags with spaces or commas. Use :: for nested tags."
            value={tags} onChange={(value) => { if (!saving.current) setTags(value); }}
          />
          <Form.Description title="Plain Text" text="Line breaks are preserved. HTML is treated as text. Anki checks duplicates using the first field and note type; existing notes are never overwritten." />
        </>
      )}
    </Form>
  );
}
