// Athena public demo - smartphone light edition UI.
//
// The light matcher answers on this device, from the bundled
// dummy KB. The usage records are stored in this browser's local
// storage and, since the 2026-11-25 change, also sent
// automatically to the operator's collector endpoint - the
// consent text says so. Before anything is sent, free-text
// fields are masked for personal-information patterns on this
// device; the records on the device keep the original text.
// Failed sends stay pending and are retried on the next record,
// visit or reconnect. The manual export remains as a fallback
// (same record schema as the PC edition's export).
"use strict";

var engine = new AthenaLight.LightEngine(window.ATHENA_KB);
var logId = null;
var receipt = null;
var offeredCandidates = null; // item ids offered for the current logId
var askedSet = {};      // questions asked in this session (exact text)
var shownNextSet = {};  // labels already offered in "次に聞けること"

var RECORDS_KEY = "athenaDemoMobileRecords";
var RECEIPT_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function $(id) { return document.getElementById(id); }
function show(id, on) { $(id).style.display = on ? "block" : "none"; }

function nowIsoJst() {
  var d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  function p(n) { return (n < 10 ? "0" : "") + n; }
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" +
    p(d.getUTCDate()) + "T" + p(d.getUTCHours()) + ":" +
    p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) + "+09:00";
}
function todayJst() { return nowIsoJst().slice(0, 10); }

function randomHex(nBytes) {
  var buf = new Uint8Array(nBytes);
  crypto.getRandomValues(buf);
  var out = "";
  buf.forEach(function(b) { out += ("0" + b.toString(16)).slice(-2); });
  return out;
}
function newReceipt(existing) {
  for (;;) {
    var buf = new Uint8Array(8);
    crypto.getRandomValues(buf);
    var code = "";
    buf.forEach(function(b) {
      code += RECEIPT_ALPHABET[b % RECEIPT_ALPHABET.length];
    });
    if (!existing[code]) return code;
  }
}

function loadRecords() {
  try {
    var raw = localStorage.getItem(RECORDS_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function saveRecords(records) {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); }
  catch (e) { /* storage full/blocked: the demo itself keeps working */ }
}
function appendRecord(record) {
  if (!record.eid) record.eid = randomHex(8);
  var records = loadRecords();
  records.push(record);
  saveRecords(records);
  scheduleFlush(30000);
}
function queueByReceipt() {
  var map = {};
  loadRecords().forEach(function(r) {
    if (r.type !== "queue_event") return;
    if (r.kind === "created") {
      map[r.receipt] = { receipt: r.receipt, log_id: r.log_id,
                         question: r.question, intended: "",
                         status: "pending", created_at: r.ts };
    } else if (r.kind === "intent" && map[r.receipt]) {
      map[r.receipt].intended = r.intended || "";
    }
  });
  return map;
}

function consented() {
  try { return localStorage.getItem("athenaDemoConsent") === "1"; }
  catch (e) { return false; }
}
function loggedIn() {
  try { return sessionStorage.getItem("athenaDemoLogin") === "1"; }
  catch (e) { return false; }
}
function gateOverlay() {
  if (!consented()) { $("consentOverlay").style.display = "block"; }
  else if (!loggedIn()) { $("loginOverlay").style.display = "block"; }
}

function resetPanels() {
  show("feedback", false); show("intentBox", false); show("thanks", false);
  show("receiptBox", false);
  $("expectedBox").style.display = "none";
  $("expected").value = ""; $("intended").value = "";
  $("choices").innerHTML = "";
  $("links").innerHTML = "";
}
function showLinks(links) {
  $("links").innerHTML = "";
  (links || []).forEach(function(l) {
    var a = document.createElement("a");
    a.className = "linkbtn"; a.href = l.url;
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = l.label;
    $("links").appendChild(a);
  });
}
function showFeedback() { show("feedback", true); }

function athenaText(t) {
  // Production marks every Athena answer with this prefix
  // (lib/engine.js); the demo shows answers the same way.
  // Display only: stored records keep the original text.
  if (!t) return t;
  return t.indexOf("\u3010Athena\u3011") === 0 ? t :
    "\u3010Athena\u3011" + t;
}
function showMyPost(q) {
  $("myPostText").textContent = q;
  $("myPost").style.display = "block";
}

function recordAsk(question, result) {
  var record = { type: "ask", ts: nowIsoJst(), log_id: logId,
                 mobile: true, question: question,
                 status: result.status,
                 item_id: result.item_id || null,
                 sim: (result.sim === undefined ? null : result.sim) };
  if (result.status === "restricted") record.category = result.category;
  if (result.status === "clarify") {
    record.candidates = result.candidates.map(function(c) {
      return c.item_id;
    });
  }
  var hits = AthenaLight.piiScreenRecord({ question: question });
  if (Object.keys(hits).length) record.pii = hits;
  appendRecord(record);
}

function ask() {
  var q = $("q").value.trim();
  if (!q) return;
  if (!consented()) { $("consentOverlay").style.display = "block"; return; }
  if (!loggedIn()) { $("loginOverlay").style.display = "block"; return; }
  resetPanels();
  showMyPost(q);
  askedSet[q] = true;
  logId = randomHex(8); receipt = null; offeredCandidates = null;
  var result = engine.ask(q);
  recordAsk(q, result);
  show("answer", true);
  $("src").textContent = "";
  if (result.status === "answered") {
    $("answerText").textContent = athenaText(result.answer);
    $("src").textContent = "出典：" + result.src + "（" + result.cat + "）";
    showLinks(AthenaLight.guideLinks(result.item_id));
    showFeedback();
  } else if (result.status === "clarify") {
    offeredCandidates = result.candidates.map(function(c) {
      return c.item_id;
    });
    $("answerText").textContent = result.message;
    result.candidates.forEach(function(c) {
      var b = document.createElement("button");
      b.className = "pick"; b.textContent = "・ " + c.label;
      b.onclick = function() { pick(c.item_id); };
      $("choices").appendChild(b);
    });
  } else if (result.status === "abstain") {
    $("answerText").textContent = result.message;
    receipt = newReceipt(queueByReceipt());
    appendRecord({ type: "queue_event", kind: "created",
                   receipt: receipt, log_id: logId, question: q,
                   ts: nowIsoJst() });
    $("receiptCode").textContent = receipt;
    show("receiptBox", true);
    show("intentBox", true);
  } else {
    // greeting / restricted: fixed texts, nothing else to collect.
    $("answerText").textContent = result.message;
  }
  renderNextChips(result.cat || null);
}

function pick(chosenItemId) {
  // Only an item actually offered for this question may be picked
  // (same extraction guard as the PC edition's server).
  if (!offeredCandidates || offeredCandidates.indexOf(chosenItemId) < 0) {
    return;
  }
  var item = engine.itemById(chosenItemId);
  if (!item) return;
  appendRecord({ type: "clarify_select", ts: nowIsoJst(), log_id: logId,
                 mobile: true, chosen_item_id: chosenItemId,
                 candidates: offeredCandidates.slice() });
  offeredCandidates = null;
  $("choices").innerHTML = "";
  $("answerText").textContent = athenaText(item.a);
  $("src").textContent = "出典：" + item.src + "（" + item.cat + "）";
  showLinks(AthenaLight.guideLinks(item.id));
  showFeedback();
  renderNextChips(item.cat);
}

function sendFeedback(verdict, expected, intended) {
  var record = { type: "feedback", ts: nowIsoJst(), log_id: logId,
                 mobile: true, verdict: verdict,
                 expected: expected || "", intended: intended || "" };
  var hits = AthenaLight.piiScreenRecord(
    { expected: record.expected, intended: record.intended });
  if (Object.keys(hits).length) record.pii = hits;
  appendRecord(record);
  if (verdict === "intent" && receipt) {
    appendRecord({ type: "queue_event", kind: "intent",
                   receipt: receipt, intended: record.intended,
                   ts: nowIsoJst() });
  }
}

function checkRecord() {
  var code = $("receiptInput").value.trim().toUpperCase();
  if (!code) return;
  var box = $("checkResult");
  box.style.display = "block";
  var entry = queueByReceipt()[code];
  if (!entry) {
    box.textContent = "その受付番号は見つかりませんでした。番号を確認してください。" +
      "（確認できるのは、この端末で記録した質問だけです）";
    return;
  }
  box.textContent = "質問：" + entry.question +
    "\nこの質問は記録されています。記録は自動で送信され、" +
    "Athenaの学習に使われます。";
  box.style.whiteSpace = "pre-wrap";
}

function exportLog() {
  var box = $("exportResult");
  box.style.display = "block";
  var records = loadRecords();
  var usage = records.filter(function(r) { return r.type !== "queue_event"; });
  var queue = records.filter(function(r) { return r.type === "queue_event"; });
  if (!records.length) {
    box.textContent = "まだ記録がありません。質問すると、ここから書き出せるようになります。";
    return;
  }
  var lines = usage.concat(queue).map(function(r) {
    return JSON.stringify(r);
  });
  var blob = new Blob([lines.join("\n") + "\n"],
                      { type: "application/x-ndjson" });
  var name = "athena-demo-usage-" + todayJst() + ".jsonl";
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function() { URL.revokeObjectURL(a.href); }, 5000);
  box.textContent = "記録ファイルを書き出しました（" + name + "）。" +
    "通常は自動送信されるため、このファイルを送る必要はありません。" +
    "自動送信がうまくいかなかった場合に、案内された方法で送ってください。";
}

var CHIP_QUESTIONS = [
  "このコマの組み立て方を教えて",
  "子どもが使っても安全ですか",
  "このコマはいくらですか",
  "Athenaの特長を教えて",
  "このコマを作ったのは誰ですか",
  "逆さゴマはありますか"
];
var CHIP_LINKS = [
  { label: "noteを見る", url: "https://note.com/shisoatx" },
  { label: "Instagramを見る",
    url: "https://www.instagram.com/takasooo._.official/" }
];
function renderChips(el, caption) {
  var cap = document.createElement("div");
  cap.className = "cap"; cap.textContent = caption;
  el.appendChild(cap);
  CHIP_QUESTIONS.forEach(function(q) {
    var b = document.createElement("button");
    b.className = "chip"; b.textContent = q;
    b.onclick = function() {
      $("q").value = q;
      ask();
      window.scrollTo(0, 0);
    };
    el.appendChild(b);
  });
  CHIP_LINKS.forEach(function(l) {
    var a = document.createElement("a");
    a.className = "chip"; a.href = l.url;
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = l.label;
    el.appendChild(a);
  });
}
renderChips($("topChips"), "タップするだけでも聞けます");
$("nextChips").style.display = "none";

// "次に聞けること" must never repeat the starter chips above:
// it offers other questions the demo can actually answer, drawn
// from the KB, preferring the category of the last answer, and
// never re-offering a question already asked or already offered.
function renderNextChips(cat) {
  var el = $("nextChips");
  el.innerHTML = "";
  var pool = [];
  (window.ATHENA_KB || []).forEach(function(item) {
    var label = item.q && item.q[0];
    if (!label) return;
    if (CHIP_QUESTIONS.indexOf(label) >= 0) return;
    if (askedSet[label] || shownNextSet[label]) return;
    pool.push({ label: label, cat: item.cat });
  });
  pool.sort(function(a, b) {
    var sa = (cat && a.cat === cat) ? 0 : 1;
    var sb = (cat && b.cat === cat) ? 0 : 1;
    return sa - sb;
  });
  var picks = pool.slice(0, 6);
  if (!picks.length) { el.style.display = "none"; return; }
  var cap = document.createElement("div");
  cap.className = "cap"; cap.textContent = "次に聞けること";
  el.appendChild(cap);
  picks.forEach(function(p) {
    shownNextSet[p.label] = true;
    var b = document.createElement("button");
    b.className = "chip"; b.textContent = p.label;
    b.onclick = function() {
      $("q").value = p.label;
      ask();
      window.scrollTo(0, 0);
    };
    el.appendChild(b);
  });
  el.style.display = "block";
}

$("exportBtn").onclick = exportLog;
$("askBtn").onclick = ask;
$("q").addEventListener("keydown", function(e) {
  if (e.key === "Enter") ask();
});
$("checkBtn").onclick = checkRecord;
$("okBtn").onclick = function() {
  sendFeedback("correct", "", "");
  show("feedback", false); show("thanks", true);
};
$("ngBtn").onclick = function() { $("expectedBox").style.display = "block"; };
$("expectedSend").onclick = function() {
  sendFeedback("wrong", $("expected").value, "");
  show("feedback", false); show("thanks", true);
};
$("intentSend").onclick = function() {
  sendFeedback("intent", "", $("intended").value);
  show("intentBox", false); show("thanks", true);
};
$("agreeBtn").onclick = function() {
  try { localStorage.setItem("athenaDemoConsent", "1"); } catch (e) {}
  $("consentOverlay").style.display = "none";
  gateOverlay();
};
$("loginBtn").onclick = function() {
  // Demo-only login: nothing is sent anywhere; the prefilled demo
  // account simply opens the demo.
  try { sessionStorage.setItem("athenaDemoLogin", "1"); } catch (e) {}
  $("loginOverlay").style.display = "none";
};

// ---------------------------------------------------------------------
// Auto-send of the collected records to the operator's collector
// endpoint (2026-11-25 change; the consent text states this).
// Sent copies are masked for personal-information patterns on
// this device first; records already on the device are never
// altered. Intensity A (round 134): a record whose text strictly
// matches an e-mail address or a separator-bearing phone number
// is held back entirely -- not even the masked copy is sent; it
// simply stays on this device. Progress is the set of event ids
// confirmed sent, so anything unsent is retried on the next
// record / visit / reconnect. window.ATHENA_COLLECT_URL
// overrides the endpoint (used by tests).
// ---------------------------------------------------------------------
var COLLECT_URL = window.ATHENA_COLLECT_URL ||
  "https://athena-demo-collect.vercel.app/api/collect";
var SENT_KEY = "athenaDemoMobileSent";
var collectBusy = false;
var collectTimer = null;

function loadSent() {
  try {
    var arr = JSON.parse(localStorage.getItem(SENT_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function saveSent(list) {
  try { localStorage.setItem(SENT_KEY, JSON.stringify(list.slice(-5000))); }
  catch (e) {}
}
function piiPatternsForSend() {
  return (typeof _PII_PATTERNS !== "undefined" && _PII_PATTERNS) || [
    ["phone", /0[0-9０-９]{1,4}[- ]?[0-9０-９]{1,4}[- ]?[0-9０-９]{4}|[0-9０-９]{10,11}/],
    ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
    ["postal", /〒?\s?[0-9０-９]{3}[- ][0-9０-９]{4}/],
    ["name_like", /[一-龥ぁ-んァ-ヶ]{2,5}(さん|くん|ちゃん|君|先生|様|氏)|(氏名|名前|なまえ)[：:は]\s*\S+/],
    ["address_like", /[一-龥ぁ-んァ-ヶ]{1,3}?(?:都|道|府|県).{1,10}?(?:市|区|町|村).{0,4}?[0-9０-９](?:[- ]?[0-9０-９]+)*/]
  ];
}
// Mask spans are computed over all patterns at once, mirroring
// pii.mask_text on the PC side: a span that is only a fragment
// of a longer digit run (digits joined by single hyphens /
// spaces) is widened to the whole run so no digits are left
// behind, and overlapping spans merge into one replacement.
function maskSpansForSend(text, pats) {
  var spans = [];
  pats.forEach(function(pair) {
    var re = new RegExp(pair[1].source, "g");
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      spans.push([m.index, m.index + m[0].length]);
    }
  });
  if (!spans.length) return spans;
  var runs = [];
  var runRe = /[0-9０-９]+(?:[- ]?[0-9０-９]+)*/g;
  var rm;
  while ((rm = runRe.exec(text)) !== null) {
    runs.push([rm.index, rm.index + rm[0].length]);
  }
  spans = spans.map(function(sp) {
    for (var i = 0; i < runs.length; i++) {
      if (sp[0] >= runs[i][0] && sp[1] <= runs[i][1]) {
        return [runs[i][0], runs[i][1]];
      }
    }
    return sp;
  });
  spans.sort(function(a, b) { return a[0] - b[0] || a[1] - b[1]; });
  var merged = [spans[0]];
  spans.slice(1).forEach(function(sp) {
    var last = merged[merged.length - 1];
    if (sp[0] <= last[1]) { if (sp[1] > last[1]) last[1] = sp[1]; }
    else merged.push(sp);
  });
  return merged;
}
function maskTextForSend(text) {
  if (!text) return text;
  var spans = maskSpansForSend(text, piiPatternsForSend());
  if (!spans.length) return text;
  var out = "", pos = 0;
  spans.forEach(function(sp) {
    out += text.slice(pos, sp[0]) + "＊＊＊";
    pos = sp[1];
  });
  return out + text.slice(pos);
}
// Intensity A: strict forms only (the phone form requires both
// separators, so bare digit runs never hold a record back).
var _STRICT_HOLD_PATTERNS = [
  ["phone", /0[0-9０-９]{1,4}[- ][0-9０-９]{1,4}[- ][0-9０-９]{4}/],
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/]
];
// My Number (round 169, J72): mirrors pii.my_number_forms on
// the PC side. A whole digit run that normalises to exactly 12
// digits with a valid official check digit holds the record;
// format alone never holds.
function myNumberHeld(text) {
  var runRe = /[0-9０-９]+(?:[- ]?[0-9０-９]+)*/g;
  var weights = [6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  var m;
  while ((m = runRe.exec(text)) !== null) {
    var digits = m[0].replace(/[０-９]/g, function(c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/[- ]/g, "");
    if (digits.length !== 12) continue;
    var s = 0;
    for (var i = 0; i < 11; i++) s += (+digits[i]) * weights[i];
    var r = s % 11;
    var cd = r <= 1 ? 0 : 11 - r;
    if (cd === +digits[11]) return true;
  }
  return false;
}
function holdReasonFor(record) {
  var fields = ["question", "expected", "intended"];
  for (var i = 0; i < fields.length; i++) {
    var v = record[fields[i]];
    if (typeof v !== "string" || !v) continue;
    for (var j = 0; j < _STRICT_HOLD_PATTERNS.length; j++) {
      if (_STRICT_HOLD_PATTERNS[j][1].test(v)) {
        return _STRICT_HOLD_PATTERNS[j][0];
      }
    }
    if (myNumberHeld(v)) return "my_number";
  }
  return null;
}
function sendableCopy(record) {
  var ev = {};
  Object.keys(record).forEach(function(k) { ev[k] = record[k]; });
  var masked = false;
  ["question", "expected", "intended"].forEach(function(f) {
    if (typeof ev[f] === "string" && ev[f]) {
      var m = maskTextForSend(ev[f]);
      if (m !== ev[f]) { ev[f] = m; masked = true; }
    }
  });
  if (masked) ev.pii_masked = true;
  return ev;
}
function batchIdFor(eids) {
  var h = 5381, s = eids.join(",");
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return "mb" + h.toString(16) + "-" + eids.length;
}
function flushCollect() {
  if (collectBusy) return;
  var sent = {};
  loadSent().forEach(function(e) { sent[e] = true; });
  var pending = loadRecords().filter(function(r) {
    return r.eid && !sent[r.eid] && !holdReasonFor(r);
  });
  if (!pending.length) return;
  var chunk = pending.slice(0, 50);
  collectBusy = true;
  fetch(COLLECT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      v: 1, source: "mobile",
      batch: batchIdFor(chunk.map(function(r) { return r.eid; })),
      events: chunk.map(sendableCopy)
    })
  }).then(function(res) {
    collectBusy = false;
    if (res.ok) {
      var list = loadSent();
      chunk.forEach(function(r) { list.push(r.eid); });
      saveSent(list);
      if (pending.length > chunk.length) scheduleFlush(500);
    }
  }).catch(function() { collectBusy = false; });
}
function scheduleFlush(ms) {
  if (collectTimer) return;
  collectTimer = setTimeout(function() {
    collectTimer = null;
    flushCollect();
  }, ms || 30000);
}

(function backfillEids() {
  var records = loadRecords();
  var dirty = false;
  records.forEach(function(r) {
    if (!r.eid) { r.eid = randomHex(8); dirty = true; }
  });
  if (dirty) saveRecords(records);
})();
window.addEventListener("load", function() { scheduleFlush(1500); });
window.addEventListener("online", function() { scheduleFlush(500); });
// §N6.5: leaving the page is the main send path (the 30s debounce
// above only batches while the page stays open).
window.addEventListener("pagehide", function() { flushCollect(); });
document.addEventListener("visibilitychange", function() {
  if (document.visibilityState === "hidden") flushCollect();
  else scheduleFlush(30000);
});

gateOverlay();

(function() {
  var sp = document.getElementById("splash");
  if (!sp) return;
  var done = false;
  function hide() {
    if (done) return; done = true;
    sp.classList.add("hide");
    setTimeout(function() { sp.style.display = "none"; }, 500);
  }
  sp.addEventListener("click", hide);
  window.addEventListener("load", function() {
    setTimeout(hide, 1300); });
  setTimeout(hide, 2800);
})();

/* Tap feedback: mirror production's .pressing state so the
   press wash also shows on touch browsers where :active is
   unreliable. */
document.addEventListener("pointerdown", function(e) {
  var t = e.target && e.target.closest ?
    e.target.closest("button, a.chip, a.linkbtn") : null;
  if (t) t.classList.add("pressing");
});
function clearPressing() {
  var els = document.querySelectorAll(".pressing");
  for (var i = 0; i < els.length; i++) els[i].classList.remove("pressing");
}
document.addEventListener("pointerup", clearPressing);
document.addEventListener("pointercancel", clearPressing);
