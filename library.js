/*
  Readscape library: saved books, the shelf, bookmarks, Wikipedia articles and
  the add-a-source dialog. Loaded after script.js and shares its globals.
*/

/* ---------- helpers ---------- */
/* a new element with properties and children */
const make = (tag, props, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const part = (className, ...kids) => make("span", { className }, ...kids);
/* draw a PDF page onto a new canvas */
async function pageCanvas(page, viewport) {
  const canvas = make("canvas", {
    width: viewport.width,
    height: viewport.height,
  });
  await page.render({ canvasContext: canvas.getContext("2d"), viewport })
    .promise;
  return canvas;
}
const toJpeg = (canvas, quality = 0.92) =>
  canvas.toDataURL("image/jpeg", quality);
/* clicking a dialog's dimmed backdrop closes it */
const closeOnBackdrop = (dialog) => {
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
};

/* ---------- storage ---------- */
let books = [],
  active = 0,
  openId = null;

/* run one IndexedDB request and resolve with its result */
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
const marksKey = (id) => id + ":marks";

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
    noteEl.textContent = "This browser could not save your page.";
  });
}

/* ---------- adding books ---------- */
/* first page becomes the cover */
async function makeBook(file) {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    const page = await doc.getPage(1),
      size = page.getViewport({ scale: 1 }),
      vp = page.getViewport({
        scale: 1100 / Math.max(size.width, size.height),
      }),
      cover = await pageCanvas(page, vp);
    return {
      id: Date.now() + "-" + Math.random().toString(36).slice(2),
      file,
      name: file.name,
      pages: doc.numPages,
      w: size.width,
      h: size.height,
      page: 1,
      cover: toJpeg(cover),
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
  noteEl.textContent = `Adding ${file.name}…`;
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
  noteEl.textContent = [
    failed.length &&
      `Could not add ${failed.join(", ")}. Use unlocked PDF files.`,
    unsaved.length &&
      `Could not save ${unsaved.join(", ")}. It will be gone after you close this tab. Free some storage and add it again.`,
  ]
    .filter(Boolean)
    .join(" ");
  showShelf();
}

/* ---------- the shelf ---------- */
const pagesText = (b) => `${b.pages} ${b.pages === 1 ? "page" : "pages"}`;
const bookTitle = (b) => b.name.replace(/\.pdf$/i, "");

/* cover size in shelf units (A4 is 1 x 1.414), keeping the page's shape */
function coverSize(b) {
  const w = (b.w || 595) / 595,
    h = (b.h || 842) / 595;
  /* enlarge tiny pages, shrink any that would not fit the shelf */
  const f = Math.min(Math.max(1, 1 / Math.max(w, h)), 1.415 / h, 1.4 / w);
  return [w * f, h * f];
}

const thickness = (b) => 0.055 + Math.min(b.pages, 1200) * 0.00025;

/* average cover colour, darkened so the white spine title stays readable */
function tint(img) {
  const x = document.createElement("canvas").getContext("2d");
  x.drawImage(img, 0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return `rgb(${r * 0.5}, ${g * 0.5}, ${b * 0.5})`;
}

/* one 3D book on the shelf */
function makeCard(b) {
  const card = document.createElement("button"),
    img = new Image();
  card.className = "card";
  card.dataset.id = b.id;
  card.ariaLabel = `${bookTitle(b)}, ${pagesText(b)}`;

  /* --k is thickness, --bw and --bh are cover size */
  const [bw, bh] = coverSize(b);
  card.style.setProperty("--k", thickness(b));
  card.style.setProperty("--bw", bw);
  card.style.setProperty("--bh", bh);

  img.alt = "";
  img.draggable = false;
  img.onload = () => card.style.setProperty("--c", tint(img));
  img.src = b.cover;

  card.append(
    part("shade"),
    part("rear"),
    part("leaves"),
    part("head", part("ribbon")),
    part("spine", part("label", bookTitle(b))),
    part("front", img),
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
  $("shelf").hidden = !books.length;
  document.title = "Readscape | Read PDFs and articles like real books";
  syncCards();
  select(active);
}

/* sideways position of card n, measured from the pulled-out book */
function cardX(n, k) {
  const o = n - active;
  if (!o) return "0px";
  /* half of the pulled-out book, then every spine in between */
  let w =
    (0.906 * coverSize(books[active])[0] + 0.42 * k[active]) / 2 + k[n] / 2;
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
  $("name").textContent = bookTitle(b);
  $("meta").textContent =
    (started ? `Page ${b.page} of ${b.pages}` : pagesText(b)) +
    (b.wiki ? " from Wikipedia" : "");
  $("read").textContent = started ? "Continue" : "Read";
  $("back").disabled = !active;
  $("fwd").disabled = active === books.length - 1;
}

/* pull out book number i */
function select(i) {
  if (!books.length) return;
  const before = active;
  active = clamp(i, 0, books.length - 1);
  if (active !== before) slide();
  const k = books.map(thickness);
  [...$("flow").children].forEach((card, n) => placeCard(card, n, k));
  showInfo();
}

async function openBook() {
  const b = books[active];
  openId = null; /* don't save pages until this book is in place */
  if (!(await load(b.file, b.page))) return;
  openId = b.id;
  document.title = bookTitle(b) + " | Readscape";
  savePage(current());
  showMark();
}

function closeBook() {
  for (const id of ["marks", "keys"]) $(id).close();
  if (textMode) setTextMode(false);
  loadId++;
  openId = turn = drag = null;
  cache.clear();
  setNote("");
  pdf?.destroy();
  pdf = null;
  showShelf();
}

$("home").onclick = closeBook;
$("read").onclick = openBook;
$("back").onclick = () => select(active - 1);
$("fwd").onclick = () => select(active + 1);
function confirmRemove(b) {
  const box = $("confirm");
  $("confirmtext").textContent =
    `“${bookTitle(b)}” and your saved page will be removed from this shelf.`;
  box.returnValue = "";
  box.showModal();
  return new Promise((resolve) =>
    box.addEventListener("close", () => resolve(box.returnValue === "remove"), {
      once: true,
    }),
  );
}
/* a backdrop click cancels */
closeOnBackdrop($("confirm"));
$("remove").onclick = async () => {
  const b = books[active];
  if (!(await confirmRemove(b))) return;
  books.splice(books.indexOf(b), 1);
  active = clamp(active, 0, books.length - 1);
  showShelf();
  try {
    await store("readwrite", (st) => st.delete(b.id));
    await deleteProgress(b.id);
    await deleteProgress(marksKey(b.id));
  } catch {
    noteEl.textContent = "Could not remove the saved book.";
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
  if ($("keys").open || $("confirm").open || $("marks").open || $("adder").open)
    return;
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
  writeProgress(marksKey(b.id), b.marks).catch(() => {
    noteEl.textContent = "This browser could not save the bookmark.";
  });
  if (b.id === openId) showMark();
}
function undoNote(text, undo) {
  const done = () => {
    noteEl.textContent = "";
    noteEl.classList.remove("toast");
  };
  clearTimeout(noteTimer);
  noteEl.classList.add("toast");
  noteEl.replaceChildren(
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
      });
    holder.append(await pageCanvas(page, vp));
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
closeOnBackdrop($("marks"));
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !pdf) return;
  if (e.key.toLowerCase() !== "l" || e.target.id === "page") return;
  if (!$("keys").open && !$("marks").open) $("marksbtn").click();
});

/* offline support */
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
    b.marks = (await readProgress(marksKey(b.id))) || [];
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

/* ---------- Wikipedia: lay the article out as a book (PDF), then treat it like any book ---------- */
let wikiJob = null;
/* bump when the article layout changes, so old copies are rebuilt */
const WIKI_LAYOUT = 6;

/* a pasted article link -> { key, name, pdf }, or null if it isn't one */
function wikiLink(text) {
  try {
    const u = new URL(text.trim()),
      host = u.hostname.replace(".m.wikipedia.org", ".wikipedia.org");
    if (!/^[a-z-]+\.wikipedia\.org$/.test(host)) return null;
    const raw = u.pathname.startsWith("/wiki/")
      ? decodeURIComponent(u.pathname.slice(6))
      : u.searchParams.get("title");
    if (!raw) return null;
    const slug = encodeURIComponent(raw.replace(/ /g, "_"));
    return {
      key: `${host}/${slug}`,
      name: raw.replace(/_/g, " "),
      pdf: `https://${host}/api/rest_v1/page/pdf/${slug}/a4/mobile`,
    };
  } catch {
    return null;
  }
}

/* title and source on Readscape's ink and amber, as a JPEG data URL */
async function drawCover(name, ratio) {
  await Promise.all([
    document.fonts.load("500 100px SUSE", name),
    document.fonts.load("400 40px Inter"),
  ]).catch(() => {});
  const c = document.createElement("canvas"),
    W = (c.width = 1200),
    H = (c.height = Math.round(W * ratio)),
    x = c.getContext("2d");
  x.fillStyle = "#12141a";
  x.fillRect(0, 0, W, H);
  x.strokeStyle = "#e9b87266";
  x.lineWidth = 3;
  x.strokeRect(60, 60, W - 120, H - 120);

  /* shrink the title until it fits in five lines */
  let size = 132,
    lines;
  do {
    x.font = `500 ${size}px SUSE, system-ui, sans-serif`;
    lines = [""];
    for (const word of name.split(" ")) {
      const last = lines.length - 1,
        next = lines[last] ? `${lines[last]} ${word}` : word;
      if (!lines[last] || x.measureText(next).width <= W - 260)
        lines[last] = next;
      else lines.push(word);
    }
    size -= 6;
  } while (
    size > 48 &&
    (lines.length > 5 || lines.some((l) => x.measureText(l).width > W - 260))
  );
  x.fillStyle = "#f6d29a";
  lines.forEach((l, i) =>
    x.fillText(l, 130, H * 0.3 + i * size * 1.25, W - 260),
  );

  x.fillRect(130, H - 250, 90, 4);
  x.fillStyle = "#c9c6bf";
  x.font = "400 40px Inter, system-ui, sans-serif";
  x.fillText("Source: Wikipedia", 130, H - 170);
  return toJpeg(c);
}

/* put the cover in front of the article, the same size as its pages */
async function withCover(blob, name) {
  const doc = await PDFLib.PDFDocument.load(await blob.arrayBuffer()),
    { width, height } = doc.getPage(0).getSize(),
    image = await doc.embedJpg(await drawCover(name, height / width));
  doc.insertPage(0, [width, height]).drawImage(image, { width, height });
  return new Blob([await doc.save()], { type: "application/pdf" });
}

/* ---------- our own book layout: A5 pages, large serif type, chapters ---------- */
const PW = 420,
  PH = 595,
  MX = 40,
  TOP = 54,
  BOTTOM = 52;
const BODY = 11.5,
  LEAD = 16.5; // raise or lower these two to change the text size
const END =
  /^(references|notes|citations|sources|bibliography|see also|external links|further reading|footnotes)$/i;

/* article HTML -> a flat list of headings, paragraphs, list items and pictures */
function readArticle(html, host = "en.wikipedia.org") {
  const links = []; // linked words are marked with private-use characters
  const d = new DOMParser().parseFromString(html, "text/html");
  const math = []; // formulas are marked the same way, from \uf000 up
  const tex = (e) =>
    (
      e.querySelector("img")?.alt ||
      e.querySelector("math")?.getAttribute("alttext") ||
      ""
    )
      .replace(/^\{\\(?:display|text)style\s*(.*)\}$/s, "$1")
      .trim();
  /* swap each formula for one mark; headings get its plain source instead */
  const markMath = (root, asText) =>
    root.querySelectorAll(".mwe-math-element").forEach((e) => {
      const img = e.querySelector("img"),
        css = img?.getAttribute("style") || "",
        ex = (re) => parseFloat(css.match(re)?.[1]) || 0,
        w = ex(/(?:^|;)\s*width:\s*([\d.]+)ex/),
        h = ex(/(?:^|;)\s*height:\s*([\d.]+)ex/);
      if (asText || !w || !h || math.length > 2000)
        return e.replaceWith(tex(e));
      const depth = -ex(/vertical-align:\s*(-[\d.]+)ex/);
      math.push({ src: img.getAttribute("src"), tex: tex(e), w, h, depth });
      e.replaceWith(String.fromCharCode(0xf000 + math.length - 1));
    });
  const lead = d.querySelector(".infobox img");
  d.querySelectorAll(
    "style,script,sup.reference,.mw-editsection,.navbox,.metadata,.hatnote,.reflist,.gallery,.mw-empty-elt,.noprint,#toc,.toc,[role=navigation],.sidebar,.sistersitebox",
  ).forEach((el) => el.remove());

  const picture = (img, caption) => {
    if (!img || Number(img.getAttribute("width")) < 120) return null;
    const set = img.getAttribute("srcset"),
      src = set
        ? set.split(",").pop().trim().split(" ")[0]
        : img.getAttribute("src");
    return (
      src && {
        type: "img",
        src: new URL(src, "https://en.wikipedia.org").href,
        caption,
      }
    );
  };
  const blocks = [];
  if (lead) blocks.push(picture(lead, ""));

  let skip = false;
  for (const el of d.querySelectorAll("h2,h3,h4,p,li,dd,blockquote,figure")) {
    if (
      el.closest("table") ||
      el.parentElement.closest("li,dd,blockquote,figure")
    )
      continue;
    const tag = el.tagName.toLowerCase(),
      copy = el.cloneNode(true);
    copy.querySelectorAll("ul,ol").forEach((x) => x.remove());
    if (!/^h\d$/.test(tag) && tag !== "figure")
      for (const a of copy.querySelectorAll('a[href^="/wiki/"]:not(.new)')) {
        const href = a.getAttribute("href");
        if (/^\/wiki\/(File|Help|Special):/.test(href) || links.length > 3800)
          continue;
        const mark = String.fromCharCode(0xe100 + links.length);
        links.push(new URL(href, `https://${host}`).href);
        a.textContent = mark + a.textContent + "\ue000";
      }
    markMath(copy, /^h\d$/.test(tag) || tag === "figure");
    const text = copy.textContent.replace(/\s+/g, " ").trim();
    if (tag === "h2") skip = END.test(text);
    if (skip) continue;
    if (tag === "figure") {
      const cap = copy.querySelector("figcaption");
      blocks.push(
        picture(
          el.querySelector("img:not([class*=mwe-math])"),
          cap?.textContent.trim() || "",
        ),
      );
    } else if (text) blocks.push({ type: tag, text });
  }
  /* drop empty entries and headings with nothing under them */
  const level = (b) => (b && /^h\d$/.test(b.type) ? +b.type[1] : 9);
  const kept = [];
  for (const b of blocks.filter(Boolean).reverse())
    if (level(b) === 9 || (kept[0] && level(kept[0]) > level(b)))
      kept.unshift(b);
  kept.links = links;
  kept.math = math;
  return kept;
}

/* a cancelled job must stop; other picture or formula failures are skipped */
const rethrowAbort = (err) => {
  if (err.name === "AbortError") throw err;
};

/* ---------- book fonts: small files, each fetched only if an article needs it ---------- */
const FONT_CDN = "https://cdn.jsdelivr.net/npm/@fontsource/";
const fontFile = (family, subset, weight = 400, style = "normal") =>
  `${FONT_CDN}${family}@5.3.1/files/${family}-${subset}-${weight}-${style}.woff`;
const SERIF = [
  "latin",
  "latin-ext",
  "greek",
  "greek-ext",
  "cyrillic",
  "cyrillic-ext",
  "vietnamese",
  "math",
];
/* files to try, in order, for one text style */
const fontChain = (weight, style) => [
  ...SERIF.map((s) => fontFile("noto-serif", s, weight, style)),
  fontFile("noto-serif-devanagari", "devanagari", weight),
  fontFile("noto-sans-math", "latin"),
  fontFile("noto-sans-symbols-2", "symbols"),
];

/* unpack a .woff into a plain TrueType font, so it can be embedded whole
   (pdf-lib's trimming of fonts left some characters blank) */
async function unwrapWoff(buffer) {
  const src = new DataView(buffer),
    count = src.getUint16(12);
  const tables = await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const at = 44 + i * 20,
        [tag, offset, packed, size, sum] = [0, 4, 8, 12, 16].map((n) =>
          src.getUint32(at + n),
        );
      let data = new Blob([new Uint8Array(buffer, offset, packed)]);
      if (packed < size)
        data = new Response(
          data.stream().pipeThrough(new DecompressionStream("deflate")),
        );
      return { tag, sum, data: new Uint8Array(await data.arrayBuffer()) };
    }),
  );

  const padded = (n) => (n + 3) & ~3;
  let offset = 12 + count * 16;
  const out = new Uint8Array(
      tables.reduce((n, t) => n + padded(t.data.length), offset),
    ),
    view = new DataView(out.buffer),
    power = Math.floor(Math.log2(count));
  view.setUint32(0, src.getUint32(4));
  view.setUint16(4, count);
  view.setUint16(6, 16 << power);
  view.setUint16(8, power);
  view.setUint16(10, count * 16 - (16 << power));
  tables.forEach(({ tag, sum, data }, i) => {
    [tag, sum, offset, data.length].forEach((v, n) =>
      view.setUint32(12 + i * 16 + n * 4, v),
    );
    out.set(data, offset);
    offset += padded(data.length);
  });
  return out;
}

async function loadFontFile(url, signal) {
  const res = await fetchTwice(url, { signal });
  return unwrapWoff(await res.arrayBuffer());
}

/* one text style made of several fonts, used like a single pdf-lib font */
async function makeFamily(doc, urls, chars, loadFont) {
  const fonts = [],
    wanted = new Set(chars);
  for (const url of urls) {
    if (fonts.length && !wanted.size) break;
    const data = await loadFont(url),
      probe = fontkit.create(data),
      has = new Set(probe.characterSet),
      found = [...wanted].filter((ch) => has.has(ch.codePointAt(0)));
    if (fonts.length && !found.length) continue;
    found.forEach((ch) => wanted.delete(ch));
    /* Hindi must be trimmed, or its joined letters break */
    const subset = url.includes("devanagari");
    fonts.push({ font: await doc.embedFont(data, { subset }), has });
  }

  /* split text into stretches that share a font */
  const runs = (text) => {
    const out = [];
    for (const ch of text) {
      const code = ch.codePointAt(0),
        last = out[out.length - 1],
        /* joiners and accents stay with the letter before them */
        stick = last && /[\p{M}\u200c\u200d]/u.test(ch),
        font = stick
          ? last.font
          : (fonts.find((f) => f.has.has(code)) || fonts[0]).font;
      if (last && last.font === font) last.text += ch;
      else out.push({ font, text: ch });
    }
    return out;
  };
  return {
    runs,
    has: (ch) => fonts.some((f) => f.has.has(ch.codePointAt(0))),
    widthOfTextAtSize: (text, size) =>
      runs(text).reduce(
        (sum, r) => sum + r.font.widthOfTextAtSize(r.text, size),
        0,
      ),
  };
}

function drawRuns(page, text, { x, y, font, size, color }) {
  for (const r of font.runs(text)) {
    page.drawText(r.text, { x, y, font: r.font, size, color });
    x += r.font.widthOfTextAtSize(r.text, size);
  }
}

/* typeset the blocks from readArticle into an A5 PDF */
async function layoutBook(name, blocks, cover, loadImage, loadMath, loadFont) {
  const { PDFDocument, PDFHexString, rgb } = PDFLib;
  const doc = await PDFDocument.create(),
    ink = rgb(0.09, 0.08, 0.07),
    grey = rgb(0.42, 0.4, 0.38),
    COLUMN = PW - MX * 2;
  doc.registerFontkit(fontkit);

  /* every character this article uses, so only the needed fonts are loaded */
  const chars = new Set(
    [
      name,
      "Contents …•□0123456789",
      ...blocks.flatMap((b) => [b.text || "", b.caption || ""]),
      ...(blocks.math || []).map((m) => m.tex),
    ]
      .join("")
      .normalize("NFC")
      .replace(/[\s\p{C}]/gu, ""),
  );
  const font = await makeFamily(doc, fontChain(400, "normal"), chars, loadFont),
    bold = await makeFamily(doc, fontChain(700, "normal"), chars, loadFont),
    italic = await makeFamily(doc, fontChain(400, "italic"), chars, loadFont);

  /* nothing is silently removed: a character no font has is shown as a box */
  let total = 0,
    lost = 0;
  const clean = (s) => {
    let out = "";
    for (const ch of s.normalize("NFC")) {
      /* link and formula marks, spaces and joiners pass through */
      if (/[\ue000-\uf8ff\s\u200c\u200d]/.test(ch)) {
        out += ch;
        continue;
      }
      if (/\p{C}/u.test(ch)) continue; // invisible control characters
      total++;
      if (font.has(ch)) out += ch;
      else {
        out += "□";
        if (/\p{L}/u.test(ch)) lost++;
      }
    }
    return out
      .replace(/\(\s*(?:[A-Za-z ]+:)?\s*[;,]?\s*\)/g, "")
      .replace(/\s+/g, " ")
      .trim();
  };

  const strip = (s) => s.replace(/[\ue000-\uf8ff]/g, ""),
    MATH = /[\uf000-\uf8ff]/g;

  /* fetch formulas a few at a time; one that fails is printed as its source */
  const math = blocks.math || [];
  for (let i = 0; i < math.length; i += 4)
    await Promise.all(
      math.slice(i, i + 4).map(async (m) => {
        try {
          m.image = await doc.embedPng(await loadMath(m));
        } catch (err) {
          rethrowAbort(err);
        }
      }),
    );

  const mathFor = (mark) => math[mark.charCodeAt(0) - 0xf000];

  /* a formula's size beside text of this size (1ex is about 0.45 of it) */
  const formulaBox = (ch, size, width = COLUMN - 34) => {
    const m = mathFor(ch),
      k = Math.min(size * 0.45, width / m.w, (PH - TOP - BOTTOM - 40) / m.h);
    return { image: m.image, w: m.w * k, h: m.h * k, d: m.depth * k };
  };
  const wide = (s, f, size) =>
    f.widthOfTextAtSize(strip(s), size) +
    (s.match(MATH) || []).reduce((sum, ch) => sum + formulaBox(ch, size).w, 0);

  const wrap = (text, f, size, width, indent = 0) => {
    const lines = [];
    let line = "";
    const room = () => width - (lines.length ? 0 : indent);
    for (let word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (wide(next, f, size) <= room()) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      /* cut a word that is wider than the page, such as a web address */
      while (wide(word, f, size) > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && wide(word.slice(0, n), f, size) > width) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
    return lines;
  };

  if (cover) {
    const image = await doc.embedJpg(cover);
    doc
      .addPage([PW, PH])
      .drawImage(image, { x: 0, y: 0, width: PW, height: PH });
  }

  /* keep blank pages for the contents, filled in once page numbers are known */
  const chapters =
    blocks.filter((b) => b.type === "h2" || b.type === "h3").length + 1;
  const PER = 22;
  const contents = Array.from({ length: Math.ceil(chapters / PER) }, () =>
    doc.addPage([PW, PH]),
  );
  const toc = [];

  let page, y;
  const newPage = () => {
    page = doc.addPage([PW, PH]);
    y = PH - TOP;
  };
  const ensureSpace = (h) => {
    if (y - h < BOTTOM) newPage();
  };
  const drawText = (text, x, f, size, color = ink) =>
    drawRuns(page, strip(text), { x, y: y - size, font: f, size, color });

  const addLink = (url, rect) => {
    const hex = [...url]
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("");
    page.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: rect,
          Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFHexString.of(hex) },
        }),
      ),
    );
  };

  /* justified paragraph; the last line stays ragged */
  const paragraph = (
    text,
    { f = font, size = BODY, lead = LEAD, left = 0, indent = 0, bullet } = {},
  ) => {
    text = text.replace(MATH, (ch) => {
      const m = mathFor(ch);
      return m.image ? ch : clean(m.tex);
    });
    const lines = wrap(text, f, size, COLUMN - left, indent);
    let url = null; // a link can run over onto the next line
    lines.forEach((line, i) => {
      /* a tall formula, such as a fraction, needs a taller line */
      const boxes = (line.match(MATH) || []).map((ch) => formulaBox(ch, size)),
        above = Math.max(0, ...boxes.map((b) => b.h - b.d - size)),
        below = Math.max(0, ...boxes.map((b) => b.d - (lead - size)));
      ensureSpace(above + lead + below);
      y -= above;
      const x = MX + left + (i ? 0 : indent),
        gaps = line.split(" ").length - 1,
        extra =
          gaps && i < lines.length - 1
            ? (COLUMN - left - (i ? 0 : indent) - wide(line, f, size)) / gaps
            : 0;
      if (bullet && !i) drawText("•", MX + left - 10, f, size);
      const spacing = extra < size * 0.6 ? extra : 0;
      const at = (end) => {
        const before = line.slice(0, end);
        return (
          x +
          wide(before, f, size) +
          (strip(before).split(" ").length - 1) * spacing
        );
      };
      /* text and formulas, one stretch at a time */
      let pos = 0;
      for (const part of line.split(/( |[\uf000-\uf8ff])/)) {
        if (/^[\uf000-\uf8ff]$/.test(part)) {
          const b = formulaBox(part, size);
          page.drawImage(b.image, {
            x: at(pos),
            y: y - size - b.d,
            width: b.w,
            height: b.h,
          });
        } else if (part.trim()) drawText(part, at(pos), f, size);
        pos += part.length;
      }
      /* lay a clickable area over every linked stretch of this line */
      let from = 0;
      const area = (end) => {
        const a = at(from),
          b = at(end);
        if (url && b > a) addLink(url, [a, y - size - 2, b, y]);
      };
      [...line].forEach((ch, k) => {
        const code = ch.charCodeAt(0);
        if (code === 0xe000) {
          area(k);
          url = null;
        } else if (code >= 0xe100 && code < 0xf000) {
          url = blocks.links[code - 0xe100];
          from = k;
        }
      });
      area(line.length);
      from = 0;
      y -= lead + below;
    });
  };

  const heading = (text, size, before, after) => {
    const lines = wrap(text, bold, size, COLUMN);
    /* never leave a heading alone at the foot of a page */
    ensureSpace(before + lines.length * size * 1.25 + after + LEAD * 2);
    if (y < PH - TOP) y -= before;
    for (const line of lines) {
      drawText(line, MX, bold, size);
      y -= size * 1.25;
    }
    y -= after;
  };

  const chapter = (title) => {
    /* a new chapter starts a new page unless this one is still mostly empty */
    if (!page || y < PH * 0.6) newPage();
    else y -= 26;
    toc.push({ title: strip(title), page: doc.getPageCount() });
    heading(title, 19, 0, 12);
  };

  chapter(clean(name));
  let fresh = true;
  for (const b of blocks) {
    if (b.type === "img") {
      try {
        const { data, width, height } = await loadImage(b.src);
        const image = await doc.embedJpg(data);
        const k = Math.min(COLUMN / width, 240 / height);
        const cap = b.caption
          ? wrap(clean(b.caption), italic, 9, COLUMN).slice(0, 4)
          : [];
        ensureSpace(height * k + cap.length * 12 + 16);
        page.drawImage(image, {
          x: (PW - width * k) / 2,
          y: y - height * k,
          width: width * k,
          height: height * k,
        });
        y -= height * k + 6;
        for (const line of cap) {
          drawText(line, MX, italic, 9, grey);
          y -= 12;
        }
        y -= 10;
      } catch (err) {
        rethrowAbort(err);
      } // skip a picture that fails
      continue;
    }
    const text = clean(b.text);
    if (!text) continue;
    if (b.type === "h2") chapter(text);
    else if (b.type === "h3") {
      heading(text, 14, 10, 6);
      toc.push({ title: strip(text), page: doc.getPageCount(), sub: true });
    } else if (b.type === "h4") heading(text, BODY, 8, 4);
    else if (b.type === "li") {
      paragraph(text, { left: 16, bullet: true });
      y -= 3;
    } else if (b.type === "blockquote" || b.type === "dd") {
      paragraph(text, { f: italic, left: 18 });
      y -= 8;
    } else paragraph(text, { indent: fresh ? 0 : 16 });
    fresh = b.type !== "p";
  }
  if (total && lost / total > 0.1) throw new Error("fallback"); // mostly a non-Latin article

  contents.forEach((p, i) => {
    page = p;
    y = PH - TOP;
    heading(i ? " " : "Contents", 19, 0, 14);
    for (const item of toc.slice(i * PER, (i + 1) * PER)) {
      /* subtopics sit indented and lighter under their topic */
      const f = item.sub ? font : bold,
        size = item.sub ? 10.5 : BODY,
        x = MX + (item.sub ? 16 : 0),
        room = PW - MX - 30 - x;
      let title = item.title;
      if (f.widthOfTextAtSize(title, size) > room) {
        while (f.widthOfTextAtSize(title + "…", size) > room)
          title = title.slice(0, -1);
        title += "…";
      }
      const n = String(item.page);
      drawText(title, x, f, size, item.sub ? grey : ink);
      drawText(n, PW - MX - font.widthOfTextAtSize(n, size), font, size, grey);
      y -= item.sub ? 17 : 20;
    }
  });

  /* running title and page numbers */
  const running = strip(wrap(clean(name), italic, 8.5, COLUMN)[0] || "");
  doc.getPages().forEach((p, i) => {
    if (i < (cover ? 1 : 0) + contents.length) return;
    drawRuns(p, running, {
      x: (PW - italic.widthOfTextAtSize(running, 8.5)) / 2,
      y: PH - 32,
      size: 8.5,
      font: italic,
      color: grey,
    });
    const n = String(i + 1);
    drawRuns(p, n, {
      x: (PW - font.widthOfTextAtSize(n, 9)) / 2,
      y: 28,
      size: 9,
      font,
      color: grey,
    });
  });
  return new Blob([await doc.save()], { type: "application/pdf" });
}

/* a Wikimedia picture, re-encoded as JPEG so pdf-lib can embed it */
async function loadPicture(src, signal) {
  const res = await fetch(src, { signal });
  if (!res.ok) throw new Error(res.status);
  const bitmap = await createImageBitmap(await res.blob()),
    c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bitmap, 0, 0);
  return { data: toJpeg(c, 0.85), width: c.width, height: c.height };
}

/* a formula's SVG drawn large, so it stays sharp when zoomed */
async function loadFormula({ src, w, h }, signal) {
  const res = await fetchTwice(src, { signal });
  const url = URL.createObjectURL(await res.blob());
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(32, 2400 / w),
      c = document.createElement("canvas");
    c.width = Math.ceil(w * k);
    c.height = Math.ceil(h * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* one more try after a dropped connection or a busy server */
async function fetchTwice(url, options) {
  try {
    const res = await fetch(url, options);
    if (res.ok) return res;
    if (res.status !== 429 && res.status < 500) throw new Error(res.status);
  } catch (err) {
    if (options.signal?.aborted || !(err instanceof TypeError)) throw err;
  }
  await new Promise((done) => setTimeout(done, 1500));
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(res.status);
  return res;
}

async function makeArticleBook(link, signal) {
  const [host, slug] = link.key.split("/");
  const res = await fetchTwice(
    `https://${host}/w/api.php?action=parse&page=${slug}&prop=text|displaytitle&redirects=1&format=json&formatversion=2&origin=*`,
    { signal },
  );
  const json = await res.json();
  if (json.error) throw new Error("404");
  const name = json.parse.title;
  const cover = await drawCover(name, PH / PW).catch(() => null);
  return layoutBook(
    name,
    readArticle(json.parse.text, host),
    cover,
    (src) => loadPicture(src, signal),
    (m) => loadFormula(m, signal),
    (url) => loadFontFile(url, signal),
  );
}

async function addWiki(e) {
  e.preventDefault();
  const link = wikiLink($("wikiurl").value);
  if (!link) return say("That isn’t a Wikipedia article link.", true);

  const have = books.findIndex(
    (b) => b.wiki === link.key && b.wikiV === WIKI_LAYOUT,
  );
  if (have >= 0) {
    $("adder").close();
    if (pdf) closeBook();
    return select(have);
  }

  const job = (wikiJob = new AbortController());
  setBusy(true);
  say("Binding your pages. Long articles can take a minute.");
  try {
    let data;
    try {
      data = await makeArticleBook(link, job.signal);
    } catch (err) {
      if (job.signal.aborted || err.message === "404") throw err;
      console.warn("Own layout failed:", err);
      /* formulas, non-Latin text or a failed request: use Wikipedia's own PDF */
      const res = await fetch(link.pdf, { signal: job.signal });
      if (!res.ok) throw new Error(res.status);
      const article = await res.blob();
      /* if the cover fails, still add the article */
      data = await withCover(article, link.name).catch(() => article);
    }
    const file = new File([data], `${link.name}.pdf`, {
      type: "application/pdf",
    });
    if (job.signal.aborted) return;
    $("adder").close();
    await addFiles([file]);
    const b = books.find(
      (x) => x.name === file.name && x.file.size === file.size,
    );
    if (b) {
      b.wiki = link.key;
      b.wikiV = WIKI_LAYOUT;
      await save(b);
      if (!pdf) select(active);
    }
  } catch (err) {
    if (job.signal.aborted) return;
    say(
      err.message === "404"
        ? "Article not found. Check the link."
        : "Couldn’t add it. Check your connection, or download the PDF from Wikipedia and add that.",
      true,
    );
  } finally {
    if (wikiJob === job) setBusy(false);
  }
}

/* ---------- add a source: one dialog, two ways in ---------- */
/* show the two options, or the Wikipedia form */
function showStep(wiki) {
  $("choose").hidden = wiki;
  $("wikiform").hidden = !wiki;
  $("adder").setAttribute("aria-labelledby", wiki ? "wikihead" : "addhead");
  $(wiki ? "wikiurl" : "pickpdf").focus();
}
const WIKI_HINT = "Paste the link to any article.";
/* the line under the link field: the hint, progress or an error */
function say(text, error = false) {
  $("wikimsg").textContent = text || WIKI_HINT;
  $("wikimsg").classList.toggle("error", error);
  $("wikiurl").setAttribute("aria-invalid", error);
}
function setBusy(busy) {
  $("wikigo").disabled = busy;
  $("wikigo").textContent = busy ? "Adding…" : "Add to shelf";
}
$("wikiurl").oninput = () => {
  if ($("wikimsg").classList.contains("error")) say("");
};
/* cancel any article being made and clear the form */
function resetWiki() {
  wikiJob?.abort();
  $("wikiform").reset();
  say("");
  setBusy(false);
}
function openAdder() {
  if ($("adder").open) return;
  resetWiki();
  $("adder").showModal();
  showStep(false);
}
$("add").onclick = openAdder;
drop.onclick = openAdder;
$("pickpdf").onclick = () => {
  $("adder").close();
  $("file").click();
};
$("pickwiki").onclick = () => showStep(true);
$("wikiback").onclick = () => {
  resetWiki();
  showStep(false);
};
$("addclose").onclick = $("wikiclose").onclick = () => $("adder").close();
/* a click on the dimmed backdrop closes it */
$("adder").onclick = (e) => {
  if (e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    e.currentTarget.close();
};
$("wikiform").onsubmit = addWiki;
$("adder").onclose = () => wikiJob?.abort();
