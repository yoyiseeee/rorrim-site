import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument, PDFName, PDFString, PrintScaling, cmyk, clip, endPath, popGraphicsState, pushGraphicsState, rectangle,
  type PDFFont, type PDFImage, type PDFPage,
} from 'pdf-lib';
import { BOOK, SPAN, allPages, pad, printerSpreads, type Folio } from './binding';
import { checkResolution, compose, type Mark, type Proof, type PrintImage } from './composition';
import { checkJourney, type Journey } from './journey';

export const SLUG = 12; // including bleed, on each edge, millimetres
const pt = (mm: number) => mm * 72 / 25.4;
const black = (k: number) => cmyk(0, 0, 0, k);
const register = cmyk(1, 1, 1, 1);

function attachEdition(doc: PDFDocument, run: Journey, kind: string, proof: Proof) {
  // Keep the actual order inside both PDFs, even if a printer separates
  // them from the downloadable frame and imposition manifest.
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const history = JSON.stringify({
    version: run.version, id: run.id, counts: run.counts,
    path: run.path.map(s => [s.kind, s.at, s.hole.address, s.zoom]),
    throws: run.throws.map(t => [t.step, t.hole.chapter, t.occurrence, t.face, t.hole.address]),
  });
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:rorrim="urn:rorrim:edition:1/">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escape(doc.getTitle()!)}</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Nixuan Yang</rdf:li></rdf:Seq></dc:creator>
<rorrim:edition>${run.id}</rorrim:edition><rorrim:kind>${kind}</rorrim:kind><rorrim:proof>${proof}</rorrim:proof>
<rorrim:history>${escape(history)}</rorrim:history>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  const stream = doc.context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
}

function sheet(doc: PDFDocument, font: PDFFont, width: number, header: string, footer: string, fold?: number) {
  const height = BOOK.height, margin = SLUG, b = BOOK.bleed;
  const page = doc.addPage([pt(width + 2 * margin), pt(height + 2 * margin)]);
  page.setTrimBox(pt(margin), pt(margin), pt(width), pt(height));
  page.setBleedBox(pt(margin - b), pt(margin - b), pt(width + 2 * b), pt(height + 2 * b));
  const xy = (x: number, y: number) => ({ x: pt(x + margin), y: pt(margin + height - y) });
  const line = (x: number, y: number, x2: number, y2: number, thickness = 0.09, color = register) => {
    page.drawLine({ start: xy(x, y), end: xy(x2, y2), thickness: pt(thickness), color });
  };

  // All printer marks start beyond the 3 mm bleed. No trim/registration
  // marks, internal bleed or duplicated ink at the asymmetric fold.
  for (const x of [0, width]) {
    const dx = x === 0 ? -1 : 1;
    for (const y of [0, height]) {
      const dy = y === 0 ? -1 : 1;
      line(x + dx * 4, y, x + dx * 10, y);
      line(x, y + dy * 4, x, y + dy * 10);
    }
    for (const y of [36, height - 36]) {
      const cx = x + dx * 7.5;
      page.drawCircle({ ...xy(cx, y), size: pt(1.65), borderColor: register, borderWidth: pt(0.1) });
      line(cx - 2.7, y, cx + 2.7, y);
      line(cx, y - 2.7, cx, y + 2.7);
    }
  }
  if (fold !== undefined) {
    for (const y of [0, height]) {
      const d = y ? 1 : -1;
      for (let i = 4; i <= 9; i += 2) line(fold, y + d * i, fold, y + d * (i + 1.25), 0.14);
      line(fold - 1, y + d * 5, fold, y + d * 4);
      line(fold + 1, y + d * 5, fold, y + d * 4);
    }
  }
  const bars = [cmyk(1,0,0,0), cmyk(0,1,0,0), cmyk(0,0,1,0), ...Array.from({ length: 11 }, (_, i) => black(1 - i/10))];
  bars.forEach((color, i) => page.drawRectangle({
    ...xy(width + 5.5, height / 2 + (i - 6) * 4), width: pt(4), height: pt(4), color,
    borderWidth: pt(0.035), borderColor: black(0.45),
  }));
  line(-7.5, 125, -7.5, 175, 0.1, black(1));
  for (let i = 0; i <= 50; i++) line(-7.5, 125 + i, -7.5 + (i % 10 ? 1 : 2.5), 125 + i, 0.1, black(1));

  const meta = (value: string, y: number) => {
    const available = pt((fold ? Math.min(fold, width - fold) : width) - 8);
    const size = Math.min(pt(2.45), available / font.widthOfTextAtSize(value, 1));
    page.drawText(value, { ...xy(3, y), font, size, color: black(1) });
  };
  meta(header, -6.55);
  meta(footer, height + 8.3);
  if (fold) {
    const info = `FOLD  ${fold} mm      /      400 x 300 mm      /      HEAD UP`;
    const size = pt(2.45);
    page.drawText(info, { ...xy(width - 3 - font.widthOfTextAtSize(info, size) / pt(1), -6.55), font, size, color: black(1) });
  }
  return page;
}

async function place(page: PDFPage, font: PDFFont, images: Map<PrintImage, PDFImage>, folio: Folio, marks: Mark[], xOffset = 0, imposed = false) {
  const leftBleed = !imposed || xOffset === 0 ? BOOK.bleed : 0;
  const rightBleed = !imposed || xOffset !== 0 ? BOOK.bleed : 0;
  const left = pt(SLUG + xOffset);
  const xy = (x: number, y: number) => ({ x: left + pt(x), y: pt(SLUG + BOOK.height - y) });
  page.pushOperators(pushGraphicsState(), rectangle(left - pt(leftBleed), pt(SLUG - BOOK.bleed),
    pt(folio.width + leftBleed + rightBleed), pt(BOOK.height + 2 * BOOK.bleed)), clip(), endPath());
  for (const mark of marks) {
    const { x, y } = xy(mark.x, mark.y);
    if (mark.op === 'image') {
      const src = mark.source;
      let image = images.get(src);
      if (!image) {
        image = await (src.format === 'jpg' ? page.doc.embedJpg(src.bytes) : page.doc.embedPng(src.bytes));
        images.set(src, image);
      }
      // Recheck the decoded dimensions, even if the supplied metadata passed.
      checkResolution(src.id, image, mark);
      page.drawImage(image, { x, y: y - pt(mark.height), width: pt(mark.width), height: pt(mark.height) });
      continue;
    }
    const color = black(mark.k);
    if (mark.op === 'line') {
      page.drawLine({ start: { x, y }, end: xy(mark.x2, mark.y2), color, thickness: pt(mark.weight) });
    } else if (mark.op === 'dot') {
      page.drawCircle({ x, y, size: pt(mark.r), color });
    } else {
      const size = pt(mark.size);
      const advance = font.widthOfTextAtSize(mark.value, size);
      const shift = mark.align === 'right' ? advance : mark.align === 'center' ? advance / 2 : 0;
      page.drawText(mark.value, { font, color, x: x - shift, y, size });
    }
  }
  page.pushOperators(popGraphicsState());
}

export async function press(run: Journey, kind: 'pages' | 'sheets', fontBytes: ArrayBuffer | Uint8Array, proof: Proof = 'white') {
  checkJourney(run);
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  const images = new Map<PrintImage, PDFImage>();
  const tag = `RORRIM   /   ${run.id}   /   ${proof.toUpperCase()}`;
  doc.setTitle(`Rorrim - ${run.id} - ${kind} - ${proof}`);
  doc.setAuthor('Nixuan Yang');
  doc.setCreator('Rorrim / Interleaved publication');
  doc.setProducer('Rorrim / pdf-lib');
  doc.setSubject(`${BOOK.signatures} signatures per volume, 8 sheets each. 3 mm bleed. Vector type and linework. Images >= 300 ppi.`);
  doc.setKeywords(run.throws.map(t => `${pad(t.step)} ${t.hole.chapter} ${t.hole.address}`));
  doc.setCreationDate(new Date(run.path[0].at));
  doc.setModificationDate(new Date(run.throws.at(-1)!.at));
  attachEdition(doc, run, kind, proof);
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const labels: (number | { P: PDFString })[] = [];
  const title = (name: string) => labels.push(labels.length / 2, { P: PDFString.of(name) });
  const tick = async () => {
    if (typeof window !== 'undefined' && labels.length % 24 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  };
  if (kind === 'pages') {
    for (const f of allPages()) {
      const t = run.throws[f.step - 1];
      title(f.id);
      const p = sheet(doc, font, f.width,
        `${tag}    ${f.id}    Q${pad(f.signature)}    S${pad(f.sheet)}    ${f.width} x 300 mm`,
        `STEP ${pad(f.step)}    ${t.hole.chapter.toUpperCase()}    FACE ${pad(t.face)}    HOLE ${t.hole.address}    BLEED 3 mm`);
      await place(p, font, images, f, compose(f, run, proof));
      await tick();
    }
  } else {
    for (const s of printerSpreads()) {
      const id = `${s.side}   Q${pad(s.signature)}   S${pad(s.sheet)}   ${s.face}`;
      title(id.replaceAll(' ', ''));
      const p = sheet(doc, font, SPAN, tag + '      ' + id,
        `${s.left.id}   (${s.left.width})     /     ${s.right.id}   (${s.right.width})      BLEED 3 mm      CREEP 0 mm`, s.fold);
      await place(p, font, images, s.left, compose(s.left, run, proof), 0, true);
      await place(p, font, images, s.right, compose(s.right, run, proof), s.fold, true);
      await tick();
    }
  }
  doc.catalog.set(PDFName.of('PageLabels'), doc.context.obj({ Nums: labels }));
  return doc.save({ objectsPerTick: 48 });
}
