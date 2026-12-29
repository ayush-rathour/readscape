/* ---------- the shelf: many books, one open at a time ---------- */
let books = [],
  active = 0,
  openId = null;

function store(mode, action, name = "books") {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("Readscape", 2);
    open.onupgradeneeded = () => {
      const db = open.result;
      for (const s of ["books", "progress"])
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        t = db.transaction(name, mode),
        r = action(t.objectStore(name));
      t.oncomplete = () => (db.close(), resolve(r.result));
      t.onabort = () => (db.close(), reject(t.error));
    };
  });
}
/* "progress" holds page numbers and bookmarks, apart from the big PDFs */
const readProgress = (key) =>
  store("readonly", (st) => st.get(key), "progress");
const writeProgress = (key, value) =>
  store("readwrite", (st) => st.put(value, key), "progress");
const deleteProgress = (key) =>
  store("readwrite", (st) => st.delete(key), "progress");

/* save a whole book; true if it worked */
const save = (b) =>
  store("readwrite", (st) => st.put(b, b.id)).then(
    () => true,
    () => false,
  );

function savePage(page) {
  const b = books.find((x) => x.id === openId);
  if (!b || b.page === page) return;
  b.page = page;
  writeProgress(b.id, page).catch(() => {
    $("note").textContent = "This browser could not save your page.";
  });
}

/* first page becomes the cover */
async function makeBook(file) {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    const page = await doc.getPage(1),
      size = page.getViewport({ scale: 1 }),
      vp = page.getViewport({
        scale: 1100 / Math.max(size.width, size.height),
      }),
      c = document.createElement("canvas");
    c.width = vp.width;
    c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp })
      .promise;
    return {
      id: Date.now() + "-" + Math.random().toString(36).slice(2),
      file,
      name: file.name,
      pages: doc.numPages,
      w: size.width,
      h: size.height,
      page: 1,
      cover: c.toDataURL("image/jpeg", 0.92),
    };
  } finally {
    doc.destroy();
  }
}

/* add one PDF; returns "ok", "unsaved" or "failed" */
async function addOne(file) {
  /* already on the shelf: just pick it */
  const same = books.findIndex(
    (b) => b.name === file.name && b.file.size === file.size,
  );
  if (same >= 0) {
    active = same;
    return (await save(books[same])) ? "ok" : "unsaved";
  }
  $("note").textContent = `Adding ${file.name}…`;
  try {
    const b = await makeBook(file);
    active = books.push(b) - 1;
    showShelf();
    return (await save(b)) ? "ok" : "unsaved";
  } catch {
    return "failed";
  }
}

async function addFiles(files) {
  if (!files.length) return;
  if (pdf) closeBook();
  const names = { ok: [], unsaved: [], failed: [] };
  for (const file of files) names[await addOne(file)].push(file.name);

  /* one message for both problems, so neither wipes the other */
  const { failed, unsaved } = names;
  $("note").textContent = [
    failed.length &&
      `Could not add ${failed.join(", ")}. Use unlocked PDF files.`,
    unsaved.length &&
      `Could not save ${unsaved.join(", ")}. It will be gone after you close this tab. Free some storage and add it again.`,
  ]
    .filter(Boolean)
    .join(" ");
  showShelf();
}

const pagesText = (b) => `${b.pages} ${b.pages === 1 ? "page" : "pages"}`;
const title = (b) => b.name.replace(/\.pdf$/i, "");

/* cover size in shelf units (A4 is 1 x 1.414), keeping the page's shape */
function size(b) {
  const w = (b.w || 595) / 595,
    h = (b.h || 842) / 595;
  /* enlarge tiny pages, shrink any that would not fit the shelf */
  const f = Math.min(Math.max(1, 1 / Math.max(w, h)), 1.415 / h, 1.4 / w);
  return [w * f, h * f];
}

const thick = (b) => 0.055 + Math.min(b.pages, 1200) * 0.00025;

/* average cover colour, darkened so the white spine title stays readable */
function tint(img) {
  const x = document.createElement("canvas").getContext("2d");
  x.drawImage(img, 0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return `rgb(${r * 0.5}, ${g * 0.5}, ${b * 0.5})`;
}

/* a <span> with a class name and optional children */
function makePart(cls, ...kids) {
  const d = document.createElement("span");
  d.className = cls;
  d.append(...kids);
  return d;
}

/* one 3D book on the shelf */
function makeCard(b) {
  const card = document.createElement("button"),
    img = new Image();
  card.className = "card";
  card.dataset.id = b.id;
  card.ariaLabel = `${title(b)}, ${pagesText(b)}`;

  /* --k is thickness, --bw and --bh are cover size */
  const [bw, bh] = size(b);
  card.style.setProperty("--k", thick(b));
  card.style.setProperty("--bw", bw);
  card.style.setProperty("--bh", bh);

  img.alt = "";
  img.draggable = false;
  img.onload = () => card.style.setProperty("--c", tint(img));
  img.src = b.cover;

  card.append(
    makePart("shade"),
    makePart("rear"),
    makePart("leaves"),
    makePart("head", makePart("ribbon")),
    makePart("spine", makePart("label", title(b))),
    makePart("front", img),
  );
  /* first click pulls the book out, second opens it */
  card.onclick = () => {
    if (swiped) return;
    const i = books.findIndex((x) => x.id === b.id);
    i === active ? openBook() : select(i);
  };
  return card;
}

/* add and remove cards, keeping existing ones so they can animate */
function syncCards() {
  const flow = $("flow");
  for (const card of [...flow.children])
    if (!books.some((b) => b.id === card.dataset.id)) card.remove();
  for (const b of books)
    if (![...flow.children].some((c) => c.dataset.id === b.id))
      flow.append(makeCard(b));
}

function showShelf() {
  if (pdf) return;
  book.hidden = $("bar").hidden = $("marksbtn").hidden = true;
  drop.hidden = books.length > 0;
  msg.textContent = PROMPT;
  $("shelf").hidden = !books.length;
  document.title = "Readscape | Step inside your reading space.";
  syncCards();
  select(active);
}

/* sideways position of card n, measured from the pulled-out book */
function cardX(n, k) {
  const o = n - active;
  if (!o) return "0px";
  /* half of the pulled-out book, then every spine in between */
  let w = (0.906 * size(books[active])[0] + 0.42 * k[active]) / 2 + k[n] / 2;
  for (let i = Math.min(n, active) + 1; i < Math.max(n, active); i++) w += k[i];
  const side = Math.sign(o);
  return `calc(var(--cw) * ${side * w} + ${side * (20 + (Math.abs(o) - 1) * 2)}px)`;
}

function placeCard(card, n, k) {
  const o = n - active,
    { page, pages } = books[n];
  card.style.setProperty("--x", cardX(n, k));
  card.style.zIndex = 1000 - Math.abs(o);
  card.classList.toggle("out", !o);
  card.tabIndex = o ? -1 : 0;
  card.style.setProperty("--read", pages > 1 ? (page - 1) / (pages - 1) : 0);
  card.classList.toggle("started", page > 1);
}

/* title, page text and buttons under the shelf */
function showInfo() {
  const b = books[active],
    started = b.page > 1;
  $("name").textContent = title(b);
  $("meta").textContent = started
    ? `Page ${b.page} of ${b.pages}`
    : pagesText(b);
  $("read").textContent = started ? "Continue" : "Read";
  $("back").disabled = !active;
  $("fwd").disabled = active === books.length - 1;
}

/* pull out book number i */
function select(i) {
  if (!books.length) return;
  const before = active;
  active = Math.max(0, Math.min(books.length - 1, i));
  if (active !== before) slide();
  const k = books.map(thick);
  [...$("flow").children].forEach((card, n) => placeCard(card, n, k));
  showInfo();
}

async function openBook() {
  const b = books[active];
  openId = null; /* don't save pages until this book is in place */
  if (!(await load(b.file, b.page))) return;
  openId = b.id;
  document.title = title(b) + " | Readscape";
  savePage(current());
  showMark();
}

function closeBook() {
  for (const id of ["marks", "keys"]) $(id).close();
  if (textMode) setTextMode(false);
  loadId++;
  openId = turn = drag = null;
  cache.clear();
  clearTimeout(noteTimer);
  $("note").classList.remove("toast");
  pdf?.destroy();
  pdf = null;
  $("note").textContent = "";
  showShelf();
}

$("home").onclick = closeBook;
$("read").onclick = openBook;
$("add").onclick = () => $("file").click();
$("back").onclick = () => select(active - 1);
$("fwd").onclick = () => select(active + 1);
function confirmRemove(b) {
  const box = $("confirm");
  $("confirmtext").textContent =
    `“${title(b)}” and your saved page will be removed from this shelf.`;
  box.returnValue = "";
  box.showModal();
  return new Promise((resolve) =>
    box.addEventListener("close", () => resolve(box.returnValue === "remove"), {
      once: true,
    }),
  );
}
/* a click on the dimmed backdrop cancels */
$("confirm").onclick = (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};
$("remove").onclick = async () => {
  const b = books[active];
  if (!(await confirmRemove(b))) return;
  books.splice(books.indexOf(b), 1);
  active = Math.max(0, Math.min(active, books.length - 1));
  showShelf();
  try {
    await store("readwrite", (st) => st.delete(b.id));
    await deleteProgress(b.id);
    await deleteProgress(b.id + ":marks");
  } catch {
    $("note").textContent = "Could not remove the saved book.";
  }
};

/* ---------- keyboard: Esc while reading, arrows on the shelf ---------- */
/* Esc steps out one layer at a time: selection, text mode, zoom, book */
function stepBack() {
  if (textMode && !getSelection().isCollapsed) getSelection().removeAllRanges();
  else if (textMode) setTextMode(false);
  else if (z > 1) zoomTo(1);
  else closeBook();
}

function shelfKey(e) {
  if (!books.length) return;
  if (e.key === "ArrowLeft") select(active - 1);
  if (e.key === "ArrowRight") select(active + 1);
  if (e.key === "Home") select(0);
  if (e.key === "End") select(books.length - 1);
  if (e.key === "Delete" && !e.repeat) $("remove").click();
  if (e.key === "Enter" && e.target === document.body) openBook();
}

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if ($("keys").open || $("confirm").open || $("marks").open) return;
  if (!pdf) shelfKey(e);
  else if (e.key === "Escape" && e.target.id !== "page") stepBack();
});

/* ---------- swipe and scroll on the shelf ---------- */
let startX = null,
  swiped = false,
  wheelAt = 0;
$("flow").onpointerdown = (e) => {
  startX = e.clientX;
  swiped = false;
};
addEventListener("pointerup", (e) => {
  if (startX === null) return;
  const dx = e.clientX - startX;
  startX = null;
  if (Math.abs(dx) < 30) return;
  swiped = true;
  select(active - Math.sign(dx) * Math.max(1, Math.round(Math.abs(dx) / 140)));
});
addEventListener("pointercancel", () => (startX = null));
$("flow").onwheel = (e) => {
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(d) < 10 || Date.now() - wheelAt < 250) return;
  wheelAt = Date.now();
  select(active + Math.sign(d));
};

/* ---------- bookmarks ---------- */
const openBookData = () => books.find((b) => b.id === openId);
/* the one or two page numbers on screen */
const visiblePages = () =>
  (double ? [2 * s, 2 * s + 1] : [s]).filter((n) => n >= 1 && n <= N);

const marksOf = () => openBookData()?.marks || [];
const make = (tag, props, ...kids) => {
  const x = Object.assign(document.createElement(tag), props);
  x.append(...kids);
  return x;
};

/* footer button, corner button and the ribbons on the pages */
function showMark() {
  const marks = marksOf(),
    on = visiblePages().some((n) => marks.includes(n)),
    btn = $("mark");
  btn.classList.toggle("saved", on);
  btn.ariaPressed = String(on);
  btn.ariaLabel = on ? "Remove bookmark" : "Bookmark this page";
  btn.title = btn.ariaLabel + " (B)";
  $("marksbtn").hidden = !openBookData() || N < 2;
  $("markcount").textContent = marks.length || "";
  for (const page of book.querySelectorAll(".page")) {
    page.querySelector(".flag")?.remove();
    if (marks.includes(Number(page.dataset.n)))
      page.append(make("i", { className: "flag" }));
  }
}
function setMarks(b, marks) {
  b.marks = [...marks].sort((x, y) => x - y);
  writeProgress(b.id + ":marks", b.marks).catch(() => {
    $("note").textContent = "This browser could not save the bookmark.";
  });
  if (b.id === openId) showMark();
}
function undoNote(text, undo) {
  const note = $("note");
  const done = () => {
    note.textContent = "";
    note.classList.remove("toast");
  };
  clearTimeout(noteTimer);
  note.classList.add("toast");
  note.replaceChildren(
    text,
    make("button", {
      className: "btn",
      textContent: "Undo",
      onclick: () => (done(), undo()),
    }),
  );
  noteTimer = setTimeout(done, 5000);
}
/* one tap saves the spread you are on; tap again to remove it */
function toggleMark() {
  const b = openBookData();
  if (!b || turn) return;
  const before = b.marks || [],
    shown = visiblePages(),
    had = before.some((n) => shown.includes(n));
  setMarks(
    b,
    had ? before.filter((n) => !shown.includes(n)) : [...before, shown[0]],
  );
  undoNote(had ? "Bookmark removed" : `Bookmarked page ${shown[0]}`, () =>
    setMarks(b, before),
  );
}

async function thumb(n, holder) {
  try {
    const page = await pdf.getPage(n),
      vp = page.getViewport({
        scale: 120 / page.getViewport({ scale: 1 }).width,
      }),
      c = make("canvas", { width: vp.width, height: vp.height });
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp })
      .promise;
    holder.append(c);
  } catch {} /* the page number still works without a picture */
}
/* one bookmark in the list: jump button and remove button */
function markRow(b, marks, n) {
  const here = visiblePages().includes(n),
    pic = make("span", { className: "thumb" });
  const label = make(
    "span",
    {},
    make("b", { textContent: `Page ${n}` }),
    make("small", {
      textContent: here
        ? "You are here"
        : `${Math.round((n / N) * 100)}% through`,
    }),
  );
  const jump = () => {
    $("marks").close();
    goTo(n);
  };
  const remove = () => {
    setMarks(
      b,
      marks.filter((m) => m !== n),
    );
    listMarks(n);
  };
  const go = make("button", { className: "btn go", onclick: jump }, pic, label);
  const del = make("button", {
    className: "btn round",
    ariaLabel: `Remove bookmark on page ${n}`,
    onclick: remove,
  });
  del.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  if (here) go.ariaCurrent = "page";
  thumb(n, pic);
  return make("li", {}, go, del);
}

/* the "Removed page X" row with Undo */
function removedRow(b, n) {
  const undo = () => {
    setMarks(b, [...marksOf(), n]);
    listMarks();
  };
  return make(
    "li",
    { className: "removed" },
    `Removed page ${n}`,
    make("button", { className: "btn", textContent: "Undo", onclick: undo }),
  );
}

/* fill the bookmarks dialog; "removed" is a page that was just deleted */
function listMarks(removed) {
  const b = openBookData(),
    marks = marksOf();
  const rows = marks.map((n) => markRow(b, marks, n));
  if (removed) rows.push(removedRow(b, removed));
  if (!rows.length)
    rows.push(
      make("li", {
        className: "empty",
        textContent:
          "No bookmarks yet. Press the ribbon button below the book to save your place.",
      }),
    );
  $("marksub").textContent = marks.length
    ? `${marks.length} saved ${marks.length === 1 ? "page" : "pages"}`
    : "";
  $("marklist").replaceChildren(...rows);
}

$("mark").onclick = toggleMark;
$("marksbtn").onclick = () => {
  if (turn || !openBookData()) return;
  listMarks();
  $("marks").showModal();
};
$("marks").onclick = (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !pdf) return;
  if (e.key.toLowerCase() !== "l" || e.target.id === "page") return;
  if (!$("keys").open && !$("marks").open) $("marksbtn").click();
});

if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("sw.js").catch(() => {});

/* ---------- start-up: bring back the saved shelf ---------- */
/* move the book saved by the old version onto the shelf */
async function upgradeOldBook(file) {
  const b = await makeBook(file);
  b.page = Number(localStorage.getItem("Readscape-page")) || 1;
  books.push(b);
  await save(b);
  await store("readwrite", (st) => st.delete("last"));
}

async function loadBooks() {
  const keys = await store("readonly", (st) => st.getAllKeys());
  for (const key of keys) {
    const value = await store("readonly", (st) => st.get(key));
    if (key === "last") await upgradeOldBook(value);
    else books.push(value);
  }
}

/* saved page and bookmarks for every book */
async function loadProgress() {
  for (const b of books) {
    const page = await readProgress(b.id);
    if (page) b.page = page;
    b.marks = (await readProgress(b.id + ":marks")) || [];
  }
}

/* books saved earlier have no size yet: measure them and redo the cover */
async function measureOldBooks() {
  for (const b of books.filter((x) => !x.w)) {
    try {
      const { w, h, cover } = await makeBook(b.file);
      Object.assign(b, { w, h, cover });
      await save(b);
    } catch {}
  }
}

(async () => {
  try {
    await loadBooks();
    await loadProgress();
    /* ids start with the time added, so this is oldest first */
    books.sort((a, b) => parseInt(a.id) - parseInt(b.id));
    await measureOldBooks();
  } catch {}
  showShelf();
})();
