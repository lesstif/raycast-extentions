import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import * as anki from "../src/modules/anki/anki.ts";

const component = (name, members = {}) => Object.assign(() => name, members);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...nodes(tree.props?.children), ...nodes(tree.props?.actions)];
}

// Match the repository's callback-based UI tests without adding a React renderer.
// Native Raycast layout still needs a manual check.
async function harness({ word = "", saved, client: overrides = {}, storageFails = false } = {}) {
  const hooks = [];
  let cursor = 0;
  let dirty = true;
  let tree;
  let effects = [];
  const notes = [];
  const browsed = [];
  const toasts = [];
  const stored = [];
  const client = {
    deckNames: async () => ["Default", "English"],
    modelNames: async () => ["Basic", "Custom"],
    modelFieldNames: async (name) => name === "Basic" ? ["Front", "Back"] : ["Expression", "Meaning", "Example"],
    addNote: async (note) => { notes.push(note); return 1496198395707; },
    browseNote: async (id) => { browsed.push(id); },
    ...overrides,
  };
  const api = {
    Action: component("Action", { SubmitForm: component("Submit"), OpenInBrowser: component("Browser") }),
    ActionPanel: component("ActionPanel"),
    Form: component("Form", {
      Description: component("Description"), Separator: component("Separator"),
      Dropdown: component("Dropdown", { Item: component("Item") }),
      TextArea: component("TextArea"), TextField: component("TextField"),
    }),
    Icon: new Proxy({}, { get: (_, key) => String(key) }),
    getPreferenceValues: () => ({}),
    openCommandPreferences: async () => {},
    LocalStorage: {
      getItem: async () => saved,
      setItem: async (key, value) => {
        if (storageFails) throw new Error("storage unavailable");
        stored.push({ key, value });
      },
    },
    showToast: async (value) => { toasts.push(value); },
    Toast: { Style: { Success: "success", Failure: "failure" } },
  };
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const jsx = (type, props, key) => ({ type, props, key });
  const dependencies = {
    "@raycast/api": api,
    "./anki": { ...anki, createAnkiClient: () => client },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState: (initial) => {
        const index = cursor++;
        if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
        return [hooks[index], (update) => {
          const value = typeof update === "function" ? update(hooks[index]) : update;
          if (!Object.is(value, hooks[index])) { hooks[index] = value; dirty = true; }
        }];
      },
      useRef: (initial) => {
        const index = cursor++;
        if (!(index in hooks)) hooks[index] = { current: initial };
        return hooks[index];
      },
      useMemo: (calculate, deps) => {
        const index = cursor++;
        if (!sameDeps(hooks[index]?.deps, deps)) hooks[index] = { deps, value: calculate() };
        return hooks[index].value;
      },
      useEffect: (effect, deps) => {
        const index = cursor++;
        if (sameDeps(hooks[index]?.deps, deps)) return;
        hooks[index]?.cleanup?.();
        hooks[index] = { deps };
        effects.push(() => { hooks[index].cleanup = effect(); });
      },
    },
  };
  const source = await readFile(new URL("../src/modules/anki/AddVocabularyForm.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => {
    assert.ok(name in dependencies, `Unexpected UI dependency: ${name}`);
    return dependencies[name];
  }, module, module.exports);
  function render() {
    cursor = 0;
    dirty = false;
    tree = module.exports.default({ arguments: { word } });
    const pending = effects;
    effects = [];
    pending.forEach((effect) => effect());
    return tree;
  }
  async function flush() {
    for (let i = 0; i < 20; i++) {
      if (dirty) render();
      await new Promise(setImmediate);
      if (!dirty) return tree;
    }
    assert.fail("Component did not settle");
  }
  function find(predicate) {
    const node = nodes(tree).find(predicate);
    assert.ok(node, "Expected UI element not found");
    return node;
  }
  return {
    api, client, notes, toasts, stored, browsed, flush,
    tree: () => tree,
    field: (title) => find((node) => node.props?.title === title && "value" in node.props),
    action: (title) => find((node) => node.props?.title === title),
    hasAction: (title) => nodes(tree).some((node) => node.props?.title === title),
    submit: () => find((node) => node.type === api.Action.SubmitForm).props.onSubmit(),
    unmount: () => hooks.forEach((hook) => hook?.cleanup?.()),
  };
}

test("loads actual fields, prefills the argument, saves once, and remembers only deck and model", async () => {
  const ui = await harness({ word: "  incumbent  " });
  await ui.flush();
  assert.equal(ui.field("Front").props.value, "incumbent");
  assert.equal(ui.field("Deck").props.value, "Default");
  assert.equal(ui.field("Note Type").props.value, "Basic");
  assert.equal(ui.notes.length, 0, "Opening the command must not add a note");
  ui.field("Back").props.onChange("현직자\nThe incumbent won.");
  ui.field("Tags").props.onChange("english, vocabulary");
  ui.field("Deck").props.onChange("English");
  await ui.flush();
  await ui.submit();
  await ui.flush();
  assert.deepEqual(ui.notes[0], {
    deckName: "English", modelName: "Basic",
    fields: { Front: "incumbent", Back: "현직자<br>The incumbent won." },
    tags: ["english", "vocabulary"], options: { allowDuplicate: false },
  });
  assert.equal(ui.field("Front").props.value, "");
  assert.equal(ui.field("Back").props.value, "");
  assert.equal(ui.field("Tags").props.value, "english, vocabulary");
  assert.equal(ui.field("Deck").props.value, "English");
  assert.deepEqual(JSON.parse(ui.stored[0].value), { deckName: "English", modelName: "Basic" });
  assert.equal(ui.toasts.at(-1).style, "success");
  await ui.action("Show Last Added Note in Anki").props.onAction();
  assert.deepEqual(ui.browsed, [1496198395707]);
});

test("restores saved custom note types and preserves per-model drafts and rapid edits", async () => {
  const ui = await harness({ saved: '{"deckName":"English","modelName":"Custom"}' });
  await ui.flush();
  assert.equal(ui.field("Deck").props.value, "English");
  assert.equal(ui.field("Note Type").props.value, "Custom");
  // Two callbacks before a render must not overwrite each other.
  ui.field("Expression").props.onChange("take into account");
  ui.field("Meaning").props.onChange("consider");
  ui.field("Example").props.onChange("Take this into account.");
  await ui.flush();
  ui.field("Note Type").props.onChange("Basic");
  await ui.flush();
  ui.field("Front").props.onChange("another");
  await ui.flush();
  ui.field("Note Type").props.onChange("Custom");
  await ui.flush();
  assert.equal(ui.field("Expression").props.value, "take into account");
  assert.equal(ui.field("Meaning").props.value, "consider");
  assert.equal(ui.field("Example").props.value, "Take this into account.");
  await ui.submit();
  assert.deepEqual(ui.notes[0].fields, {
    Expression: "take into account", Meaning: "consider", Example: "Take this into account.",
  });
});

test("rejects an empty word locally and preserves content after duplicate or connection errors", async () => {
  const ui = await harness();
  await ui.flush();
  await ui.submit();
  assert.equal(ui.notes.length, 0);
  assert.match(ui.toasts.at(-1).message, /Front/);
  ui.field("Front").props.onChange("existing");
  ui.field("Back").props.onChange("keep this text");
  await ui.flush();
  ui.client.addNote = async () => { throw new Error("cannot create note because it is a duplicate"); };
  await ui.submit();
  await ui.flush();
  assert.match(ui.toasts.at(-1).message, /duplicate/);
  assert.equal(ui.field("Front").props.value, "existing");
  assert.equal(ui.field("Back").props.value, "keep this text");
  ui.client.addNote = async () => { throw new Error("Cannot reach AnkiConnect"); };
  await ui.submit();
  assert.match(ui.toasts.at(-1).message, /Cannot reach/);
  assert.equal(ui.stored.length, 0);
});

test("blocks overlapping submissions and edits until a save finishes", async () => {
  const pending = deferred();
  let calls = 0;
  const ui = await harness({ word: "word", client: {
    addNote: async () => { calls++; return pending.promise; },
  } });
  await ui.flush();
  const first = ui.submit();
  const second = ui.submit();
  ui.field("Front").props.onChange("must not replace in-flight word");
  ui.field("Deck").props.onChange("English");
  ui.field("Note Type").props.onChange("Custom");
  await ui.flush();
  assert.equal(calls, 1);
  assert.equal(ui.tree().props.isLoading, true);
  assert.equal(ui.field("Front").props.value, "word");
  assert.equal(ui.field("Deck").props.value, "Default");
  pending.resolve(1496198395707);
  await Promise.all([first, second]);
  await ui.flush();
  assert.equal(ui.field("Front").props.value, "");
  await ui.submit();
  assert.equal(calls, 1, "Submitting again with cleared fields cannot duplicate the note");
});

test("a settings storage failure does not turn a successful write into a retryable failure", async () => {
  const ui = await harness({ word: "saved", storageFails: true });
  await ui.flush();
  await ui.submit();
  await ui.flush();
  assert.equal(ui.notes.length, 1);
  assert.equal(ui.toasts.at(-1).style, "success");
  assert.match(ui.toasts.at(-1).message, /could not remember/);
  assert.equal(ui.field("Front").props.value, "");
});

test("connection errors offer setup and reload, and recover without restarting the command", async () => {
  const ui = await harness({ client: { deckNames: async () => { throw new Error("Open Anki and load a profile"); } } });
  await ui.flush();
  assert.equal(ui.hasAction("Add Vocabulary to Anki"), false);
  assert.equal(ui.hasAction("AnkiConnect Setup Guide"), true);
  assert.ok(nodes(ui.tree()).some((node) => node.props?.text === "Open Anki and load a profile"));
  ui.client.deckNames = async () => ["Default"];
  ui.action("Reload Decks and Note Types").props.onAction();
  await ui.flush();
  assert.equal(ui.hasAction("Add Vocabulary to Anki"), true);
  assert.equal(ui.field("Front").props.value, "");
});

test("ignores stale field responses after switching note types and survives field-load errors", async () => {
  const pending = deferred();
  const ui = await harness({ client: {
    modelFieldNames: async (name) => name === "Basic" ? pending.promise : ["Expression", "Definition"],
  } });
  await ui.flush();
  assert.equal(ui.hasAction("Add Vocabulary to Anki"), false);
  ui.field("Note Type").props.onChange("Custom");
  await ui.flush();
  assert.equal(ui.field("Expression").props.value, "");
  pending.resolve(["Front", "Back"]);
  await ui.flush();
  assert.equal(ui.field("Expression").props.value, "");
  assert.ok(!nodes(ui.tree()).some((node) => node.props?.title === "Front"));
  ui.client.modelFieldNames = async () => { throw new Error("note type unavailable"); };
  ui.action("Reload Decks and Note Types").props.onAction();
  await ui.flush();
  assert.equal(ui.hasAction("Add Vocabulary to Anki"), false);
  assert.ok(nodes(ui.tree()).some((node) => node.props?.text === "note type unavailable"));
  ui.client.modelFieldNames = async () => ["Expression", "Definition"];
  ui.action("Reload Decks and Note Types").props.onAction();
  await ui.flush();
  assert.equal(ui.hasAction("Add Vocabulary to Anki"), true);
});

test("deleted saved choices fall back to existing names, and empty collections are actionable", async () => {
  const ui = await harness({
    saved: '{"deckName":"Deleted","modelName":"Removed"}',
    client: { deckNames: async () => ["단어"], modelNames: async () => ["기본"], modelFieldNames: async () => ["앞면", "뒷면"] },
  });
  await ui.flush();
  assert.equal(ui.field("Deck").props.value, "단어");
  assert.equal(ui.field("Note Type").props.value, "기본");
  assert.equal(ui.field("앞면").props.value, "");
  const empty = await harness({ client: { deckNames: async () => [] } });
  await empty.flush();
  assert.equal(empty.hasAction("Add Vocabulary to Anki"), false);
  assert.ok(nodes(empty.tree()).some((node) => node.props?.text?.includes("Create a deck")));
});

test("custom model and field names that match object properties remain editable", async () => {
  const ui = await harness({ word: "word", client: {
    modelNames: async () => ["constructor"],
    modelFieldNames: async () => ["Expression", "toString", "__proto__"],
  } });
  await ui.flush();
  assert.equal(ui.field("Expression").props.value, "word");
  assert.equal(ui.field("toString").props.value, "");
  assert.equal(ui.field("__proto__").props.value, "");
  ui.field("toString").props.onChange("meaning");
  await ui.flush();
  await ui.submit();
  assert.deepEqual(Object.entries(ui.notes[0].fields), [["Expression", "word"], ["toString", "meaning"], ["__proto__", ""]]);
});
