/**
 * Build entry for the cloud edition.
 *
 *   node build.mjs
 *
 * Writes the static site into ./docs: one page per day, an index for today, an
 * archive, a JSON feed, the web-app manifest, and the icons. Designed to run
 * unattended in GitHub Actions once a day; it exits non-zero only when nothing
 * could be collected, so a bad morning leaves the previous day published.
 *
 * Environment:
 *   DEEPSEEK_API_KEY  optional — enables model curation
 *   DEEPSEEK_MODEL    optional — defaults to deepseek-chat
 *   NEWS_LIMIT        optional — domestic items, default 10
 *   NEWS_LIMIT_WORLD  optional — world items, default 15
 *
 * @module dsh-daily-news-cloud/build
 */

import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectFeeds } from './feeds.mjs'
import { curate } from './curate.mjs'
import { manifest, renderArchive, renderDay } from './render.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'docs')
const ASSETS = join(HERE, 'assets')
const TIME_ZONE = 'Asia/Shanghai'

/** @param {...unknown} parts */
function log(...parts) {
  console.log('[build]', ...parts)
}

/** @returns {string} today's date in the digest time zone. */
function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
}

/**
 * One collection attempt, with a single retry for transient network/runtime
 * trouble — a cron that publishes nothing is worse than one that takes two
 * minutes.
 * @returns {Promise<{items: object[], errors: string[], feedCount: number}>}
 */
async function collectWithRetry() {
  try {
    return await collectFeeds({ hours: 30 })
  } catch (error) {
    log('collection failed, retrying once:', error instanceof Error ? error.message : String(error))
    await new Promise(resolve => setTimeout(resolve, 4000))
    return await collectFeeds({ hours: 30 })
  }
}

/**
 * Write one file, creating parent directories.
 * @param {string} path @param {string} content
 */
async function write(path, content) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, 'utf8')
}

/** @returns {Promise<string[]>} every `YYYY-MM-DD.html` already published, newest first. */
async function publishedDates() {
  try {
    const files = await readdir(OUT)
    return files
      .map(file => /^(\d{4}-\d{2}-\d{2})\.html$/.exec(file)?.[1])
      .filter(Boolean)
      .sort()
      .reverse()
  } catch {
    return []
  }
}

/**
 * Load a hand-picked edition.
 * @param {string} path @returns {Promise<{sections: {domestic: object[], world: object[]}, llm: {used: boolean, model: string}}>}
 */
async function readPicks(path) {
  const picks = JSON.parse(await readFile(path, 'utf8'))
  const clean = list => (list ?? []).map(entry => ({
    id: entry.id ?? entry.title,
    title: entry.title,
    summary: entry.summary ?? '',
    category: entry.category,
    url: entry.url ?? '',
    source: entry.source ?? '编辑精选',
  }))
  log(`picks: domestic ${clean(picks.domestic).length}, world ${clean(picks.world).length}`)
  return {
    sections: { domestic: clean(picks.domestic), world: clean(picks.world) },
    llm: { used: false, model: 'editor-picks' },
  }
}

async function main() {
  const date = today()
  log('date', date)

  const { items, errors, feedCount } = await collectWithRetry()
  log(`feeds ${feedCount}/18, candidates ${items.length}, errors ${errors.length}`)
  if (errors.length > 0) log('feed errors:', errors.slice(0, 5).join(' | '))
  if (items.length === 0) {
    console.error('[build] no candidates at all — refusing to publish an empty page')
    process.exit(2)
  }

  const limit = Number(process.env.NEWS_LIMIT ?? 10)
  const worldLimit = Number(process.env.NEWS_LIMIT_WORLD ?? 20)
  // An editor can hand-pick the day (NEWS_PICKS=path/to/picks.json). The rules
  // remain the default; this is the escape hatch for a day that deserves a
  // human read rather than a keyword score.
  const { sections, llm } = process.env.NEWS_PICKS
    ? await readPicks(process.env.NEWS_PICKS)
    : await curate({
      items,
      apiKey: process.env.DEEPSEEK_API_KEY,
      model: process.env.DEEPSEEK_MODEL ?? 'deepseek-chat',
      limit,
      worldLimit,
      log,
    })
  log(`sections: domestic ${sections.domestic.length}, world ${sections.world.length}, llm ${llm.used ? llm.model : 'heuristic'}`)

  /**
   * Custom picks carry free-form labels; fold them into the buckets the footer
   * reports so the coverage line stays readable.
   * @param {string} label @returns {string}
   */
  const coverageBucket = label => {
    if (/军事|俄乌|中东|美俄|冲突|国防|战争/.test(label)) return '军事安全'
    if (/科技|半导体|制造|科研|科学|网络|AI|航天/.test(label)) return '科技'
    if (/金融|经济|贸易|货币|外贸|基建|市场|企业/.test(label)) return '经济金融'
    if (/法治|判决|司法/.test(label)) return '法治'
    if (/民生|社会|灾害|气候/.test(label)) return '社会民生'
    return '政治外交'
  }

  const coverage = {}
  for (const item of [...sections.domestic, ...sections.world]) {
    const key = coverageBucket(item.category)
    coverage[key] = (coverage[key] ?? 0) + 1
  }

  const digest = {
    version: 1,
    date,
    generatedAt: new Date().toISOString(),
    timeZone: TIME_ZONE,
    llm,
    stats: {
      candidates: items.length,
      feeds: feedCount,
      feedTotal: 18,
      domestic: sections.domestic.length,
      world: sections.world.length,
      coverage,
    },
    feedErrors: errors,
    sections,
  }

  const previousDates = (await publishedDates()).filter(existing => existing !== date)
  const previous = previousDates[0] ?? null

  await write(join(OUT, `${date}.html`), renderDay({
    digest,
    date,
    isToday: true,
    archiveHref: 'archive.html',
    previous: previous === null ? null : { date: previous, href: `${previous}.html` },
  }))
  await write(join(OUT, 'index.html'), await readFile(join(OUT, `${date}.html`), 'utf8'))
  await write(join(OUT, 'archive.html'), renderArchive({ dates: [date, ...previousDates] }))
  await write(join(OUT, 'digest.json'), `${JSON.stringify(digest, null, 2)}\n`)
  await write(join(OUT, 'manifest.webmanifest'), manifest())

  for (const icon of ['icon-180.png', 'icon-192.png', 'icon-512.png']) {
    try {
      await copyFile(join(ASSETS, icon), join(OUT, icon))
    } catch {
      log(`icon missing: ${icon}`)
    }
  }

  log('wrote', join(OUT, 'index.html'))
}

await main()
