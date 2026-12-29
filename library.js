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
const save = (b) =>
  store("readwrite", (st) => st.put(b, b.id)).then(
    () => true,
    () => false,
  );
function savePage(page) {
  const b = books.find((x) => x.id === openId);
  if (b && b.page !== page) {
    b.page = page;
    /* only the page number is written, not the whole PDF */
    store("readwrite", (st) => st.put(page, b.id), "progress").catch(() => {
      $("note").textContent = "This browser could not save your page.";
    });
  }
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

async function addFiles(files) {
  if (!files.length) return;
  if (pdf) closeBook();
  const failed = [],
    unsaved = [];
  for (const file of files) {
    const same = books.findIndex(
      (b) => b.name === file.name && b.file.size === file.size,
    );
    if (same >= 0) {
      active = same;
      if (!(await save(books[same]))) unsaved.push(file.name);
      continue;
    }
    $("note").textContent = `Adding ${file.name}…`;
    try {
      const b = await makeBook(file);
      active = books.push(b) - 1;
      showShelf();
      if (!(await save(b))) unsaved.push(file.name);
    } catch {
      failed.push(file.name);
    }
  }
  /* one message for both problems, so neither wipes the other */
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

function showShelf() {
  if (pdf) return;
  book.hidden = $("bar").hidden = $("marksbtn").hidden = true;
  drop.hidden = books.length > 0;
  msg.textContent = PROMPT;
  $("shelf").hidden = !books.length;
  document.title = "Readscape | Step inside your reading space.";
  const flow = $("flow");
  /* keep existing cards so they can animate */
  for (const card of [...flow.children])
    if (!books.some((b) => b.id === card.dataset.id)) card.remove();
  for (const b of books) {
    if ([...flow.children].some((c) => c.dataset.id === b.id)) continue;
    const card = document.createElement("button"),
      img = new Image();
    card.className = "card";
    card.dataset.id = b.id;
    card.ariaLabel = `${title(b)}, ${pagesText(b)}`;
    /* thickness as a share of the cover width */
    card.style.setProperty("--k", thick(b));
    const [bw, bh] = size(b);
    card.style.setProperty("--bw", bw);
    card.style.setProperty("--bh", bh);
    img.alt = "";
    img.draggable = false;
    img.onload = () => card.style.setProperty("--c", tint(img));
    img.src = b.cover;
    const part = (cls, ...kids) => {
      const d = document.createElement("span");
      d.className = cls;
      d.append(...kids);
      return d;
    };
    card.append(
      part("shade"),
      part("rear"),
      part("leaves"),
      part("head", part("ribbon")),
      part("spine", part("label", title(b))),
      part("front", img),
    );
    card.onclick = () => {
      if (swiped) return;
      const i = books.findIndex((x) => x.id === b.id);
      i === active ? openBook() : select(i);
    };
    flow.append(card);
  }
  select(active);
}

function select(i) {
  if (!books.length) return;
  active = Math.max(0, Math.min(books.length - 1, i));
  const k = books.map(thick),
    cards = [...$("flow").children];
  cards.forEach((card, n) => {
    const o = n - active,
      side = Math.sign(o);
    let x = 0;
    if (o) {
      /* half of the pulled-out book, then every spine in between */
      let w =
        (0.906 * size(books[active])[0] + 0.42 * k[active]) / 2 + k[n] / 2;
      for (let i = Math.min(n, active) + 1; i < Math.max(n, active); i++)
        w += k[i];
      x = `calc(var(--cw) * ${side * w} + ${side * (20 + (Math.abs(o) - 1) * 2)}px)`;
    }
    card.style.setProperty("--x", x || "0px");
    card.style.zIndex = 1000 - Math.abs(o);
    card.classList.toggle("out", !o);
    card.tabIndex = o ? -1 : 0;
    const p = books[n];
    card.style.setProperty(
      "--read",
      p.pages > 1 ? (p.page - 1) / (p.pages - 1) : 0,
    );
    card.classList.toggle("started", p.page > 1);
  });
  const b = books[active];
  $("name").textContent = title(b);
  $("meta").textContent =
    b.page > 1 ? `Page ${b.page} of ${b.pages}` : pagesText(b);
  $("read").textContent = b.page > 1 ? "Continue" : "Read";
  $("back").disabled = !active;
  $("fwd").disabled = active === books.length - 1;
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
    await store("readwrite", (st) => st.delete(b.id), "progress");
    await store("readwrite", (st) => st.delete(b.id + ":marks"), "progress");
  } catch {
    $("note").textContent = "Could not remove the saved book.";
  }
};

addEventListener("keydown", (e) => {
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    $("keys").open ||
    $("confirm").open ||
    $("marks").open
  )
    return;
  if (pdf) {
    if (e.key === "Escape" && e.target.id !== "page") {
      /* step out one layer at a time */
      if (textMode && !getSelection().isCollapsed)
        getSelection().removeAllRanges();
      else if (textMode) setTextMode(false);
      else z > 1 ? zoomTo(1) : closeBook();
    }
    return;
  }
  if (!books.length) return;
  if (e.key === "ArrowLeft") select(active - 1);
  if (e.key === "ArrowRight") select(active + 1);
  if (e.key === "Home") select(0);
  if (e.key === "End") select(books.length - 1);
  if (e.key === "Delete" && !e.repeat) $("remove").click();
  if (e.key === "Enter" && e.target === document.body) openBook();
});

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
  store(
    "readwrite",
    (st) => st.put(b.marks, b.id + ":marks"),
    "progress",
  ).catch(() => {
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
function listMarks(removed) {
  const b = openBookData(),
    marks = marksOf(),
    shown = visiblePages();
  const rows = marks.map((n) => {
    const pic = make("span", { className: "thumb" }),
      here = shown.includes(n),
      go = make(
        "button",
        {
          className: "btn go",
          onclick: () => {
            $("marks").close();
            goTo(n);
          },
        },
        pic,
        make(
          "span",
          {},
          make("b", { textContent: `Page ${n}` }),
          make("small", { textContent: here ? "You are here" : "" }),
        ),
      ),
      del = make("button", {
        className: "btn round",
        textContent: "✕",
        ariaLabel: `Remove bookmark on page ${n}`,
        onclick: () => {
          setMarks(
            b,
            marks.filter((m) => m !== n),
          );
          listMarks(n);
        },
      });
    if (here) go.ariaCurrent = "page";
    thumb(n, pic);
    return make("li", {}, go, del);
  });
  if (removed)
    rows.push(
      make(
        "li",
        {},
        `Removed page ${removed}`,
        make("button", {
          className: "btn",
          textContent: "Undo",
          onclick: () => {
            setMarks(b, [...marksOf(), removed]);
            listMarks();
          },
        }),
      ),
    );
  if (!rows.length)
    rows.push(
      make("li", {
        textContent:
          "No bookmarks yet. Press the ribbon button below the book to save your place.",
      }),
    );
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

(async () => {
  try {
    const keys = await store("readonly", (st) => st.getAllKeys());
    for (const key of keys) {
      const value = await store("readonly", (st) => st.get(key));
      if (key !== "last") books.push(value);
      else {
        /* move the book saved by the old version onto the shelf */
        const b = await makeBook(value);
        b.page = Number(localStorage.getItem("Readscape-page")) || 1;
        books.push(b);
        await save(b);
        await store("readwrite", (st) => st.delete("last"));
      }
    }
    for (const b of books) {
      const page = await store("readonly", (st) => st.get(b.id), "progress");
      if (page) b.page = page;
      b.marks =
        (await store(
          "readonly",
          (st) => st.get(b.id + ":marks"),
          "progress",
        )) || [];
    }
    books.sort((a, b) => parseInt(a.id) - parseInt(b.id));
    /* books saved earlier have no size yet: measure them and redo the cover */
    for (const b of books.filter((x) => !x.w)) {
      try {
        const { w, h, cover } = await makeBook(b.file);
        Object.assign(b, { w, h, cover });
        await save(b);
      } catch {}
    }
  } catch {}
  showShelf();
})();
