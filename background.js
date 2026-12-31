let job = {},
  controller
function clean(text) {
  return (
    Array.from(text.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim())
      .slice(0, 90)
      .join('')
      .replace(/^[. ]+|[. ]+$/g, '') || 'SoundCloud'
  )
}
function badge(text) {
  browser.browserAction.setBadgeText({ text })
}
async function save(blob, filename) {
  const url = URL.createObjectURL(blob)
  try {
    job.saving = true
    job.progress = 'Выберите место сохранения'
    const id = await browser.downloads.download({ url, filename, saveAs: true })
    return await new Promise((resolve, reject) => {
      function check(item) {
        if (item?.state === 'in_progress') return
        browser.downloads.onChanged.removeListener(change)
        if (item?.state === 'complete') resolve(item.filename)
        else reject(Error('Загрузка прервана'))
      }
      function change(event) {
        if (event.id === id && event.state)
          browser.downloads.search({ id }).then(
            ([item]) => check(item),
            () => check(null),
          )
      }
      browser.downloads.onChanged.addListener(change)
      change({ id, state: true })
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}
async function start(url, client, signal) {
  url = soundCloudPage(url)?.url
  if (!url || !/^[a-zA-Z0-9_-]{10,100}$/.test(client || ''))
    throw Error('Обновите страницу SoundCloud и дождитесь её загрузки')
  const api = apiClient(client, signal)
  const item = await api('resolve', { url })
  const tracks = await listTracks(item, api)
  if (!tracks.length) throw Error('Нет открытых треков')
  const batch = item.kind !== 'track'
  const zip = new Archive(),
    failed = []
  let lastError
  for (const [i, entry] of tracks.entries()) {
    const progress = (p) =>
      (job.progress =
        (batch ? 'Трек ' + (i + 1) + ' из ' + tracks.length : 'Загрузка') +
        (p === undefined ? '' : ' · ' + p + '%'))
    progress()
    let track = entry,
      result
    try {
      if (!track?.media && track?.id) track = await api('tracks/' + track.id)
      if (!track?.id) throw Error('Нет доступа')
      result = await audio(track, api, signal, progress)
      if (result.ext.toLowerCase() === 'm4a') result.blob = await tagM4a(result.blob, track, signal)
    } catch (e) {
      if (!batch || signal.aborted) throw e
      lastError = e
      failed.push(i + 1 + '. ' + (track?.title || entry?.id || 'Трек') + ' — ' + e.message)
      if (e.status === 429) {
        failed.push('Осталось без обработки — ' + (tracks.length - i - 1))
        break
      }
      continue
    }
    const filename =
      clean([track.user?.username, track.title].filter(Boolean).join(' - ')) + '.' + result.ext
    if (!batch) return save(result.blob, filename)
    await zip.add(String(i + 1).padStart(3, '0') + ' ' + filename, result.blob)
    signal.throwIfAborted()
  }
  if (!zip.index.length) throw lastError
  job.count = zip.index.length + ' из ' + tracks.length
  if (failed.length) await zip.add('Пропущенные треки.txt', new Blob([failed.join('\n')]))
  return save(zip.finish(), clean(item.title || item.username) + '.zip')
}
browser.runtime.onMessage.addListener(({ action, url, client }) => {
  if (action === 'cancel' && job.pending) controller.abort()
  if (action === 'download' && !job.pending) {
    controller = new AbortController()
    job = { url, pending: true, progress: 'Получаю список треков…' }
    badge('…')
    start(url, client, controller.signal)
      .then((file) => {
        job.file = file
      })
      .catch((e) => {
        job.error =
          controller.signal.aborted || /cancel/i.test(e.message) ? 'Загрузка отменена' : e.message
      })
      .finally(() => {
        job.saving = false
        job.pending = false
        badge(job.error ? '!' : '✓')
      })
  }
  return Promise.resolve(job)
})
