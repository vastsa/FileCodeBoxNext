import { zip, type Zippable } from 'fflate'

export interface Picked {
  file: File
  path: string
}

/** 采样指纹：只用于分片续传会话匹配，不做安全用途；http 局域网环境没有 crypto.subtle。 */
export async function fingerprint(file: File): Promise<string> {
  const SAMPLE = 256 * 1024
  const parts: Blob[] = [file.slice(0, SAMPLE)]
  if (file.size > SAMPLE * 3) {
    const mid = Math.floor(file.size / 2)
    parts.push(file.slice(mid, mid + SAMPLE), file.slice(file.size - SAMPLE))
  }
  let h1 = 0x811c9dc5 ^ file.size
  let h2 = 0x01000193 ^ (file.lastModified & 0xffffffff)
  const feed = (byte: number) => {
    h1 = Math.imul(h1 ^ byte, 0x01000193)
    h2 = Math.imul(h2 ^ byte, 0x5bd1e995)
    h2 ^= h2 >>> 15
  }
  for (const ch of `${file.name}:${file.size}`) feed(ch.charCodeAt(0) & 0xff)
  for (const part of parts) {
    const buf = new Uint8Array(await part.arrayBuffer())
    for (let i = 0; i < buf.length; i++) feed(buf[i])
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `fp${hex(h1)}${hex(h2)}${hex(file.size % 0xffffffff)}`
}

/** 多文件 / 文件夹打包为一个 ZIP（store 模式，不压缩，快）。 */
export async function bundle(items: Picked[]): Promise<File> {
  const tree: Zippable = {}
  for (const { file, path } of items) {
    tree[path] = [new Uint8Array(await file.arrayBuffer()), { level: 0, mtime: file.lastModified || Date.now() }]
  }
  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip(tree, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
  )
  const roots = new Set(items.map((i) => i.path.split('/')[0]))
  const base = roots.size === 1 && items[0].path.includes('/') ? [...roots][0] : `bundle-${items.length}`
  return new File([data as BlobPart], `${base}.zip`, { type: 'application/zip' })
}

type Entry = FileSystemEntry & {
  isFile: boolean
  isDirectory: boolean
}

function readEntry(entry: Entry, prefix: string, out: Picked[]): Promise<void> {
  return new Promise((resolve) => {
    if (entry.isFile) {
      ;(entry as FileSystemFileEntry).file(
        (file) => {
          out.push({ file, path: prefix + file.name })
          resolve()
        },
        () => resolve(),
      )
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      const all: FileSystemEntry[] = []
      const next = () =>
        reader.readEntries(async (batch) => {
          if (!batch.length) {
            for (const child of all) await readEntry(child as Entry, `${prefix}${entry.name}/`, out)
            resolve()
          } else {
            all.push(...batch)
            next()
          }
        }, () => resolve())
      next()
    } else resolve()
  })
}

/** 解析拖拽数据，支持文件夹（递归保留相对路径）。 */
export async function collectDrop(dt: DataTransfer): Promise<Picked[]> {
  const entries = Array.from(dt.items || [])
    .filter((i) => i.kind === 'file')
    .map((i) => (typeof i.webkitGetAsEntry === 'function' ? (i.webkitGetAsEntry() as Entry | null) : null))
  if (entries.length && entries.every(Boolean)) {
    const out: Picked[] = []
    for (const e of entries) await readEntry(e as Entry, '', out)
    return out
  }
  return Array.from(dt.files).map((file) => ({ file, path: file.name }))
}

export function fromFileList(list: FileList | File[]): Picked[] {
  return Array.from(list).map((file) => ({
    file,
    path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }))
}
