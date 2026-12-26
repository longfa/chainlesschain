// Offline replay. Never use independent acceptance as a proxy for what the
// model received. The archive digest covers the preflight and broker records.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import AdmZip from "adm-zip";

const [root, verdicts = new URL("./verify01-verdicts.json", import.meta.url)] =
  process.argv.slice(2);
const { attempts } = JSON.parse(fs.readFileSync(verdicts));
const byPlatform = {},
  failures = [];
const seen = new Set();

function observations(zip, row) {
  const out = [];
  const known = new Set();
  for (let n = 1; n <= row.usage.physical; n++) {
    const base = row.id + "/broker/request-" + n;
    const receipt = JSON.parse(zip.readAsText(base + ".receipt.json"));
    assert.equal(receipt.id, n);
    assert.equal(receipt.taskId, row.id);
    if (receipt.errorCode || receipt.response?.status !== 200) continue;
    const { tools = [], messages } = JSON.parse(
      zip.readAsText(base + ".effective.json"),
    );
    const editable = tools.some((t) =>
      ["write_file", "edit_file", "edit_file_hashed"].includes(
        t.function?.name,
      ),
    );
    for (const m of messages) {
      if (!["system", "user"].includes(m.role) || typeof m.content !== "string")
        continue;
      // Count a new operator diagnosis once. Carry-over history, repeated
      // notices and summary-only requests cannot create extra opportunities.
      const match =
        /^(?:A candidate |The operator checked the revised files |The revised files still |The saved candidate still |The candidate |A required )[^{}]*?(\{"code":"CANDIDATE_[^{}]+\})/u.exec(
          m.content,
        );
      if (!match) continue;
      const key = m.role + ":" + match[0];
      if (known.has(key)) continue;
      known.add(key);
      out.push({ n, editable, diagnostic: JSON.parse(match[1]) });
    }
  }
  return out;
}

for (const row of attempts.filter((r) => r.round === 0)) {
  const { delivery, platform, id } = row;
  assert.ok(!seen.has(id), id);
  seen.add(id);
  const bytes = fs.readFileSync(
    path.join(root, "raw-" + (delivery.run || row.run), delivery.id + ".zip"),
  );
  assert.equal(
    "sha256:" + createHash("sha256").update(bytes).digest("hex"),
    delivery.digest,
  );
  const zip = new AdmZip(bytes);
  const sample = JSON.parse(zip.readAsText("summary.json")).samples.find(
    (s) => s.sampleId === id,
  );
  assert.equal(sample.actualPlatform, platform);
  assert.equal(sample.actualEntry, row.entry);
  const stats = (byPlatform[platform] ??= {
    eligible: 0,
    executed: 0,
    failedChecks: 0,
    editable: 0,
    summaryOnly: 0,
    unconfirmed: 0,
  });
  if (!row.eligibleTest) continue;
  stats.eligible++;
  const p = sample.candidatePreflight;
  if (!p) continue;
  const checks = [p, p.correction, ...(p.finalChecks || [])].filter(Boolean);
  if (checks.some((c) => ["passed", "candidate-failed"].includes(c.status)))
    stats.executed++;
  const rejected = checks.filter((c) => c.status === "candidate-failed");
  if (!rejected.length) continue;
  const notices = observations(zip, row);
  let last = 0;
  const matches = [];
  for (const check of rejected) {
    stats.failedChecks++;
    const notice = notices.find(
      ({ n, diagnostic }) =>
        n > last &&
        ["code", "path", "line", "reason", "difference"].every(
          (k) => diagnostic[k] === check[k],
        ),
    );
    const status = !notice
      ? "unconfirmed"
      : notice.editable
        ? "editable"
        : "summaryOnly";
    if (notice) last = notice.n;
    stats[status]++;
    matches.push({
      line: check.line ?? null,
      request: notice?.n ?? null,
      status,
    });
  }
  failures.push({ id, entry: row.entry, matches });
}
console.log(JSON.stringify({ byPlatform, failures }, null, 2));
