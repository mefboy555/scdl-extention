const apiRoot = 'https://api-v2.soundcloud.com/'
async function request(url, signal, stage) {
  const res = await fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
  if (res.status === 429)
    throw Object.assign(Error('Лимит SoundCloud. Повторите позже.'), { status: 429 })
  if (!res.ok)
    throw Object.assign(Error('Ошибка ' + res.status + ' · ' + stage), { status: res.status })
  return res
}

function requestStage(path, page) {
  if (path === '/resolve') return 'поиск страницы ' + page
  if (path.startsWith('/users/')) return 'список треков автора'
  if (path.endsWith('/download')) return 'запрос оригинала'
  if (path.startsWith('/tracks/')) return 'данные трека'
  return 'получение ссылки на поток'
}

function apiClient(client, signal) {
  return async (path, params = {}) => {
    const url = new URL(path, apiRoot)
    if (url.origin + '/' !== apiRoot) throw Error('Неизвестный адрес API')
    for (const [key, value] of Object.entries({ ...params, client_id: client }))
      url.searchParams.set(key, value)
    const stage = requestStage(url.pathname, params.url)
    return (await request(url, signal, stage)).json()
  }
}

// Pick the track artwork before any playlist image or account avatar.
function artworkUrls(item) {
  const paths = []
  for (const raw of [
    item.artwork_url,
    item.tracks?.[0]?.artwork_url,
    item.avatar_url,
    item.user?.avatar_url,
  ]) {
    if (!raw) continue
    try {
      const url = new URL(raw)
      if (
        url.protocol !== 'https:' ||
        !url.hostname.endsWith('.sndcdn.com') ||
        url.username ||
        url.password
      )
        continue
      paths.push(url.href.replace(/-large(?=\.)/, '-t500x500'), url.href)
      break
    } catch {}
  }
  return [...new Set(paths)]
}
