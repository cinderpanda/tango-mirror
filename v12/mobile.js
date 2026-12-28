// emu-view v12: in-game keyboard, in-game menu and phone conveniences.
// Runs after app.js and talks to it only through window.__emu.
const emu = window.__emu;
const $ = (id) => document.getElementById(id);
const body = document.body;
const wrap = $("stage-wrap");

const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (tag === "button") e.type = "button";
    return e;
}

// ── sending ─────────────────────────────────────────────
const KEY = {
    enter: 66, back: 67, del: 112, tab: 61, up: 19, down: 20, left: 21, right: 22,
    home: 122, end: 123, pgup: 92, pgdn: 93, paste: 279,
};
function press(name) {
    emu.send({ t: "key", code: KEY[name], a: "down" });
    emu.send({ t: "key", code: KEY[name], a: "up" });
}
function typeText(text) {
    if (/[^\x20-\x7e]/.test(text)) {
        // Android can only "type" plain characters, so accents and emoji are
        // pasted; in one piece, or a second paste could overtake the first
        emu.send({ t: "clipboard", text });
        press("paste");
        return;
    }
    // scrcpy cuts injected text at 300 bytes
    for (let i = 0; i < text.length; i += 200) emu.send({ t: "text", text: text.slice(i, i + 200) });
}

// The picture is about to move: lift held fingers and drop cached touch geometry
function relayout(change) {
    document.querySelectorAll("#stage > *").forEach((e) => e.__emu_reset?.());
    change();
    window.dispatchEvent(new Event("resize"));
}

// ── layer that rotates together with the game ───────────
const layer = el("div");
layer.id = "emu-layer";
wrap.append(layer);
const portrait = matchMedia("(max-aspect-ratio: 1/1)");

const toast = el("div", "emu-toast");
toast.hidden = true;
layer.append(toast);

// ── in-game keyboard ────────────────────────────────────
const c = (s) => [...s];
const NAV = ["left", "up", "down", "right"];
const PAGES = {
    abc: [c("qwertyuiop"), [...c("asdfghjkl"), "back"], ["shift", ...c("zxcvbnm,.")], ["num", ...NAV, "space", "enter"]],
    num: [c("1234567890"), [...c("@#$%&-+()"), "back"], ["sym", ...c("*\"':;!?/_")], ["abc", ...NAV, "space", "enter"]],
    sym: [c("[]{}<>^~|\\"), [...c("`=,.€£¥°•"), "back"], ["num", "tab", "home", "end", "pgup", "pgdn", "del"], ["abc", ...NAV, "space", "enter"]],
};
const LABEL = {
    left: "←", up: "↑", down: "↓", right: "→", back: "⌫", shift: "⇧", enter: "↵", space: "space",
    num: "123", sym: "#+=", abc: "ABC", tab: "Tab", home: "Home", end: "End", pgup: "PgUp", pgdn: "PgDn", del: "Del",
};
const NAME = {
    left: "Left", up: "Up", down: "Down", right: "Right", back: "Backspace", shift: "Shift", enter: "Enter",
    num: "Numbers", sym: "More symbols", abc: "Letters", del: "Delete forward",
};
const WIDE = { space: 3, enter: 2, shift: 1.3 };
const REPEATS = new Set(["back", "del", ...NAV]);

const kb = el("section");
kb.id = "emu-kb";
kb.hidden = true;
const strip = el("div", "emu-strip");
const preview = el("div", "emu-preview");
const btnFit = el("button", "emu-chip", "Shrink game");
const btnPhone = el("button", "emu-chip", "Phone keyboard");
const btnClose = el("button", "emu-chip", "✕");
btnClose.setAttribute("aria-label", "Close keyboard");
strip.append(preview, btnFit, btnPhone, btnClose);
const keys = el("div", "emu-keys");
kb.append(strip, keys);
layer.append(kb);

// What was typed, and where the cursor is in it. The game does not report its
// own text, so this follows the keys sent since the last Enter.
let typed = [], caret = 0, lastLine = "";
let page = "abc", shift = 0; // shift: 0 off, 1 next letter, 2 locked
let shiftAt = 0;

function drawPreview() {
    if (!typed.length) {
        preview.replaceChildren(el("span", "emu-dim", lastLine ? `Entered: ${lastLine}` : "Your text shows here"));
        preview.scrollLeft = 0;
        return;
    }
    const mark = el("span", "emu-caret");
    preview.replaceChildren(
        document.createTextNode(typed.slice(0, caret).join("")), mark,
        document.createTextNode(typed.slice(caret).join("")),
    );
    preview.scrollLeft = Math.max(0, mark.offsetLeft - preview.clientWidth + 40);
}
function drawKeys() {
    keys.replaceChildren(...PAGES[page].map((row) => {
        const r = el("div", "emu-row");
        for (const k of row) {
            const letter = k.length === 1;
            const b = el("button", letter ? "emu-key" : "emu-key emu-fn", letter ? (shift ? k.toUpperCase() : k) : LABEL[k]);
            b.dataset.k = k;
            b.style.flexGrow = WIDE[k] ?? 1;
            if (NAME[k]) b.setAttribute("aria-label", NAME[k]);
            if (k === "shift" && shift) b.classList.add(shift === 2 ? "locked" : "on");
            r.append(b);
        }
        return r;
    }));
}
function hit(k) {
    if (k === "shift") {
        const now = performance.now();
        shift = shift === 1 && now - shiftAt < 400 ? 2 : shift ? 0 : 1;
        shiftAt = now;
        drawKeys();
        return;
    }
    if (PAGES[k]) {
        page = k;
        drawKeys();
        return;
    }
    if (k.length === 1 || k === "space") {
        const ch = k === "space" ? " " : shift ? k.toUpperCase() : k;
        typeText(ch);
        typed.splice(caret++, 0, ch);
        if (shift === 1 && /[a-z]/.test(k)) {
            shift = 0;
            drawKeys();
        }
    } else {
        press(k);
        if (k === "enter") {
            lastLine = typed.join("");
            typed = [];
            caret = 0;
        } else if (k === "back") {
            if (caret > 0) typed.splice(--caret, 1);
        } else if (k === "del") typed.splice(caret, 1);
        else if (k === "left") caret = Math.max(0, caret - 1);
        else if (k === "right") caret = Math.min(typed.length, caret + 1);
        else if (k === "home") caret = 0;
        else if (k === "end") caret = typed.length;
    }
    drawPreview();
}

const repeats = new Map(); // pointerId -> timer
function stopRepeat(id) {
    clearTimeout(repeats.get(id));
    repeats.delete(id);
}
function stopAllRepeats() {
    for (const id of [...repeats.keys()]) stopRepeat(id);
}
keys.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const b = e.target.closest(".emu-key");
    if (!b) return;
    const k = b.dataset.k;
    b.classList.add("down");
    setTimeout(() => b.classList.remove("down"), 110);
    try { navigator.vibrate?.(8); } catch {}
    hit(k);
    if (REPEATS.has(k)) {
        const again = () => {
            hit(k);
            repeats.set(e.pointerId, setTimeout(again, 65));
        };
        repeats.set(e.pointerId, setTimeout(again, 400));
    }
});
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (e) => stopRepeat(e.pointerId));
// a tap between two keys must not reach the game underneath
kb.addEventListener("contextmenu", (e) => e.preventDefault());

let fit = store.get("emu-kb-fit") === "1";
function placeGame() {
    const shrink = fit && !kb.hidden;
    btnFit.textContent = fit ? "Full-size game" : "Shrink game";
    kb.classList.toggle("solid", fit);
    wrap.style.setProperty("--emu-kbh", shrink ? `${kb.offsetHeight}px` : "0px");
    placeHandle();
}
function openKeyboard() {
    if (body.classList.contains("emu-native")) closePhoneKeyboard();
    typed = [];
    caret = 0;
    lastLine = "";
    page = "abc";
    shift = 0;
    drawKeys();
    const show = () => {
        kb.hidden = false;
        placeGame();
    };
    fit ? relayout(show) : show(); // on top of the game nothing moves, so keep walking
    drawPreview();
}
function closeKeyboard() {
    stopAllRepeats();
    const hide = () => {
        kb.hidden = true;
        placeGame();
    };
    fit ? relayout(hide) : hide();
}
btnClose.onclick = closeKeyboard;
btnFit.onclick = () => {
    fit = !fit;
    store.set("emu-kb-fit", fit ? "1" : "0");
    relayout(placeGame);
};

// ── the phone's own keyboard (other languages, emoji, swipe, voice) ──
const bar = $("kbdbar"), input = $("kbd-input");
let sent = [];
function syncInput() {
    // send only the difference, so autocorrect and swipe typing work live
    const now = Array.from(input.value);
    let same = 0;
    while (same < now.length && same < sent.length && now[same] === sent[same]) same++;
    for (let i = sent.length; i > same; i--) press("back");
    if (now.length > same) typeText(now.slice(same).join(""));
    sent = now;
}
function finishLine() {
    syncInput();
    press("enter");
    input.value = "";
    sent = [];
    input.focus();
}
function viewport() {
    const v = window.visualViewport;
    body.style.setProperty("--vvt", `${v ? v.offsetTop : 0}px`);
    body.style.setProperty("--vvh", `${v ? v.height : innerHeight}px`);
}
function openPhoneKeyboard() {
    if (!kb.hidden) closeKeyboard();
    toggleMenu(false);
    input.value = "";
    sent = [];
    viewport();
    relayout(() => {
        body.classList.add("emu-native");
        bar.hidden = false;
    });
    input.focus();
}
function closePhoneKeyboard() {
    input.blur();
    relayout(() => {
        body.classList.remove("emu-native");
        bar.hidden = true;
    });
}
for (const type of ["resize", "scroll"]) {
    window.visualViewport?.addEventListener(type, () => {
        if (!body.classList.contains("emu-native")) return;
        viewport();
        relayout(() => {});
    });
}
btnPhone.onclick = openPhoneKeyboard;
$("btn-kbd").onclick = () => (kb.hidden ? openKeyboard() : closeKeyboard());
input.placeholder = "Type here…";
input.oninput = syncInput;
input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        finishLine();
    } else if (e.key === "Backspace" && !input.value) press("back");
};
$("kbd-send").textContent = "Enter";
$("kbd-send").onclick = finishLine;
$("kbd-back").onclick = () => {
    if (input.value) {
        input.value = Array.from(input.value).slice(0, -1).join("");
        syncInput();
    } else press("back");
    input.focus();
};
$("kbd-close").onclick = closePhoneKeyboard;

// ── in-game menu ────────────────────────────────────────
// three buttons in one strip: menu, keyboard, exit full screen
const handle = el("div");
handle.id = "emu-handle";
const DOCK = [
    ["⋯", "Menu", () => toggleMenu()],
    ["⌨", "Keyboard", () => {
        toggleMenu(false);
        if (kb.hidden) openKeyboard();
        else closeKeyboard();
    }],
    ["✕", "Exit full screen", () => {
        toggleMenu(false);
        $("btn-exit-full").click();
    }],
];
for (const [label, name, run] of DOCK) {
    const b = el("button", null, label);
    b.setAttribute("aria-label", name);
    b.run = run;
    handle.append(b);
}
const menu = el("div");
menu.id = "emu-menu";
menu.hidden = true;
function toggleMenu(on = menu.hidden) {
    menu.hidden = !on;
    if (on) drawMenu();
    placeHandle();
}
const item = (label, run) => {
    const b = el("button", "emu-chip", label);
    b.onclick = run;
    menu.append(b);
    return b;
};
const click = (id) => () => $(id).click();
item("◁ Back", click("btn-back"));
item("◯ Home", () => {
    toggleMenu(false);
    $("btn-home").click();
});
item("▢ Apps", () => {
    toggleMenu(false);
    $("btn-recents").click();
});
const mSound = item("", () => {
    $("btn-mute").click();
    drawMenu();
});
const quality = $("quality-select");
let wantedQuality = null, qualityTimer = 0;
const mQuality = item("", () => {
    // wait until the tapping stops: every change restarts the picture
    const next = ((wantedQuality ?? quality.selectedIndex) + 1) % quality.options.length;
    wantedQuality = next;
    drawMenu();
    clearTimeout(qualityTimer);
    qualityTimer = setTimeout(() => {
        wantedQuality = null;
        if (next === quality.selectedIndex) return;
        quality.selectedIndex = next;
        quality.dispatchEvent(new Event("change"));
    }, 900);
});
const isMuted = () => $("btn-mute").textContent !== "\u{1F50A}";
function drawMenu() {
    mSound.textContent = isMuted() ? "\u{1F507} Sound off" : "\u{1F50A} Sound on";
    mQuality.textContent = quality.options[wantedQuality ?? quality.selectedIndex]?.textContent ?? "";
}
layer.append(menu, handle);

// the buttons can be dragged away from the game's own buttons
let spot = { x: 1, y: 0 };
try {
    const s = JSON.parse(store.get("emu-handle"));
    if (Number.isFinite(s?.x) && Number.isFinite(s?.y)) spot = s;
} catch {}
// where they may go: anywhere, but never on top of the open keyboard
const room = () => ({
    w: Math.max(1, layer.clientWidth - handle.offsetWidth - 16),
    h: Math.max(1, layer.clientHeight - kb.offsetHeight - handle.offsetHeight - 16),
});
function placeHandle() {
    const r = room();
    handle.style.left = `${8 + spot.x * r.w}px`;
    const top = 8 + spot.y * r.h;
    handle.style.top = `${top}px`;
    // the menu opens below the buttons, or above them in the lower half
    const below = top + handle.offsetHeight / 2 < layer.clientHeight / 2;
    menu.style.top = `${below ? top + handle.offsetHeight + 8 : top - menu.offsetHeight - 8}px`;
}
let drag = null;
handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (drag) return;
    try { handle.setPointerCapture(e.pointerId); } catch {}
    drag = { id: e.pointerId, button: e.target.closest("button"), x: e.clientX, y: e.clientY, from: { ...spot }, moved: false };
});
handle.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    let dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 10) return;
    drag.moved = true;
    if (portrait.matches) [dx, dy] = [dy, -dx]; // the layer is turned 90° there
    const r = room(), clamp = (v) => Math.max(0, Math.min(1, v));
    spot = { x: clamp(drag.from.x + dx / r.w), y: clamp(drag.from.y + dy / r.h) };
    placeHandle();
});
handle.addEventListener("pointerup", (e) => {
    if (drag?.id !== e.pointerId) return;
    if (drag.moved) store.set("emu-handle", JSON.stringify(spot));
    else drag.button?.run();
    drag = null;
});
handle.addEventListener("pointercancel", () => { drag = null; });
// keyboard / screen reader activation has no pointer behind it
handle.addEventListener("click", (e) => { if (e.detail === 0) e.target.closest("button")?.run(); });
new ResizeObserver(() => {
    placeHandle();
    if (fit && !kb.hidden) relayout(placeGame);
}).observe(layer);
placeHandle();
placeGame();
drawKeys();
drawPreview();
body.classList.add("emu-ui"); // hides the old ✕, the strip has its own

// ── remembered settings ─────────────────────────────────
quality.addEventListener("change", () => store.set("emu-quality", quality.value));
$("btn-mute").addEventListener("click", () => store.set("emu-sound", isMuted() ? "0" : "1"));
if (store.get("emu-sound") === "1") {
    // browsers only allow sound after a touch, so switch it on at the first one
    const first = (e) => {
        for (const type of ["touchend", "click"]) document.removeEventListener(type, first, true);
        if (!e.target.closest?.("#btn-mute") && isMuted()) $("btn-mute").click();
    };
    for (const type of ["touchend", "click"]) document.addEventListener(type, first, true);
}

// ── keep the screen on while mirroring ──────────────────
let lock = null;
async function keepAwake() {
    if (lock || !navigator.wakeLock || document.visibilityState !== "visible") return;
    try {
        const l = await navigator.wakeLock.request("screen");
        lock = l;
        l.addEventListener("release", () => { if (lock === l) lock = null; });
    } catch {}
}
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") keepAwake();
    else stopAllRepeats();
});
document.addEventListener("pointerup", keepAwake);
keepAwake();

// ── reconnect by itself ─────────────────────────────────
// After a server restart or a long sleep the host no longer knows this
// session and never answers, so waiting for a "closed" event is not enough.
let bad = 0, tries = 0, worked = false;
setInterval(() => {
    if (document.visibilityState !== "visible") {
        bad = 0;
        return;
    }
    const s = emu.state();
    const good = s.ready === 1 && (s.path === "rtc" || !s.remote);
    if (!s.serial || s.code === 4001 || good) {
        if (good) worked = true, tries = 0;
        bad = 0;
        toast.hidden = true;
        return;
    }
    bad++;
    if (worked && bad >= 2) {
        toast.textContent = "Connection lost, reconnecting…";
        toast.hidden = false;
    }
    const wait = Math.min(60, (s.ready === 3 ? 3 : 20) * 2 ** Math.min(tries, 4));
    if (bad >= wait) {
        bad = 0;
        tries++;
        emu.reconnect();
    }
}, 1000);
