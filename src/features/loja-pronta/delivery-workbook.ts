import { DOMParser, XMLSerializer, type Document, type Element, type Node } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { z } from 'zod';
import { INITIAL_DELIVERY_SIZE, type DeliveryOffer } from './assisted-delivery';

const column = z.string().regex(/^[A-Z]{1,2}$/);
const layoutSchema = z
  .object({
    worksheet: z.string().regex(/^xl\/worksheets\/sheet[1-9]\d*\.xml$/),
    firstRow: z.number().int().min(2).max(100),
    anchor: z.object({
      cell: z.string().regex(/^[A-Z]{1,2}[1-9]\d{0,2}$/),
      text: z.string().min(1),
    }),
    columns: z.object({
      sku: column,
      title: column,
      description: column,
      category: column,
      price: column,
      stock: column,
      weight: column,
      length: column,
      width: column,
      height: column,
      brand: column.optional(),
      images: z.array(column).min(1).max(9),
      attributes: z.record(z.string().regex(/^[1-9]\d*$/), column).default({}),
    }),
  })
  .refine(({ columns: { images, attributes, ...fields } }) => {
    const used = [
      ...Object.values(fields).filter(Boolean),
      ...images,
      ...Object.values(attributes),
    ];
    return new Set(used).size === used.length;
  })
  .refine(({ anchor, firstRow }) => Number(anchor.cell.match(/\d+$/)?.[0]) < firstRow);

export type DeliveryWorkbookLayout = z.infer<typeof layoutSchema>;

export function parseDeliveryWorkbookLayout(raw: string | undefined) {
  try {
    return layoutSchema.parse(JSON.parse(raw ?? ''));
  } catch {
    return null;
  }
}

export function fitsDeliveryWorkbook(offer: DeliveryOffer, layout: DeliveryWorkbookLayout) {
  return (
    (!offer.brandId || Boolean(layout.columns.brand)) &&
    offer.attributes.every((attribute) => Boolean(layout.columns.attributes[attribute.id]))
  );
}

const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const XML_SPACE = 'http://www.w3.org/XML/1998/namespace';
export const MAX_TEMPLATE_BYTES = 8 * 1024 * 1024;
const MAX_WORKBOOK_ENTRIES = 512;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
const MAX_XML_DEPTH = 64;
const MAX_XML_NODES = 250_000;

// JSZip documents this stream API, but its bundled typings omit it on ZipObject.
type StreamableEntry = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
};

function readWorkbookEntry(entry: JSZip.JSZipObject, maxBytes: number, capture: boolean) {
  return new Promise<{ size: number; xml: string }>((resolve, reject) => {
    const input = (entry as StreamableEntry).internalStream('uint8array');
    const decoder = capture ? new TextDecoder('utf-8', { fatal: true }) : undefined;
    const text: string[] = [];
    let size = 0;
    input
      .on('data', (chunk) => {
        size += chunk.byteLength;
        if (size > maxBytes) {
          input.pause();
          reject(new Error('Workbook entry exceeds its expanded size limit.'));
          return;
        }

        if (decoder) {
          try {
            text.push(decoder.decode(chunk, { stream: true }));
          } catch (error) {
            input.pause();
            reject(error);
          }
        }
      })
      .on('error', reject)
      .on('end', () => {
        try {
          if (decoder) {
            text.push(decoder.decode());
          }

          resolve({ size, xml: text.join('') });
        } catch (error) {
          reject(error);
        }
      })
      .resume();
  });
}

function parseXml(xml: string) {
  if (/<!DOCTYPE/i.test(xml)) {
    throw new Error('Invalid workbook XML.');
  }

  const doc = new DOMParser({
    onError: (_level, message) => {
      throw new Error('Invalid workbook XML.', { cause: message });
    },
  }).parseFromString(xml, 'application/xml');
  // Check iteratively before DOM queries and serialization recurse into the document.
  let node: Node = doc;
  let depth = 0;
  let count = 0;
  while (true) {
    if (++count > MAX_XML_NODES || depth > MAX_XML_DEPTH) {
      throw new Error('Workbook XML exceeds its structure limit.');
    }

    if (node.firstChild) {
      node = node.firstChild;
      depth++;
      continue;
    }

    while (!node.nextSibling && node.parentNode) {
      node = node.parentNode;
      depth--;
    }

    if (!node.nextSibling) {
      return doc;
    }

    node = node.nextSibling;
  }
}

function columnNumber(reference: string) {
  let value = 0;
  for (const letter of reference) {
    if (letter < 'A' || letter > 'Z') {
      break;
    }

    value = value * 26 + letter.charCodeAt(0) - 64;
  }

  return value;
}

function writeCell(
  doc: Document,
  row: Element,
  name: string,
  number: number,
  value: string | number,
  cells: Map<string, Element>,
) {
  const ref = `${name}${number}`;
  const cell = cells.get(ref) ?? doc.createElementNS(SHEET, 'c');
  if (cell.parentNode && (cell.textContent || cell.getElementsByTagNameNS(SHEET, 'f').length)) {
    throw new Error('The workbook template contains a value in a product cell.');
  }

  if (!cell.parentNode) {
    const position = columnNumber(name);
    let next: Element | null = null;
    for (const [reference, item] of cells) {
      if (columnNumber(reference) > position) {
        next = item;
        break;
      }
    }

    cell.setAttribute('r', ref);
    row.insertBefore(cell, next);
  }

  while (cell.firstChild) {
    cell.removeChild(cell.firstChild);
  }
  if (typeof value === 'number') {
    cell.setAttribute('t', 'n');
    const node = doc.createElementNS(SHEET, 'v');
    node.appendChild(doc.createTextNode(String(value)));
    cell.appendChild(node);
  } else {
    // Inline strings keep SKUs literal and never turn supplier text into formulas.
    cell.setAttribute('t', 'inlineStr');
    const inline = doc.createElementNS(SHEET, 'is');
    const node = doc.createElementNS(SHEET, 't');
    node.setAttributeNS(XML_SPACE, 'xml:space', 'preserve');
    // eslint-disable-next-line no-control-regex
    node.appendChild(doc.createTextNode(value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')));
    inline.appendChild(node);
    cell.appendChild(inline);
  }
}

/** Fill the operator's original template without rebuilding its other tabs or metadata. */
export async function fillDeliveryWorkbook(
  template: Uint8Array,
  layout: DeliveryWorkbookLayout,
  offers: readonly DeliveryOffer[],
) {
  if (
    !template.byteLength ||
    template.byteLength > MAX_TEMPLATE_BYTES ||
    offers.length < 1 ||
    offers.length > INITIAL_DELIVERY_SIZE
  ) {
    throw new Error('Invalid workbook template or delivery size.');
  }

  const zip = await JSZip.loadAsync(template);
  const entries = Object.values(zip.files);
  if (
    entries.length > MAX_WORKBOOK_ENTRIES ||
    !zip.file(layout.worksheet) ||
    !zip.file('xl/workbook.xml')
  ) {
    throw new Error('Invalid workbook entries.');
  }

  // The generator may decompress untouched entries when it changes their compression method.
  let remaining = MAX_EXPANDED_BYTES;
  let sheetXml = '';
  let sharedXml: string | undefined;
  for (const entry of entries) {
    if (entry.dir) {
      continue;
    }

    const sheet = entry.name === layout.worksheet;
    const shared = entry.name === 'xl/sharedStrings.xml';
    const { size, xml } = await readWorkbookEntry(
      entry,
      Math.min(remaining, MAX_TEMPLATE_BYTES),
      sheet || shared,
    );
    remaining -= size;
    if (sheet) {
      sheetXml = xml;
    } else if (shared) {
      sharedXml = xml;
    }
  }

  const doc = parseXml(sheetXml);
  const data = doc.getElementsByTagNameNS(SHEET, 'sheetData')[0];
  const marker = Array.from(doc.getElementsByTagNameNS(SHEET, 'c')).find(
    (cell) => cell.getAttribute('r') === layout.anchor.cell,
  );
  const value = marker?.getElementsByTagNameNS(SHEET, 'v')[0]?.textContent;
  const sharedIndex = value && /^\d+$/.test(value) ? Number(value) : undefined;
  const anchor =
    marker?.getAttribute('t') === 's'
      ? sharedXml !== undefined && sharedIndex !== undefined && Number.isSafeInteger(sharedIndex)
        ? parseXml(sharedXml).getElementsByTagNameNS(SHEET, 'si')[sharedIndex]?.textContent
        : undefined
      : (value ?? marker?.textContent);
  if (!data || anchor !== layout.anchor.text) {
    throw new Error('Unexpected workbook template.');
  }

  const rows = Array.from(data.getElementsByTagNameNS(SHEET, 'row'));
  for (const [index, offer] of offers.entries()) {
    if (!fitsDeliveryWorkbook(offer, layout)) {
      throw new Error('Product requires additional fields.');
    }
    const number = layout.firstRow + index;
    let row = rows.find((item) => Number(item.getAttribute('r')) === number);
    if (!row) {
      row = doc.createElementNS(SHEET, 'row');
      row.setAttribute('r', String(number));
      const next = rows.find((item) => Number(item.getAttribute('r')) > number);
      data.insertBefore(row, next ?? null);
    }
    const c = layout.columns;
    const cells: [string, string | number][] = [
      [c.sku, offer.sku],
      [c.title, offer.title],
      [c.description, offer.description],
      [c.category, offer.categoryId],
      [c.price, offer.priceCents / 100],
      [c.stock, offer.stock],
      [c.weight, offer.weightGrams / 1000],
      [c.length, offer.dimensionsCm.length],
      [c.width, offer.dimensionsCm.width],
      [c.height, offer.dimensionsCm.height],
    ];
    if (c.brand && offer.brandId) {
      cells.push([c.brand, offer.brandId]);
    }

    for (const [photoIndex, photoColumn] of c.images.entries()) {
      const url = offer.images[photoIndex];
      if (url) {
        cells.push([photoColumn, url]);
      }
    }

    for (const attribute of offer.attributes) {
      const field = c.attributes[attribute.id];
      if (field) {
        cells.push([field, attribute.values.map((item) => item.name || item.id).join(', ')]);
      }
    }

    const existingCells = new Map(
      Array.from(row.getElementsByTagNameNS(SHEET, 'c'), (cell) => [
        cell.getAttribute('r') ?? '',
        cell,
      ]),
    );
    cells.sort(([left], [right]) => columnNumber(left) - columnNumber(right));
    for (const [field, contents] of cells) {
      writeCell(doc, row, field, number, contents, existingCells);
    }
  }
  // The optional cached range can be smaller than the newly filled cells.
  const dimension = doc.getElementsByTagNameNS(SHEET, 'dimension')[0];
  dimension?.parentNode?.removeChild(dimension);
  zip.file(layout.worksheet, new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
