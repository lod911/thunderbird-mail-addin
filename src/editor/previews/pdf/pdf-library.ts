import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  PDFWorker,
  VerbosityLevel,
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

/** Zusatzdateien von pdf.js im eigenen Paket (vite.config.ts legt sie dorthin) */
const DATA_URL = new URL('/pdfjs/', location.href).href

GlobalWorkerOptions.workerSrc = workerUrl

let worker: PDFWorker | null = null

/**
 * Ein Worker für alle PDF dieses Fensters. Er startet schon mit dem Laden dieses Teils: So ist er
 * warm, bis der User ein PDF anklickt.
 */
function sharedWorker(): PDFWorker {
  if (!worker || worker.destroyed) worker = new PDFWorker()
  return worker
}
sharedWorker()

/**
 * Öffnet ein PDF aus dem Speicher. Skripte und Formularaktionen darin führt der Betrachter nicht
 * aus, und er holt nichts aus dem Netz. `data` gehört danach dem Worker.
 */
export function openPdf(data: ArrayBuffer, password?: string): PDFDocumentLoadingTask {
  return getDocument({
    data,
    password,
    worker: sharedWorker(),
    // WebAssembly bräuchte eine lockerere CSP; für diese Bildarten gibt es dasselbe als JavaScript
    useWasm: false,
    wasmUrl: `${DATA_URL}wasm/`,
    cMapUrl: `${DATA_URL}cmaps/`,
    standardFontDataUrl: `${DATA_URL}standard_fonts/`,
    disableWorkerRendering: true,
    enableXfa: false,
    verbosity: VerbosityLevel.ERRORS,
  })
}
