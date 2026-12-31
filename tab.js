;(() => {
  const title = document.querySelector('.profileHeaderInfo__userName, .soundTitle__title')
  const cover = document.querySelector(
    '.profileHeader .image__full, .fullHero__artwork .image__full',
  )
  const client = performance
    .getEntriesByType('resource')
    .reverse()
    .filter((entry) => entry.name.startsWith('https://api-v2.soundcloud.com/'))
    .map((entry) => new URL(entry.name).searchParams.get('client_id'))
    .find(Boolean)
  return {
    client,
    path: location.pathname,
    title: title?.innerText,
    artist: document.querySelector('.soundTitle__username')?.innerText,
    cover: cover?.currentSrc || (cover && getComputedStyle(cover).backgroundImage),
    og: document.querySelector('meta[property="og:image"]')?.content,
  }
})()
