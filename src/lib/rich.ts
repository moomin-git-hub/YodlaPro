import DOMPurify from 'dompurify';
import katex from 'katex';

/** Card text can be legacy plain/markdown-ish text or HTML from the rich editor. */
export const isHtml = (s: string) => /<\/?(b|i|u|s|strong|em|p|div|br|h[1-6]|ul|ol|li|sub|sup|span|code|pre|a|img|mark|font)\b|&(nbsp|amp|lt|gt|quot|#\d+);/i.test(s);

/**
 * Normalises an editor value before saving: the contenteditable leaves `&nbsp;` for typed spaces and
 * trailing `<br>`/empty blocks. A value without real markup is stored as clean plain text ("olma", not "olma&nbsp;").
 */
export function cleanRich(s: string): string {
  if (!s) return '';
  let h = s.replace(/\u200b/g, '').replace(/<(code|sub|sup)><\/\1>/g, '').replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/(<div>\s*<br\s*\/?>\s*<\/div>|<p>\s*<br\s*\/?>\s*<\/p>|<br\s*\/?>|\s)+$/gi, '')
    .replace(/^(<div>\s*<br\s*\/?>\s*<\/div>|<br\s*\/?>|\s)+/gi, '')
    .trim();
  if (!/<[a-z][^>]*>/i.test(h)) {
    const plain = h.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    if (!isHtml(plain)) return plain; // typed "<b>" literally? keep it escaped as HTML
  }
  return h;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Legacy plain text → HTML (keeps **bold**, *italic*, `code`, ``` fences, links, newlines). */
function plainToHtml(s: string) {
  let h = esc(s);
  h = h.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, _l, c) => `<pre><code>${c.replace(/\n$/, '')}</code></pre>`);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`\n]+)`/g, '<code>$1</code>');
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return h.replace(/\n/g, '<br>');
}

/** Cloze: {{c1::answer::hint}} → hidden on the front for the target number, highlighted on the back. */
export const CLOZE = /\{\{c(\d+)::([\s\S]+?)(?:::([\s\S]+?))?\}\}/g;
export const clozeIndices = (s: string) => [...new Set([...s.matchAll(CLOZE)].map((m) => +m[1]))].sort((a, b) => a - b);
export function clozeHtml(s: string, idx: number, revealed: boolean) {
  return s.replace(CLOZE, (_m, n, ans, hint) => (+n !== idx ? ans : revealed ? `<span class="cloze-a">${ans}</span>` : `<span class="cloze-q">[${hint ?? '…'}]</span>`));
}
export const clozePlain = (s: string) => s.replace(CLOZE, (_m, _n, a) => a);

function renderMath(html: string) {
  // $$display$$, $inline$, \( \), \[ \]
  return html
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => safeTex(a ?? b, true))
    .replace(/\$([^$\n<]+?)\$|\\\(([\s\S]+?)\\\)/g, (_, a, b) => safeTex(a ?? b, false));
}
function safeTex(tex: string, display: boolean) {
  const t = tex.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  try { return katex.renderToString(t, { displayMode: display, throwOnError: false, output: 'html' }); } catch { return esc(tex); }
}

const OWN_CLASSES = new Set(['cloze-q', 'cloze-a']);
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (n) => {
    if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
    // foreign classes (e.g. "hidden", "fixed") would clash with the app's CSS: keep only our own
    const cls = n.getAttribute?.('class');
    if (cls != null) { const keep = cls.split(/\s+/).filter((c) => OWN_CLASSES.has(c)); if (keep.length) n.setAttribute('class', keep.join(' ')); else n.removeAttribute('class'); }
    // inline styles: only colours / text alignment survive (no position, size, fonts…)
    const st = (n as HTMLElement).style;
    if (st && n.getAttribute('style') != null) {
      const keep = ['color', 'background-color', 'text-align'].map((k) => [k, st.getPropertyValue(k)] as const).filter(([, v]) => v && !/url\(/i.test(v));
      if (keep.length) n.setAttribute('style', keep.map(([k, v]) => `${k}: ${v}`).join('; ')); else n.removeAttribute('style');
    }
  });
}

export function sanitize(html: string) {
  hook();
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'p', 'div', 'br', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'sub', 'sup', 'span', 'code', 'pre', 'a', 'img', 'mark', 'font', 'blockquote', 'hr'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'style', 'color', 'class', 'target', 'rel'],
    ALLOWED_URI_REGEXP: /^(?:https?:|data:image\/(?:png|jpe?g|webp|gif);|blob:|\/)/i,
  });
}

/**
 * Cleans HTML pasted from other apps (Google Docs, Word, web pages) into editor-friendly markup:
 * visual bold / italic / underline / strike from inline styles become tags, Google Docs' fake <b> wrapper is dropped,
 * headings become h3, tables become lines, every other attribute / wrapper (span, font, classes…) goes away.
 */
export function cleanPaste(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = document.createElement('div');
  const BLOCK = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'TR', 'TABLE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER']);
  const walk = (src: Node, dst: Node) => {
    for (const ch of [...src.childNodes]) {
      if (ch.nodeType === Node.TEXT_NODE) { dst.appendChild(document.createTextNode(ch.textContent ?? '')); continue; }
      if (ch.nodeType !== Node.ELEMENT_NODE) continue;
      const el = ch as HTMLElement, tag = el.tagName;
      if (['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'svg', 'SVG', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) continue;
      const st = el.style, fw = st?.fontWeight;
      const fakeBold = (tag === 'B' || tag === 'STRONG') && (fw === 'normal' || (+fw > 0 && +fw < 600));
      let node: Node = dst;
      const wrap = (t: string) => { const n = document.createElement(t); node.appendChild(n); node = n; };
      if (tag === 'BR') { dst.appendChild(document.createElement('br')); continue; }
      if (tag === 'IMG') { const src2 = el.getAttribute('src') ?? ''; if (/^(https?:|data:image\/)/i.test(src2)) { const i = document.createElement('img'); i.setAttribute('src', src2); dst.appendChild(i); } continue; }
      if (tag === 'HR') { dst.appendChild(document.createElement('hr')); continue; }
      if (/^H[1-6]$/.test(tag)) wrap('h3');
      else if (tag === 'UL' || tag === 'OL' || tag === 'LI' || tag === 'PRE' || tag === 'BLOCKQUOTE' || tag === 'SUB' || tag === 'SUP' || tag === 'CODE') wrap(tag.toLowerCase());
      else if (tag === 'A' && /^https?:/i.test(el.getAttribute('href') ?? '')) { wrap('a'); (node as HTMLElement).setAttribute('href', el.getAttribute('href')!); }
      else if (BLOCK.has(tag) || tag === 'TD' || tag === 'TH') wrap('div');
      if (((tag === 'B' || tag === 'STRONG') && !fakeBold) || (fw && (fw === 'bold' || +fw >= 600) && tag !== 'B' && tag !== 'STRONG' && !/^H[1-6]$/.test(tag))) wrap('b');
      if (tag === 'I' || tag === 'EM' || st?.fontStyle === 'italic') wrap('i');
      if (tag === 'U' || /underline/.test(st?.textDecoration ?? '') || /underline/.test(st?.textDecorationLine ?? '')) wrap('u');
      if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || /line-through/.test(st?.textDecoration ?? '') || /line-through/.test(st?.textDecorationLine ?? '')) wrap('s');
      if (tag === 'MARK') wrap('mark');
      walk(el, node);
      if (tag === 'TD' || tag === 'TH') (node as HTMLElement).append(' ');
    }
  };
  walk(doc.body, out);
  // unwrap divs that only hold one block, drop empty inline tags
  out.querySelectorAll('b,i,u,s,a,sub,sup,code,mark').forEach((n) => { if (!n.textContent && !n.querySelector('img')) n.remove(); });
  // a <div> that only wraps blocks (Google Docs / web wrappers) is unwrapped; empty ones go
  [...out.querySelectorAll('div')].reverse().forEach((d) => {
    const only = [...d.childNodes].every((c) => (c.nodeType === Node.TEXT_NODE && !c.textContent!.trim()) || (c.nodeType === Node.ELEMENT_NODE && /^(DIV|UL|OL|H3|PRE|BLOCKQUOTE|HR)$/.test((c as Element).tagName)));
    if (only) d.replaceWith(...[...d.childNodes].filter((c) => c.nodeType === Node.ELEMENT_NODE));
  });
  let h = out.innerHTML;
  h = h.replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
  return sanitize(h);
}

/** Final HTML for display: sanitize → math. KaTeX output is generated by us, so it's added after sanitizing. */
export function toDisplayHtml(s: string) {
  if (!s) return '';
  return renderMath(sanitize(isHtml(s) ? s : plainToHtml(s)));
}

/** One-line plain preview for lists, search and TTS. */
export function plainText(s: string) {
  if (!s) return '';
  if (!isHtml(s)) return clozePlain(s);
  const d = document.createElement('div');
  d.innerHTML = sanitize(s.replace(/<(br|\/p|\/div|\/li|\/h\d)>/gi, ' $&'));
  return clozePlain(d.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export const isBlank = (s: string) => !plainText(s).trim() && !/<img/i.test(s);
