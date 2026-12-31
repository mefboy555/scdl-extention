const art = document.querySelector('#art')
const disc = document.createElement('canvas')
disc.width = disc.height = 672
const ink = disc.getContext('2d')
ink.translate(336, 336)
ink.fillStyle = '#111'
ink.fillRect(-336, -336, 672, 672)
function ring(radius, color, width) {
  ink.beginPath()
  ink.arc(0, 0, radius, 0, Math.PI * 2)
  ink.strokeStyle = color
  ink.lineWidth = width
  ink.stroke()
}
const shine = ink.createConicGradient(-0.64, 0, 0)
for (let i = 0; i < 2; i++) {
  for (const [angle, light] of [
    [0, 12],
    [0.08, 23],
    [0.16, 96],
    [0.21, 55],
    [0.34, 14],
    [0.5, 12],
  ])
    shine.addColorStop(i * 0.5 + angle, 'rgb(' + [light, light, light] + ')')
}
ring(211, shine, 213)
for (let r = 124; r < 312; r += 2.6) ring(r, '#0008', 1 + Math.sin(r * 0.14) * 0.45)
ring(318, '#ffffff50', 2)
ring(115, '#0009', 7)
ring(56, '#ededeb', 96)
ring(88, '#999', 1)
ring(8, '#777', 1)
ink.fillStyle = '#111'
for (let i = -3; i <= 3; i++) {
  const h = [9, 20, 30, 13, 22, 18, 8][i + 3]
  ink.fillRect(i * 10 - 3, -48 - h / 2, 6, h)
}
art.append(disc)

// Sample the actual sleeve through nested capsule contours. The thicker
// perimeter bends the image more sharply than the centre of the lens.
const lens = document.querySelector('#go canvas')
function renderLens() {
  const source = art.firstElementChild
  const button = lens.parentElement
  const w = (lens.width = button.offsetWidth * 2),
    h = (lens.height = button.offsetHeight * 2)
  const x = button.offsetLeft * 2,
    y = button.offsetTop * 2
  const ctx = lens.getContext('2d')
  const width = source.naturalWidth || source.width,
    height = source.naturalHeight || source.height
  const side = Math.min(width, height)
  const scale = side / (art.offsetWidth * 2)
  const ox = (width - side) / 2,
    oy = (height - side) / 2
  for (let i = 0; i <= 18; i++) {
    const t = 1 - i / 18
    const bend = 26 * t * t * t - 6
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(i, i, w - 2 * i, h - 2 * i, h / 2 - i)
    ctx.clip()
    ctx.filter = 'blur(' + (1 + 5 * (1 - t)) + 'px)'
    ctx.drawImage(
      source,
      ox + (x + bend) * scale,
      oy + (y + bend) * scale,
      (w - 2 * bend) * scale,
      (h - 2 * bend) * scale,
      0,
      0,
      w,
      h,
    )
    ctx.restore()
  }
}
new MutationObserver(renderLens).observe(art, { childList: true })
renderLens()
for (const button of document.querySelectorAll('button')) {
  button.onpointermove = (e) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const box = button.getBoundingClientRect()
    button.style.setProperty('--x', e.clientX - box.x + 'px')
    button.style.setProperty('--y', e.clientY - box.y + 'px')
  }
  button.onpointerleave = () => button.removeAttribute('style')
}
