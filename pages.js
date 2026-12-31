// ── Section pages: search and topic filter ─────────────────────────────────
const finder = document.querySelector('.finder');

if (finder) {
    const input = finder.querySelector('input');
    const buttons = [...finder.querySelectorAll('.topic')];
    const count = finder.querySelector('.result-count');
    const none = document.querySelector('.no-results');
    const posts = [...document.querySelectorAll('[data-post]')].map(el => ({
        el, text: el.dataset.search, topics: JSON.parse(el.dataset.topics),
    }));

    let topic = '';

    const apply = () => {
        const query = input.value.trim();
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        posts.forEach(({ el, text, topics }) => {
            const match = words.every(w => text.includes(w)) && (!topic || topics.includes(topic));
            el.hidden = !match;
            if (match) shown++;
        });
        buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.topic === topic));

        const wanted = [query && `“${query}”`, topic && `in ${topic}`].filter(Boolean).join(' ');
        count.textContent = wanted && shown ? `${shown} ${shown === 1 ? 'post' : 'posts'} for ${wanted}`.replace('for in', 'in') : '';
        none.hidden = shown > 0;
        none.querySelector('p').textContent = shown ? '' : `No posts match ${wanted}. Try a shorter search or another topic.`;

        // Keep the search in the address so it can be shared
        const params = new URLSearchParams();
        if (query) params.set('q', query);
        if (topic) params.set('topic', topic);
        history.replaceState(null, '', params.size ? `?${params}` : location.pathname);
    };

    input.addEventListener('input', apply);
    buttons.forEach(b => b.addEventListener('click', () => { topic = b.dataset.topic; apply(); }));
    none.querySelector('button').addEventListener('click', () => { input.value = topic = ''; apply(); input.focus(); });

    const params = new URLSearchParams(location.search);
    input.value = params.get('q') ?? '';
    topic = buttons.some(b => b.dataset.topic === params.get('topic')) ? params.get('topic') : '';
    if (input.value || topic) apply();
}

// ── Posts: copy buttons on code ────────────────────────────────────────────
document.querySelectorAll('.code').forEach(block => {
    const button = document.createElement('button');
    button.className = 'copy';
    button.type = 'button';
    button.textContent = 'Copy';
    button.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(block.querySelector('code').textContent.trimEnd());
            button.textContent = 'Copied';
        } catch {
            button.textContent = 'Copy failed';
        }
        setTimeout(() => { button.textContent = 'Copy'; }, 1500);
    });
    block.append(button);
});

// ── Posts: contents list folds away on small screens, tracks reading on wide ones
const toc = document.querySelector('.toc');

if (toc) {
    if (window.matchMedia('(max-width: 1080px)').matches) toc.open = false;
    const links = new Map([...toc.querySelectorAll('a')].map(a => [decodeURIComponent(a.hash.slice(1)), a]));
    const observer = new IntersectionObserver(entries => {
        const entry = entries.find(e => e.isIntersecting);
        if (!entry) return;
        links.forEach(a => a.classList.remove('current'));
        links.get(entry.target.id)?.classList.add('current');
    }, { rootMargin: '0px 0px -75% 0px' });
    links.forEach((_, id) => { const h = document.getElementById(id); if (h) observer.observe(h); });
}

// ── Posts: don't loop videos for readers who asked for less motion ─────────
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.prose video').forEach(v => { v.autoplay = false; v.pause(); });
}
