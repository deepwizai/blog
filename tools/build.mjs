// Builds the static site into _site/.
//   npm run build   what GitHub Actions runs
//   npm run dev     local preview at http://localhost:4000/blog/, drafts included
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { imageSize } from 'image-size';
import { build as bundle } from 'esbuild';
import { parsePost, renderBody, checkMeta, contourCover, card, featured, article, esc } from './render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_site');
const DRAFTS = process.argv.includes('--drafts');
const SERVE = process.argv.includes('--serve');
const inRoot = (...p) => path.join(ROOT, ...p);
const read = (...p) => fs.readFileSync(inRoot(...p), 'utf8');
const write = (file, text) => { const f = path.join(OUT, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const copy = (from, to = from) => fs.cpSync(inRoot(from), path.join(OUT, to), { recursive: true });

let errors, warnings;
function report({ level, message, line }, file) {
    level === 'error' ? errors++ : warnings++;
    if (process.env.GITHUB_ACTIONS) console.log(`::${level === 'error' ? 'error' : 'warning'} file=${file}${line ? `,line=${line}` : ''}::${message.replace(/\n/g, ' ')}`);
    else console.log(`${level === 'error' ? '✗' : '!'} ${file}${line ? `:${line}` : ''}  ${message}`);
}

/* ── Posts ─────────────────────────────────────────────────────────────── */
function loadPost(slug, config) {
    const dir = inRoot('posts', slug), file = `posts/${slug}/post.md`;
    const source = fs.readFileSync(path.join(dir, 'post.md'), 'utf8').replace(/\r\n?/g, '\n');
    const { meta, body } = parsePost(source);
    if (meta.draft && !DRAFTS) return null;

    // Folder names must match exactly: GitHub Pages is case-sensitive, most laptops aren't.
    const asset = name => {
        const f = path.join(dir, name);
        if (!f.startsWith(dir + path.sep) || !fs.existsSync(f) || !fs.readdirSync(path.dirname(f)).includes(path.basename(f))) return null;
        let size = {};
        try { const { width, height, orientation } = imageSize(fs.readFileSync(f)); size = orientation >= 5 ? { width: height, height: width } : { width, height }; } catch { /* video */ }
        return { url: name, ...size };
    };
    const rendered = renderBody(body, { macros: config.macros, asset });
    const offset = source.slice(0, source.length - body.length).split('\n').length - 1; // lines above the body
    checkMeta(meta, config.sections).forEach(i => report(i, file));
    rendered.issues.forEach(i => report({ ...i, line: i.line + offset }, file));
    if (meta.cover && !asset(meta.cover)) report({ level: 'error', message: `Cover "${meta.cover}" is missing` }, file);
    if (!config.sections[meta.section]) return null;

    const outDir = `${meta.section}/${slug}/`;
    fs.mkdirSync(path.join(OUT, outDir), { recursive: true });
    fs.cpSync(dir, path.join(OUT, outDir), { recursive: true, filter: f => path.basename(f) !== 'post.md' && !path.basename(f).startsWith('.') });
    if (!meta.cover) write(`${outDir}cover.svg`, contourCover(slug));
    return { slug, meta, ...rendered, path: outDir, coverFile: meta.cover || 'cover.svg' };
}

/* ── Page shell. The header and footer come from index.html ────────────── */
const reroot = (html, base) => html.replace(/\b(href|src)="(?!https?:|#|\/|mailto:|data:)([^"]*)"/g, `$1="${base}$2"`);

function shell({ home, base, title, description, section, head = '', scripts = '', body, config, url, image, noindex }) {
    const part = tag => reroot(home.match(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`))[0], base);
    const header = section ? part('header').replaceAll(`href="${base}${section}/"`, `href="${base}${section}/" aria-current="page"`) : part('header');
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)} | ${esc(config.title)}</title>
    <meta name="description" content="${esc(description)}">
    ${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${config.url}${url}">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${config.url}${url}">
    <meta property="og:site_name" content="${esc(config.title)}">
    ${image ? `<meta property="og:image" content="${config.url}${image}">\n    <meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}`}
    <link rel="icon" href="${base}assets/logo/deepwizai-07.svg">
    <link rel="alternate" type="application/rss+xml" title="${esc(config.title)}" href="${base}feed.xml">
    <link rel="stylesheet" href="${base}style.css">
    <link rel="stylesheet" href="${base}pages.css">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css" crossorigin="anonymous" referrerpolicy="no-referrer">
    ${head}
</head>
<body>
    ${header}
    ${body}
    ${part('footer')}
    <script src="${base}main.js"></script>
    <script src="${base}pages.js"></script>
    ${scripts}
</body>
</html>
`;
}

const withCover = (post, base) => ({ ...post, cover: `${base}${post.path}${post.coverFile}` });

function sectionPage(key, posts, config) {
    const { name, singular, description } = config.sections[key];
    const base = '../';
    const items = posts.filter(p => p.meta.section === key).map(p => withCover(p, base));
    const counts = new Map();
    items.forEach(p => p.meta.topics.forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1)));
    const topics = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return `<main class="listing">
    <div class="listing-head">
        <h1>${esc(name)}</h1>
        <p>${esc(description)}</p>
    </div>
    ${items.length ? `<div class="finder" role="search">
        <label class="search"><i class="fas fa-search" aria-hidden="true"></i><input type="search" placeholder="Search ${esc(name.toLowerCase())}" aria-label="Search ${esc(name.toLowerCase())}" autocomplete="off"></label>
        <div class="topics" role="group" aria-label="Filter by topic"><button class="topic" type="button" data-topic="" aria-pressed="true">All topics</button>${topics.map(([t, n]) => `<button class="topic" type="button" data-topic="${esc(t)}" aria-pressed="false">${esc(t)} <span>${n}</span></button>`).join('')}</div>
        <p class="result-count" role="status"></p>
    </div>
    ${featured(items[0], base, `Latest ${singular}`)}
    <div class="grid">
${items.slice(1).map(p => card(p, base)).join('\n')}
    </div>
    <div class="no-results" hidden><p></p><button class="button" type="button">Clear search and topic</button></div>`
        : `<p class="empty">Nothing here yet. The first ${esc(singular.toLowerCase())} will show up on this page.</p>`}
</main>`;
}

function commentsBlock({ comments: c, title }) {
    if (!c?.repoId || !c?.categoryId) return '';
    return `<section class="comments"><h2>Comments</h2>
        <script src="https://giscus.app/client.js" data-repo="${esc(c.repo)}" data-repo-id="${esc(c.repoId)}" data-category="${esc(c.category)}" data-category-id="${esc(c.categoryId)}" data-mapping="pathname" data-strict="1" data-reactions-enabled="1" data-emit-metadata="0" data-input-position="top" data-theme="transparent_dark" data-lang="en" data-loading="lazy" crossorigin="anonymous" async></script>
        <noscript>Turn on JavaScript to read and write comments.</noscript></section>`;
}

const relatedTo = (post, posts) => posts.filter(p => p !== post && p.meta.section === post.meta.section)
    .map(p => [p, p.meta.topics.filter(t => post.meta.topics.includes(t)).length])
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p);

function heroSlide(post, label, i) {
    return `
                <div class="swiper-slide">
                    <div class="hero-section">
                        <a class="cover-picture" href="${post.path}" tabindex="-1" aria-hidden="true">
                            <img src="${esc(post.path + post.coverFile)}" alt="" loading="${i ? 'lazy' : 'eager'}">
                        </a>
                        <div class="content">
                            <h3>Latest ${esc(label)}</h3>
                            <h1><a href="${post.path}">${esc(post.meta.title)}</a></h1>
                            <p>${esc(post.meta.summary)}</p>
                        </div>
                    </div>
                </div>`;
}

/* ── The writing tool, packed into one HTML file ───────────────────────── */
async function writerPage(config, topics) {
    const { outputFiles: [js] } = await bundle({ entryPoints: [inRoot('tools/writer/writer.mjs')], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8', logLevel: 'error' });
    const katexDir = inRoot('node_modules/katex/dist');
    const katexCss = fs.readFileSync(path.join(katexDir, 'katex.min.css'), 'utf8').replace(/src:url\((fonts\/[\w-]+\.woff2)\)[^;}]*/g,
        (_, f) => `src:url(data:font/woff2;base64,${fs.readFileSync(path.join(katexDir, f)).toString('base64')}) format("woff2")`);
    const guideDir = inRoot('posts/writing-guide');
    const files = {};
    for (const f of fs.readdirSync(path.join(guideDir, 'images'))) files[`images/${f}`] = fs.readFileSync(path.join(guideDir, 'images', f)).toString('base64');
    const data = {
        sections: config.sections, macros: config.macros, topics, siteUrl: config.url,
        previewCss: [read('style.css'), read('pages.css'), katexCss],
        guide: { source: fs.readFileSync(path.join(guideDir, 'post.md'), 'utf8'), files },
    };
    const logo = read('assets/logo/deepwizai-07.svg').replace(/^<\?xml[^>]*>\s*(<!--[\s\S]*?-->)?/, '');
    return read('tools/writer/index.html')
        .replace('<!-- css -->', () => `<style>${read('tools/writer/writer.css')}</style>`)
        .replace('<!-- logo -->', () => logo)
        .replace('<!-- js -->', () => `<script>window.WRITER=${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n<script>${js.text.replace(/<\/script/gi, '<\\/script')}</script>`);
}

/* ── Build ─────────────────────────────────────────────────────────────── */
async function build() {
    errors = warnings = 0;
    const config = JSON.parse(read('site.config.json'));
    const home = read('index.html');
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT);

    const posts = fs.readdirSync(inRoot('posts'), { withFileTypes: true })
        .filter(d => d.isDirectory() && !d.name.startsWith('.'))
        .filter(d => fs.existsSync(inRoot('posts', d.name, 'post.md')) || report({ level: 'error', message: 'This folder has no post.md. Check it was unzipped only one level deep' }, `posts/${d.name}`))
        .map(d => loadPost(d.name, config)).filter(Boolean)
        .sort((a, b) => String(b.meta.date ?? '').localeCompare(String(a.meta.date ?? '')) || a.meta.title.localeCompare(b.meta.title));

    ['style.css', 'pages.css', 'main.js', 'pages.js', 'assets'].forEach(f => copy(f));
    copy('node_modules/katex/dist/katex.min.css', 'vendor/katex/katex.min.css');
    copy('node_modules/katex/dist/fonts', 'vendor/katex/fonts');

    const latest = ['blogs', 'research', 'projects'].map(k => [posts.find(p => p.meta.section === k), config.sections[k].singular]).filter(([p]) => p);
    write('index.html', home.replace('<!-- slides -->', () => latest.map(([p, label], i) => heroSlide(p, label, i)).join('\n')));

    for (const key of Object.keys(config.sections)) {
        const { name, description } = config.sections[key];
        write(`${key}/index.html`, shell({ home, config, base: '../', section: key, title: name, description, url: `${key}/`, body: sectionPage(key, posts, config) }));
    }

    const comments = commentsBlock(config);
    const katexHead = base => `<link rel="stylesheet" href="${base}vendor/katex/katex.min.css">`;
    for (const post of posts) {
        const base = '../../';
        const body = article({ ...post, cover: post.coverFile }, { base, sections: config.sections, comments, related: relatedTo(post, posts).map(p => withCover(p, base)) });
        write(`${post.path}index.html`, shell({
            home, config, base, section: post.meta.section, title: post.meta.title, description: post.meta.summary, url: post.path, body, head: katexHead(base),
            image: post.meta.cover && `${post.path}${post.meta.cover}`, noindex: post.meta.draft,
        }));
    }

    const about = parsePost(read('about.md'));
    const aboutBody = renderBody(about.body, { macros: config.macros, asset: () => null });
    write('about/index.html', shell({
        home, config, base: '../', section: 'about', title: about.meta.title, description: about.meta.summary, url: 'about/', head: katexHead('../'),
        body: `<main class="listing"><div class="listing-head"><h1>${esc(about.meta.title)}</h1><p>${esc(about.meta.summary)}</p></div><div class="prose about">${aboutBody.html}</div></main>`,
    }));

    const root = new URL(config.url).pathname;
    write('404.html', shell({ home, config, base: root, title: 'Page not found', description: '', noindex: true, body: `<main class="listing"><div class="listing-head"><h1>Page not found</h1><p>The link may be old, or the post may have moved.</p></div><p><a class="button" href="${root}blogs/">Browse the blogs</a></p></main>` }));

    const live = posts.filter(p => !p.meta.draft);
    write('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(config.title)}</title><link>${config.url}</link><description>${esc(config.description)}</description>\n${live.map(p => `<item><title>${esc(p.meta.title)}</title><link>${config.url}${p.path}</link><guid>${config.url}${p.path}</guid>${p.meta.date ? `<pubDate>${new Date(p.meta.date).toUTCString()}</pubDate>` : ''}<description>${esc(p.meta.summary)}</description></item>`).join('\n')}\n</channel></rss>\n`);
    write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', 'about/', ...Object.keys(config.sections).map(k => `${k}/`), ...live.map(p => p.path)].map(u => `<url><loc>${config.url}${u}</loc></url>`).join('\n')}\n</urlset>\n`);

    write('write/index.html', await writerPage(config, [...new Set(live.flatMap(p => p.meta.topics))].sort()));
    console.log(`Built ${posts.length} posts${DRAFTS ? ' (drafts included)' : ''}. ${errors} errors, ${warnings} warnings.`);
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', woff2: 'font/woff2', xml: 'application/xml' };

await build();
if (SERVE) {
    const root = new URL(JSON.parse(read('site.config.json')).url).pathname;
    http.createServer((req, res) => {
        const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (!url.startsWith(root)) return res.writeHead(302, { location: root }).end();
        let file = path.join(OUT, url.slice(root.length));
        if (file.startsWith(OUT) && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
            if (!url.endsWith('/')) return res.writeHead(302, { location: `${url}/` }).end();
            file = path.join(file, 'index.html');
        }
        const ok = file.startsWith(OUT) && fs.existsSync(file);
        if (!ok) file = path.join(OUT, '404.html');
        res.writeHead(ok ? 200 : 404, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
    }).listen(4000, '127.0.0.1', () => console.log(`Preview: http://localhost:4000${root}\nWriting tool: http://localhost:4000${root}write/`));
    let timer;
    fs.watch(ROOT, { recursive: true }, (_, f) => {
        if (!f || /^(_site|node_modules|\.git)([\\/]|$)/.test(f)) return;
        clearTimeout(timer);
        timer = setTimeout(() => build().catch(e => console.error(e.message)), 200);
    });
} else if (errors) {
    console.error('Not published: fix the errors above, then push again.');
    process.exit(1);
}
