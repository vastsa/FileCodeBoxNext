import { zip, type Zippable } from 'fflate'
import SparkMD5 from 'spark-md5'

export interface Picked {
  file: File
  path: string
}

/** 分块读取完整内容，HTTP 内网也能续传，内存用量不随文件大小增长。 */
export async function fingerprint(file: File, signal?: AbortSignal): Promise<string> {
  const checksum = new SparkMD5.ArrayBuffer()
  const step = 5 * 1024 * 1024
  for (let offset = 0; offset < file.size; offset += step) {
    signal?.throwIfAborted()
    checksum.append(await file.slice(offset, offset + step).arrayBuffer())
  }
  return `md5:${checksum.end()}`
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
