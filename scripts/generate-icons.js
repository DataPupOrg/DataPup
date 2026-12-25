// Builds the app icons and installer images from their SVG sources.
// Run with "npm run icons" after changing one of the SVG files.
const fs = require('fs')
const path = require('path')
const sharp = require('sharp')

const ROOT = path.join(__dirname, '..')
const LOGO = path.join(ROOT, 'src/renderer/assets/logo.svg')
const ICONS = path.join(ROOT, 'build/icons')
const INSTALLER = path.join(ROOT, 'build/installer')

// Below this size the full drawing turns to mush, so a simpler one is used.
const SMALL_LOGO = path.join(ICONS, 'logo-small.svg')
const SMALL_LOGO_MAX = 32

// Apple's icon grid leaves a margin around the tile: 824 of 1024 pixels.
const MAC_TILE_RATIO = 824 / 1024

const ICNS_TYPES = [
  ['ic11', 32],
  ['ic12', 64],
  ['ic07', 128],
  ['ic13', 256],
  ['ic08', 256],
  ['ic14', 512],
  ['ic09', 512],
  ['ic10', 1024]
]

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

function render(svg, width) {
  return sharp(svg, { density: 1200 }).resize(width).png()
}

function renderLogo(size) {
  return render(size <= SMALL_LOGO_MAX ? SMALL_LOGO : LOGO, size).toBuffer()
}

async function renderMacLogo(size) {
  const tile = Math.round(size * MAC_TILE_RATIO)
  const margin = Math.floor((size - tile) / 2)
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite([{ input: await renderLogo(tile), left: margin, top: margin }])
    .png()
    .toBuffer()
}

// An ICNS file is an 8 byte header, then each PNG after its type and length.
async function buildIcns() {
  const entries = []
  for (const [type, size] of ICNS_TYPES) {
    const png = await renderMacLogo(size)
    entries.push(chunk(type, png))
  }
  return chunk('icns', Buffer.concat(entries))
}

function chunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type, 'ascii')
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}

// An ICO file is a 6 byte header, a 16 byte entry per image, then the PNG data.
async function buildIco() {
  const pngs = await Promise.all(ICO_SIZES.map(renderLogo))
  const header = Buffer.alloc(6 + 16 * pngs.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)

  let offset = header.length
  pngs.forEach((png, i) => {
    const entry = 6 + 16 * i
    header.writeUInt8(ICO_SIZES[i] % 256, entry) // 0 means 256
    header.writeUInt8(ICO_SIZES[i] % 256, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(png.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })

  return Buffer.concat([header, ...pngs])
}

// The Windows installer only takes BMP files. Rows run bottom to top in BGR
// order, each padded to a multiple of 4 bytes.
async function buildBmp(svg, width) {
  const { data, info } = await sharp(await render(svg, width).toBuffer())
    .flatten({ background: '#fff' })
    .raw()
    .toBuffer({ resolveWithObject: true })

  const rowLength = Math.ceil((width * 3) / 4) * 4
  const bmp = Buffer.alloc(54 + rowLength * info.height)
  bmp.write('BM', 'ascii')
  bmp.writeUInt32LE(bmp.length, 2)
  bmp.writeUInt32LE(54, 10)
  bmp.writeUInt32LE(40, 14)
  bmp.writeInt32LE(width, 18)
  bmp.writeInt32LE(info.height, 22)
  bmp.writeUInt16LE(1, 26)
  bmp.writeUInt16LE(24, 28)
  bmp.writeUInt32LE(rowLength * info.height, 34)

  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * info.channels
      const to = 54 + (info.height - 1 - y) * rowLength + x * 3
      bmp[to] = data[from + 2]
      bmp[to + 1] = data[from + 1]
      bmp[to + 2] = data[from]
    }
  }
  return bmp
}

async function main() {
  const background = path.join(INSTALLER, 'background.svg')

  const files = {
    [path.join(ICONS, 'icon.icns')]: await buildIcns(),
    [path.join(ICONS, 'icon.ico')]: await buildIco(),
    [path.join(ICONS, 'icon.png')]: await renderLogo(512),
    [path.join(INSTALLER, 'background.png')]: await render(background, 660).toBuffer(),
    [path.join(INSTALLER, 'background@2x.png')]: await render(background, 1320).toBuffer(),
    [path.join(INSTALLER, 'sidebar.bmp')]: await buildBmp(path.join(INSTALLER, 'sidebar.svg'), 164),
    [path.join(INSTALLER, 'header.bmp')]: await buildBmp(path.join(INSTALLER, 'header.svg'), 150)
  }

  for (const [file, data] of Object.entries(files)) {
    fs.writeFileSync(file, data)
    console.log(`Created ${path.relative(ROOT, file)}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
