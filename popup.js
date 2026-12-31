const $ = (selector) => document.querySelector(selector)
$('#close').onclick = () => window.close()
const go = $('#go')
go.onclick = () => browser.tabs.create({ url: 'https://soundcloud.com/' })

async function init() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  const page = new URL(tab.url)
  const parsed = soundCloudPage(tab.url)
  if (!parsed) return
  const { user, slug, set, author, url } = parsed
  const label = author ? 'Скачать треки автора' : set ? 'Скачать плейлист' : 'Скачать трек'
  const [info] = await browser.tabs.executeScript(tab.id, { file: '/tab.js' })
  if (info?.path !== page.pathname) throw Error('Страница изменилась. Откройте расширение снова.')
  $('h1').textContent = info.title || (set || slug || user).replaceAll('-', ' ')
  $('#artist').textContent = author ? 'Все открытые треки' : info.artist || user
  let revision = 0
  async function showCover(paths) {
    if (!paths.length) return
    const token = ++revision
    for (const src of paths) {
      const image = new Image()
      image.alt = 'Обложка'
      image.src = src
      try {
        await image.decode()
      } catch {
        continue
      }
      if (token === revision) $('#art').replaceChildren(image)
      return
    }
  }
  const visible = info.cover?.match(/^url\(["']?([^"')]+)/)?.[1] || info.cover
  showCover([...artworkUrls({ artwork_url: visible }), ...artworkUrls({ artwork_url: info.og })])
  if (info.client) {
    apiClient(info.client)('resolve', { url })
      .then((item) => {
        $('h1').textContent = item.title || item.username || $('h1').textContent
        if (item.user?.username) $('#artist').textContent = item.user.username
        return showCover(artworkUrls(item))
      })
      .catch(() => {}) // Keep the page preview when the API is unavailable.
  }
  function status(job) {
    if (job.pending) return job.progress
    if (job.url === url) {
      if (job.error) return job.error
      if (job.file) return [job.count, 'Сохранено в ' + job.file].filter(Boolean).join(' · ')
    }
    return author || set ? 'Один ZIP-архив · Выбор папки в конце' : 'Выберите папку после нажатия'
  }
  let timer
  async function update(action) {
    clearTimeout(timer)
    go.disabled = true
    const job = await browser.runtime.sendMessage({ action, url, client: info.client })
    const saving = job.pending && job.saving
    go.disabled = !!saving
    $('#go span').textContent = saving ? 'Сохранение…' : job.pending ? 'Отменить загрузку' : label
    $('#status').textContent = status(job)
    go.onclick = () => update(job.pending ? 'cancel' : 'download')
    if (job.pending) timer = setTimeout(() => update('status'), 500)
    else await browser.browserAction.setBadgeText({ text: '' })
  }
  await update('status')
}
init().catch((error) => {
  go.disabled = true
  $('#status').textContent = error.message
})
