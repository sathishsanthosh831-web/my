(function () {
  // Render service that talks to Gemini.
  var API = window.CHAT_API || "https://my-class-chatbot.onrender.com";

  // Chat bot logo: a speech bubble with a smiling face.
  function logo(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 48 48" aria-hidden="true">' +
      '<path d="M24 5C12.4 5 4 12.6 4 22.5c0 5.3 2.5 10 6.500 13.200L9 44l10-4.600c1.6.4 3.300.6 5 .6 11.600 0 20-7.600 20-17.500S35.600 5 24 5z" fill="#fff"/>' +
      '<circle cx="16.500" cy="20" r="3.500" fill="#4338ca"/><circle cx="31.500" cy="20" r="3.500" fill="#4338ca"/>' +
      '<path d="M16 28q8 7 16 0" fill="none" stroke="#4338ca" stroke-width="3.200" stroke-linecap="round"/></svg>';
  }

  // Wake the free Render server as soon as the page opens.
  fetch(API, { mode: "no-cors" }).catch(function () {});

  var css = document.createElement("style");
  css.textContent =
    "#cbBtn{position:fixed;right:16px;bottom:16px;width:58px;height:58px;border-radius:50%;border:0;padding:0;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#06b6d4,#4f46e5 55%,#a21caf);box-shadow:0 6px 18px rgba(79,70,229,.5);z-index:9000}" +
    "#cbBox{position:fixed;right:12px;bottom:84px;width:min(360px,calc(100vw - 24px));height:min(520px,calc(100vh - 110px));background:#fff;color:#12294a;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.28);display:flex;flex-direction:column;overflow:hidden;z-index:9000;font:15px/1.4 sans-serif}" +
    "#cbHead>span:first-child{display:flex;align-items:center;gap:8px}#cbBox[hidden]{display:none}#cbHead{background:linear-gradient(135deg,#0891b2,#4f46e5 55%,#a21caf);align-items:center;color:#fff;padding:12px 14px;display:flex;justify-content:space-between;font-weight:700}" +
    "#cbHead button{background:none;border:0;color:#fff;font-size:15px;margin-left:10px}#cbLog{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}" +
    ".cbM{padding:8px 12px;border-radius:14px;max-width:85%;white-space:pre-wrap;word-wrap:break-word}.cbU{align-self:flex-end;background:#1a63e0;color:#fff}.cbB{align-self:flex-start;background:#eef3fb}" +
    "#cbChips{display:flex;gap:6px;overflow-x:auto;padding:0 10px 8px}#cbChips button{white-space:nowrap;border:1px solid #c7d7f5;background:#fff;color:#1a63e0;border-radius:20px;padding:6px 10px}" +
    "#cbForm{display:flex;gap:6px;padding:10px;border-top:1px solid #e3e9f5}#cbIn{flex:1;min-width:0;border:1px solid #c7d7f5;border-radius:20px;padding:9px 12px;font-size:16px}#cbForm button{border:0;border-radius:50%;width:40px;height:40px;background:#eef3fb}";
  document.head.appendChild(css);

  document.body.insertAdjacentHTML("beforeend",
    '<button type="button" id="cbBtn" aria-label="Open chat bot">' + logo(36) + '</button>' +
    '<div id="cbBox" hidden><div id="cbHead"><span>' + logo(24) + 'Class Bot</span><span><button type="button" id="cbClear">Clear</button><button type="button" id="cbClose" aria-label="Close">✕</button></span></div>' +
    '<div id="cbLog" aria-live="polite"></div><div id="cbChips"></div>' +
    '<form id="cbForm"><input id="cbIn" placeholder="Kelu da..." autocomplete="off" maxlength="1000"><button type="button" id="cbMic" aria-label="Speak">🎤</button><button aria-label="Send">➤</button></form></div>');

  var $ = function (id) { return document.getElementById(id); };
  var log = $("cbLog"), input = $("cbIn"), busy = false, history = [];
  try { history = JSON.parse(sessionStorage.getItem("cbHist")) || []; } catch (e) {}

  function bubble(role, text) {
    var d = document.createElement("div");
    d.className = "cbM " + (role === "user" ? "cbU" : "cbB");
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }
  function save() { try { sessionStorage.setItem("cbHist", JSON.stringify(history.slice(-20))); } catch (e) {} }
  function render() {
    log.textContent = "";
    bubble("model", "Hi da! Timetable, day order, leave, padippu: edhu venaalum kelu 👋");
    history.forEach(function (m) { bubble(m.role, m.text); });
  }

  // Facts from the page, so the bot answers with the real timetable.
  function context() {
    var now = new Date(), next = computeNextDayOrder(now);
    var lines = ["Now: " + now.toDateString() + " " + now.toTimeString().slice(0, 5)];
    lines.push(isWorkingDay(now) ? "Today is a working day, Day Order " + computeDayOrder(now) : "Today is a holiday or weekend");
    if (next) lines.push("Next working day: " + next.date.toDateString() + ", Day Order " + next.order);
    periodTimes.forEach(function (p, i) { lines.push("Period " + (i + 1) + ": " + p.start + "-" + p.end); });
    Object.keys(timetable).forEach(function (d) { lines.push("Day Order " + d + ": " + timetable[d].join(", ")); });
    allHolidayEntries().filter(function (h) { return h.date >= ymd(now); }).slice(0, 20)
      .forEach(function (h) { lines.push("Leave " + h.date + ": " + h.name); });
    return lines.join("\n");
  }

  async function ask(text) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    input.value = "";
    history.push({ role: "user", text: text });
    bubble("user", text);
    var out = bubble("model", "…"), answer = "";
    var slow = setTimeout(function () { out.textContent = "Server ezhundhukkudhu, konjam wait pannu…"; }, 6000);
    try {
      var res = await fetch(API + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-10), context: context() })
      });
      if (!res.ok) throw new Error(res.status);
      var reader = res.body.getReader(), dec = new TextDecoder();
      for (;;) {
        var r = await reader.read();
        if (r.done) break;
        clearTimeout(slow);
        answer += dec.decode(r.value, { stream: true });
        out.textContent = answer;
        log.scrollTop = log.scrollHeight;
      }
      if (!answer) throw new Error("empty");
      history.push({ role: "model", text: answer });
    } catch (e) {
      history.pop();
      out.textContent = String(e.message) === "429" ? "Romba kelvi da 😅 konja neram kazhichu kelu." : "Bot-ku ippo connect aagala. Apparam try pannu.";
    }
    clearTimeout(slow);
    save();
    busy = false;
  }

  ["Innaiku enna day order?", "Next period enna?", "Naalaikku timetable?", "Eppo leave?"].forEach(function (q) {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = q;
    b.onclick = function () { ask(q); };
    $("cbChips").appendChild(b);
  });
  $("cbBtn").onclick = function () { $("cbBox").hidden = !$("cbBox").hidden; };
  $("cbClose").onclick = function () { $("cbBox").hidden = true; };
  $("cbClear").onclick = function () { if (!busy) { history = []; save(); render(); } };
  $("cbForm").onsubmit = function (e) { e.preventDefault(); ask(input.value); };

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) $("cbMic").remove();
  else $("cbMic").onclick = function () {
    var r = new SR();
    r.lang = "ta-IN";
    r.onresult = function (e) { ask(e.results[0][0].transcript); };
    try { r.start(); } catch (e) {}
  };
  render();
})();
