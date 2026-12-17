import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { dictionaries, dictionaryUrl } from "./dictionaries";

const RESTORE_DELAY_MS = 30;

export default function SearchDictionariesList() {
  const [searchText, setSearchText] = useState("");
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const query = searchText.trim();

  // Raycast moves the selection back to the first item whenever the search text changes.
  // Remember the dictionary the user picked and select it again after each edit.
  const chosenId = useRef<string | undefined>(undefined);
  const ignoreResetUntil = useRef(0);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(restoreTimer.current), []);

  function changeSearchText(text: string) {
    setSearchText(text);
    if (!chosenId.current) return;
    // selectedItemId only takes effect when its value changes, so clear it first.
    setSelectedItemId(undefined);
    ignoreResetUntil.current = Date.now() + RESTORE_DELAY_MS + 150;
    clearTimeout(restoreTimer.current);
    restoreTimer.current = setTimeout(() => setSelectedItemId(chosenId.current), RESTORE_DELAY_MS);
  }

  function changeSelection(id: string | null) {
    if (!id) return;
    // Ignore the automatic jump to the first item that follows a search text change.
    if (id !== chosenId.current && Date.now() < ignoreResetUntil.current) return;
    chosenId.current = id;
    setSelectedItemId(id);
  }

  return (
    <List
      navigationTitle="Search Dictionaries"
      searchBarPlaceholder="Enter an English word or phrase…"
      searchText={searchText}
      onSearchTextChange={changeSearchText}
      selectedItemId={selectedItemId}
      onSelectionChange={changeSelection}
      filtering={false}
    >
      <List.Section title={query ? `Search for “${query}”` : "Type a word, then choose a dictionary"}>
        {dictionaries.map((dictionary) => {
          const url = dictionaryUrl(dictionary, searchText);
          return (
            <List.Item
              key={dictionary.id}
              id={dictionary.id}
              icon={Icon.Book}
              title={dictionary.name}
              subtitle={dictionary.description}
              accessories={[{ text: dictionary.language }]}
              actions={
                <ActionPanel>
                  <Action.OpenInBrowser title={query ? `Search “${query}”` : "Open Dictionary"} url={url} />
                  <Action.CopyToClipboard
                    title="Copy Dictionary URL"
                    content={url}
                    shortcut={{ modifiers: ["cmd"], key: "c" }}
                  />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
