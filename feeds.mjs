/**
 * Feed catalog and parsing shared by every cloud build.
 *
 * Kept dependency-free and separate from the plugin so GitHub Actions can run
 * it with nothing but Node: no install step, no lockfile, no build.
 *
 * @module dsh-daily-news-cloud/feeds
 */

import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'

/**
 * `pool` decides which side of the digest a headline can appear on:
 * - `cn`      a China-only feed, always domestic
 * - `world`   an international feed, always world
 * - `tech-cn` Chinese-language tech, domestic
 * - `tech-en` English-language tech, world
 * - `mixed`   a general firehose (中国新闻网滚动); routed per item by keywords
 */
export const FEEDS = [
  // —— 国内：权威口径优先（国务院文件） ——
  { id: 'gov-cn', pool: 'cn', source: '中国政府网', url: 'http://www.gov.cn/pushinfo/v150203/rss.xml' },
  { id: 'chinanews-scroll', pool: 'mixed', source: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/scroll-news.xml' },
  { id: 'chinanews-china', pool: 'cn', source: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/china.xml' },
  { id: 'chinanews-finance', pool: 'cn', source: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/finance.xml' },
  { id: 'chinanews-society', pool: 'cn', source: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/society.xml' },
  { id: 'jiemian', pool: 'cn', source: '界面新闻', url: 'https://a.jiemian.com/index.php?m=article&a=rss' },
  // —— 国外 ——
  { id: 'chinanews-world', pool: 'world', source: '中国新闻网', url: 'https://www.chinanews.com.cn/rss/world.xml' },
  { id: 'cgtn-world', pool: 'world', source: 'CGTN', url: 'https://www.cgtn.com/subscribe/rss/section/world.xml' },
  { id: 'globaltimes', pool: 'world', source: '环球时报', url: 'https://www.globaltimes.cn/rss/outbrain.xml' },
  { id: 'npr-world', pool: 'world', source: 'NPR', url: 'https://feeds.npr.org/1004/rss.xml' },
  { id: 'france24', pool: 'world', source: 'France 24', url: 'https://www.france24.com/en/rss' },
  { id: 'skynews-world', pool: 'world', source: 'Sky News', url: 'https://feeds.skynews.com/feeds/rss/world.xml' },
  { id: 'yna', pool: 'world', source: '韩联社', url: 'https://en.yna.co.kr/RSS/news.xml' },
  { id: 'tass', pool: 'world', source: '塔斯社', url: 'https://tass.com/rss/v2.xml' },
  { id: 'ars-technica', pool: 'tech-en', source: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { id: 'wsj-world', pool: 'world', source: '华尔街日报', url: 'https://feeds.a.dj.com/rss/RSSWorldNews.xml' },
  { id: 'cnbc-top', pool: 'world', source: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
  { id: 'cnbc-tech', pool: 'tech-en', source: 'CNBC', url: 'https://www.cnbc.com/id/19854910/device/rss/rss.html' },
  { id: 'defense-news', pool: 'world', source: 'Defense News', url: 'https://www.defensenews.com/arc/outboundfeeds/rss/' },
  { id: 'war-zone', pool: 'world', source: 'The War Zone', url: 'https://www.thedrive.com/the-war-zone/feed' },
  // —— 科技 ——
  { id: 'ithome', pool: 'tech-cn', source: 'IT之家', url: 'https://www.ithome.com/rss/' },
  { id: '36kr', pool: 'tech-cn', source: '36氪', url: 'https://www.36kr.com/feed' },
  { id: 'sspai', pool: 'tech-cn', source: '少数派', url: 'https://sspai.com/feed' },
  { id: 'zdnet', pool: 'tech-en', source: 'ZDNet', url: 'https://www.zdnet.com/news/rss.xml' },
]

/** Categories the curated output may use; also the vocabulary the prompt names. */
export const CATEGORIES = ['政治外交', '军事安全', '经济金融', '科技', '灾害与社会']

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** @param {unknown} text @returns {string} */
function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z#0-9]+);/g, (match, token) => ENTITIES[token] ?? match)
}

/**
 * Strip markup in both escaped and raw form. Feeds deliver either, so entities
 * are decoded before and after the tag pass.
 * @param {unknown} html @returns {string}
 */
export function stripHtml(html) {
  const decoded = decodeEntities(String(html ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
  return decodeEntities(decoded.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/** @param {string} text @param {number} max @returns {string} */
export function clip(text, max) {
  const value = String(text ?? '')
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value
}

/** @param {string} fragment @param {string} tag @returns {string | undefined} */
function tagText(fragment, tag) {
  const cdata = new RegExp(`<${tag}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, 'i')
  const plain = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i')
  const hit = cdata.exec(fragment) ?? plain.exec(fragment)
  if (hit === null) return undefined
  const value = stripHtml(hit[1])
  return value === '' ? undefined : value
}

/** @param {string} fragment @returns {string | undefined} */
function entryLink(fragment) {
  const href = /<link[^>]*\brel=["']?alternate["']?[^>]*\bhref=["']([^"']+)["']/i.exec(fragment)
    ?? /<link[^>]*\bhref=["']([^"']+)["']/i.exec(fragment)
  if (href !== null) return decodeEntities(href[1]).trim()
  const plain = /<link[^>]*>([\s\S]*?)<\/link>/i.exec(fragment)
  if (plain === null) return undefined
  const value = decodeEntities(plain[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim()
  return value === '' ? undefined : value
}

/**
 * Parse RSS 2.0 or Atom.
 * @param {string} xml @returns {{title: string, url: string, summary: string, publishedAt: string | null}[]}
 */
export function parseFeed(xml) {
  const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map(match => match[0])
  const entries = items.length > 0 ? [] : [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map(match => match[0])
  const parsed = []
  for (const block of items.length > 0 ? items : entries) {
    const title = tagText(block, 'title')
    const link = entryLink(block)
    if (title === undefined || link === undefined || !/^https?:\/\//i.test(link)) continue
    const summary = tagText(block, 'description')
      ?? tagText(block, 'summary')
      ?? tagText(block, 'content:encoded')
      ?? tagText(block, 'content')
      ?? ''
    const rawDate = tagText(block, 'pubDate')
      ?? tagText(block, 'published')
      ?? tagText(block, 'updated')
      ?? tagText(block, 'dc:date')
    const date = rawDate === undefined ? null : new Date(rawDate)
    parsed.push({
      title,
      url: link,
      summary,
      publishedAt: date !== null && Number.isFinite(date.getTime()) ? date.toISOString() : null,
    })
  }
  return parsed
}

/**
 * Download one URL as text with node's core http client.
 *
 * `fetch` is deliberately avoided here: on some Node builds a server that
 * truncates a chunked body makes the bundled parser trip an internal
 * assertion, which kills the whole process instead of failing one feed.
 * @param {string} url @param {{timeoutMs?: number, headers?: Record<string, string>, redirects?: number}} options
 * @returns {Promise<string>}
 */
function httpText(url, { timeoutMs = 15000, headers = {}, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? httpsGet : httpGet
    const request = client(url, { headers }, response => {
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (status >= 300 && status < 400 && location && redirects > 0) {
        response.resume()
        resolve(httpText(new URL(location, url).toString(), { timeoutMs, headers, redirects: redirects - 1 }))
        return
      }
      if (status < 200 || status >= 300) {
        response.resume()
        reject(new Error(`HTTP ${status}`))
        return
      }
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      response.on('error', reject)
    })
    request.setTimeout(timeoutMs, () => request.destroy(new Error('timeout')))
    request.on('error', reject)
  })
}

/**
 * Fetch every feed and flatten the results.
 *
 * Feeds are fetched in small batches: eighteen simultaneous requests from a CI
 * runner occasionally trips the runtime's abort handling, and the extra minute
 * costs nothing at 08:00.
 * @param {{hours?: number, timeoutMs?: number, batchSize?: number}} options
 * @returns {Promise<{items: object[], errors: string[], feedCount: number}>}
 */
export async function collectFeeds({ hours = 30, timeoutMs = 15000, batchSize = 6 } = {}) {
  const since = Date.now() - hours * 60 * 60 * 1000
  const results = []
  for (let start = 0; start < FEEDS.length; start += batchSize) {
    const batch = FEEDS.slice(start, start + batchSize)
    const settled = await Promise.allSettled(batch.map(async feed => {
      const text = await httpText(feed.url, {
        timeoutMs,
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36 dsh-daily-news-cloud/1.0',
          accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.8',
          'accept-encoding': 'identity',
        },
      })
      const items = parseFeed(text)
      if (items.length === 0) throw new Error('no items in feed')
      return { feed, items }
    }))
    results.push(...settled)
  }

  const errors = []
  const seen = new Set()
  const items = []
  let feedCount = 0
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      const feed = FEEDS[index]
      const message = result.reason instanceof Error ? result.reason.message : String(result.reason)
      errors.push(`${feed.source}: ${message}`)
      continue
    }
    feedCount += 1
    for (const item of result.value.items) {
      const key = dedupeKey(item)
      if (seen.has(key)) continue
      seen.add(key)
      const timestamp = item.publishedAt === null ? 0 : Date.parse(item.publishedAt)
      // Undated items are how archive feeds leak 2022 stories into today's digest.
      if (timestamp === 0) continue
      if (timestamp < since) continue
      if (item.title.replace(/\s+/g, '').length < 4) continue
      items.push({
        title: clip(item.title, 160),
        summary: clip(item.summary, 300),
        url: item.url,
        source: result.value.feed.source,
        pool: result.value.feed.pool,
        publishedAt: item.publishedAt,
        timestamp,
      })
    }
  }
  items.sort((left, right) => right.timestamp - left.timestamp)
  return { items, errors, feedCount }
}

/** @param {{url: string}} item @returns {string} */
function dedupeKey(item) {
  try {
    const url = new URL(item.url)
    return `${url.hostname}${url.pathname.replace(/\/+$/, '')}`.toLowerCase()
  } catch {
    return item.title.replace(/\s+/g, '').toLowerCase()
  }
}
