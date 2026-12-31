// Shared by the site build (Node) and the writing tool (browser).
// Because both use this file, what a contributor previews is what gets published.
import { Marked, Parser } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js/lib/common';

/* ── Small helpers ─────────────────────────────────────────────────────── */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const slugify = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');

// For addresses and file names: plain ASCII, so links survive being copied around
export const fileSlug = s => slugify(slugify(s).replace(/[^\x00-\x7f]+/g, '-'));

export const formatDate = iso => {
    const d = new Date(`${iso}T00:00:00Z`);
    return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const isVideo = name => /\.(mp4|webm)$/i.test(name);
const isRemote = url => /^https?:\/\//i.test(url);
const safeLink = url => /^(https?:|mailto:|#|\/|\.{1,2}\/|[\w-]+(\/|\.|$))/i.test(url) && !/^\s*(javascript|data|vbscript):/i.test(url);

/* ── post.md: a short header between --- lines, then Markdown ──────────── */
export const FIELDS = ['title', 'section', 'date', 'authors', 'topics', 'summary', 'cover', 'coverAlt', 'paper', 'code', 'demo', 'draft'];

export function parsePost(source) {
    const src = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
    const meta = {};
    if (m) for (const line of m[1].split('\n')) {
        const kv = line.match(/^(\w+):\s*(.*)$/);
        if (!kv) continue;
        try { meta[kv[1]] = JSON.parse(kv[2]); } catch { meta[kv[1]] = kv[2].trim(); }
    }
    for (const k of ['authors', 'topics']) {
        if (!Array.isArray(meta[k])) meta[k] = String(meta[k] ?? '').replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);
    }
    return { meta, body: m ? src.slice(m[0].length).replace(/^\n+/, '') : src };
}

export function serializePost(meta, body) {
    const head = FIELDS.filter(k => meta[k] != null && meta[k] !== '' && meta[k] !== false && meta[k].length !== 0)
        .map(k => `${k}: ${JSON.stringify(meta[k])}`);
    return `---\n${head.join('\n')}\n---\n\n${body.trim()}\n`;
}

/* ── Math ──────────────────────────────────────────────────────────────── */
const ENV = 'equation|align|gather|alignat|multline';
const BLOCK_MATH = new RegExp(
    String.raw`^ {0,3}(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{((?:${ENV})\*?)\}[\s\S]+?\\end\{\4\}))[ \t]*(?:\n+|$)`);
const INLINE_MATH = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?![\s$])((?:\\.|[^\\$\n]|\n(?!\s*\n))+?)(?<!\s)\$(?!\d))/;

// "$5 and then $x$": a dollar amount followed by ordinary words isn't an equation
const isMoney = tex => /^\d[\d.,]*(?![\d.,])[^\\]*\s[A-Za-z]{2,}[^\\]*$/.test(tex);

let ctx; // state for the render in progress

function renderMath(tex, displayMode) {
    const refs = tex.replace(/\\(?:eq)?ref\{([^}]+)\}/g, (_, id) => `\\text{(${ctx.labels.get(id) ?? '?'})}`);
    const key = `${displayMode}${refs}`;
    const definesMacro = /\\(?:g?def|(?:re|provide)?newcommand|let)\b/.test(refs);
    if (!definesMacro && ctx.cache.has(key)) return ctx.cache.get(key);
    try {
        const html = katex.renderToString(refs, { displayMode, macros: ctx.macros, globalGroup: true, throwOnError: true, strict: false });
        if (!definesMacro) ctx.cache.set(key, html);
        return html;
    } catch (e) {
        const message = String(e.message).replace(/^KaTeX parse error:\s*/, '').replace(/[\u0332]/g, '');
        ctx.issues.push({ level: 'error', line: ctx.line, message: `Equation doesn't compile: ${message}` });
        return `<code class="math-error" title="${esc(message)}">${esc(tex.trim())}</code>`;
    }
}

// Turn \label{x} into a number, and stop KaTeX numbering everything else.
function numberEquations(token) {
    token.ids = [];
    token.tex = token.tex.replace(new RegExp(String.raw`\\(begin|end)\{(${ENV})\*?\}`, 'g'),
        (_, side, env) => `\\${side}{${env === 'multline' ? 'gather' : env}*}`);
    token.tex = token.tex.replace(/(?:\\tag\{([^}]*)\}\s*)?\\label\{([^}]+)\}(?:\s*\\tag\{([^}]*)\})?/g, (_, before, id, after) => {
        const tag = before ?? after ?? String(++ctx.equations);
        ctx.labels.set(id, tag);
        token.ids.push(id);
        return `\\tag{${tag}}`;
    });
}

const mathBlock = {
    name: 'mathBlock', level: 'block',
    start(src) { const m = src.match(/\n {0,3}(?=\$\$|\\\[|\\begin\{)/); return m ? m.index + m[0].length : undefined; },
    tokenizer(src) {
        const m = BLOCK_MATH.exec(src);
        if (m) return { type: 'mathBlock', raw: m[0], tex: m[1] ?? m[2] ?? m[3] };
    },
    renderer(token) {
        const html = renderMath(token.tex, true);
        // A block that only defines macros has nothing to show.
        if (/^\s*(\\(g?def|(re|provide)?newcommand)\b[\s\S]*)$/.test(token.tex) && !/<mi|<mn|<mo/.test(html)) return '';
        const [first, ...rest] = token.ids ?? [];
        ctx.displayMath++;
        return `<div class="equation"${first ? ` id="eq-${esc(slugify(first))}"` : ''}>${rest.map(id => `<span id="eq-${esc(slugify(id))}"></span>`).join('')}${html}</div>\n`;
    },
};

const mathInline = {
    name: 'mathInline', level: 'inline',
    start(src) { const i = src.search(/\$|\\\(|\\\[/); return i < 0 ? undefined : i; },
    tokenizer(src) {
        const m = INLINE_MATH.exec(src);
        if (m && !(m[4] && isMoney(m[4]))) return { type: 'mathInline', raw: m[0], tex: m[1] ?? m[2] ?? m[3] ?? m[4], display: m[1] != null || m[2] != null };
    },
    renderer(token) { return renderMath(token.tex, token.display); },
};

const equationRef = {
    name: 'equationRef', level: 'inline',
    start(src) { const i = src.search(/\\(?:eq)?ref\{/); return i < 0 ? undefined : i; },
    tokenizer(src) {
        const m = /^\\(?:eq)?ref\{([^}\n]+)\}/.exec(src);
        if (m) return { type: 'equationRef', raw: m[0], id: m[1] };
    },
    renderer({ id }) {
        const n = ctx.labels.get(id);
        if (n == null) {
            ctx.issues.push({ level: 'warn', line: ctx.line, message: `\\eqref{${id}} doesn't match any \\label in this post` });
            return `<code class="math-error">(${esc(id)}?)</code>`;
        }
        return `<a href="#eq-${esc(slugify(id))}">(${esc(n)})</a>`;
    },
};

/* ── Images, GIFs and video ────────────────────────────────────────────── */
// ![what it shows](images/name.gif "Caption, may contain $math$"){width=60}
// Images on consecutive lines sit side by side.
const FIGURE_LINE = /^ {0,3}!\[((?:\\.|[^\]\\])*)\]\(\s*([^\s)]+)(?:\s+"([^\n]*)")?\s*\)(?:\{\s*width\s*=\s*(\d+)%?\s*\})?[ \t]*(?:\n|$)/;

function resolveAsset(name) {
    if (isRemote(name)) {
        ctx.issues.push({ level: 'warn', line: ctx.line, message: `"${name.slice(0, 60)}" is hosted on another site and can disappear. Add the file to the post instead` });
        return { url: name };
    }
    const found = ctx.asset(decodeURI(name));
    if (!found) ctx.issues.push({ level: 'error', line: ctx.line, message: `"${name}" is missing. Add the file or remove the line that uses it` });
    return found ?? { url: name, missing: true };
}

function media(src, alt) {
    const { url, width, height, missing } = resolveAsset(src);
    const size = width ? ` width="${width}" height="${height}"` : '';
    if (missing) return `<span class="missing-image">Missing file: ${esc(src)}</span>`;
    if (!alt.trim()) ctx.issues.push({ level: 'warn', line: ctx.line, message: `Describe "${src.split('/').pop()}" between the square brackets, for readers who can't see it` });
    return isVideo(src)
        ? `<video src="${esc(url)}"${size} aria-label="${esc(alt)}" autoplay loop muted playsinline controls></video>`
        : `<img src="${esc(url)}"${size} alt="${esc(alt)}" loading="lazy" decoding="async">`;
}

const figure = {
    name: 'figure', level: 'block',
    start(src) { const m = src.match(/\n {0,3}(?=!\[)/); return m ? m.index + m[0].length : undefined; },
    tokenizer(src) {
        const items = [];
        let raw = '', rest = src, m;
        while ((m = FIGURE_LINE.exec(rest))) {
            items.push({ alt: m[1].replace(/\\(.)/g, '$1'), src: m[2], width: m[4], caption: m[3] ? this.lexer.inlineTokens(m[3]) : null });
            raw += m[0]; rest = rest.slice(m[0].length);
        }
        if (items.length) return { type: 'figure', raw, items };
    },
    renderer({ items }) {
        const figs = items.map(it => {
            const style = it.width && items.length === 1 ? ` style="--w:${Math.min(100, Math.max(10, it.width))}%"` : '';
            const caption = it.caption ? `<figcaption>${this.parser.parseInline(it.caption)}</figcaption>` : '';
            return `<figure${style}>${media(it.src, it.alt)}${caption}</figure>`;
        });
        return figs.length > 1 ? `<div class="figure-row">${figs.join('')}</div>\n` : `${figs[0]}\n`;
    },
};

const youtube = {
    name: 'youtube', level: 'block',
    tokenizer(src) {
        const m = /^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})\S*[ \t]*(?:\n|$)/.exec(src);
        if (m) return { type: 'youtube', raw: m[0], id: m[1] };
    },
    renderer: ({ id }) => `<div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" loading="lazy" allowfullscreen></iframe></div>\n`,
};

/* ── Theorem-style blocks: > [!THEOREM] Optional title ─────────────────── */
export const CALLOUTS = ['Definition', 'Theorem', 'Lemma', 'Corollary', 'Proof', 'Example', 'Note', 'Warning'];

const callout = {
    name: 'callout', level: 'block',
    start(src) { const m = src.match(/\n {0,3}(?=> ?\[!)/); return m ? m.index + m[0].length : undefined; },
    tokenizer(src) {
        const m = /^ {0,3}> ?\[!(\w+)\][ \t]*([^\n]*)(?:\n|$)((?: {0,3}>[^\n]*(?:\n|$))*)/.exec(src);
        const kind = m && CALLOUTS.find(k => k.toLowerCase() === m[1].toLowerCase());
        if (!kind) return;
        return {
            type: 'callout', raw: m[0], kind,
            title: m[2] ? this.lexer.inlineTokens(m[2].trim()) : null,
            tokens: this.lexer.blockTokens(m[3].replace(/^ {0,3}> ?/gm, ''), []),
        };
    },
    renderer(t) {
        const title = t.title ? ` <span>${this.parser.parseInline(t.title)}</span>` : '';
        return `<div class="callout callout-${t.kind.toLowerCase()}"><p class="callout-title">${t.kind}${title}</p>${this.parser.parse(t.tokens)}</div>\n`;
    },
};

/* ── Footnotes and references: text[^1] … [^1]: The note ───────────────── */
const footnoteDef = {
    name: 'footnoteDef', level: 'block',
    tokenizer(src) {
        const m = /^\[\^([\w-]+)\]:[ \t]*([^\n]*(?:\n(?!\s*\n|\[\^)[^\n]+)*)(?:\n+|$)/.exec(src);
        if (m) return { type: 'footnoteDef', raw: m[0], id: m[1], tokens: this.lexer.inlineTokens(m[2]) };
    },
    renderer: () => '',
};
const footnoteRef = {
    name: 'footnoteRef', level: 'inline',
    start(src) { const i = src.indexOf('[^'); return i < 0 ? undefined : i; },
    tokenizer(src) {
        const m = /^\[\^([\w-]+)\]/.exec(src);
        if (m) return { type: 'footnoteRef', raw: m[0], id: m[1] };
    },
    renderer({ id }) {
        if (!ctx.notes.has(id)) {
            ctx.issues.push({ level: 'warn', line: ctx.line, message: `Footnote [^${id}] has no text. Add a line starting with [^${id}]:` });
            return `<sup>[${esc(id)}?]</sup>`;
        }
        let n = ctx.noteOrder.indexOf(id) + 1;
        const firstUse = !n;
        if (firstUse) n = ctx.noteOrder.push(id);
        return `<sup><a href="#note-${n}"${firstUse ? ` id="note-ref-${n}"` : ''} aria-label="Footnote ${n}">${n}</a></sup>`;
    },
};

/* ── Markdown setup ────────────────────────────────────────────────────── */
const HTML_ALLOWED = /&lt;(\/?(?:sub|sup|kbd|mark|br|details|summary)\s*\/?)&gt;/gi;

const marked = new Marked({
    gfm: true,
    extensions: [mathBlock, mathInline, equationRef, figure, youtube, callout, footnoteDef, footnoteRef],
    hooks: {
        // Keep * and _ inside equations from being read as bold or italics.
        emStrongMask(src) {
            let out = '';
            for (let i = 0; i < src.length;) {
                const m = src[i] === '\\' || src[i] === '$' ? INLINE_MATH.exec(src.slice(i)) : null;
                const math = m && !(m[4] && isMoney(m[4]));
                const step = math ? m[0].length : src[i] === '\\' ? 2 : 1;
                out += math ? 'a'.repeat(step) : src.slice(i, i + step);
                i += step;
            }
            return out;
        },
    },
    renderer: {
        heading({ tokens, depth, text }) {
            const level = Math.min(4, Math.max(2, depth));
            const html = this.parser.parseInline(tokens);
            const base = slugify(text.replace(/[$\\{}]/g, ' ')) || 'section';
            let id = base;
            for (let i = 2; ctx.ids.has(id); i++) id = `${base}-${i}`;
            ctx.ids.add(id);
            if (level < 4) ctx.toc.push({ level, id, html: html.replace(/<\/?a\b[^>]*>|<sup>.*?<\/sup>/g, ''), text });
            return `<h${level} id="${id}">${html}</h${level}>\n`;
        },
        code({ text, lang }) {
            const name = (lang || '').trim().split(/\s/)[0];
            if (name === 'math') { ctx.displayMath++; return `<div class="equation">${renderMath(text, true)}</div>\n`; }
            const code = hljs.getLanguage(name) ? hljs.highlight(text, { language: name }).value : esc(text);
            return `<div class="code">${name ? `<span class="code-lang">${esc(name)}</span>` : ''}<pre tabindex="0"><code>${code}\n</code></pre></div>\n`;
        },
        table(token) {
            const row = (cells, tag) => `<tr>${cells.map((c, i) => `<${tag}${token.align[i] ? ` style="text-align:${token.align[i]}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
            return `<div class="table-scroll" tabindex="0"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map(r => row(r, 'td')).join('')}</tbody></table></div>\n`;
        },
        image({ href, text }) { return media(href, text ?? ''); },
        link({ href, tokens }) {
            const inner = this.parser.parseInline(tokens);
            if (!safeLink(href)) return inner;
            return `<a href="${esc(href)}"${isRemote(href) ? ' rel="noopener"' : ''}>${inner}</a>`;
        },
        // Raw HTML shows as text, apart from a few harmless tags.
        html({ text, block }) {
            const out = esc(text).replace(HTML_ALLOWED, '<$1>');
            return block && !/^\s*</.test(out) ? `<p>${out}</p>\n` : out;
        },
    },
});

// A | inside an equation would otherwise split a table cell.
function protectTablePipes(src) {
    let fenced = false;
    return src.split('\n').map(line => {
        if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
        if (fenced || !/^\s*\|.*\$/.test(line)) return line;
        return line.replace(/\$(?!\s)((?:\\.|[^\\$])+?)\$/g, m => m.replace(/\\\|/g, '\\Vert{}').replace(/\|/g, '\\vert{}'));
    }).join('\n');
}

const sharedCache = new Map();
let cacheKey = '';

export function renderBody(source, { macros = {}, asset = () => null } = {}) {
    const src = protectTablePipes(source.replace(/\r\n?/g, '\n'));

    // Equations are cached between previews, unless the author's macros changed.
    const key = JSON.stringify(macros) + (src.match(/\\(?:g?def|(?:re|provide)?newcommand|let)\b.*/g) ?? []).join('\n');
    if (key !== cacheKey || sharedCache.size > 5000) { sharedCache.clear(); cacheKey = key; }

    ctx = {
        asset, macros: { ...macros }, cache: sharedCache, line: 1, issues: [], toc: [], ids: new Set(),
        equations: 0, displayMath: 0, labels: new Map(), notes: new Map(), noteOrder: [],
    };

    const tokens = marked.lexer(src);
    marked.walkTokens(tokens, t => {
        if (t.type === 'mathBlock') numberEquations(t);
        if (t.type === 'footnoteDef') ctx.notes.set(t.id, t.tokens);
    });

    const blocks = [];
    let line = 1;
    for (const token of tokens) {
        ctx.line = line + (token.raw.match(/^\n*/)[0].length);
        const html = marked.parser([token]).trim();
        if (html) blocks.push({ line: ctx.line, html });
        line += token.raw.split('\n').length - 1;
    }
    if (ctx.noteOrder.length) {
        let items = '';
        for (let i = 0; i < ctx.noteOrder.length; i++) { // a note may cite another note
            items += `<li id="note-${i + 1}">${new Parser(marked.defaults).parseInline(ctx.notes.get(ctx.noteOrder[i]))} <a href="#note-ref-${i + 1}" aria-label="Back to text">↩</a></li>`;
        }
        blocks.push({ line, html: `<section class="notes"><h2 id="notes">Notes and references</h2><ol>${items}</ol></section>` });
    }

    const words = src.replace(/```[\s\S]*?```/g, ' ').replace(/\$\$[\s\S]+?\$\$/g, ' ').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
    const { toc, issues, displayMath } = ctx;
    return { blocks, html: blocks.map(b => b.html).join('\n'), toc, issues, words, minutes: Math.max(1, Math.round(words / 200 + displayMath * 0.2)) };
}

/* ── Checks run in the tool before export, and again by the site build ─── */
export function checkMeta(meta, sections) {
    const issues = [];
    const add = (level, message) => issues.push({ level, message });
    if (!meta.title) add('error', 'Add a title');
    if (!sections[meta.section]) add('error', `Choose a section: ${Object.keys(sections).join(', ')}`);
    if (!meta.summary) add('error', 'Add a summary. It appears on the cards and in search results');
    else if (meta.summary.length > 500) add('warn', `The summary is ${meta.summary.length} characters. Cards cut it off, so aim for under 300`);
    if (!meta.authors.length) add('warn', 'Add at least one author');
    if (!meta.topics.length) add('warn', 'Add a topic so readers can find the post by filtering');
    if (!meta.date) add('warn', 'Add a date. Undated posts sort last');
    else if (!formatDate(meta.date)) add('error', `"${meta.date}" isn't a date. Use YYYY-MM-DD`);
    for (const k of ['paper', 'code', 'demo']) if (meta[k] && !isRemote(meta[k])) add('error', `The ${k} link must start with https://`);
    return issues;
}

/* ── Drawn cover for posts without an image: contour lines of a random loss
      surface with a gradient-descent path running to a minimum ─────────── */
export function contourCover(seedText) {
    let h = 2166136261;
    for (const c of seedText || 'deepwizai') h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    const W = 800, H = 500, S = 10;
    const hills = Array.from({ length: 6 }, (_, i) => ({
        x: rnd() * W, y: rnd() * H, a: (i % 2 ? 1 : -1) * (0.6 + rnd() * 0.6), sx: 90 + rnd() * 150, sy: 70 + rnd() * 120, r: rnd() * Math.PI,
    }));
    const f = (x, y) => hills.reduce((s, g) => {
        const dx = x - g.x, dy = y - g.y, c = Math.cos(g.r), n = Math.sin(g.r);
        return s + g.a * Math.exp(-(((dx * c + dy * n) / g.sx) ** 2 + ((dy * c - dx * n) / g.sy) ** 2));
    }, 0);
    const nx = W / S + 1, ny = H / S + 1;
    const v = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => f(i * S, j * S)));
    const flat = v.flat(), lo = Math.min(...flat), hi = Math.max(...flat);
    const LEVELS = 15;
    let paths = '';
    for (let k = 1; k < LEVELS; k++) {
        const t = k / LEVELS, level = lo + (hi - lo) * t;
        let d = '';
        for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
            const c = [v[j][i], v[j][i + 1], v[j + 1][i + 1], v[j + 1][i]], p = [];
            const at = (a, b) => (level - a) / (b - a);
            if (c[0] > level !== c[1] > level) p.push([i + at(c[0], c[1]), j]);
            if (c[1] > level !== c[2] > level) p.push([i + 1, j + at(c[1], c[2])]);
            if (c[2] > level !== c[3] > level) p.push([i + 1 - at(c[2], c[3]), j + 1]);
            if (c[3] > level !== c[0] > level) p.push([i, j + 1 - at(c[3], c[0])]);
            for (let q = 0; q + 1 < p.length; q += 2) d += `M${(p[q][0] * S).toFixed(1)} ${(p[q][1] * S).toFixed(1)}L${(p[q + 1][0] * S).toFixed(1)} ${(p[q + 1][1] * S).toFixed(1)}`;
        }
        // teal in the valleys, pink on the peaks
        const mix = (a, b) => Math.round(a + (b - a) * t);
        paths += `<path d="${d}" stroke="rgb(${mix(46, 241)},${mix(196, 91)},${mix(182, 181)})" stroke-opacity="${(0.35 + 0.5 * Math.abs(t - 0.5) * 2).toFixed(2)}"/>`;
    }
    // walk downhill from a few random points and keep the longest walk that stays in frame
    let steps = [[W / 2, H / 2]];
    for (let tries = 0; tries < 16; tries++) {
        let x = 80 + rnd() * (W - 160), y = 60 + rnd() * (H - 120), inside = true;
        const walk = [[x, y]];
        for (let k = 0; k < 400 && inside; k++) {
            const gx = f(x + 1, y) - f(x - 1, y), gy = f(x, y + 1) - f(x, y - 1), n = Math.hypot(gx, gy);
            if (n < 1e-3) break;
            const move = Math.min(4, n * 400); // slow down near the minimum instead of jumping over it
            x -= gx / n * move; y -= gy / n * move;
            inside = x > 60 && y > 50 && x < W - 60 && y < H - 50;
            const last = walk[walk.length - 1];
            if (Math.hypot(x - last[0], y - last[1]) > 22) walk.push([x, y]);
        }
        if (inside && walk.length > steps.length) steps = walk;
    }
    const pt = s => s.map(n => n.toFixed(1)).join(' ');
    const walk = `<path d="M${steps.map(pt).join('L')}" stroke="#f8f9fa" stroke-opacity=".7" stroke-width="2"/>`
        + steps.map((s, i) => `<circle cx="${s[0].toFixed(1)}" cy="${s[1].toFixed(1)}" r="${i === steps.length - 1 ? 7 : 3.5}" fill="#f8f9fa" stroke="none"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><rect width="${W}" height="${H}" fill="#202124"/><g fill="none" stroke-width="1.6" stroke-linecap="round">${paths}${walk}</g></svg>`;
}

/* ── Page pieces ───────────────────────────────────────────────────────── */
const topicHref = (post, topic, base) => `${base}${post.meta.section}/?topic=${encodeURIComponent(topic)}`;

const byline = post => [
    post.meta.authors.length && `<span>${esc(post.meta.authors.join(', '))}</span>`,
    post.meta.date && `<time datetime="${esc(post.meta.date)}">${formatDate(post.meta.date)}</time>`,
    `<span>${post.minutes} min read</span>`,
].filter(Boolean).join('');

// Everything the search box looks at, plus the topics the buttons filter on.
const searchData = post => `data-post data-search="${esc([post.meta.title, post.meta.summary, post.meta.topics, post.meta.authors, post.toc.map(t => t.text)].flat(2).join(' ').toLowerCase())}" data-topics="${esc(JSON.stringify(post.meta.topics))}"`;

const badge = post => post.meta.draft ? '<span class="badge">Draft</span>' : '';

export function featured(post, base, label) {
    return `<article class="featured" ${searchData(post)}>
    <a class="featured-image" href="${base}${post.path}" tabindex="-1" aria-hidden="true"><img src="${esc(post.cover)}" alt=""></a>
    <div>
        <p class="kicker">${esc(label)}${badge(post)}</p>
        <h2><a href="${base}${post.path}">${esc(post.meta.title)}</a></h2>
        <p class="summary">${esc(post.meta.summary)}</p>
        <p class="byline">${byline(post)}</p>
    </div>
</article>`;
}

export function card(post, base) {
    return `<article class="card" ${searchData(post)}>
    <a class="card-image" href="${base}${post.path}" tabindex="-1" aria-hidden="true"><img src="${esc(post.cover)}" alt="" loading="lazy"></a>
    <h3><a href="${base}${post.path}">${esc(post.meta.title)}</a>${badge(post)}</h3>
    <p class="summary">${esc(post.meta.summary)}</p>
    <p class="byline">${byline(post)}</p>
</article>`;
}

export function article(post, { base, sections, comments = '', related = [] }) {
    const { meta } = post;
    const links = [['paper', 'Read the paper'], ['code', 'Get the code'], ['demo', 'Open the demo']]
        .filter(([k]) => meta[k] && isRemote(meta[k])).map(([k, text]) => `<a class="button" href="${esc(meta[k])}" rel="noopener">${text}</a>`).join('');
    const toc = post.toc.length > 1 ? `<details class="toc" open><summary>On this page</summary><ol>${post.toc.map(t => `<li class="toc-${t.level}"><a href="#${t.id}">${t.html}</a></li>`).join('')}</ol></details>` : '';
    return `<main class="post">
    <header class="post-head">
        <p class="kicker"><a href="${base}${meta.section}/">${esc(sections[meta.section]?.name ?? 'Section')}</a>${badge(post)}</p>
        <h1>${esc(meta.title || 'Untitled post')}</h1>
        <p class="summary">${esc(meta.summary)}</p>
        <p class="byline">${byline(post)}</p>
        ${links ? `<p class="post-links">${links}</p>` : ''}
    </header>
    ${meta.cover ? `<img class="post-cover" src="${esc(post.cover)}" alt="${esc(meta.coverAlt)}">` : ''}
    <div class="post-body${toc ? '' : ' no-toc'}">
        ${toc}
        <div class="prose">
${post.html}
        </div>
    </div>
    ${meta.topics.length ? `<ul class="topics post-topics" aria-label="Topics">${meta.topics.map(t => `<li><a class="topic" href="${topicHref(post, t, base)}">${esc(t)}</a></li>`).join('')}</ul>` : ''}
    ${comments}
    ${related.length ? `<section class="related"><h2>More in ${esc(sections[meta.section].name)}</h2><div class="grid">${related.map(p => card(p, base)).join('\n')}</div></section>` : ''}
</main>`;
}
