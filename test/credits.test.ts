import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { estimateCredits } from "../src/credits.js";
import { buildLedgerEntry, monthKey, totalsForMonth, type LedgerEntry } from "../src/ledger.js";
import { UPLOAD_PATH } from "../src/prepare.js";

describe("credits", () => {
  it("bills a 30 second video at the 10 credit API minimum", () => {
    const estimate = estimateCredits(30);
    assert.equal(estimate.sourceMinutes, 0.5);
    assert.equal(estimate.minutesUsed, 1);
    assert.equal(estimate.estimatedCredits, 10);
  });

  it("bills 30 minutes as 30 credits", () => {
    const estimate = estimateCredits(30 * 60);
    assert.equal(estimate.minutesUsed, 30);
    assert.equal(estimate.estimatedCredits, 30);
  });

  it("rounds partial minutes up before the minimum", () => {
    const estimate = estimateCredits(10.1 * 60);
    assert.equal(estimate.minutesUsed, 11);
    assert.equal(estimate.estimatedCredits, 11);
  });

  it("adds estimated credits into the UTC month total", () => {
    const now = new Date("2026-12-16T05:00:00Z");
    const first = entry(now, 10, 1);
    const secondEstimate = estimateCredits(30);
    const second = buildLedgerEntry({
      id: "b",
      at: now,
      sourceFile: "second.mkv",
      uploadPath: UPLOAD_PATH.remuxCopy,
      durationS: 30,
      estimate: secondEstimate,
      priorEntries: [first],
      simulated: true,
      mode: "dry-run",
    });
    assert.equal(second.cumulativeEstimatedCredits, 20);
    assert.equal(second.cumulativeMinutesUsed, 2);
    assert.equal(second.capRemainingCredits, 900 - 20);
    assert.equal(monthKey(now), "2026-12");
    const nextMonth = buildLedgerEntry({
      id: "c",
      at: new Date("2027-01-02T00:00:00Z"),
      sourceFile: "third.mkv",
      uploadPath: UPLOAD_PATH.remuxCopy,
      durationS: 30,
      estimate: secondEstimate,
      priorEntries: [first, second],
      simulated: true,
      mode: "dry-run",
    });
    assert.equal(nextMonth.cumulativeEstimatedCredits, 10);
    assert.equal(totalsForMonth([first, second], "2026-12").estimatedCredits, 20);
  });
});

function entry(now: Date, credits: number, minutes: number): LedgerEntry {
  return {
    id: "a",
    at: now.toISOString(),
    month: monthKey(now),
    sourceFile: "first.mkv",
    uploadPath: UPLOAD_PATH.remuxCopy,
    durationS: 30,
    sourceMinutes: 0.5,
    minutesUsed: minutes,
    estimatedCredits: credits,
    cumulativeMinutesUsed: minutes,
    cumulativeEstimatedCredits: credits,
    monthlyCapCredits: 900,
    monthlyCapHours: 15,
    capRemainingCredits: 900 - credits,
    concurrencyNote: "note",
    simulated: true,
    mode: "dry-run",
  };
}
