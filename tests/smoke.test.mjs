// Smoke test (Rule #1 starter). Added by Ares with the code rules; no app code is changed.
// It checks the project files the site needs are present and valid. Add real feature tests
// next to this file as features are built (every feature gets a test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("package.json keeps the build, typecheck, lint and test scripts", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const name of ["build", "typecheck", "lint", "test"]) {
    assert.equal(typeof pkg.scripts?.[name], "string", `missing script: ${name}`);
  }
});

test("vercel.json is valid JSON", () => {
  assert.doesNotThrow(() => JSON.parse(read("vercel.json")));
});

test("the app entry files exist", () => {
  for (const path of ["index.html", "src/routes/__root.tsx", "vite.config.ts"]) {
    assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `missing file: ${path}`);
  }
});
