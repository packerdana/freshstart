import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// The app's own PDF reader (build .124, checklist item 144).
//
// WHY THIS EXISTS: the .123 document viewer framed shelf PDFs in
// an iframe and let the browser's PDF plugin draw them. Dana's
// phone check (Jan 1, 2027) hit Microsoft Edge on Android, which
// refuses to show a PDF inside a frame at all — an error page and
// a Download button where the document should be — and Edge on
// Android has no setting anywhere to change that. So the app
// cannot rely on the browser's PDF plugin. Here the app fetches
// the file itself (pdf.js) from the document's own address on
// NALC's site and draws each page on a canvas. Nothing is stored:
// the bytes live in memory for the viewing and are gone when the
// viewer closes. Which documents come here instead of the iframe
// is decided by documentRenderMode in utils/resourceShelf (the
// one PDF whose host blocks the fetch, the Article 8 Q&A, never
// routes here at all).
//
// HOW IT READS: pages stack in one scrollable column, each in a
// white slot sized from the page's own dimensions, so the layout
// is final before any page draws. Pages draw LAZILY: an
// IntersectionObserver starts a page rendering when it comes
// within a screenful of the viewport, so opening the 181-page
// Resource Guide paints the first pages without waiting for the
// whole file (pdf.js streams it with range requests where the
// host allows). Canvas resolution is capped at twice the CSS
// size (devicePixelRatio, max 2) so text stays crisp without
// burning memory on a 181-page file. The link's page anchor is
// honored by rendering that page first and scrolling straight
// to it, so a chapter link still lands on its chapter.
//
// FAILURE: if the fetch or the first render fails for any reason
// (the host changed its headers, the file moved), onFail hands
// the document back to DocumentViewer, which falls back to the
// .123 iframe for it. The carrier is never left with a dead
// screen: worst case they get the old behavior, X and all.

const MAX_PIXEL_RATIO = 2;
const PRELOAD_MARGIN = '800px 0px';

export default function PdfReader({ url, initialPage = 1, onFail }) {
  const containerRef = useRef(null);
  const pdfRef = useRef(null);
  const startedRef = useRef(new Set());
  const renderedOkRef = useRef(0);
  const canvasRefs = useRef(new Map());
  const failedRef = useRef(false);
  const onFailRef = useRef(onFail);
  onFailRef.current = onFail;
  const [dims, setDims] = useState(null);

  const fail = () => {
    if (failedRef.current) return;
    failedRef.current = true;
    if (onFailRef.current) onFailRef.current();
  };

  // Load the document and lay out the page slots. Slots start at
  // page 1's size (these documents are uniform); any page whose
  // size differs is corrected in the background as its dimensions
  // arrive, and a page's slot is set exactly when it renders.
  useEffect(() => {
    let cancelled = false;
    failedRef.current = false;
    startedRef.current = new Set();
    renderedOkRef.current = 0;
    canvasRefs.current = new Map();
    setDims(null);
    const task = pdfjsLib.getDocument({ url });
    task.promise
      .then(async (pdf) => {
        if (cancelled) {
          pdf.destroy();
          return;
        }
        pdfRef.current = pdf;
        const first = await pdf.getPage(1);
        if (cancelled) return;
        const v = first.getViewport({ scale: 1 });
        const containerWidth = (containerRef.current && containerRef.current.clientWidth) || v.width;
        const fit = containerWidth / v.width;
        const base = Array.from({ length: pdf.numPages }, () => ({
          w: Math.floor(v.width * fit),
          h: Math.floor(v.height * fit),
        }));
        setDims(base);
        (async () => {
          const exact = base.slice();
          let changed = false;
          for (let n = 2; n <= pdf.numPages; n += 1) {
            if (cancelled) return;
            const pg = await pdf.getPage(n); // eslint-disable-line no-await-in-loop
            const pv = pg.getViewport({ scale: 1 });
            const w = Math.floor(pv.width * fit);
            const h = Math.floor(pv.height * fit);
            if (w !== exact[n - 1].w || h !== exact[n - 1].h) {
              exact[n - 1] = { w, h };
              changed = true;
            }
          }
          if (changed && !cancelled) setDims(exact);
        })();
      })
      .catch(() => {
        if (!cancelled) fail();
      });
    return () => {
      cancelled = true;
      task.destroy().catch(() => {});
      pdfRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const renderPage = async (n) => {
    const pdf = pdfRef.current;
    const canvas = canvasRefs.current.get(n);
    if (!pdf || !canvas || startedRef.current.has(n)) return;
    startedRef.current.add(n);
    try {
      const page = await pdf.getPage(n);
      const slot = canvas.parentElement;
      const slotWidth = (slot && slot.clientWidth) || canvas.clientWidth || 0;
      const base = page.getViewport({ scale: 1 });
      const fit = slotWidth / base.width;
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      const viewport = page.getViewport({ scale: fit * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(base.width * fit)}px`;
      canvas.style.height = `${Math.floor(base.height * fit)}px`;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      renderedOkRef.current += 1;
    } catch {
      // A page that will not draw leaves its blank slot; if NO
      // page has drawn yet, the document as a whole has failed
      // and the viewer falls back to the iframe.
      if (renderedOkRef.current === 0) fail();
    }
  };

  // Lazy rendering + the anchor jump, once the slots exist.
  useEffect(() => {
    if (!dims || !containerRef.current) return undefined;
    const container = containerRef.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            io.unobserve(e.target);
            renderPage(Number(e.target.getAttribute('data-page')));
          }
        }
      },
      { root: container, rootMargin: PRELOAD_MARGIN },
    );
    container.querySelectorAll('[data-page]').forEach((el) => io.observe(el));
    const target = Math.min(Math.max(initialPage, 1), dims.length);
    renderPage(target);
    if (target > 1) {
      const slot = container.querySelector(`[data-page="${target}"]`);
      if (slot) container.scrollTop = Math.max(slot.offsetTop - 8, 0);
    }
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dims, url, initialPage]);

  return (
    <div ref={containerRef} className="relative flex-1 overflow-y-auto bg-[#e9edf1]">
      {!dims && (
        <div className="flex items-center justify-center py-16">
          <p className="text-sm text-gray-600">Loading document...</p>
        </div>
      )}
      {dims &&
        dims.map((d, i) => (
          <div
            key={i + 1} // eslint-disable-line react/no-array-index-key
            data-page={i + 1}
            className="mx-auto my-2 bg-white shadow"
            style={{ width: d.w, height: d.h }}
          >
            <canvas
              ref={(el) => {
                if (el) canvasRefs.current.set(i + 1, el);
                else canvasRefs.current.delete(i + 1);
              }}
              className="block"
            />
          </div>
        ))}
    </div>
  );
}
