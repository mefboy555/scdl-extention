async function listTracks(item, api) {
  if (item.kind === 'track') return [item]
  if (item.kind === 'playlist') return item.tracks || []
  if (item.kind !== 'user') throw Error('Откройте трек, автора или плейлист')
  const tracks = new Map(),
    seen = new Set()
  let next = 'users/' + item.id + '/tracks?limit=100&linked_partitioning=1'
  while (next && !seen.has(next)) {
    seen.add(next)
    const page = await api(next)
    for (const track of page.collection || page) tracks.set(track.id, track)
    next = page.next_href
  }
  return [...tracks.values()]
}
async function media(path, signal, base) {
  const u = new URL(path, base)
  const allowed = ['sndcdn.com', 'soundcloud.cloud', 'media-streaming.soundcloud.com']
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !allowed.some((domain) => u.hostname === domain || u.hostname.endsWith('.' + domain))
  )
    throw Error('Неизвестный сервер аудио · ' + u.hostname)
  const response = await request(
    u,
    signal,
    base ? 'сегмент потока' : 'аудиофайл или список сегментов',
  )
  if (/text\/html|application\/json/i.test(response.headers.get('content-type')))
    throw Error('Сервер не вернул аудио')
  return response
}
async function segments(url, signal, progress) {
  const playlist = await (await media(url, signal)).text()
  if (
    !playlist.startsWith('#EXTM3U') ||
    !playlist.includes('#EXT-X-ENDLIST') ||
    /#EXT-X-(KEY|BYTERANGE|STREAM-INF|DISCONTINUITY)/.test(playlist)
  )
    throw Error('Формат потока не поддерживается')
  const parts = playlist
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('#'))
  const init = playlist.match(/#EXT-X-MAP:URI="([^"]+)"/)
  if (init) parts.unshift(init[1])
  if (!parts.length) throw Error('Пустой поток')
  const blobs = []
  for (const [i, path] of parts.entries()) {
    progress(Math.round((i * 100) / parts.length))
    const blob = await (await media(path, signal, url)).blob()
    if (!blob.size) throw Error('Пустой сегмент')
    blobs.push(blob)
  }
  return new Blob(blobs)
}
async function audio(track, api, signal, progress, refresh = true) {
  if (track.policy === 'BLOCK') throw Error('SoundCloud заблокировал доступ к треку (BLOCK)')
  const preview = (path) => /\/preview\/|\/playlist\/0\/30\//i.test(path)
  const sampleOnly = track.policy === 'SNIP'
  let hasSample = sampleOnly
  const choices = []
  if (track.downloadable && track.has_downloads_left !== false)
    choices.push({
      path: 'tracks/' + track.id + '/download',
      ext: track.original_format,
      original: true,
    })
  const streams = track.media?.transcodings || []
  for (const protocol of ['progressive', 'http', 'hls']) {
    for (const stream of streams) {
      if (!stream.url || stream.preset?.startsWith('abr_')) continue
      const advertised = stream.format?.protocol || 'http'
      if (!['http', 'progressive', 'hls'].includes(advertised)) continue
      const actual = /\/hls(?:[/?]|$)/.test(stream.url) ? 'hls' : advertised
      if (actual !== protocol) continue
      if (sampleOnly || stream.snipped || preview(stream.url)) {
        hasSample = true
        continue
      }
      const type = (stream.format?.mime_type || '').toLowerCase()
      const preset = (stream.preset || '').split('_')[0]
      const ext = /mp4a|audio\/(?:x-m4a|mp4)/.test(type)
        ? 'm4a'
        : /ogg|opus/.test(type)
          ? 'ogg'
          : /audio\/mpeg|audio\/mp3/.test(type)
            ? 'mp3'
            : /audio\/aac/.test(type)
              ? 'aac'
              : { aac: 'm4a', opus: 'ogg', mp3: 'mp3' }[preset]
      if (ext && !choices.some((c) => c.path === stream.url))
        choices.push({ path: stream.url, ext, hls: protocol === 'hls' })
    }
  }
  // Prefer AAC in an MP4 container without relabelling other formats.
  choices.sort((a, b) => Number(b.ext === 'm4a') - Number(a.ext === 'm4a'))
  const policy = track.policy || 'не указан'
  const unavailable = Error(
    hasSample
      ? 'Доступен только фрагмент. Статус SoundCloud — ' + policy
      : 'Нет поддерживаемого полного потока. Статус SoundCloud — ' + policy,
  )
  let stale = false
  const failures = []
  for (const choice of choices) {
    try {
      // Keep parameters supplied by the format URL. Public requests use client_id.
      let data
      try {
        data = await api(choice.path)
      } catch (e) {
        if (
          e.status !== 404 ||
          choice.original ||
          !track.track_authorization ||
          new URL(choice.path, apiRoot).searchParams.has('track_authorization')
        )
          throw e
        data = await api(choice.path, { track_authorization: track.track_authorization })
      }
      const link = data.redirectUri || data.url
      if (!choice.original && preview(link)) throw Error('SoundCloud вернул ссылку на фрагмент')
      const blob = choice.hls
        ? await segments(link, signal, progress)
        : await (await media(link, signal)).blob()
      if (!blob.size) throw Error('Пустой файл')
      const ext =
        /^[a-z0-9]{2,5}$/i.test(choice.ext) &&
        /^(wav|mp3|aiff?|flac|ogg|opus|m4a|aac|alac|wma)$/i.test(choice.ext)
          ? choice.ext
          : 'bin'
      if (ext === 'm4a') return { blob: blob.slice(0, blob.size, 'audio/mp4'), ext }
      return { blob, ext }
    } catch (e) {
      if (signal.aborted || e.status === 429) throw e
      if (e.status === 404 && !choice.original) stale = true
      const name = choice.original
        ? 'Оригинал'
        : (choice.hls ? 'HLS ' : 'HTTP ') + choice.ext.toUpperCase()
      failures.push(name + ' — ' + e.message)
    }
  }
  if (refresh && stale && track.id) {
    const fresh = await api('tracks/' + track.id)
    if (fresh.id === track.id) return audio(fresh, api, signal, progress, false)
  }
  if (failures.length) throw Error([...new Set(failures)].join(' · '))
  throw unavailable
}
