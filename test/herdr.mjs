// Stand-ins for Herdr's module, enough to run the kova mod's logic under Node.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
export const state = { props: {}, waiting: null, pick: null };
export const props = () => state.props;
export const panes = () => [];
export const focused = () => null;
export const theme = () => new Proxy({}, { get: (_t, k) => `#${String(k)}` });
export const run = () => {};
export const checking = () => false;
export const pickFiles = async () => state.pick;
export const home = () => os.homedir();
// The test copies the mod into a temporary app home and names it here.
export const appHome = () => process.env.KOVA_TEST_HOME;
export const nextCommand = () => new Promise((res) => { state.waiting = res; });
export function exec(cmd, args = [], opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: opts.cwd });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}
export function watchFolder(dir) {
  return new Promise((resolve) => {
    const w = fs.watch(dir, { recursive: true }, (_e, name) => { w.close(); resolve([`${dir}/${name}`]); });
  });
}
