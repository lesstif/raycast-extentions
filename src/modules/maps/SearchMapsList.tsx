import { Action, ActionPanel, Icon, LaunchProps, List } from "@raycast/api";
import { useState } from "react";
import { useKeptSelection } from "../../lib/useKeptSelection";
import { mapServices, mapUrl } from "./maps";

export default function SearchMapsList(props: LaunchProps<{ arguments: { query?: string } }>) {
  const [searchText, setSearchText] = useState(props.arguments.query ?? "");
  const selection = useKeptSelection(setSearchText);
  const query = searchText.trim();

  return (
    <List
      navigationTitle="Search Maps"
      searchBarPlaceholder="Enter a place or address…"
      searchText={searchText}
      {...selection}
      filtering={false}
    >
      <List.Section title={query ? `Search for “${query}”` : "Type a place, then choose a map"}>
        {mapServices.map((service) => {
          const url = mapUrl(service, searchText);
          return (
            <List.Item
              key={service.id}
              id={service.id}
              icon={Icon.Map}
              title={service.name}
              subtitle={service.description}
              actions={
                <ActionPanel>
                  <Action.OpenInBrowser title={query ? `Search “${query}”` : "Open Map"} url={url} />
                  <Action.CopyToClipboard
                    title="Copy Map URL"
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
