# Customer/region rule packs

Until the client and technical owner approve a rule pack, regional standards return REVIEW rather than PASS/FAIL.

To supply an **approved** intake text-presence rule pack, name the file:

`<client_slug>__<region_slug>.json`

For example `simonds_homes__vic.json` for job region entered exactly as `VIC`.

```json
{
  "version": "2026-12-01-reviewed-by-technical-owner",
  "approved": true,
  "approved_by": "Your appointed design/compliance authority",
  "text_checks": [
    {"name": "Drawing revision identifier present", "required_pattern": "\\bREV(?:ISION)?\\s*[A-Z0-9]+\\b"}
  ]
}
```

A pattern match checks **only that text exists**, never that it is legally correct or that a building complies. Full jurisdiction and developer-specific checks require structured geometry, code data, site/planning inputs, validated rules and qualified sign-off. Do not set `approved: true` until authorised.
