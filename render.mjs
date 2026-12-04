/**
 * Static rendering for the cloud edition: one page per day, an index for
 * today, an archive listing, and a JSON feed.
 *
 * Mobile first: the pages are meant to be opened from an iPhone and added to
 * the Home Screen, so the viewport handles the notch, the palette follows
 * light/dark, and every target is at least 44px tall.
 *
 * @module dsh-daily-news-cloud/render
 */

const CATEGORY_COLORS = {
  政治外交: '#4d6bfe',
  军事安全: '#d64545',
  经济金融: '#c07d10',
  科技: '#7a5af8',
  灾害与社会: '#3f8f5f',
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** @param {unknown} value @returns {string} */
export function esc(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[&<>"']/g, char => ENTITIES[char])
}

/** @param {string} iso @returns {string} `HH:mm` in Asia/Shanghai. */
function clock(iso) {
  if (typeof iso !== 'string' || iso === '') return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false })
}

/** @param {string} iso @returns {string} `MM-DD HH:mm` in Asia/Shanghai. */
export function stamp(iso) {
  if (typeof iso !== 'string' || iso === '') return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date)
  const pick = type => parts.find(part => part.type === type)?.value ?? ''
  return `${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`
}

const STYLE = `
  :root {
    color-scheme: light dark;
    --bg: #f4f5f7; --card: #fff; --ink: #14161a; --muted: #5a6170; --faint: #8b91a0;
    --line: #e4e7ed; --accent: #4d6bfe; --shadow: 0 1px 2px rgba(16,24,40,.05);
    --safe-top: env(safe-area-inset-top, 0px); --safe-bottom: env(safe-area-inset-bottom, 0px);
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #101216; --card: #171a20; --ink: #e9edf5; --muted: #a3abb9; --faint: #79818f;
            --line: #262b34; --accent: #8b9dff; --shadow: none; }
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; background: var(--bg); color: var(--ink); }
  body { font: 16px/1.65 -apple-system, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
         padding-bottom: calc(28px + var(--safe-bottom)); }
  a { color: inherit; }
  .top { position: sticky; top: 0; z-index: 10; padding: calc(10px + var(--safe-top)) 16px 10px;
         background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: saturate(180%) blur(14px);
         border-bottom: 1px solid var(--line); }
  .top h1 { margin: 0; font-size: 20px; letter-spacing: .01em; }
  .top .sub { margin: 2px 0 0; color: var(--faint); font-size: 12.5px; }
  .pills { display: flex; gap: 8px; margin-top: 10px; }
  .pills a { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
             min-height: 40px; padding: 6px 10px; border-radius: 999px; border: 1px solid var(--line);
             background: var(--card); color: var(--muted); text-decoration: none; font-size: 14px; }
  .pills a b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
  .wrap { padding: 14px 16px 0; max-width: 720px; margin: 0 auto; }
  section { margin: 6px 0 26px; scroll-margin-top: 128px; }
  h2 { display: flex; align-items: baseline; gap: 8px; margin: 0 0 10px; font-size: 16px; }
  h2 span { color: var(--faint); font-size: 12px; font-weight: 400; }
  article { background: var(--card); border: 1px solid var(--line); border-radius: 14px;
            padding: 13px 14px; margin-bottom: 10px; box-shadow: var(--shadow); }
  .chip { display: inline-block; margin-bottom: 7px; padding: 2px 9px; border-radius: 999px;
          font-size: 11.5px; font-weight: 600; }
  h3 { margin: 0; font-size: 16.5px; line-height: 1.45; }
  h3 a { text-decoration: none; }
  h3 a:active { color: var(--accent); }
  p.sum { margin: 7px 0 0; color: var(--muted); font-size: 14.5px; }
  .meta { margin: 9px 0 0; color: var(--faint); font-size: 12px; display: flex; gap: 6px; flex-wrap: wrap; }
  .meta i { font-style: normal; opacity: .5; }
.meta a { color: var(--accent); text-decoration: none; }
  .empty { margin: 24px 0; padding: 36px 18px; text-align: center; color: var(--muted);
           background: var(--card); border: 1px solid var(--line); border-radius: 14px; }
  .empty strong { display: block; margin-bottom: 6px; color: var(--ink); font-size: 16px; }
  .cover { margin: 14px 0 0; color: var(--faint); font-size: 12px; line-height: 1.7; }
  .foot { margin: 10px 0 0; padding: 16px 2px 0; border-top: 1px solid var(--line);
          color: var(--faint); font-size: 12px; display: flex; gap: 10px; flex-wrap: wrap; }
  .foot .right { margin-left: auto; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li { background: var(--card); border: 1px solid var(--line); border-radius: 14px; margin-bottom: 10px; }
  .list a { display: flex; align-items: center; gap: 10px; padding: 14px 16px; min-height: 52px;
            text-decoration: none; }
  .list a span { color: var(--faint); font-size: 13px; margin-left: auto; }
`

/**
 * @param {{title: string, body: string, description?: string, manifest?: boolean}} options
 * @returns {string}
 */
function shell({ title, body, description = '每日要闻：国内与国外重要新闻，每天 08:00 更新。', manifest = true }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#4d6bfe" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14161a" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="今日要闻">
${manifest ? '<link rel="manifest" href="manifest.webmanifest">' : ''}
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<title>${esc(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>`
}

/**
 * One day's page.
 * @param {{digest: object, date: string, isToday: boolean, archiveHref?: string, previous?: {date: string, href: string} | null}} options
 * @returns {string}
 */
export function renderDay({ digest, date, isToday, archiveHref, previous }) {
  const sections = [
    { id: 'domestic', title: '国内', items: digest.sections.domestic },
    { id: 'world', title: '国外', items: digest.sections.world },
  ]
  const total = sections.reduce((sum, section) => sum + section.items.length, 0)
  const pills = sections
    .map(section => `<a href="#${section.id}"><span>${esc(section.title)}</span> <b>${section.items.length}</b></a>`)
    .join('')

  const body = sections.map(section => {
    const items = section.items.map(item => {
      const color = CATEGORY_COLORS[item.category] ?? '#4d6bfe'
      const meta = [item.source, clock(item.publishedAt)].filter(Boolean)
      return `<article>
  <span class="chip" style="color:${color};background:${color}1f">${esc(item.category)}</span>
  <h3>${esc(item.title)}</h3>
  ${item.summary ? `<p class="sum">${esc(item.summary)}</p>` : ''}
  ${meta.length || item.url ? `<p class="meta">${meta.map(esc).join('<i>·</i>')}${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">原文 ↗</a>` : ''}</p>` : ''}
</article>`
    }).join('\n')
    return `<section id="${section.id}">
  <h2>${esc(section.title)}<span>${section.items.length} 条</span></h2>
  ${items || '<div class="empty">这一栏今天没有收录要闻。</div>'}
</section>`
  }).join('\n')

  const sub = [
    digest.date,
    `共 ${total} 条`,
    digest.generatedAt ? `${stamp(digest.generatedAt)} 生成` : '',
    digest.llm?.used ? '模型整理' : '自动聚合',
  ].filter(Boolean).join(' · ')

  const foot = [
    previous ? `<a href="${esc(previous.href)}">前一天 ${esc(previous.date)}</a>` : '',
    archiveHref ? `<a href="${esc(archiveHref)}">全部日期</a>` : '',
    '<a href="install.html">装到手机</a>',
    '<span class="right">每天 08:00 云端更新</span>',
  ].filter(Boolean).join('')

  const coverage = digest.stats?.coverage
  const coverageLine = coverage && Object.keys(coverage).length > 0
    ? `<p class="cover">今日覆盖：${Object.entries(coverage)
      .sort((left, right) => right[1] - left[1])
      .map(([name, count]) => `${esc(name)} ${count}`)
      .join(' · ')}</p>`
    : ''

  return shell({
    title: `${date} 今日要闻`,
    body: `<div class="top">
  <h1>今日要闻</h1>
  <p class="sub">${esc(sub)}</p>
  <nav class="pills">${pills}</nav>
</div>
<div class="wrap">
${body}
${coverageLine}
<div class="foot">${foot}</div>
</div>`,
  })
}

/**
 * Archive listing of every page in the output directory.
 * @param {{dates: string[]}} options
 * @returns {string}
 */
export function renderArchive({ dates }) {
  const items = dates.map(date => `<li><a href="${esc(date)}.html">${esc(date)} 要闻<span>${esc(dateLabel(date))}</span></a></li>`).join('\n')
  return shell({
    title: '要闻归档',
    body: `<div class="top">
  <h1>要闻归档</h1>
  <p class="sub">每天 08:00 自动生成</p>
  <nav class="pills"><a href="index.html"><span>回到今天</span> <b>→</b></a></nav>
</div>
<div class="wrap">
  ${dates.length === 0 ? '<div class="empty"><strong>还没有归档</strong>等今天的要闻生成后就会出现。</div>' : `<ul class="list">\n${items}\n</ul>`}
</div>`,
  })
}

/** @param {string} date `YYYY-MM-DD` @returns {string} `周三` style weekday. */
function dateLabel(date) {
  const parsed = new Date(`${date}T08:00:00+08:00`)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'long' }).format(parsed)
}

/**
 * The web app manifest, so Add to Home Screen opens full screen.
 * @returns {string}
 */
export function manifest() {
  return JSON.stringify({
    name: '今日要闻',
    short_name: '要闻',
    description: '每天 08:00 更新的国内外要闻',
    start_url: './index.html',
    scope: './',
    display: 'standalone',
    background_color: '#f4f5f7',
    theme_color: '#4d6bfe',
    lang: 'zh-CN',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  })
}
