import { showHUD } from "@raycast/api";
import { run } from "../../lib/exec";
import { DICTATION_PROCESSES, killProcesses, summarize } from "./processes";

export default async function killDictationProcesses() {
  const results = await killProcesses(DICTATION_PROCESSES, (name) => run("/usr/bin/killall", [name]));
  await showHUD(summarize(results));
}
