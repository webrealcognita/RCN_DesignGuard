import { expect, test } from "vitest";
import { ago, dueState, elapsed, eventText, formatDate, hours, rdmsModeLabel, retryMessage } from "@/lib/qgFormat";

const NOW = Date.parse("2026-12-12T10:00:00Z");

test("ago", () => {
  expect(ago("2026-12-12T09:59:40Z", NOW)).toBe("just now");
  expect(ago("2026-12-12T09:48:00Z", NOW)).toBe("12 min ago");
  expect(ago("2026-12-12T07:00:00Z", NOW)).toBe("3 h ago");
  expect(ago("2026-12-11T10:00:00Z", NOW)).toBe("1 day ago");
  expect(ago("2026-11-01T10:00:00Z", NOW)).toBe("1 Nov 2026");
  expect(ago(null, NOW)).toBe("—");
  expect(ago("nope", NOW)).toBe("—");
});

test("dates, due state, hours, elapsed", () => {
  expect(formatDate("2026-12-12")).toBe("12 Dec 2026");
  expect(formatDate(null)).toBe("—");
  expect(dueState("2026-12-10", "2026-12-12")).toBe("overdue");
  expect(dueState("2026-12-14", "2026-12-12")).toBe("soon");
  expect(dueState("2026-12-30", "2026-12-12")).toBe("ok");
  expect(dueState(null, "2026-12-12")).toBe("none");
  expect(hours(90)).toBe("1.5 h");
  expect(elapsed("2026-12-12T08:58:05Z", NOW)).toBe("1:01:55");
});

test("event text: known kinds read as sentences, unknown kinds stay readable", () => {
  expect(eventText("scanned")).toBe("scanned the markups");
  expect(eventText("some_new_kind")).toBe("some new kind");
  expect(eventText("ai_plan_ready")).toBe("AI task plan ready (advisory)");
  expect(eventText("ai_handover_ready")).toBe("AI Team Leader handover ready (advisory)");
  expect(eventText("rdms_sent")).toBe("sent time entries to RDMS");
});

test("RDMS sync: mode label and retry result", () => {
  expect(rdmsModeLabel("webhook")).toBe("Webhook");
  expect(rdmsModeLabel("csv")).toBe("CSV export");
  expect(retryMessage(0, 0)).toBe("Nothing was waiting to send.");
  expect(retryMessage(1, 0)).toBe("Sent 1 time entry to RDMS.");
  expect(retryMessage(3, 0)).toBe("Sent 3 time entries to RDMS.");
  expect(retryMessage(0, 1)).toBe("RDMS did not accept 1 entry. Unsent entries stay queued; try again later.");
  expect(retryMessage(2, 3)).toBe("Sent 2 time entries to RDMS. RDMS did not accept 3 entries. Unsent entries stay queued; try again later.");
});
