// Opens a receipt on this device. Text receipts are read here; pictures are cut into pages for the sorter to read.
import { finalize, readAmazon, type Raw } from '../../supabase/functions/_shared/receipts.ts'

const WIDTH = 900, HEIGHT = 1300, OVERLAP = 80
type Draw = (canvas: HTMLCanvasElement, width: number, height: number) => Promise<void> | void

/** Long receipts are cut into overlapping pieces so small print stays readable. */
async function slices(w: number, h: number, draw: Draw): Promise<string[]> {
  const width = Math.min(WIDTH, Math.round(w * 4)), height = Math.round(h * width / w), whole = document.createElement('canvas'), out: string[] = []
  whole.width = width; whole.height = height
  await draw(whole, width, height)
  for (let top = 0; ; top += HEIGHT - OVERLAP) {
    const piece = document.createElement('canvas')
    piece.width = width; piece.height = Math.min(HEIGHT, height - top)
    const c = piece.getContext('2d')!
    c.fillStyle = '#fff'; c.fillRect(0, 0, width, piece.height); c.drawImage(whole, 0, -top)
    out.push(piece.toDataURL('image/jpeg', 0.8))
    if (top + HEIGHT >= height) return out
  }
}

export type Opened = { raw: Raw; lines: ReturnType<typeof finalize> } | { store: string; pages: string[] }

export async function openReceipt(file: File): Promise<Opened> {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    const image = await createImageBitmap(file)
    return { store: 'Receipt', pages: await slices(image.width, image.height, (c, w, h) => c.getContext('2d')!.drawImage(image, 0, 0, w, h)) }
  }
  const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  GlobalWorkerOptions.workerSrc = worker.default
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) }), pdf = await task.promise, text: string[] = []
  try {
    for (let i = 1; i <= Math.min(pdf.numPages, 12); i++) text.push(...(await (await pdf.getPage(i)).getTextContent()).items.map((x) => 'str' in x ? x.str + (x.hasEOL ? '\n' : '') : '').join('').split('\n'))
    const raw = readAmazon(text)
    if (raw) return { raw, lines: finalize(raw) }
    const pages: string[] = []
    for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
      const page = await pdf.getPage(i), size = page.getViewport({ scale: 1 })
      pages.push(...await slices(size.width, size.height, (canvas, w) => page.render({ canvas, viewport: page.getViewport({ scale: w / size.width }) }).promise))
    }
    return { store: /amazon/i.test(text.join(' ')) ? 'Amazon' : 'Receipt', pages: pages.slice(0, 20) }
  } finally { void task.destroy() }
}
