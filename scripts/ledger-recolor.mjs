import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Replaces purple-hued hex colors in screen CSS with ledger variables.
// Leaves :root, --custom properties, @media print blocks, comments, strings and url() alone.

function hslOf(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let hue;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  return { h: hue, s: s * 100, l: l * 100 };
}

function variableFor(property, hex) {
  const { h, s, l } = hslOf(hex);
  if (h < 245 || h > 330 || s < 8) return null;
  const band = l >= 90 ? 0 : l >= 70 ? 1 : 2;
  if (/^(color|fill|stroke)$/.test(property)) {
    if (band < 2) return 'var(--text-secondary)';
    if (s >= 25) return 'var(--text-accent)';
    return l >= 40 ? 'var(--text-secondary)' : 'var(--text-strong)';
  }
  if (property.startsWith('background')) return ['var(--surface-tint)', 'var(--surface-tint-strong)', 'var(--accent)'][band];
  if (/^(border|outline)/.test(property)) {
    if (band === 2 && s >= 25) return 'var(--line-accent)';
    return ['var(--line-soft)', 'var(--line)', 'var(--line-strong)'][band];
  }
  return ['var(--line-soft)', 'var(--line)', 'var(--line-strong)'][band];
}

function recolorDeclaration(chunk, counter) {
  // Split out comments, quoted strings and url(...) so they are never touched.
  const parts = chunk.split(/(\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\((?:[^()]|\([^()]*\))*\))/i);
  const text = parts.filter((_, i) => i % 2 === 0).join('');
  const m = text.match(/^\s*([a-zA-Z-]+)\s*:/);
  if (!m || m[1].startsWith('--')) return chunk;
  const property = m[1].toLowerCase();
  return parts.map((part, i) => {
    if (i % 2 === 1) return part;
    return part.replace(/#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/g, hex => {
      const v = variableFor(property, hex);
      if (!v) return hex;
      counter.n++;
      return v;
    });
  }).join('');
}

export function recolorCss(css) {
  const counter = { n: 0 };
  const stack = []; // 'root' | 'print' | 'normal'
  let out = '', chunk = '';
  const skipping = () => stack.includes('root') || stack.includes('print');
  const flushChunk = isDeclaration => {
    out += isDeclaration && !skipping() ? recolorDeclaration(chunk, counter) : chunk;
    chunk = '';
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end === -1 ? css.length : end + 2;
      chunk += css.slice(i, stop);
      i = stop - 1;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      chunk += css.slice(i, j + 1);
      i = j;
    } else if (c === '(') {
      let depth = 1, j = i + 1;
      while (j < css.length && depth > 0) { if (css[j] === '(') depth++; else if (css[j] === ')') depth--; j++; }
      chunk += css.slice(i, j);
      i = j - 1;
    } else if (c === '{') {
      const header = chunk.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      stack.push(/^:root$/.test(header) ? 'root' : /^@media\s+print\b/i.test(header) ? 'print' : 'normal');
      flushChunk(false);
      out += c;
    } else if (c === ';' || c === '}') {
      flushChunk(true);
      out += c;
      if (c === '}') stack.pop();
    } else chunk += c;
  }
  flushChunk(false);
  return { css: out, replaced: counter.n };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const write = process.argv.includes('--write');
  const dir = new URL('../src/', import.meta.url);
  let total = 0;
  for (const name of readdirSync(dir).filter(n => n.endsWith('.css') && !/paper|print/i.test(n))) {
    const src = readFileSync(new URL(name, dir), 'utf8');
    const { css, replaced } = recolorCss(src);
    if (replaced) console.log(`${name}: ${replaced}`);
    total += replaced;
    if (write && css !== src) writeFileSync(new URL(name, dir), css);
  }
  console.log(`total: ${total}${write ? ' (written)' : ' (dry run)'}`);
}
