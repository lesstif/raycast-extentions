import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test from "node:test";
import { promisify } from "node:util";
import {
  DICTATION_PROCESSES, hasFailure, killProcesses, summarize,
} from "../src/modules/dictation/processes.ts";

const noMatch = Object.assign(new Error("Command failed"), { code: 1, stderr: "No matching processes belonging to you were found\n" });

test("targets the two speech daemons", () => {
  assert.deepEqual([...DICTATION_PROCESSES], ["corespeechd", "assistantd"]);
});

test("kills every process and reports them", async () => {
  const calls = [];
  const results = await killProcesses(DICTATION_PROCESSES, async (name) => calls.push(name));
  assert.deepEqual(calls, ["corespeechd", "assistantd"]);
  assert.equal(hasFailure(results), false);
  assert.equal(summarize(results), "Killed corespeechd, assistantd");
});

test("a process that is not running is not a failure and does not stop the other", async () => {
  const results = await killProcesses(DICTATION_PROCESSES, async (name) => {
    if (name === "corespeechd") throw noMatch;
  });
  assert.deepEqual(results.map(({ status }) => status), ["not-running", "killed"]);
  assert.equal(summarize(results), "Killed assistantd (corespeechd was not running)");
});

test("reports when nothing was running", async () => {
  const results = await killProcesses(DICTATION_PROCESSES, async () => { throw noMatch; });
  assert.equal(hasFailure(results), false);
  assert.equal(summarize(results), "Dictation processes were not running");
});

test("other errors are failures and include the reason", async () => {
  const denied = Object.assign(new Error("Command failed"), { code: 1, stderr: "killall: Operation not permitted\n" });
  const results = await killProcesses(DICTATION_PROCESSES, async (name) => {
    if (name === "assistantd") throw denied;
  });
  assert.equal(hasFailure(results), true);
  assert.equal(summarize(results), "Could not kill assistantd: killall: Operation not permitted");
});

test("real killall reports a missing process the way the parser expects", async () => {
  const results = await killProcesses(["no-such-process-lesstif-tools"], (name) =>
    promisify(execFile)("/usr/bin/killall", [name]));
  assert.deepEqual(results, [{ name: "no-such-process-lesstif-tools", status: "not-running" }]);
});
