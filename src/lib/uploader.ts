import { pub, type Expire } from './api'
import { ApiError, upload } from './http'
import { fingerprint } from './files'
import { limits, site } from '@/stores/site'

export type Progress = (loaded: number, total: number) => void

const CHUNK = 5 * 1024 * 1024
const PARALLEL = 3

function isAbort(e: unknown) {
  return (e as Error)?.name === 'AbortError'
}

async function withRetry<T>(fn: () => Promise<T>, signal: AbortSignal, tries = 3): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      // 4xx 业务错误（大小、类型、限流）重试无意义
      if (isAbort(e) || signal.aborted || (e instanceof ApiError && e.status >= 400 && e.status < 500)) throw e
      await new Promise((r) => setTimeout(r, 600 * (i + 1)))
    }
  }
  throw last
}

/** 分片上传：同名同指纹文件会命中服务端会话，已传分片直接跳过（断点续传）。 */
async function chunked(file: File, expire: Expire, onProgress: Progress, signal: AbortSignal) {
  const init = await pub.chunkInit(
    { file_name: file.name, file_size: file.size, chunk_size: CHUNK, file_hash: await fingerprint(file, signal) },
    signal,
  )
  const size = init.chunk_size
  const sent = new Array<number>(init.total_chunks).fill(0)
  const sliceOf = (i: number) => file.slice(i * size, Math.min(file.size, (i + 1) * size))
  const report = () => onProgress(sent.reduce((a, b) => a + b, 0), file.size)
  for (const i of init.uploaded_chunks) sent[i] = sliceOf(i).size
  report()

  const queue = [...Array(init.total_chunks).keys()].filter((i) => !init.uploaded_chunks.includes(i))
  const worker = async () => {
    while (queue.length) {
      const i = queue.shift()!
      const blob = sliceOf(i)
      await withRetry(
        () =>
          pub.chunkPut(init.upload_id, i, blob, (l) => {
            sent[i] = Math.min(l, blob.size)
            report()
          }, signal),
        signal,
      )
      sent[i] = blob.size
      report()
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length || 1) }, worker))
    return await pub.chunkComplete(init.upload_id, expire, signal)
  } catch (error) {
    // 保留临时网络故障的续传能力；用户明确取消时释放配额。
    if (signal.aborted) await pub.chunkCancel(init.upload_id).catch(() => undefined)
    throw error
  }
}

/** S3 直传：浏览器 → 对象存储，失败（如未配置 CORS）回退到服务器中转。 */
async function presigned(file: File, expire: Expire, onProgress: Progress, signal: AbortSignal) {
  const init = await pub.presignInit({
    file_name: file.name,
    file_size: file.size,
    expire_value: expire.value,
    expire_style: expire.style,
  })
  let canFallback = init.mode === 'direct'
  try {
    if (init.mode === 'proxy') {
      const fd = new FormData()
      fd.append('file', file, file.name)
      return await upload<{ code: string; name: string }>({
        url: init.upload_url,
        method: 'PUT',
        body: fd,
        signal,
        onProgress: (l) => onProgress(Math.min(l, file.size), file.size),
      })
    }
    await upload({
      url: init.upload_url,
      method: 'PUT',
      body: file.slice(0, file.size, ''),
      withAuth: false,
      signal,
      onProgress: (l) => onProgress(l, file.size),
    })
    // 确认请求的响应可能在发布成功后丢失，不能再上传一份。
    canFallback = false
    return await pub.presignConfirm(init.upload_id)
  } catch (e) {
    await pub.presignCancel(init.upload_id).catch(() => undefined)
    if (!canFallback || signal.aborted) throw e
    if (isAbort(e) || e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 403) throw e
    return direct(file, expire, onProgress, signal)
  }
}

function direct(file: File, expire: Expire, onProgress: Progress, signal: AbortSignal) {
  return pub.shareFile(file, file.name, expire, (l) => onProgress(Math.min(l, file.size), file.size), signal)
}

export function uploadFile(file: File, expire: Expire, onProgress: Progress, signal: AbortSignal) {
  if (limits.value.chunk && file.size > 0) return chunked(file, expire, onProgress, signal)
  if (site.storage === 's3') return presigned(file, expire, onProgress, signal)
  return direct(file, expire, onProgress, signal)
}
