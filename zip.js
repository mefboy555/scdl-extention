// ZIP STORE: audio is already compressed. Keep the payload in Blob storage.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
async function checksum(blob) {
  let crc = -1
  const reader = blob.stream().getReader()
  while (true) {
    const { value, done } = await reader.read()
    if (done) return ~crc
    for (const byte of value) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
  }
}
class Archive {
  body = []
  index = []
  offset = 0
  async add(name, blob) {
    const bytes = new TextEncoder().encode(name)
    if (this.offset + blob.size + 10000000 > 0xffffffff || this.index.length >= 65534)
      throw Error('Размер подборки превышает предел ZIP в 4 ГБ')
    const entry = new DataView(new ArrayBuffer(46 + bytes.length))
    const u16 = (i, n) => entry.setUint16(i, n, true)
    const u32 = (i, n) => entry.setUint32(i, n, true)
    u32(0, 0x02014b50)
    u16(4, 20)
    u16(6, 20)
    u16(8, 2048)
    u16(14, 33)
    u32(16, await checksum(blob))
    u32(20, blob.size)
    u32(24, blob.size)
    u16(28, bytes.length)
    u32(42, this.offset)
    new Uint8Array(entry.buffer, 46).set(bytes)
    const local = new Uint8Array(30 + bytes.length)
    local.set([80, 75, 3, 4])
    local.set(new Uint8Array(entry.buffer, 6, 26), 4)
    local.set(bytes, 30)
    this.body.push(local, blob)
    this.index.push(entry)
    this.offset += local.length + blob.size
  }
  finish() {
    const directory = new Blob(this.index)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, this.index.length, true)
    end.setUint16(10, this.index.length, true)
    end.setUint32(12, directory.size, true)
    end.setUint32(16, this.offset, true)
    return new Blob([...this.body, directory, end], { type: 'application/zip' })
  }
}
