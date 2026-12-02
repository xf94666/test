// 最小 docx 文本抽取：读 zip 中央目录 → 解压 word/document.xml → 转成按行文本
// 零依赖，兼容 store（0）与 deflate（8）两种压缩方式
import zlib from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

function u16(buf, off) { return buf.readUInt16LE(off); }
function u32(buf, off) { return buf.readUInt32LE(off); }

function findEocd(buf) {
  const min = Math.max(0, buf.length - 66560); // 注释最长 65535
  for (let i = buf.length - 22; i >= min; i--) {
    if (u32(buf, i) === SIG_EOCD) return i;
  }
  return -1;
}

/** 从 docx 二进制里取出指定条目内容（默认 word/document.xml） */
export function readZipEntry(buf, want = 'word/document.xml') {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('不是有效的 docx（找不到 zip 结尾）');
  const count = u16(buf, eocd + 10);
  const cdOffset = u32(buf, eocd + 16);

  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (u32(buf, p) !== SIG_CENTRAL) break;
    const method = u16(buf, p + 10);
    const compSize = u32(buf, p + 20);
    const nameLen = u16(buf, p + 28);
    const extraLen = u16(buf, p + 30);
    const commentLen = u16(buf, p + 32);
    const localOff = u32(buf, p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    if (name === want) {
      if (u32(buf, localOff) !== SIG_LOCAL) throw new Error('zip 本地头损坏');
      const ln = u16(buf, localOff + 26);
      const le = u16(buf, localOff + 28);
      const start = localOff + 30 + ln + le;
      const raw = buf.slice(start, start + compSize);
      const out = method === 0 ? raw : zlib.inflateRawSync(raw);
      return out.toString('utf8');
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('docx 里没有 ' + want);
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** document.xml → 行数组（表格单元格用制表符分隔，段落换行） */
export function xmlToLines(xml) {
  let s = xml;
  s = s.replace(/<w:br[^>]*\/>/g, '\n');
  s = s.replace(/<w:tab[^>]*\/>/g, '\t');
  s = s.replace(/<w:cr[^>]*\/>/g, '\n');
  s = s.replace(/<\/w:tr>/g, '\n');
  s = s.replace(/<\/w:tc>/g, '\t');
  s = s.replace(/<\/w:p>/g, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  return s
    .split(/\r?\n/)
    .map((l) => l.replace(/\t+/g, '\t').trim())
    .filter((l) => l.length > 0);
}

export function docxToLines(fileBuf) {
  return xmlToLines(readZipEntry(fileBuf, 'word/document.xml'));
}
