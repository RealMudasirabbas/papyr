# Papyr: a free document scanner for phone and PC

<img src="public/icon-192.png" width="88" align="right" alt="Papyr icon" />

**Use it: [realmudasirabbas.github.io/papyr](https://realmudasirabbas.github.io/papyr/)**

Scan documents with your phone camera, get clean PDFs, copy text out of them, sign them, and use everyday PDF tools. **Everything runs on your device: your documents are never uploaded.**

It's a Progressive Web App: open it in the browser, then "Add to Home screen" to use it like a normal app (it works offline).

<p>
<img src="docs/screens/1-library.png" width="200" alt="Library" />
<img src="docs/screens/4-crop.png" width="200" alt="Adjusting the page corners" />
<img src="docs/screens/3-page.png" width="200" alt="A cleaned-up page" />
<img src="docs/screens/5-export.png" width="200" alt="Export options" />
</p>

## Features
| | |
|---|---|
| **Scan** | Live camera with page outline, flash, multi-page; or import photos |
| **Auto-capture** | Takes the photo by itself once the page is held steady (about 1 s); never shoots the same page twice; pages stack up without leaving the camera |
| **Share to Papyr** | On Android, share photos or PDFs from WhatsApp, Gallery or Files straight into Papyr |
| **Auto crop** | Finds the page edges and straightens the perspective; drag the corners (with a magnifier) to adjust |
| **Filters** | Enhanced (removes shadows, white paper), Original, Grayscale, Black & white |
| **Text (OCR)** | Read and copy text from a page; make **searchable PDFs** with an invisible text layer. English, Urdu, Arabic, Hindi, French, German, Spanish |
| **Sign & mark** | Draw a signature once and reuse it; add text, highlights and pen strokes |
| **Export** | PDF (fit / A4 / Letter, three quality levels), optional **AES-256 password**, or images; share straight to WhatsApp/Gmail on phones |
| **PDF tools** | Merge, split (page ranges), compress, password-protect, sign an existing PDF |
| **Search** | Find documents by name **or by the words on their pages**, with a snippet of the match; text can be read automatically after scanning |
| **Pages** | Hold to select several pages to rotate or delete; drag pages to reorder |
| **Backup & restore** | Everything in one `.papyr` file (pages, original photos, text, signatures). Restoring merges without duplicates, so you can move your scans to a new phone or PC |

## How it works
- **Finding the page:** OpenCV (WebAssembly) shrinks the photo, finds edges two ways (Canny edges, and Otsu thresholding for light desks), and takes the largest convex four-cornered outline. A perspective transform then flattens it.
- **Shadow removal:** for each colour channel, the paper background is estimated with a morphological closing (it erases thin ink but keeps large edges, so even a sharp shadow edge leaves no gray band) and divided out. The paper turns white and the ink keeps its contrast.
- **Auto-capture:** the page outline is tracked a few times per second; when its corners stay within 2% of the frame for about 1 second, the photo is taken. It re-arms only after the page is removed or a clearly different one appears.
- **Backups:** a header (JSON) followed by the raw images, read back with lazy slices, so even large backups open quickly without loading everything into memory.
- **Searchable PDFs:** Tesseract finds each word and its box; pdf-lib writes the words as invisible text (render mode 3) exactly over the image, squeezed to the word's width.
- **Storage:** IndexedDB on the device keeps the original photo, the corners, the filter and the finished scan, so any page can be re-cropped later without quality loss.

```
src/lib/geometry.ts   corner ordering, areas, output size
src/lib/cv.ts         page detection, perspective warp, filters (OpenCV)
src/lib/pdf.ts        PDF building, text layer, merge / split / protect (pdf-lib)
src/lib/pdfread.ts    reading PDFs, compression (pdf.js)
src/lib/ocr.ts        text recognition (Tesseract)
src/lib/annotate.ts   signatures, text, highlights, pen
src/lib/db.ts         on-device storage (IndexedDB)
src/screens/          Library, Camera, Crop, Document, Page, Sign & mark, PDF tools
```

## Develop
```bash
npm install
npm run dev          # http://localhost:5173 (the camera works on localhost)
npm test             # unit tests: detection, warping, filters, PDF tools (Vitest)
npm run test:e2e     # the real app in a browser, including a fake camera (Playwright)
npm run build        # production build in dist/
```

**Testing on a phone during development:** a phone camera needs **https**, so use the published GitHub Pages address, or a tunnel to your PC.

## Tech
React 19 + TypeScript + Vite, OpenCV.js, pdf-lib (with AES-256 encryption), pdf.js, Tesseract.js, IndexedDB (idb), vite-plugin-pwa (Workbox). Tests: Vitest (image and PDF logic in Node) and Playwright (end-to-end, Edge/Chrome).
