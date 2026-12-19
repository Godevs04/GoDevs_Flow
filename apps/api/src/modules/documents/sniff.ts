/**
 * Upload validation: the declared MIME type must be on the allow-list, match the file extension,
 * and match the file's magic bytes. Anything else (HTML, SVG, scripts, executables, archives) is refused.
 */
import { AppError } from '../../lib/errors';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface Kind { mime: string; ext: string[]; label: string; test: (b: Buffer) => boolean }

const starts = (b: Buffer, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const zipHas = (b: Buffer, entry: string) => starts(b, [0x50, 0x4b, 0x03, 0x04]) && b.includes(Buffer.from(entry, 'latin1'));

function isPlainText(b: Buffer) {
  const sample = b.subarray(0, 64 * 1024);
  for (const c of sample) if (c === 0 || (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample.length === b.length ? sample : sample.subarray(0, sample.lastIndexOf(0x0a) + 1 || sample.length));
  } catch {
    return false;
  }
  // text that a browser would treat as markup is not accepted as plain text
  const head = sample.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return !/^<(?:!doctype|html|svg|script|\?xml)/.test(head);
}

export const ALLOWED: Kind[] = [
  { mime: 'application/pdf', ext: ['pdf'], label: 'PDF', test: (b) => starts(b, ascii('%PDF-')) },
  { mime: 'image/png', ext: ['png'], label: 'PNG image', test: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'], label: 'JPEG image', test: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  { mime: 'image/webp', ext: ['webp'], label: 'WebP image', test: (b) => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8) },
  { mime: 'text/plain', ext: ['txt'], label: 'Text', test: isPlainText },
  { mime: 'text/csv', ext: ['csv'], label: 'CSV', test: isPlainText },
  { mime: DOCX, ext: ['docx'], label: 'Word document', test: (b) => zipHas(b, 'word/') },
  { mime: XLSX, ext: ['xlsx'], label: 'Excel workbook', test: (b) => zipHas(b, 'xl/') },
];

export const ALLOWED_EXTENSIONS = ALLOWED.flatMap((k) => k.ext);

export function sniff(data: Buffer, declared: string, filename: string) {
  if (data.length > MAX_UPLOAD_BYTES) throw new AppError('VALIDATION_FAILED', `Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`);
  const ext = (filename.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? '').toLowerCase();
  const kind = ALLOWED.find((k) => k.mime === declared) ?? ALLOWED.find((k) => k.ext.includes(ext) && (declared === '' || declared === 'application/octet-stream'));
  if (!kind) throw new AppError('VALIDATION_FAILED', `This file type is not accepted. Upload ${[...new Set(ALLOWED.map((k) => k.label))].join(', ')}.`);
  if (!kind.ext.includes(ext)) throw new AppError('VALIDATION_FAILED', `The file name should end in .${kind.ext[0]} for a ${kind.label}`);
  if (!kind.test(data)) throw new AppError('VALIDATION_FAILED', `The file's contents do not look like a ${kind.label}`);
  return kind;
}
