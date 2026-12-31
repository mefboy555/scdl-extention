async function coverBytes(track, signal) {
  for (const url of artworkUrls(track)) {
    try {
      const response = await fetch(new URL(url), { signal, credentials: 'omit' })
      if (!response.ok) continue
      const blob = await response.blob()
      if (blob.size > 5000000) continue
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (bytes[0] === 255 && bytes[1] === 216) return { bytes, type: 13 }
      if (bytes[0] === 137 && bytes[1] === 80) return { bytes, type: 14 }
    } catch (e) {
      if (signal.aborted) throw e
    }
  }
}

function word(n) {
  const data = new DataView(new ArrayBuffer(4))
  data.setUint32(0, n)
  return new Uint8Array(data.buffer)
}
function atom(type, ...parts) {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0)
  const data = new Uint8Array(size)
  data.set(word(size))
  data.set(
    Array.from(type, (c) => c.charCodeAt(0)),
    4,
  )
  let pos = 8
  for (const part of parts) {
    data.set(part, pos)
    pos += part.length
  }
  return data
}
function tags(track, cover) {
  const fields = []
  const utf8 = new TextEncoder()
  function field(key, value) {
    if (value) fields.push(atom(key, atom('data', word(1), word(0), utf8.encode(value))))
  }
  field('©nam', track.title)
  field('©ART', track.user?.username)
  field('aART', track.user?.username)
  field('©alb', track.publisher_metadata?.album_title || 'SoundCloud')
  field('©gen', track.genre)
  field('©day', (track.release_date || track.created_at)?.slice(0, 10))
  field('©cmt', track.permalink_url)
  if (cover) fields.push(atom('covr', atom('data', word(cover.type), word(0), cover.bytes)))
  const handler = atom(
    'hdlr',
    word(0),
    word(0),
    word(0x6d646972),
    word(0x6170706c),
    new Uint8Array(9),
  )
  return atom('meta', word(0), handler, atom('ilst', ...fields))
}
function boxes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const result = []
  for (let i = 0; i < bytes.length;) {
    const size = view.getUint32(i)
    if (size < 8 || i + size > bytes.length) throw Error('Некорректный блок M4A')
    result.push({
      type: String.fromCharCode(...bytes.subarray(i + 4, i + 8)),
      data: bytes.subarray(i, i + size),
    })
    i += size
  }
  return result
}
// Progressive MP4 can address media with absolute file offsets.
function adjustOffsets(bytes, boundary, delta) {
  for (const { type, data } of boxes(bytes)) {
    if (['trak', 'mdia', 'minf', 'stbl'].includes(type))
      adjustOffsets(data.subarray(8), boundary, delta)
    if (type !== 'stco' && type !== 'co64') continue
    const view = new DataView(data.buffer, data.byteOffset, data.length)
    const wide = type === 'co64'
    for (let i = 0; i < view.getUint32(12); i++) {
      const p = 16 + i * (wide ? 8 : 4)
      const n = wide ? Number(view.getBigUint64(p)) : view.getUint32(p)
      if (n < boundary) continue
      if (wide) view.setBigUint64(p, BigInt(n + delta))
      else view.setUint32(p, n + delta)
    }
  }
}
async function tagM4a(blob, track, signal) {
  for (let start = 0; start + 8 <= blob.size;) {
    const header = new DataView(await blob.slice(start, start + 8).arrayBuffer())
    const size = header.getUint32(0)
    if (size < 8 || start + size > blob.size) break
    if (header.getUint32(4) !== 0x6d6f6f76) {
      start += size
      continue
    }
    const body = new Uint8Array(await blob.slice(start + 8, start + size).arrayBuffer())
    const children = [],
      userData = []
    for (const { type, data } of boxes(body)) {
      if (type === 'udta') {
        for (const sub of boxes(data.subarray(8))) if (sub.type !== 'meta') userData.push(sub.data)
      } else children.push(data)
    }
    const meta = tags(track, await coverBytes(track, signal))
    const moov = atom('moov', ...children, atom('udta', ...userData, meta))
    adjustOffsets(moov.subarray(8), start + size, moov.length - size)
    return new Blob([blob.slice(0, start), moov, blob.slice(start + size)], { type: 'audio/mp4' })
  }
  return blob
}
