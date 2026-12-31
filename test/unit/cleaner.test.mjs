import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const {
  DEFAULT_PARAMS,
  DEFAULT_SETTINGS,
  sanitizeParamPattern,
  normalizeSettings,
  cleanUrl,
  cleanClipboardText,
  cleanHtmlLink,
} = require("../../src/shared/cleaner.js");

test("strips s, t, a and rotating query params from X status share links", () => {
  const input =
    "https://x.com/AliOsm/status/1899999999999999999?s=20&t=abcDEF123&I9=2vypKhOBB4giZgdcY1g&a=99";
  const res = cleanUrl(input);
  assert.equal(res.changed, true);
  assert.equal(res.url, "https://x.com/AliOsm/status/1899999999999999999");
  assert.deepEqual(res.removedParams, ["s", "t", "I9", "a"]);
});

test("strips unknown future query params on post/article/spaces links when stripAllOnStatus is true", () => {
  const cases = [
    [
      "https://x.com/AliOsm/status/123456789?brand_new_tracker=999&OR=1",
      "https://x.com/AliOsm/status/123456789",
    ],
    [
      "https://x.com/AliOsm/status/123456789/photo/1?s=46&future=abc#top",
      "https://x.com/AliOsm/status/123456789/photo/1#top",
    ],
    [
      "https://mobile.twitter.com/i/web/status/123456789?s=21&t=foo",
      "https://mobile.twitter.com/i/web/status/123456789",
    ],
    [
      "https://x.com/AliOsm/article/987654321?s=20&OR=abc",
      "https://x.com/AliOsm/article/987654321",
    ],
    [
      "https://x.com/i/spaces/1vAxRvQ?s=20",
      "https://x.com/i/spaces/1vAxRvQ",
    ],
    [
      "https://x.com/i/communities/12345?s=20&t=xyz",
      "https://x.com/i/communities/12345",
    ],
    [
      "https://x.com/AliOsm/status/123456789?",
      "https://x.com/AliOsm/status/123456789",
    ],
  ];

  for (const [input, expected] of cases) {
    const res = cleanUrl(input);
    assert.equal(res.changed, true, `expected change for ${input}`);
    assert.equal(res.url, expected);
  }
});

test("only strips configured params and rotating tokens on status URLs when stripAllOnStatus is false", () => {
  const input = "https://x.com/AliOsm/status/12345?s=20&t=tok123&keepme=1";
  const res = cleanUrl(input, { ...DEFAULT_SETTINGS, stripAllOnStatus: false });
  assert.equal(res.changed, true);
  assert.equal(res.url, "https://x.com/AliOsm/status/12345?keepme=1");
  assert.deepEqual(res.removedParams, ["s", "t"]);
});

test("preserves search query params while removing tracking params", () => {
  const input = "https://x.com/search?q=clean+links&f=live&s=20&t=abc&utm_source=share";
  const res = cleanUrl(input);
  assert.equal(res.changed, true);
  assert.equal(res.url, "https://x.com/search?q=clean+links&f=live");
  assert.deepEqual(res.removedParams, ["s", "t", "utm_source"]);
});

test("cleans profile links without altering clean URLs", () => {
  const dirty = cleanUrl("https://x.com/AliOsm?s=21&t=tok123&utm_medium=web");
  assert.equal(dirty.changed, true);
  assert.equal(dirty.url, "https://x.com/AliOsm");

  const alreadyClean = cleanUrl("https://x.com/AliOsm");
  assert.equal(alreadyClean.changed, false);
  assert.equal(alreadyClean.url, "https://x.com/AliOsm");
});

test("supports case-insensitive matching and custom wildcards", () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    stripAllOnStatus: false,
    params: [...DEFAULT_PARAMS, "track_*", "customTag"],
  };
  const input = "https://x.com/AliOsm?S=20&track_id=1&TRACK_SRC=web&CUSTOMTAG=yes&keep=1";
  const res = cleanUrl(input, settings);
  assert.equal(res.changed, true);
  assert.equal(res.url, "https://x.com/AliOsm?keep=1");
});

test("never modifies auth/login/OAuth routes or non-X hosts", () => {
  const untouched = [
    "https://x.com/i/flow/login?s=20&redirect_after_login=%2Fhome",
    "https://x.com/oauth/authorize?oauth_token=abc&s=20",
    "https://x.com/oauth2/authorize?state=xyz&t=123",
    "https://x.com/login?OR=1&s=20",
    "https://api.x.com/2/tweets?s=20&OR=1",
    "https://example.com/AliOsm/status/12345?s=20&OR=1",
    "not a url",
  ];

  for (const input of untouched) {
    const res = cleanUrl(input);
    assert.equal(res.changed, false, `expected unchanged for ${input}`);
    assert.equal(res.url, input);
  }
});

test("does nothing when extension is disabled", () => {
  const input = "https://x.com/AliOsm/status/12345?s=20&OR=1";
  const res = cleanUrl(input, { ...DEFAULT_SETTINGS, enabled: false });
  assert.equal(res.changed, false);
  assert.equal(res.url, input);
});

test("cleanClipboardText cleans single URLs (with optional whitespace) and leaves prose untouched", () => {
  const single = cleanClipboardText("  https://x.com/AliOsm/status/123?s=20&OR=abc\n");
  assert.equal(single.changed, true);
  assert.equal(single.text, "  https://x.com/AliOsm/status/123\n");

  const prose = cleanClipboardText("Check this link: https://x.com/AliOsm/status/123?s=20");
  assert.equal(prose.changed, false);
  assert.equal(prose.text, "Check this link: https://x.com/AliOsm/status/123?s=20");
});

test("cleanHtmlLink cleans X href attributes including &amp; entities", () => {
  const html = '<a href="https://x.com/AliOsm/status/123?s=20&amp;OR=abc">Post</a>';
  const res = cleanHtmlLink(html);
  assert.equal(res.changed, true);
  assert.equal(res.html, '<a href="https://x.com/AliOsm/status/123">Post</a>');
});

test("sanitizeParamPattern normalizes pasted query fragments and rejects invalid patterns", () => {
  assert.equal(sanitizeParamPattern("?s=20"), "s");
  assert.equal(sanitizeParamPattern("&OR=abc"), "OR");
  assert.equal(sanitizeParamPattern("  utm_*  "), "utm_*");
  assert.equal(sanitizeParamPattern("*"), null);
  assert.equal(sanitizeParamPattern("***"), null);
  assert.equal(sanitizeParamPattern("bad param"), null);
  assert.equal(sanitizeParamPattern(""), null);
});

test("normalizeSettings deduplicates params case-insensitively while preserving casing", () => {
  const normalized = normalizeSettings({
    enabled: true,
    stripAllOnStatus: false,
    cleanNavigation: true,
    params: ["OR", "or", "?s=20", "utm_*", "*"],
  });
  assert.deepEqual(normalized.params, ["OR", "s", "utm_*"]);
});

test("strips X rotating random tracking keys (I9, Ow, R5, etc.) on status and profile links", () => {
  const realShareUrls = [
    "https://x.com/alihfadel/status/2138751160580182266?I9=2vypKhOBB4giZgdcY1g&s=46",
    "https://x.com/alihfadel/status/2138751160580182266?Ow=BkUyzrtjQsmkQ6Hd1BU&s=46",
    "https://x.com/alihfadel/status/2138751160580182266?R5=K-msHkSJhg4RpRs2O9A&s=46",
  ];

  // With default settings (stripAllOnStatus: true) AND with stripAllOnStatus: false
  for (const url of realShareUrls) {
    assert.equal(cleanUrl(url).url, "https://x.com/alihfadel/status/2138751160580182266");
    assert.equal(
      cleanUrl(url, { ...DEFAULT_SETTINGS, stripAllOnStatus: false }).url,
      "https://x.com/alihfadel/status/2138751160580182266"
    );
  }

  // Non-post URLs (profile links) with rotating keys
  const profile = cleanUrl("https://x.com/alihfadel?I9=2vypKhOBB4giZgdcY1g&s=46");
  assert.equal(profile.changed, true);
  assert.equal(profile.url, "https://x.com/alihfadel");

  // Can be disabled via stripRotatingTokens: false
  const disabledRotating = cleanUrl("https://x.com/alihfadel?I9=2vypKhOBB4giZgdcY1g&s=46", {
    ...DEFAULT_SETTINGS,
    stripRotatingTokens: false,
  });
  assert.equal(disabledRotating.url, "https://x.com/alihfadel?I9=2vypKhOBB4giZgdcY1g");
});

test("rotating token heuristic does not strip legitimate search queries or readable slugs", () => {
  const search = cleanUrl("https://x.com/search?q=2vypKhOBB4giZgdcY1g&f=live&Ow=BkUyzrtjQsmkQ6Hd1BU");
  assert.equal(search.url, "https://x.com/search?q=2vypKhOBB4giZgdcY1g&f=live");

  const readableSlug = cleanUrl("https://x.com/alihfadel?foo=plain_lowercase_slug");
  assert.equal(readableSlug.changed, false);
  assert.equal(readableSlug.url, "https://x.com/alihfadel?foo=plain_lowercase_slug");
});
