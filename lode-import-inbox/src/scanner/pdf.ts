import { PDFDocument } from 'pdf-lib';
import { renderScan, type ScanPage } from './image';

export async function scanPdf(pages: readonly ScanPage[], limit: number, signal: AbortSignal) {
  const pdf = await PDFDocument.create();
  for (const page of pages) {
    signal.throwIfAborted();
    const { image, width, height } = await renderScan(page, limit);
    signal.throwIfAborted();
    const jpeg = await pdf.embedJpg(await image.arrayBuffer());
    // Keep the photo's aspect ratio, with the long edge of A4.
    const scale = 842 / Math.max(width, height);
    const size = { width: width * scale, height: height * scale };
    pdf.addPage([size.width, size.height]).drawImage(jpeg, { x: 0, y: 0, ...size });
  }
  return new File([await pdf.save()], 'Scan.pdf', { type: 'application/pdf' });
}
