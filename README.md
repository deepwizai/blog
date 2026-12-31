Website Link: https://deepwizai.github.io/blog/

# DeepwizAI blog

A static site. Posts live in `posts/`, one folder each. Every push to `main` builds the pages and publishes them through GitHub Actions.

## Write a post

Open the writing tool at https://deepwizai.github.io/blog/write/ (or open `deepwizai-writer.html` on your computer), write, and choose **Export post**. You get a zip with the text and images. **Open example** shows every feature: equations, numbered references, theorems, GIFs, code, tables.

The tool runs entirely in the browser. Drafts are saved only in the browser you write in, so export to keep a copy or move to another computer.

## Publish a post

1. Open the contributor's zip in the writing tool (**Open post**) to review or edit it. Export again if you changed anything.
2. Unzip it. You get one folder, for example `my-post/`, holding `post.md` and `images/`.
3. Put that folder in `posts/`. On GitHub: open `posts/`, choose **Add file > Upload files**, drag the folder in, commit.

The post appears on its section page, in the RSS feed, and on the home page if it is the newest in its section. The folder name becomes the address, so don't rename it after publishing.

If something is wrong (a missing image, an equation that doesn't compile), the build stops, the live site stays as it was, and the Actions tab shows the file and line. Pull requests get the same check without publishing.

## Preview on your computer

Needs Node 20 or newer.

    npm install
    npm run dev

Open http://localhost:4000/blog/. This includes drafts (`draft: true` in `post.md`), which are never published. Restart it after changing anything in `tools/`.

The `posts/sample-*` folders are drafts that fill the preview. Delete them whenever you like. Keep `posts/writing-guide`: it is the example inside the writing tool.

## Turn on comments

Comments use [giscus](https://giscus.app), which stores them in this repository's GitHub Discussions. Until these steps are done, posts have no comment box.

1. Repository **Settings > General > Features**: tick **Discussions**.
2. Install the giscus app on this repository: https://github.com/apps/giscus
3. On https://giscus.app enter `deepwizai/blog`, pick the **Announcements** category, and copy `data-repo-id` and `data-category-id` into `comments` in `site.config.json`.

## Where things are

| File | What it does |
|:--|:--|
| `index.html` | Home page. Its header and footer are reused on every page |
| `style.css`, `main.js` | Original theme, menu and hero |
| `pages.css`, `pages.js` | Section pages, posts, search |
| `about.md` | About Us page |
| `site.config.json` | Section names and descriptions, LaTeX shortcuts, comments |
| `tools/render.mjs` | Turns a post into HTML, for both the site and the writing tool |
| `tools/build.mjs` | Builds the site into `_site/` |
| `tools/writer/` | The writing tool |
