import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { parsePost, serializePost, renderBody, checkMeta, contourCover, fileSlug, article, featured, card, esc, CALLOUTS } from '../render.mjs';

const { sections, macros, topics, previewCss, guide, siteUrl } = window.WRITER;
const $ = id => document.getElementById(id);
const form = $('meta'), body = $('body'), frame = $('preview');

const MB = 1024 * 1024;
const MAX_WIDTH = 1920;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm' };

let images = new Map();   // "images/name.png" → { blob, url, width, height }
let cover = '', coverAlt = '', slug = '', draft = false;
let show = 'post', issues = [], blocks = [];

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const list = s => [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))];
let messageUntil = 0;
const status = text => { $('saved').textContent = text; messageUntil = Date.now() + 8000; };

/* ── The post as data ──────────────────────────────────────────────────── */
function getMeta() {
    const v = Object.fromEntries(new FormData(form));
    for (const k in v) v[k] = v[k].trim().replace(/\s+/g, ' ');
    return { ...v, authors: list(v.authors), topics: list(v.topics), cover, coverAlt, draft };
}
const getSlug = meta => slug || fileSlug(meta.title) || `post-${meta.date}`;

async function load({ meta = {}, text = '', files = new Map(), folder = '' }) {
    images.forEach(i => URL.revokeObjectURL(i.url));
    images = new Map();
    for (const [name, blob] of files) images.set(name, await describe(blob));
    for (const el of form.elements) if (el.name) {
        const v = meta[el.name];
        el.value = Array.isArray(v) ? v.join(', ') : v ?? '';
    }
    form.section.value = sections[meta.section] ? meta.section : Object.keys(sections)[0];
    if (!meta.date) form.date.value = today();
    cover = images.has(meta.cover) ? meta.cover : '';
    coverAlt = meta.coverAlt || '';
    draft = !!meta.draft;
    slug = folder;
    body.value = text;
    document.querySelector('.details').open = !meta.title; // leave room for the text once details are in
    body.setSelectionRange(0, 0);
    body.scrollTop = 0;
    blocks = [];
    update();
}

/* ── Images ────────────────────────────────────────────────────────────── */
async function describe(blob) {
    const url = URL.createObjectURL(blob);
    let size = {};
    if (blob.type.startsWith('image/')) {
        const img = new Image();
        img.src = url;
        try { await img.decode(); size = { width: img.naturalWidth, height: img.naturalHeight }; } catch { size = { broken: true }; }
    }
    return { blob, url, ...size };
}

// Photos and screenshots wider than the page are scaled down. GIFs, SVGs and clips are left alone.
async function shrink(blob) {
    if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) return blob;
    try {
        const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        if (bmp.width <= MAX_WIDTH && blob.size < 1.5 * MB) return blob;
        const k = Math.min(1, MAX_WIDTH / bmp.width);
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
        const c = canvas.getContext('2d');
        c.imageSmoothingQuality = 'high';
        c.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const out = await new Promise(r => canvas.toBlob(r, blob.type, 0.86));
        return out && out.size < blob.size ? out : blob;
    } catch { return blob; }
}

async function addFile(file) {
    const ext = (Object.entries(TYPES).find(([, t]) => t === file.type) ?? [])[0];
    if (!ext) throw new Error(`${file.name || 'That file'} can't be used. Add a PNG, JPG, GIF, WebP, SVG, MP4 or WebM`);
    const pasted = !file.name || /^image\.\w+$/.test(file.name);
    const stem = pasted ? 'screenshot' : fileSlug(file.name.replace(/\.\w+$/, '')).slice(0, 50) || 'image';
    let name = `images/${stem}.${ext}`;
    for (let i = 2; images.has(name); i++) name = `images/${stem}-${i}.${ext}`;
    images.set(name, null); // hold the name while the file is processed
    const entry = await describe(await shrink(file));
    if (entry.broken) { images.delete(name); throw new Error(`${file.name || 'That image'} couldn't be opened. Try saving it again as PNG or JPG`); }
    images.set(name, entry);
    return name;
}

async function insertFiles(files) {
    const lines = [];
    let problem = '';
    for (const f of files) {
        try { lines.push(`![](${await addFile(f)} "Caption")`); } catch (e) { problem = e.message; }
    }
    if (lines.length) {
        insertBlock(lines.join('\n'));
        const at = body.value.lastIndexOf(lines[0], body.selectionStart) + 2;
        body.setSelectionRange(at, at); // ready to describe the image
    }
    if (problem) status(problem);
}

/* ── Editing helpers ───────────────────────────────────────────────────── */
function insert(text) { // execCommand keeps undo working
    body.focus();
    if (!document.execCommand('insertText', false, text)) {
        body.setRangeText(text, body.selectionStart, body.selectionEnd, 'end');
        body.dispatchEvent(new Event('input'));
    }
}
function insertBlock(text) {
    const before = body.value.slice(0, body.selectionStart), after = body.value.slice(body.selectionEnd);
    const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const tail = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    insert(lead + text + tail);
}
function wrap(before, after, placeholder) {
    const { selectionStart: a, selectionEnd: b, value } = body;
    const text = value.slice(a, b) || placeholder;
    insert(before + text + after);
    body.setSelectionRange(a + before.length, a + before.length + text.length);
}
function prefix(mark) { // apply to each selected line
    const { value } = body;
    const a = value.lastIndexOf('\n', body.selectionStart - 1) + 1;
    let b = value.indexOf('\n', body.selectionEnd);
    if (b < 0) b = value.length;
    const lines = value.slice(a, b).split('\n').map((l, i) => (typeof mark === 'function' ? mark(i) : mark) + l.replace(/^(#{1,6} |[-*] |\d+\. |> )/, ''));
    body.setSelectionRange(a, b);
    insert(lines.join('\n'));
}
// Put the placeholder part of a template under the cursor
function template(text, select) {
    insertBlock(text);
    const at = body.value.lastIndexOf(select, body.selectionStart);
    if (at >= 0) body.setSelectionRange(at, at + select.length);
}

const TOOLS = [
    ['Section', 'Section heading', () => prefix('## ')],
    ['Subsection', 'Subsection heading', () => prefix('### ')],
    null,
    ['<b>Bold</b>', 'Bold (Ctrl+B)', () => wrap('**', '**', 'bold')],
    ['<i>Italic</i>', 'Italic (Ctrl+I)', () => wrap('*', '*', 'italic')],
    ['Link', 'Link (Ctrl+K)', () => { wrap('[', '](https://)', 'link text'); }],
    ['List', 'Bulleted list', () => prefix('- ')],
    ['1. List', 'Numbered list', () => prefix(i => `${i + 1}. `)],
    null,
    ['Inline maths', 'Inline maths (Ctrl+M)', () => wrap('$', '$', 'x')],
    ['Equation', 'Equation on its own line (Ctrl+Shift+M)', () => template('$$\nE = mc^2\n$$', 'E = mc^2')],
    ['Numbered equation', 'Equation with a number you can refer to', () => template('$$\nE = mc^2\n\\label{eq:name}\n$$', 'E = mc^2')],
    null,
    ['Image or GIF', 'Add images, GIFs or video clips', () => $('file-image').click()],
    ['Code', 'Code block', () => template('```python\nyour code\n```', 'your code')],
    ['Table', 'Table', () => template('| Method | Score |\n|:--|--:|\n| Baseline | $0.71$ |\n| Ours | $0.84$ |', 'Method')],
    ['Reference', 'Footnote or reference', () => {
        const n = 1 + Math.max(0, ...[...body.value.matchAll(/\[\^(\d+)\]/g)].map(m => +m[1]));
        const { scrollTop } = body;
        insert(`[^${n}]`);
        const at = body.selectionStart;
        body.setSelectionRange(body.value.length, body.value.length);
        insert(`${body.value.endsWith('\n') ? '' : '\n'}\n[^${n}]: Author, *Title*, year.`);
        body.setSelectionRange(at, at);
        body.scrollTop = scrollTop;
    }],
];
for (const t of TOOLS) {
    if (!t) { $('tools').append(Object.assign(document.createElement('span'), { className: 'gap' })); continue; }
    const b = Object.assign(document.createElement('button'), { type: 'button', innerHTML: t[0], title: t[1] });
    b.addEventListener('click', t[2]);
    $('tools').append(b);
}
const boxes = document.createElement('select');
boxes.setAttribute('aria-label', 'Add a theorem, proof or note');
boxes.innerHTML = `<option value="">Theorem or note</option>${CALLOUTS.map(c => `<option>${c}</option>`).join('')}`;
boxes.addEventListener('change', () => {
    if (boxes.value) template(`> [!${boxes.value.toUpperCase()}]${boxes.value === 'Proof' ? '' : ' Title'}\n> Write it here.`, 'Write it here.');
    boxes.value = '';
});
$('tools').append(boxes);

const KEYS = { b: 'Bold (Ctrl+B)', i: 'Italic (Ctrl+I)', k: 'Link (Ctrl+K)', m: 'Inline maths (Ctrl+M)', M: 'Equation on its own line (Ctrl+Shift+M)' };
body.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const tool = TOOLS.find(t => t && t[1] === KEYS[e.shiftKey ? e.key.toUpperCase() : e.key]);
    if (tool) { e.preventDefault(); tool[2](); }
});

/* ── Paste and drop ────────────────────────────────────────────────────── */
const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
turndown.use(gfm);
turndown.escape = s => s; // leave LaTeX such as \alpha_1 untouched
turndown.remove(['style', 'script', 'title', 'meta']);

export async function richToMarkdown(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const swap = (el, tag) => { const n = doc.createElement(tag); n.append(...el.childNodes); el.replaceWith(n); };
    // Rendered equations (ChatGPT, Notion, other KaTeX pages) go back to their LaTeX source
    doc.querySelectorAll('.katex-display, .katex, math').forEach(el => {
        if (!doc.contains(el)) return;
        const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent.trim();
        if (tex) el.replaceWith(el.matches('.katex-display, math[display="block"]') ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`);
    });
    // Google Docs wraps everything in a fake <b> and marks real bold with styles
    doc.querySelectorAll('b[id^="docs-internal-guid"]').forEach(el => el.replaceWith(...el.childNodes));
    doc.querySelectorAll('span[style]').forEach(el => {
        const inHeading = el.closest('h1,h2,h3,h4,h5,h6');
        const italic = /italic/.test(el.style.fontStyle);
        const bold = !inHeading && (el.style.fontWeight === 'bold' || +el.style.fontWeight >= 600);
        if (italic) { const i = doc.createElement('em'); i.append(...el.childNodes); el.append(i); }
        if (bold) swap(el, 'strong');
    });
    doc.querySelectorAll('li > p').forEach(el => { if (el.parentElement.children.length === 1) el.replaceWith(...el.childNodes); });
    // Tables from Docs and Word have no header row, which Markdown needs
    doc.querySelectorAll('table').forEach(table => {
        table.querySelectorAll('td p, th p').forEach(el => el.replaceWith(...el.childNodes, ' '));
        table.querySelectorAll('colgroup').forEach(el => el.remove());
        const first = table.rows[0];
        if (first && !table.querySelector('th')) [...first.cells].forEach(cell => swap(cell, 'th'));
    });
    // Pictures embedded in the clipboard become files in this post
    for (const img of doc.querySelectorAll('img[src^="data:image/"]')) {
        try {
            const [, type, data] = img.src.match(/^data:([^;,]+);base64,(.*)$/s);
            const name = await addFile(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'image.png', { type }));
            img.setAttribute('src', name);
        } catch { img.remove(); }
    }
    return turndown.turndown(doc.body).replace(/\u00a0/g, ' ').replace(/^(\s*-) {3}/gm, '$1 ').replace(/\n{3,}/g, '\n\n').trim();
}

body.addEventListener('paste', async e => {
    const d = e.clipboardData, html = d.getData('text/html'), text = d.getData('text/plain');
    const files = [...d.files];
    if (files.length && !text.trim()) { e.preventDefault(); return insertFiles(files); }
    const formatted = /<(h[1-6]|[uo]l|table|strong|b|em|i|a|img|pre|blockquote)\b|class="katex|font-weight:\s*(bold|[6-9]00)/i.test(html);
    if (!formatted || d.types.includes('vscode-editor-data')) return; // plain text and code paste as they are
    e.preventDefault();
    insert(await richToMarkdown(html));
});

let dragDepth = 0;
const hasFiles = e => [...e.dataTransfer.types].includes('Files');
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; body.classList.add('dropping'); } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; body.classList.remove('dropping'); } });
addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    body.classList.remove('dropping');
    const files = [...e.dataTransfer.files];
    if (files.length === 1 && /\.(zip|md)$/i.test(files[0].name)) openFile(files[0]);
    else insertFiles(files);
});

/* ── Preview ───────────────────────────────────────────────────────────── */
let doc; // the document inside the preview frame

const ready = new Promise(done => {
    frame.addEventListener('load', () => {
        doc = frame.contentDocument;
        doc.addEventListener('click', e => {
            const a = e.target.closest('a');
            if (a) {
                e.preventDefault();
                const href = a.getAttribute('href');
                if (href.startsWith('#')) doc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
                else if (/^https?:/.test(href)) window.open(href, '_blank', 'noopener');
                return;
            }
            const block = [...doc.querySelectorAll('.prose > *')].findIndex(el => el.contains(e.target));
            if (block >= 0 && blocks[block]) goToLine(blocks[block].line, false);
        });
        done();
    }, { once: true });
    // Nothing in the preview may run scripts, whatever the post contains
    frame.srcdoc = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'">${previewCss.map(css => `<style>${css}</style>`).join('')}</head><body></body></html>`;
});

function goToLine(line, focusPane = true) {
    const lines = body.value.split('\n');
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    if (focusPane) setView('write');
    body.blur();
    body.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    body.focus(); // refocusing scrolls the selection into view
}

function followCursor() {
    if (!doc || show !== 'post') return;
    const line = body.value.slice(0, body.selectionStart).split('\n').length;
    let i = blocks.findIndex(b => b.line > line);
    i = (i < 0 ? blocks.length : i) - 1;
    const el = doc.querySelectorAll('.prose > *')[i];
    if (!el) return;
    const r = el.getBoundingClientRect(), h = frame.clientHeight;
    if (r.bottom < 60 || r.top > h - 60) el.scrollIntoView({ block: r.height > h ? 'start' : 'center' });
}

// Swap only the blocks that changed, so GIFs keep playing and the page doesn't jump
function patch(prose, next) {
    const kids = [...prose.children];
    let a = 0, z = 0;
    if (kids.length !== blocks.length) { prose.innerHTML = next.map(b => b.html).join('\n'); return; }
    while (a < blocks.length && a < next.length && blocks[a].html === next[a].html) a++;
    while (z < blocks.length - a && z < next.length - a && blocks[blocks.length - 1 - z].html === next[next.length - 1 - z].html) z++;
    kids.slice(a, kids.length - z).forEach(k => k.remove());
    const t = doc.createElement('template');
    t.innerHTML = next.slice(a, next.length - z).map(b => b.html).join('\n');
    prose.insertBefore(t.content, kids[kids.length - z] ?? null);
}

let lastShell = '';
function render() {
    const meta = getMeta();
    const post = renderBody(body.value, { macros, asset: name => images.get(name) ?? null });
    const coverUrl = cover ? images.get(cover).url : `data:image/svg+xml,${encodeURIComponent(contourCover(getSlug(meta)))}`;
    const view = { ...post, meta, slug: getSlug(meta), path: '#', cover: coverUrl };

    if (show === 'post') {
        const shell = article({ ...view, html: '' }, { base: '', sections });
        if (shell !== lastShell) {
            const y = frame.contentWindow.scrollY;
            doc.body.innerHTML = shell;
            doc.querySelector('.prose').innerHTML = post.blocks.map(b => b.html).join('\n');
            if (doc.querySelector('.toc')) doc.querySelector('.toc').open = frame.clientWidth > 1080; // as on the site
            frame.contentWindow.scrollTo(0, y);
            lastShell = shell;
        } else patch(doc.querySelector('.prose'), post.blocks);
    } else {
        lastShell = '';
        doc.body.innerHTML = `<main class="listing">${featured(view, '', `Latest ${sections[meta.section].singular}`)}<div class="grid">${card(view, '')}</div></main>`;
    }
    blocks = post.blocks;

    $('cover-image').src = coverUrl;
    $('cover-note').textContent = cover ? cover.replace('images/', '') : 'Without an image, the post gets this drawn cover.';
    $('cover-clear').hidden = !cover;

    issues = [...checkMeta(meta, sections), ...post.issues, ...checkFiles()];
    if (!body.value.trim()) issues.push({ level: 'error', message: 'Write the post' });
    showChecks();
}

const usedFiles = () => [...images].filter(([name, i]) => i && (name === cover || body.value.includes(name)));

function checkFiles() {
    const out = [];
    body.value.split('\n').forEach((l, i) => { if (/^!\[.*"Caption"\)/.test(l)) out.push({ level: 'warn', line: i + 1, message: 'Replace the placeholder caption, or delete it with its quotes' }); });
    for (const [name, { blob }] of usedFiles()) {
        const size = blob.size / MB, file = name.replace('images/', '');
        const line = body.value.slice(0, Math.max(0, body.value.indexOf(name))).split('\n').length;
        if (size > 25) out.push({ level: 'error', line, message: `${file} is ${size.toFixed(0)} MB. GitHub's upload page stops at 25 MB, so make it smaller` });
        else if (size > 5) out.push({ level: 'warn', line, message: `${file} is ${size.toFixed(0)} MB and will load slowly on phones.${/gif$/.test(name) ? ' The same clip as MP4 is usually ten times smaller' : ''}` });
    }
    return out;
}

function showChecks() {
    issues.sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1));
    const must = issues.filter(i => i.level === 'error').length;
    $('checks-title').textContent = !issues.length ? 'Checks: ready to export' : `Checks: ${[must && `${must} to fix`, issues.length - must && `${issues.length - must} to look at`].filter(Boolean).join(', ')}`;
    $('checks').replaceChildren(...issues.map(i => {
        const li = document.createElement('li');
        li.className = i.level;
        li.innerHTML = `<button type="button"><b>${i.line ? `Line ${i.line}` : 'Details'}</b><span>${esc(i.message)}</span></button>`;
        li.firstChild.addEventListener('click', () => {
            if (i.line) goToLine(i.line);
            else { setView('write'); document.querySelector('.details').open = true; form.title.focus(); }
        });
        return li;
    }));
}

/* ── Autosave, in this browser only ────────────────────────────────────── */
const db = new Promise((ok, no) => {
    const r = indexedDB.open('deepwizai-writer', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
});
const kv = async (mode, fn) => {
    const store = (await db).transaction('kv', mode).objectStore('kv');
    return new Promise((ok, no) => { const r = fn(store); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
};
async function save() {
    try {
        await kv('readwrite', s => s.put({ meta: getMeta(), text: body.value, folder: slug, files: new Map(usedFiles().map(([n, i]) => [n, i.blob])) }, 'draft'));
        if (Date.now() > messageUntil) $('saved').textContent = `Saved in this browser at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
        status("This browser can't autosave. Export the post to keep your work");
    }
}

let renderTimer, saveTimer;
function update() {
    clearTimeout(renderTimer); clearTimeout(saveTimer);
    renderTimer = setTimeout(async () => { await ready; render(); }, 120);
    saveTimer = setTimeout(save, 700);
}
addEventListener('pagehide', save);

/* ── Open and export ───────────────────────────────────────────────────── */
const hasWork = () => body.value.trim() || form.title.value.trim();
const okToReplace = () => !hasWork() || confirm('Replace the post you are working on? Export it first if you want to keep it.');

async function openFile(file) {
    if (!okToReplace()) return;
    try {
        if (/\.md$/i.test(file.name)) {
            const { meta, body: text } = parsePost(await file.text());
            return await load({ meta, text });
        }
        const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
        const md = Object.keys(zip).filter(n => /(^|\/)post\.md$/.test(n) && !n.startsWith('__MACOSX')).sort((a, b) => a.length - b.length)[0];
        if (!md) throw new Error('no post.md');
        const root = md.slice(0, -'post.md'.length);
        const files = new Map();
        for (const [n, data] of Object.entries(zip)) {
            const name = n.slice(root.length), type = TYPES[name.split('.').pop().toLowerCase()];
            if (n.startsWith(root) && name.startsWith('images/') && type) files.set(name, new Blob([data], { type }));
        }
        const { meta, body: text } = parsePost(strFromU8(zip[md]));
        await load({ meta, text, files, folder: root.split('/').filter(Boolean).pop() ?? '' });
    } catch {
        status(`${file.name} isn't a post exported from this tool`);
    }
}

async function exportPost() {
    clearTimeout(renderTimer);
    await ready;
    render();
    const blocking = issues.filter(i => i.level === 'error');
    if (blocking.length) {
        setView('write');
        document.querySelector('.checks').open = true;
        document.querySelector('.details').open ||= blocking.some(i => !i.line);
        status(blocking.length === 1 ? 'Fix 1 thing in Checks, then export' : `Fix ${blocking.length} things in Checks, then export`);
        return;
    }
    const meta = getMeta(), name = getSlug(meta);
    const files = { [`${name}/post.md`]: strToU8(serializePost(meta, body.value)) };
    for (const [n, { blob }] of usedFiles()) files[`${name}/${n}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    const url = URL.createObjectURL(new Blob([zipSync(files)], { type: 'application/zip' }));
    Object.assign(document.createElement('a'), { href: url, download: `${name}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('done-text').innerHTML = `<b>${esc(name)}.zip</b> is in your downloads. Once published, the post will be at ${esc(`${siteUrl}${meta.section}/${name}/`)}`;
    $('done').showModal();
}

/* ── Wiring ────────────────────────────────────────────────────────────── */
form.section.innerHTML = Object.entries(sections).map(([k, s]) => `<option value="${k}">${esc(s.name)}</option>`).join('');
$('suggestions').replaceChildren(...topics.map(t => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t });
    b.addEventListener('click', () => { form.topics.value = [...new Set([...list(form.topics.value), t])].join(', '); update(); });
    return b;
}));

body.addEventListener('input', update);
form.addEventListener('input', update);
form.addEventListener('submit', e => e.preventDefault());
['click', 'keyup'].forEach(ev => body.addEventListener(ev, () => requestAnimationFrame(followCursor)));

const pick = (id, fn) => $(id).addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await fn(files); });
pick('file-image', insertFiles);
pick('file-post', ([f]) => openFile(f));
pick('file-cover', async ([f]) => { try { cover = await addFile(f); update(); } catch (e) { status(e.message); } });

$('cover-choose').addEventListener('click', () => $('file-cover').click());
$('cover-clear').addEventListener('click', () => { cover = ''; update(); });
$('open').addEventListener('click', () => $('file-post').click());
$('export').addEventListener('click', exportPost);
$('new').addEventListener('click', () => { if (okToReplace()) load({}); });
$('example').addEventListener('click', async () => {
    if (!okToReplace()) return;
    const { meta, body: text } = parsePost(guide.source);
    const files = new Map(Object.entries(guide.files).map(([n, b64]) => [n, new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: TYPES[n.split('.').pop()] })]));
    load({ meta: { ...meta, draft: false }, text, files });
});

const press = (attr, value) => document.querySelectorAll(`button[data-${attr}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[attr] === value));
function setView(v) { document.querySelector('.work').dataset.view = v; press('view', v); if (v === 'preview') followCursor(); }
document.querySelectorAll('button[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
document.querySelectorAll('button[data-show]').forEach(b => b.addEventListener('click', () => { show = b.dataset.show; press('show', show); render(); }));
document.querySelectorAll('button[data-size]').forEach(b => b.addEventListener('click', () => { press('size', b.dataset.size); document.querySelector('.frame').classList.toggle('phone', b.dataset.size === 'phone'); }));

kv('readonly', s => s.get('draft')).catch(() => null).then(d => load(d ?? {}));
