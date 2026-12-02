// Backup file format (.papyr; older backups used .scanly and still restore): everything in one file, without loading it all into memory.
//
//   "SCANLYBK1\n"  (10 bytes)
//   header length  (4 bytes, little-endian)
//   header         (UTF-8 JSON: documents, pages, signatures; every image replaced by a reference)
//   images         (raw bytes, one after another)
//
// Image references are { $blob: [offset, length, type] } relative to the start of the images.
// Restoring slices the file lazily, so even a large backup opens quickly.

const MAGIC = 'SCANLYBK1\n'; // from the original name; unchanged so every older backup still restores
export const BACKUP_VERSION = 1;

export type BackupData = { docs: unknown[]; pages: unknown[]; signatures: unknown[] };
export type BackupContents = BackupData & { createdAt: number; version: number };

type Ref = { $blob: [number, number, string] };
const isRef = (v: unknown): v is Ref => !!v && typeof v === 'object' && Array.isArray((v as Ref).$blob);

/** Pack documents, pages and signatures (with all their images) into one Blob. */
export function packBackup(data: BackupData, now = Date.now()): Blob {
  const parts: Blob[] = [];
  let offset = 0;
  const encode = (v: unknown): unknown => {
    if (v instanceof Blob) {
      const ref: Ref = { $blob: [offset, v.size, v.type] };
      parts.push(v);
      offset += v.size;
      return ref;
    }
    if (Array.isArray(v)) return v.map(encode);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
    return v;
  };
  const header = new TextEncoder().encode(
    JSON.stringify({ app: 'Papyr', version: BACKUP_VERSION, createdAt: now, ...(encode(data) as BackupData) }),
  );
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, header.length, true);
  return new Blob([MAGIC, len, header, ...parts], { type: 'application/octet-stream' });
}

/** Read a backup file back into documents, pages and signatures (images are lazy slices of the file). */
export async function unpackBackup(file: Blob): Promise<BackupContents> {
  const head = new Uint8Array(await file.slice(0, MAGIC.length + 4).arrayBuffer());
  if (new TextDecoder().decode(head.slice(0, MAGIC.length)) !== MAGIC) {
    throw new Error('This is not a Papyr backup file');
  }
  const len = new DataView(head.buffer).getUint32(MAGIC.length, true);
  const start = MAGIC.length + 4;
  if (start + len > file.size) throw new Error('The backup file is incomplete or damaged');
  let header: BackupContents & { app?: string };
  try {
    header = JSON.parse(await file.slice(start, start + len).text());
  } catch {
    throw new Error('The backup file is damaged');
  }
  if (header.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of Papyr: update the app first');
  const base = start + len;
  const decode = (v: unknown): unknown => {
    if (isRef(v)) {
      const [o, l, type] = v.$blob;
      if (base + o + l > file.size) throw new Error('The backup file is incomplete or damaged');
      return file.slice(base + o, base + o + l, type);
    }
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
    return v;
  };
  return {
    version: header.version,
    createdAt: header.createdAt,
    docs: decode(header.docs ?? []) as unknown[],
    pages: decode(header.pages ?? []) as unknown[],
    signatures: decode(header.signatures ?? []) as unknown[],
  };
}

export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `Papyr backup ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.papyr`;
}
