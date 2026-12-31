(function (root, factory) {
  let cleaner = null;
  if (typeof module === "object" && module.exports) {
    cleaner = require("./cleaner.js");
  } else if (root && root.CleanXLinks) {
    cleaner = root.CleanXLinks;
  }
  const api = factory(cleaner);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else if (root) {
    root.CleanXLinksDnr = api;
  }
})(globalThis, function (cleaner) {
  "use strict";

  const RULE_ID_ALLOW_AUTH = 1;
  const RULE_ID_STRIP_USER_ENTITY = 2;
  const RULE_ID_STRIP_I_ENTITY = 3;
  const RULE_ID_REMOVE_PARAMS = 4;

  const REQUEST_DOMAINS = ["x.com", "twitter.com"];

  // Keep each RE2 regex compact so it stays well below Chromium's 2KB compiled DNR regex limit.
  const AUTH_REGEX_FILTER =
    "^https?://[^/]+/(i/flow|oauth|oauth2|login|logout|account|sessions)(/|\\?|$)";

  const USER_ENTITY_REGEX_FILTER =
    "^https?://[^/]+/[^/?#]+/(status|statuses|article)/[^/?#]+(/[^?#]*)?\\?.+";

  const I_ENTITY_REGEX_FILTER =
    "^https?://[^/]+/i/(web/status|status|article|spaces|broadcasts|lists|communities)/[^/?#]+(/[^?#]*)?\\?.+";

  const STANDARD_UTM_PARAMS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_name",
    "utm_reader",
    "utm_viz_id",
    "utm_pubreferrer",
    "utm_swu",
  ];

  function expandParamsForDnr(params) {
    const out = new Set();

    for (const pattern of params) {
      if (!pattern.includes("*")) {
        out.add(pattern);
        const lower = pattern.toLowerCase();
        const upper = pattern.toUpperCase();
        if (lower !== pattern) out.add(lower);
        if (upper !== pattern) out.add(upper);
      } else if (pattern.toLowerCase() === "utm_*") {
        for (const utm of STANDARD_UTM_PARAMS) {
          out.add(utm);
        }
      }
      // Arbitrary custom wildcards (e.g. foo_*) cannot be enumerated for DNR removeParams
      // and are handled by the in-page navigation cleaner in content-main.js.
    }

    return Array.from(out);
  }

  function buildDnrRules(rawSettings) {
    const normalizeSettings = cleaner ? cleaner.normalizeSettings : (s) => s;
    const settings = normalizeSettings(rawSettings);

    if (!settings.enabled || !settings.cleanNavigation) {
      return [];
    }

    const rules = [
      {
        id: RULE_ID_ALLOW_AUTH,
        priority: 10,
        action: { type: "allow" },
        condition: {
          requestDomains: REQUEST_DOMAINS,
          regexFilter: AUTH_REGEX_FILTER,
          isUrlFilterCaseSensitive: false,
          resourceTypes: ["main_frame"],
        },
      },
    ];

    if (settings.stripAllOnStatus) {
      rules.push(
        {
          id: RULE_ID_STRIP_USER_ENTITY,
          priority: 5,
          action: {
            type: "redirect",
            redirect: {
              transform: {
                query: "",
              },
            },
          },
          condition: {
            requestDomains: REQUEST_DOMAINS,
            regexFilter: USER_ENTITY_REGEX_FILTER,
            isUrlFilterCaseSensitive: false,
            resourceTypes: ["main_frame"],
          },
        },
        {
          id: RULE_ID_STRIP_I_ENTITY,
          priority: 5,
          action: {
            type: "redirect",
            redirect: {
              transform: {
                query: "",
              },
            },
          },
          condition: {
            requestDomains: REQUEST_DOMAINS,
            regexFilter: I_ENTITY_REGEX_FILTER,
            isUrlFilterCaseSensitive: false,
            resourceTypes: ["main_frame"],
          },
        }
      );
    }

    const removeParams = expandParamsForDnr(settings.params);
    if (removeParams.length > 0) {
      rules.push({
        id: RULE_ID_REMOVE_PARAMS,
        priority: 1,
        action: {
          type: "redirect",
          redirect: {
            transform: {
              queryTransform: {
                removeParams,
              },
            },
          },
        },
        condition: {
          requestDomains: REQUEST_DOMAINS,
          resourceTypes: ["main_frame"],
        },
      });
    }

    return rules;
  }

  return {
    RULE_ID_ALLOW_AUTH,
    RULE_ID_STRIP_USER_ENTITY,
    RULE_ID_STRIP_I_ENTITY,
    RULE_ID_REMOVE_PARAMS,
    REQUEST_DOMAINS,
    AUTH_REGEX_FILTER,
    USER_ENTITY_REGEX_FILTER,
    I_ENTITY_REGEX_FILTER,
    STANDARD_UTM_PARAMS,
    expandParamsForDnr,
    buildDnrRules,
  };
});
