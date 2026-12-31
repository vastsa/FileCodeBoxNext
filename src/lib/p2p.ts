import { apiUrl } from './http'
import { p2p, type P2PFileInfo } from './api'

const CHUNK_SIZE = 64 * 1024
const HIGH_WATER_MARK = 1024 * 1024
const LOW_WATER_MARK = 256 * 1024
const CONNECT_TIMEOUT_MS = 12_000

export interface P2PProgress {
  loaded: number
  total: number
  speed: number
  fileIndex: number
  fileCount: number
}

export interface P2PReceivedFile {
  name: string
  size: number
  type: string
  blob: Blob
  verified: boolean | null
}

type SignalEvent = {
  type: string
  from?: 'sender' | 'receiver'
  payload?: Record<string, unknown>
  fallback_code?: string
  state?: string
}

async function sha256Hex(buffer: ArrayBuffer | Blob): Promise<string | null> {
  try {
    if (!window.crypto?.subtle) return null
    const data = buffer instanceof Blob ? await buffer.arrayBuffer() : buffer
    const digest = await window.crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

async function subscribeP2PEvents(
  code: string,
  role: 'sender' | 'receiver',
  token: string,
  onEvent: (ev: SignalEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(apiUrl(`/p2p/room/${encodeURIComponent(code)}/events`, { role }), {
    headers: { Accept: 'text/event-stream', 'X-P2P-Token': token },
    signal,
  })
  if (!res.ok || !res.body) {
    throw new Error(`SSE ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const chunks = buffer.split('\n\n')
      buffer = chunks.pop() || ''
      for (const block of chunks) {
        const line = block
          .split('\n')
          .find((l) => l.startsWith('data:'))
        if (!line) continue
        const raw = line.slice(5).trim()
        if (!raw) continue
        try {
          onEvent(JSON.parse(raw) as SignalEvent)
        } catch {
          /* ignore malformed event */
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function waitForBufferDrain(dc: RTCDataChannel, signal: AbortSignal): Promise<void> {
  if (dc.bufferedAmount <= HIGH_WATER_MARK || dc.readyState !== 'open') {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const onLow = () => {
      cleanup()
      resolve()
    }
    const onClose = () => {
      cleanup()
      reject(new Error('channel closed'))
    }
    const onAbort = () => {
      cleanup()
      reject(new DOMException('aborted', 'AbortError'))
    }
    const cleanup = () => {
      dc.removeEventListener('bufferedamountlow', onLow)
      dc.removeEventListener('close', onClose)
      signal.removeEventListener('abort', onAbort)
    }
    dc.addEventListener('bufferedamountlow', onLow)
    dc.addEventListener('close', onClose)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export interface SenderCallbacks {
  onCode: (code: string) => void
  onState: (state: 'waiting' | 'connecting' | 'transferring' | 'done' | 'error' | 'closed') => void
  onProgress: (p: P2PProgress) => void
  onFallbackSuggested: () => void
  onError: (msg: string) => void
}

export interface P2PSenderHandle {
  code: string
  markFallback: (fallbackCode: string) => Promise<void>
  cancel: () => Promise<void>
}

export async function createP2PSender(files: File[], cb: SenderCallbacks): Promise<P2PSenderHandle> {
  const metas: P2PFileInfo[] = files.map((f) => ({
    name: f.name,
    size: f.size,
    type: f.type || 'application/octet-stream',
  }))
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0)
  const room = await p2p.createRoom(metas)
  const { code, sender_token: token, ice_servers: iceServers } = room

  const sseCtrl = new AbortController()
  let pc: RTCPeerConnection | null = null
  let dc: RTCDataChannel | null = null
  let timer = 0
  let closed = false
  let done = false

  function teardownRTC() {
    clearTimeout(timer)
    timer = 0
    try {
      dc?.close()
    } catch {
      /* ignore */
    }
    try {
      pc?.close()
    } catch {
      /* ignore */
    }
    dc = null
    pc = null
  }

  function startWatchdog() {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      if (!closed && !done && dc?.readyState !== 'open') {
        cb.onFallbackSuggested()
      }
    }, CONNECT_TIMEOUT_MS)
  }

  async function sendFiles(channel: RTCDataChannel) {
    clearTimeout(timer)
    cb.onState('transferring')
    channel.bufferedAmountLowThreshold = LOW_WATER_MARK

    let sentTotal = 0
    let lastT = performance.now()
    let lastL = 0
    let speed = 0

    for (let i = 0; i < files.length; i++) {
      if (closed || sseCtrl.signal.aborted) return
      const file = files[i]
      channel.send(
        JSON.stringify({
          t: 'meta',
          index: i,
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream',
        }),
      )

      let offset = 0
      while (offset < file.size) {
        if (closed || sseCtrl.signal.aborted || channel.readyState !== 'open') {
          throw new Error('connection lost')
        }
        await waitForBufferDrain(channel, sseCtrl.signal)
        const slice = file.slice(offset, offset + CHUNK_SIZE)
        const buf = await slice.arrayBuffer()
        channel.send(buf)
        offset += buf.byteLength
        sentTotal += buf.byteLength

        const now = performance.now()
        const dt = (now - lastT) / 1000
        if (dt > 0.2 || sentTotal === totalBytes) {
          const curSpeed = dt > 0 ? (sentTotal - lastL) / dt : speed
          speed = speed ? speed * 0.6 + curSpeed * 0.4 : curSpeed
          lastT = now
          lastL = sentTotal
          cb.onProgress({
            loaded: sentTotal,
            total: totalBytes,
            speed,
            fileIndex: i + 1,
            fileCount: files.length,
          })
        }
      }

      const hash = file.size <= 64 * 1024 * 1024 ? await sha256Hex(file) : null
      channel.send(JSON.stringify({ t: 'eof', index: i, sha256: hash }))
    }

    channel.send(JSON.stringify({ t: 'all_done' }))
    done = true
    cb.onProgress({
      loaded: totalBytes,
      total: totalBytes,
      speed,
      fileIndex: files.length,
      fileCount: files.length,
    })
    cb.onState('done')
  }

  async function startOffer() {
    teardownRTC()
    cb.onState('connecting')
    startWatchdog()

    pc = new RTCPeerConnection({ iceServers })
    dc = pc.createDataChannel('fcb-transfer', { ordered: true })

    pc.onicecandidate = (e) => {
      if (e.candidate && !closed) {
        p2p.sendSignal(code, token, 'ice', { candidate: e.candidate.toJSON() }).catch(() => undefined)
      }
    }
    pc.oniceconnectionstatechange = () => {
      if (!pc || closed || done) return
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
        cb.onFallbackSuggested()
      }
    }

    dc.onopen = () => {
      if (!dc || closed) return
      sendFiles(dc).catch((err) => {
        if (!closed && (err as Error)?.name !== 'AbortError') {
          cb.onFallbackSuggested()
          cb.onError((err as Error)?.message || 'transfer failed')
        }
      })
    }
    dc.onerror = () => {
      if (!closed && !done) cb.onFallbackSuggested()
    }

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await p2p.sendSignal(code, token, 'offer', { sdp: offer })
  }

  cb.onCode(code)
  cb.onState('waiting')

  subscribeP2PEvents(
    code,
    'sender',
    token,
    async (ev) => {
      try {
        if (ev.type === 'peer_joined') {
          await startOffer()
        } else if (ev.type === 'peer_left' && !done && !closed) {
          teardownRTC()
          cb.onState('waiting')
        } else if (ev.type === 'answer' && pc && ev.payload?.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.payload.sdp as RTCSessionDescriptionInit))
        } else if (ev.type === 'ice' && pc && ev.payload?.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(ev.payload.candidate as RTCIceCandidateInit))
        } else if (ev.type === 'done') {
          done = true
          cb.onState('done')
        } else if (ev.type === 'closed' && !closed) {
          closed = true
          teardownRTC()
          cb.onState('closed')
        }
      } catch (err) {
        if (!closed && !done) {
          cb.onFallbackSuggested()
          cb.onError((err as Error)?.message || 'signal error')
        }
      }
    },
    sseCtrl.signal,
  ).catch(() => {
    if (!closed && !done && !sseCtrl.signal.aborted) {
      cb.onFallbackSuggested()
    }
  })

  return {
    code,
    async markFallback(fallbackCode: string) {
      closed = true
      teardownRTC()
      sseCtrl.abort()
      await p2p.notifyFallback(code, token, fallbackCode).catch(() => undefined)
    },
    async cancel() {
      closed = true
      teardownRTC()
      sseCtrl.abort()
      await p2p.closeRoom(code, token).catch(() => undefined)
    },
  }
}

export interface ReceiverCallbacks {
  onFilesMeta: (files: P2PFileInfo[], total: number) => void
  onState: (state: 'connecting' | 'receiving' | 'done' | 'fallback' | 'error' | 'closed') => void
  onProgress: (p: P2PProgress) => void
  onComplete: (files: P2PReceivedFile[]) => void
  onFallbackReady: (fallbackCode: string) => void
  onTimeout: () => void
  onError: (msg: string) => void
}

export interface P2PReceiverHandle {
  cancel: () => void
}

export async function createP2PReceiver(code: string, cb: ReceiverCallbacks): Promise<P2PReceiverHandle> {
  const joined = await p2p.joinRoom(code)
  if (joined.mode === 'fallback' && joined.fallback_code) {
    cb.onState('fallback')
    cb.onFallbackReady(joined.fallback_code)
    return { cancel: () => undefined }
  }

  const token = joined.receiver_token!
  const iceServers = joined.ice_servers || []
  const fileMetas = joined.files || []
  const totalBytes = joined.total_size || 0
  cb.onFilesMeta(fileMetas, totalBytes)
  cb.onState('connecting')

  const sseCtrl = new AbortController()
  let pc: RTCPeerConnection | null = null
  let closed = false
  let completed = false
  let timer = window.setTimeout(() => {
    if (!closed && !completed) cb.onTimeout()
  }, CONNECT_TIMEOUT_MS)

  const received: P2PReceivedFile[] = []
  let currentMeta: { index: number; name: string; size: number; type: string } | null = null
  let currentParts: BlobPart[] = []
  let receivedTotal = 0
  let lastT = performance.now()
  let lastL = 0
  let speed = 0

  function teardown() {
    clearTimeout(timer)
    timer = 0
    try {
      pc?.close()
    } catch {
      /* ignore */
    }
    pc = null
  }

  function setupPeerConnection() {
    if (pc) return pc
    pc = new RTCPeerConnection({ iceServers })
    pc.onicecandidate = (e) => {
      if (e.candidate && !closed) {
        p2p.sendSignal(code, token, 'ice', { candidate: e.candidate.toJSON() }).catch(() => undefined)
      }
    }
    pc.oniceconnectionstatechange = () => {
      if (!pc || closed || completed) return
      if (pc.iceConnectionState === 'failed') {
        cb.onTimeout()
      }
    }
    pc.ondatachannel = (ev) => {
      const ch = ev.channel
      ch.binaryType = 'arraybuffer'
      ch.onopen = () => {
        clearTimeout(timer)
        cb.onState('receiving')
      }
      // Serialize message handling. Verifying an 'eof' is async, so without
      // a queue the next message ('all_done', or the next file's 'meta' and
      // chunks) is processed before the verified file lands in `received`:
      // onComplete then fires with the last file missing, and the late push
      // mutates the array behind Vue's back, so the UI never updates.
      let messageQueue: Promise<void> = Promise.resolve()
      ch.onmessage = (msg) => {
        messageQueue = messageQueue.then(() => handleMessage(msg)).catch(() => undefined)
      }
      async function handleMessage(msg: MessageEvent) {
        if (typeof msg.data === 'string') {
          let ctrl: Record<string, unknown>
          try {
            ctrl = JSON.parse(msg.data) as Record<string, unknown>
          } catch {
            return
          }
          if (ctrl.t === 'meta') {
            currentMeta = {
              index: Number(ctrl.index) || 0,
              name: String(ctrl.name || 'file'),
              size: Number(ctrl.size) || 0,
              type: String(ctrl.type || 'application/octet-stream'),
            }
            currentParts = []
          } else if (ctrl.t === 'eof' && currentMeta) {
            const blob = new Blob(currentParts, { type: currentMeta.type })
            let verified: boolean | null = null
            if (typeof ctrl.sha256 === 'string' && ctrl.sha256) {
              const actual = await sha256Hex(blob)
              verified = actual ? actual === ctrl.sha256 : null
            }
            received.push({
              name: currentMeta.name,
              size: currentMeta.size || blob.size,
              type: currentMeta.type,
              blob,
              verified,
            })
            currentMeta = null
            currentParts = []
          } else if (ctrl.t === 'all_done') {
            completed = true
            clearTimeout(timer)
            p2p.sendSignal(code, token, 'done', {}).catch(() => undefined)
            cb.onState('done')
            cb.onComplete([...received])
            sseCtrl.abort()
            teardown()
          }
          return
        }

        const chunk = msg.data as ArrayBuffer
        currentParts.push(chunk)
        receivedTotal += chunk.byteLength
        const now = performance.now()
        const dt = (now - lastT) / 1000
        if (dt > 0.2 || receivedTotal === totalBytes) {
          const curSpeed = dt > 0 ? (receivedTotal - lastL) / dt : speed
          speed = speed ? speed * 0.6 + curSpeed * 0.4 : curSpeed
          lastT = now
          lastL = receivedTotal
          cb.onProgress({
            loaded: receivedTotal,
            total: totalBytes,
            speed,
            fileIndex: received.length + 1,
            fileCount: fileMetas.length,
          })
        }
      }
    }
    return pc
  }

  subscribeP2PEvents(
    code,
    'receiver',
    token,
    async (ev) => {
      try {
        if (ev.type === 'fallback_ready' && ev.fallback_code) {
          closed = true
          teardown()
          sseCtrl.abort()
          cb.onState('fallback')
          cb.onFallbackReady(ev.fallback_code)
          return
        }
        if (ev.type === 'offer' && ev.payload?.sdp) {
          const conn = setupPeerConnection()
          await conn.setRemoteDescription(new RTCSessionDescription(ev.payload.sdp as RTCSessionDescriptionInit))
          const answer = await conn.createAnswer()
          await conn.setLocalDescription(answer)
          await p2p.sendSignal(code, token, 'answer', { sdp: answer })
        } else if (ev.type === 'ice' && pc && ev.payload?.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(ev.payload.candidate as RTCIceCandidateInit))
        } else if (ev.type === 'closed' && !closed && !completed) {
          closed = true
          teardown()
          cb.onState('closed')
        }
      } catch (err) {
        if (!closed && !completed) {
          cb.onState('error')
          cb.onError((err as Error)?.message || 'p2p error')
        }
      }
    },
    sseCtrl.signal,
  ).catch(() => {
    if (!closed && !completed && !sseCtrl.signal.aborted) {
      cb.onTimeout()
    }
  })

  return {
    cancel() {
      closed = true
      sseCtrl.abort()
      teardown()
    },
  }
}
