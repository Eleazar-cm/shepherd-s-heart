// Reads member spreadsheets in the browser (CSV or .xlsx) and maps the column
// names to the fields the server import endpoint expects.

export type MemberUploadFile = {
  fileName: string;
  /** One object per data row. Keys are member field names; values are raw text. */
  rows: Record<string, string>[];
  /** Member fields found in the header row. */
  fields: string[];
};

export type MemberField =
  | "firstName" | "lastName" | "phoneNumber" | "email" | "family" | "dateOfBirth"
  | "gender" | "maritalStatus" | "occupation" | "address" | "status" | "churchRole" | "ageGroup";

export const FIELD_LABELS: Record<MemberField, string> = {
  firstName: "First name",
  lastName: "Last name",
  phoneNumber: "Phone",
  email: "Email",
  family: "Family",
  dateOfBirth: "Date of birth",
  gender: "Gender",
  maritalStatus: "Marital status",
  occupation: "Occupation",
  address: "Address / Home town",
  status: "Status",
  churchRole: "Church role",
  ageGroup: "Age group",
};

// Alias lists are in priority order: the first matching header wins.
const FIELD_ALIASES: { field: MemberField; aliases: string[] }[] = [
  { field: "firstName", aliases: ["firstname", "othernames", "givennames", "forenames", "first"] },
  { field: "lastName", aliases: ["lastname", "surname", "familyname"] },
  { field: "phoneNumber", aliases: ["phonenumber", "phone", "phoneno", "mobile", "mobilenumber", "telephone", "tel", "contact"] },
  { field: "email", aliases: ["email", "emailaddress"] },
  { field: "family", aliases: ["family", "churchfamily"] },
  { field: "dateOfBirth", aliases: ["dateofbirth", "dob", "birthdate", "birthday"] },
  { field: "gender", aliases: ["gender", "sex"] },
  { field: "maritalStatus", aliases: ["maritalstatus", "marital"] },
  { field: "occupation", aliases: ["occupation", "job", "profession"] },
  { field: "address", aliases: ["address", "hometown", "location", "placeofresidence", "residence"] },
  { field: "status", aliases: ["status", "memberstatus"] },
  { field: "churchRole", aliases: ["churchrole", "role"] },
  { field: "ageGroup", aliases: ["agegroup"] },
];

const normalizeHeader = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Parse CSV/TSV text into a table of cells. Handles quoted cells and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const candidates: [string, number][] = [[",", count(",")], [";", count(";")], ["\t", count("\t")]];
  candidates.sort((a, b) => b[1] - a[1]);
  const delimiter = candidates[0][1] > 0 ? candidates[0][0] : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

type ZipEntry = { name: string; method: number; compressed: Uint8Array };

function readZipEntries(buffer: ArrayBuffer): Map<string, ZipEntry> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const signature = 0x06054b50;
  let eocd = -1;
  const stop = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= stop; i--) {
    if (view.getUint32(i, true) === signature) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This file is not a valid .xlsx file.");

  const entryCount = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

    if (localOffset + 30 <= bytes.length) {
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      entries.set(name, { name, method, compressed: bytes.subarray(dataStart, dataStart + compressedSize) });
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readEntryText(entries: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const entry = entries.get(name);
  if (!entry) return null;
  let data = entry.compressed;
  if (entry.method === 8) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("This browser cannot open .xlsx files. Save the sheet as CSV and upload that file.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writePromise = (async () => {
      const writer = ds.writable.getWriter();
      await writer.write(entry.compressed);
      await writer.close();
    })();
    writePromise.catch(() => undefined);
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    data = out;
  } else if (entry.method !== 0) {
    throw new Error("This .xlsx file uses an unsupported compression. Save it as CSV and upload that file.");
  }
  return new TextDecoder().decode(data);
}

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error("Could not read the worksheet in this .xlsx file.");
  }
  return doc;
}

const textOf = (parent: Element) => Array.from(parent.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("");

function columnIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, "").toUpperCase();
  let index = 0;
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

/** Read the first worksheet of an .xlsx file into a table of cell text. */
export async function parseXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const entries = readZipEntries(buffer);

  const sharedXml = await readEntryText(entries, "xl/sharedStrings.xml");
  const sharedStrings: string[] = [];
  if (sharedXml) {
    const doc = parseXml(sharedXml);
    for (const si of Array.from(doc.getElementsByTagName("si"))) sharedStrings.push(textOf(si));
  }

  const sheetNames = Array.from(entries.keys())
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/i)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/i)?.[1] ?? 0));
  const sheetName = sheetNames[0] ?? Array.from(entries.keys()).find((n) => /^xl\/worksheets\/.*\.xml$/i.test(n));
  if (!sheetName) throw new Error("No worksheet found in this .xlsx file.");
  const sheetXml = await readEntryText(entries, sheetName);
  if (!sheetXml) throw new Error("No worksheet found in this .xlsx file.");

  const doc = parseXml(sheetXml);
  const table: string[][] = [];
  for (const rowEl of Array.from(doc.getElementsByTagName("row"))) {
    const sparse: string[] = [];
    let maxCol = -1;
    for (const cell of Array.from(rowEl.getElementsByTagName("c"))) {
      const ref = cell.getAttribute("r") ?? "";
      const col = ref ? columnIndex(ref) : maxCol + 1;
      const type = cell.getAttribute("t");
      let value = "";
      if (type === "inlineStr") {
        value = textOf(cell);
      } else {
        const v = cell.getElementsByTagName("v")[0]?.textContent ?? "";
        if (type === "s") value = sharedStrings[Number(v)] ?? "";
        else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
        else if (type === "e") value = "";
        else value = v;
      }
      sparse[col] = value;
      if (col > maxCol) maxCol = col;
    }
    const dense: string[] = [];
    for (let c = 0; c <= maxCol; c++) dense.push(sparse[c] ?? "");
    table.push(dense);
  }
  return table;
}

/** Turn a table (header row + data rows) into member rows using flexible column names. */
export function tableToMemberRows(table: string[][]): Omit<MemberUploadFile, "fileName"> {
  const nonEmpty = table.filter((r) => r.some((c) => (c ?? "").trim() !== ""));
  if (nonEmpty.length === 0) throw new Error("The file is empty.");

  const header = nonEmpty[0].map((c) => normalizeHeader(c ?? ""));
  const usedColumns = new Set<number>();
  const columnByField = new Map<MemberField, number>();

  for (const { field, aliases } of FIELD_ALIASES) {
    for (const alias of aliases) {
      const idx = header.findIndex((h, i) => h === alias && !usedColumns.has(i));
      if (idx >= 0) {
        columnByField.set(field, idx);
        usedColumns.add(idx);
        break;
      }
    }
  }

  if (!columnByField.has("firstName") || !columnByField.has("lastName")) {
    throw new Error(
      "The first row must contain column names for first name and surname (for example First Name / Other Names and Surname).",
    );
  }

  const fields = Array.from(columnByField.keys());
  const rows: Record<string, string>[] = [];
  for (const line of nonEmpty.slice(1)) {
    const record: Record<string, string> = {};
    let hasData = false;
    for (const field of fields) {
      const value = (line[columnByField.get(field)!] ?? "").trim();
      record[field] = value;
      if (value) hasData = true;
    }
    if (hasData) rows.push(record);
  }

  if (rows.length === 0) throw new Error("No member rows found below the header row.");
  return { rows, fields };
}

/** Read a CSV or .xlsx file chosen by the user. */
export async function readMemberFile(file: File): Promise<MemberUploadFile> {
  const lower = file.name.toLowerCase();
  let table: string[][];
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
    table = parseCsv(await file.text());
  } else if (lower.endsWith(".xlsx")) {
    table = await parseXlsx(await file.arrayBuffer());
  } else if (lower.endsWith(".xls")) {
    throw new Error("Old .xls files are not supported. Open the file in Excel and save it as .xlsx or CSV.");
  } else {
    throw new Error("Please choose a .xlsx or .csv file.");
  }
  return { fileName: file.name, ...tableToMemberRows(table) };
}
