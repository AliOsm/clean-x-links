import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { DEFAULT_SETTINGS } = require("../../src/shared/cleaner.js");
const {
  RULE_ID_ALLOW_AUTH,
  RULE_ID_STRIP_USER_ENTITY,
  RULE_ID_STRIP_I_ENTITY,
  RULE_ID_REMOVE_PARAMS,
  USER_ENTITY_REGEX_FILTER,
  I_ENTITY_REGEX_FILTER,
  AUTH_REGEX_FILTER,
  buildDnrRules,
  expandParamsForDnr,
} = require("../../src/shared/dnr-rules.js");

test("returns empty rules when disabled or cleanNavigation is false", () => {
  assert.deepEqual(buildDnrRules({ ...DEFAULT_SETTINGS, enabled: false }), []);
  assert.deepEqual(buildDnrRules({ ...DEFAULT_SETTINGS, cleanNavigation: false }), []);
});

test("builds allow-auth, strip-entity, and remove-params rules by default", () => {
  const rules = buildDnrRules(DEFAULT_SETTINGS);
  assert.deepEqual(
    rules.map((r) => r.id),
    [
      RULE_ID_ALLOW_AUTH,
      RULE_ID_STRIP_USER_ENTITY,
      RULE_ID_STRIP_I_ENTITY,
      RULE_ID_REMOVE_PARAMS,
    ]
  );

  const allowRule = rules.find((r) => r.id === RULE_ID_ALLOW_AUTH);
  assert.equal(allowRule.priority, 10);
  assert.equal(allowRule.action.type, "allow");

  const statusRule = rules.find((r) => r.id === RULE_ID_STRIP_USER_ENTITY);
  assert.equal(statusRule.priority, 5);
  assert.equal(statusRule.action.redirect.transform.query, "");

  const paramRule = rules.find((r) => r.id === RULE_ID_REMOVE_PARAMS);
  assert.equal(paramRule.priority, 1);
  assert.ok(paramRule.action.redirect.transform.queryTransform.removeParams.includes("OR"));
  assert.ok(paramRule.action.redirect.transform.queryTransform.removeParams.includes("or"));
  assert.ok(paramRule.action.redirect.transform.queryTransform.removeParams.includes("s"));
  assert.ok(paramRule.action.redirect.transform.queryTransform.removeParams.includes("utm_source"));
});

test("omits status strip rules when stripAllOnStatus is false", () => {
  const rules = buildDnrRules({ ...DEFAULT_SETTINGS, stripAllOnStatus: false });
  assert.deepEqual(
    rules.map((r) => r.id),
    [RULE_ID_ALLOW_AUTH, RULE_ID_REMOVE_PARAMS]
  );
});

test("entity regex filters match status/article/spaces URLs and do not false-match search URLs", () => {
  const userRe = new RegExp(USER_ENTITY_REGEX_FILTER, "i");
  const iRe = new RegExp(I_ENTITY_REGEX_FILTER, "i");

  assert.equal(userRe.test("https://x.com/AliOsm/status/12345?s=20&OR=1"), true);
  assert.equal(userRe.test("https://x.com/AliOsm/status/12345/photo/1?s=20"), true);
  assert.equal(userRe.test("https://x.com/AliOsm/article/999?OR=1"), true);
  assert.equal(userRe.test("https://x.com/AliOsm/status/12345"), false);
  // Regression check: query string containing "/status/" must not match!
  assert.equal(userRe.test("https://x.com/search?q=foo/status/123?bar=1"), false);

  assert.equal(iRe.test("https://mobile.twitter.com/i/web/status/12345?t=abc"), true);
  assert.equal(iRe.test("https://x.com/i/spaces/1abc?s=20"), true);
  assert.equal(iRe.test("https://x.com/i/communities/123?OR=1"), true);
  assert.equal(iRe.test("https://x.com/i/web/status/12345"), false);
});

test("AUTH_REGEX_FILTER matches auth/OAuth URLs", () => {
  const re = new RegExp(AUTH_REGEX_FILTER, "i");
  assert.equal(re.test("https://x.com/i/flow/login?s=20"), true);
  assert.equal(re.test("https://x.com/oauth/authorize?s=20"), true);
  assert.equal(re.test("https://twitter.com/login?OR=1"), true);
  assert.equal(re.test("https://x.com/AliOsm/status/123?s=20"), false);
});

test("expandParamsForDnr handles case variants and utm_* while ignoring arbitrary wildcards", () => {
  const expanded = expandParamsForDnr(["OR", "s", "utm_*", "custom_*"]);
  assert.ok(expanded.includes("OR"));
  assert.ok(expanded.includes("or"));
  assert.ok(expanded.includes("s"));
  assert.ok(expanded.includes("S"));
  assert.ok(expanded.includes("utm_source"));
  assert.ok(!expanded.includes("custom_*"));
});
