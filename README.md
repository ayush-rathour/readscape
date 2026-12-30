<div align="center">

<img src="icon.svg" alt="Readscape logo" width="96" />

# Readscape

**Read PDFs and Wikipedia articles like real books.**

Flip pages, save bookmarks and keep your shelf on your own device.

[GitHub repository](https://github.com/ayush-rathour/readscape) |
[Live site](https://readscape.ayushrathour.site)

![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![PWA](https://img.shields.io/badge/PWA-ready-5A0FC8?logo=pwa&logoColor=white)
![No build step](https://img.shields.io/badge/build-none-2ea44f)

</div>

---

## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [How to use](#how-to-use)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Development notes](#development-notes)
- [Limitations](#limitations)
- [Author](#author)

## Features

### 📖 Reading

- Realistic page turning with soft paper folds and rigid hard covers
- Two-page spread or single page, chosen to fit your screen
- Drag a corner, tap a page or use the keyboard
- Zoom up to 4× with pinch, double-tap, buttons or keys
- Page stacks that show roughly how far you have read
- Text mode to select, copy or search text on the web
- Clickable web links and internal PDF links
- Full-screen mode, where the browser supports it

### 📚 Library

- A 3D bookshelf with a cover and spine for every book
- Add several PDFs at once, or drag and drop them onto the page
- Your last page is saved for every book
- Bookmarks with page thumbnails and undo

### 🌐 Wikipedia to book

- Paste an article link to turn it into an A5 book
- Includes a cover, table of contents, chapters, pictures, formulas and links
- Falls back to Wikipedia’s own PDF when the custom layout cannot handle an article, such as one mostly in a non-Latin script

### 🎨 Comfort

- **Page themes:** Original, Sepia and Dark
- **Brightness:** 40% to 100%
- **Sound:** page-turn effects, which you can mute
- Respects the reduced-motion setting

### 📱 Installable and offline

- Installs as an app (Progressive Web App)
- Opens saved books offline after your first online visit

## Getting started

Readscape is a static site. There is nothing to install or build.

```bash
# 1. Get the code
git clone https://github.com/ayush-rathour/readscape.git
cd readscape

# 2. Start any static server
python -m http.server 8000
# or
npx serve .
```

Then open the address shown by the server, for example `http://localhost:8000`.

> [!IMPORTANT]
> Do not open `index.html` directly from your file system. The service worker and app installation need `localhost` or HTTPS.

### Deployment

Upload the files to any static host, such as GitHub Pages, Netlify, Vercel or Cloudflare Pages. Use HTTPS. No server code or environment variables are needed.

## How to use

1. Select **Add a source**.
2. Choose **PDF** from your device, or **Wikipedia** and paste an article link.
3. Pick a book on the shelf and select **Read**.
4. Turn pages. Your place is saved automatically.

## Keyboard shortcuts

| Where    | Action                    | Keys                                                                 |
| -------- | ------------------------- | -------------------------------------------------------------------- |
| Reading  | Turn page                 | <kbd>←</kbd> <kbd>→</kbd> or <kbd>Page Up</kbd> <kbd>Page Down</kbd> |
| Reading  | Next / previous page      | <kbd>Space</kbd> / <kbd>Shift</kbd> + <kbd>Space</kbd>               |
| Reading  | First / last page         | <kbd>Home</kbd> / <kbd>End</kbd>                                     |
| Reading  | Go to page                | <kbd>G</kbd>                                                         |
| Reading  | Zoom in / out / reset     | <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd>                           |
| Reading  | Move around a zoomed page | Arrow keys                                                           |
| Reading  | Bookmark page             | <kbd>B</kbd>                                                         |
| Reading  | All bookmarks             | <kbd>L</kbd>                                                         |
| Reading  | Text mode                 | <kbd>T</kbd>                                                         |
| Reading  | Step back                 | <kbd>Esc</kbd>                                                       |
| Shelf    | Choose book               | <kbd>←</kbd> <kbd>→</kbd>                                            |
| Shelf    | First / last book         | <kbd>Home</kbd> / <kbd>End</kbd>                                     |
| Shelf    | Open / remove book        | <kbd>Enter</kbd> / <kbd>Delete</kbd>                                 |
| Anywhere | Add source                | <kbd>O</kbd>                                                         |
| Anywhere | Full screen               | <kbd>F</kbd>                                                         |
| Anywhere | Sound on / off            | <kbd>M</kbd>                                                         |
| Anywhere | Settings / Shortcuts      | <kbd>S</kbd> / <kbd>?</kbd>                                          |

## Tech stack

| Purpose         | Technology                                           |
| --------------- | ---------------------------------------------------- |
| Interface       | HTML, CSS, vanilla JavaScript                        |
| PDF rendering   | [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 |
| PDF creation    | [pdf-lib](https://pdf-lib.js.org/) 1.17.1            |
| Storage         | IndexedDB, localStorage                              |
| Offline support | Service Worker, Cache API                            |
| Sound           | Web Audio API                                        |
| Articles        | Wikipedia APIs                                       |
| Fonts           | Inter and SUSE from Google Fonts                     |

## Project structure

```text
.
├── index.html              # App markup and dialogs
├── style.css               # Layout, themes and responsive styles
├── script.js               # Reader: rendering, page turns, zoom, input, sound
├── library.js              # Shelf, storage, bookmarks, Wikipedia books
├── sw.js                   # Service worker for offline use
├── manifest.webmanifest    # Install metadata
├── icon.svg                # Favicon
├── icon-192.png            # App icon
└── icon-512.png            # App icon
```

`library.js` shares global variables with `script.js`, so keep the script order in `index.html`.

## How it works

**PDF books.** PDF.js draws each page to a canvas. Nearby pages are prepared early, and distant ones are dropped from memory. The first page becomes the cover.

**Wikipedia books.** The app fetches the article, removes clutter such as reference lists and navigation boxes, typesets it with pdf-lib, and adds it to the shelf like any other PDF.

**Caching.** The app’s own files load from the network first, so updates appear, with the cache as a fallback. Libraries and fonts load from the cache first.

## Privacy

Your PDFs, reading progress, bookmarks and settings stay in your browser. The app does not upload your files.

It does contact outside services in these cases:

| Service                 | When                                            |
| ----------------------- | ----------------------------------------------- |
| cdnjs, jsDelivr         | Loading PDF libraries, character maps and fonts |
| Google Fonts            | Loading interface fonts                         |
| Wikipedia and Wikimedia | Adding an article                               |
| Google Search           | Only when you select **Search web**             |

PDF.js runs with `isEvalSupported: false` to stop a malicious PDF from running code.

> [!NOTE]
> Clearing your browser’s site data deletes your shelf. Keep the original copies of your PDFs.

## Development notes

| To change                       | Do this                                                        |
| ------------------------------- | -------------------------------------------------------------- |
| Cached files (added or renamed) | Update `LOCAL` and bump `CACHE` in `sw.js`                     |
| Article book layout             | Bump `WIKI_LAYOUT` in `library.js` so older copies are rebuilt |
| Article text size               | Edit `BODY` and `LEAD` in `library.js`                         |
| Keyboard shortcuts              | Edit the key handlers, then the hints in `index.html`          |

## Limitations

- Password-protected PDFs cannot be opened.
- Scanned pages have no selectable text, as there is no OCR.
- Adding Wikipedia articles needs an internet connection.
- Storage space depends on your browser and device.
- The shelf does not sync between devices.

## Author

Made by **[Ayush Rathour](https://ayushrathour.site)**.
