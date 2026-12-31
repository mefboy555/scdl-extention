// Normalize public page URLs only. API and media URLs need their query parameters.
function soundCloudPage(raw) {
  let page
  try {
    page = new URL(raw)
  } catch {
    return null
  }
  if (
    !/^https?:\/\/(?:(?:www|m)\.)?soundcloud\.com$/.test(page.origin) ||
    page.username ||
    page.password
  )
    return null
  const path = page.pathname.replace(/\/+$/, '')
  if (
    !/^\/[\w-]+(?:\/(?:sets\/)?[\w-]+)?$/.test(path) ||
    /^\/(discover|you|search|settings|charts|stations|stream|upload|pages|messages|tags|jobs|feed|library)(\/|$)/.test(
      path,
    )
  )
    return null
  const [, user, slug, set] = path.split('/')
  const tabs = [
    'tracks',
    'sets',
    'albums',
    'reposts',
    'likes',
    'followers',
    'following',
    'popular-tracks',
    'comments',
    'playlists',
  ]
  const author = !set && (!slug || tabs.includes(slug))
  return { user, slug, set, author, url: 'https://soundcloud.com' + (author ? '/' + user : path) }
}
