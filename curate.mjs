/**
 * Curation: turn a pile of headlines into two short sections.
 *
 * Preferred path is the DeepSeek chat API (`DEEPSEEK_API_KEY` in the Actions
 * secrets). Without a key the same candidate list is ranked with local
 * heuristics instead, so a fresh fork still publishes something useful on its
 * first run.
 *
 * @module dsh-daily-news-cloud/curate
 */

import { CATEGORIES, clip } from './feeds.mjs'

/** @typedef {{title: string, category: string, summary: string, source: string, url: string, publishedAt: string | null}} CuratedItem */

const RULES = [
  '你是一位资深中文新闻编辑，负责为一个中文读者整理当天的要闻。',
  '读者背景：生活在中国大陆，关心国内发展，也希望一眼看懂世界发生了什么。',
  '',
  '任务：从提供的候选标题中挑出当天最重要的新闻，分成「国内」和「国外」两部分。',
  '',
  '选择标准：',
  '1. 只保留具有公共影响力的事件：政策与政治动向、外交与安全、重大经济金融与市场事件、重要科技进展、重大灾害与事故、引发广泛关注的社会事件。',
  '2. 「国内」指发生在中国大陆及港澳台的事件；其余全部归入「国外」。',
  '3. 同一事件只保留一条最有代表性的；多家媒体报道同一事件时合并为一条。',
  '4. 软文、抽奖、广告、活动预告、娱乐八卦、单纯赛事比分不要选。',
  '5. 每部分最多 10 条，宁缺毋滥。',
  '',
  '每条输出字段：',
  '- id：候选条目的编号（列表行首数字），必须原样照抄。',
  '- title：中文标题，不超过 34 个字，准确、具体、不夸大。',
  '- category：只能是 政治外交 / 军事安全 / 经济金融 / 科技 / 灾害与社会 之一。',
  '- summary：2-4 句中文摘要，120-280 个字，只陈述事实。',
  '',
  '只输出一个 JSON 对象，不要 markdown 代码块或解释：',
  '{"国内":[{"id":3,"title":"…","category":"…","summary":"…"}],"国外":[{"id":7,…}]}',
].join('\n')

const CATEGORY_HINTS = [
  { category: '经济金融', pattern: /经济|金融|股|市场|央行|利率|汇率|贸易|关税|通胀|GDP|楼市|房价|财政|投资|企业|银行|债|油价|金价|ETF|基金/i },
  { category: '科技', pattern: /科技|芯片|半导体|人工智能|AI|机器人|航天|卫星|火箭|疫苗|药物|算法|互联网|大模型|手机|操作系统|量子|新能源/i },
  { category: '军事安全', pattern: /军|军事|导弹|战舰|航母|演习|战争|停火|冲突|袭击|国防|安全|核|恐怖/i },
  { category: '灾害与社会', pattern: /地震|洪水|台风|暴雨|火灾|爆炸|事故|灾害|疫情|死亡|遇难|救援|抗议|罢工|选举|判决|逮捕|失踪/i },
  { category: '政治外交', pattern: /外交|总统|总理|主席|会谈|访问|峰会|议会|政府|政策|法案|制裁|联合国|条约/i },
]

/** Copy that is almost always promotional rather than news. */
const NOISE = /涨停|跌停|ETF|净值|基金|券商晨会|评级|目标价|发布会预告|抽奖|福利|优惠|直播预告|招股|申购|中签|彩票/

/**
 * Signals that a headline from the mixed 中国新闻网 scroll feed is about China.
 * Only that firehose needs the test: the other feeds already declare a side.
 */
const CHINA_SIGNAL = /中国|中方|北京|上海|天津|重庆|广东|江苏|浙江|山东|河南|四川|湖北|湖南|福建|安徽|河北|陕西|辽宁|吉林|黑龙江|江西|山西|云南|贵州|广西|海南|甘肃|青海|宁夏|新疆|西藏|内蒙古|香港|澳门|台湾|国务院|中央|全国|习近平|李强|央行|人民币|A股|沪深|阿里|腾讯|百度|字节|华为|小米|蔚来|比亚迪|京东|美团|拼多多|网易|滴滴|宁德时代|中芯|大疆|小红书|微博|知乎|快手|成都|深圳|广州|杭州|南京|武汉|西安|苏州|长沙|合肥|青岛|厦门|宁波|无锡|郑州|济南|福州|昆明|贵阳|南宁|海口|兰州|银川|西宁|乌鲁木齐|拉萨|呼和浩特|沈阳|长春|哈尔滨|石家庄|太原/

/**
 * Places and actors that mark a headline as foreign. Used to move a story out
 * of the domestic side when the Chinese firehose carries world news.
 */
const FOREIGN_SIGNAL = /美国|美方|俄罗斯|俄军|乌克兰|日本|韩国|朝鲜|印度|巴基斯坦|以色列|伊朗|英国|法国|德国|欧盟|北约|联合国|菲律宾|越南|泰国|尼泊尔|缅甸|叙利亚|土耳其|巴西|阿根廷|墨西哥|加拿大|澳大利亚|新西兰|非洲|欧洲|中东|白宫|五角大楼|路透社|法新社|美联社/

/** @param {string} text @returns {string} */
function inferCategory(text) {
  for (const hint of CATEGORY_HINTS) if (hint.pattern.test(text)) return hint.category
  return '政治外交'
}

/** @param {string} text @returns {string} */
function titleKey(text) {
  return String(text).replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
}

/**
 * Bigram overlap of two title keys — enough to merge the same event reported
 * twice without a fuzzy-match dependency.
 * @param {string} left @param {string} right @returns {number}
 */
function similarity(left, right) {
  if (left.length < 4 || right.length < 4) return 0
  const grams = new Set()
  for (let i = 0; i < left.length - 1; i++) grams.add(left.slice(i, i + 2))
  let hits = 0
  for (let i = 0; i < right.length - 1; i++) if (grams.has(right.slice(i, i + 2))) hits++
  return hits / Math.max(1, Math.min(left.length, right.length) - 1)
}

/**
 * Merge near-duplicate headlines, preferring the earliest copy.
 * @param {object[]} items @returns {object[]}
 */
function mergeDuplicates(items) {
  const kept = []
  for (const item of items) {
    const key = titleKey(item.title)
    const duplicate = kept.find(existing => similarity(titleKey(existing.title), key) > 0.62)
    if (duplicate === undefined) kept.push(item)
  }
  return kept
}

/**
 * Score one headline for the no-model fallback.
 * @param {object} item @returns {number}
 */
function score(item) {
  const ageHours = item.timestamp === 0 ? 12 : Math.min(30, Math.max(0, (Date.now() - item.timestamp) / 3_600_000))
  let value = 10 - ageHours / 3
  if (CATEGORY_HINTS.some(hint => hint.pattern.test(item.title))) value += 2
  if (NOISE.test(item.title)) value -= 6
  return value
}

/**
 * Local fallback: rank, dedupe, categorise, and keep the feed description as a
 * short summary.
 * @param {object[]} pool @param {number} limit @returns {CuratedItem[]}
 */
function heuristicSection(pool, limit) {
  const ranked = mergeDuplicates([...pool].sort((left, right) => score(right) - score(left)))
  return ranked.slice(0, limit).map(item => ({
    title: clip(item.title, 80),
    category: inferCategory(`${item.title} ${item.summary}`),
    summary: clip(item.summary, 300),
    source: item.source,
    url: item.url,
    publishedAt: item.publishedAt,
  }))
}

/** @param {object[]} items @param {number} max @returns {string} */
function numbered(items, max) {
  return items.slice(0, max).map((item, index) => {
    const description = clip(item.summary ?? '', 300)
    const when = item.publishedAt === null ? '' : ` | 时间 ${item.publishedAt}`
    return `${index + 1}. [${item.pool}] ${item.title}${description === '' ? '' : ` | 摘要 ${description}`} | 来源 ${item.source} | 链接 ${item.url}${when}`
  }).join('\n')
}

/**
 * Call the DeepSeek chat API once and return its parsed JSON plus token usage.
 * @param {{key: string, model: string, prompt: string}} options
 * @returns {Promise<{data: Record<string, unknown>, usage: {prompt: number, completion: number, cached: number}}>}
 */
async function callModel({ key, model, prompt }) {
  const response = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: RULES },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 3000,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(150_000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`DeepSeek API ${response.status}: ${detail.slice(0, 200)}`)
  }
  const body = await response.json()
  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || content.trim() === '') throw new Error('模型返回了空内容')
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型返回里没有 JSON')
  const usage = {
    prompt: Number(body?.usage?.prompt_tokens ?? 0),
    completion: Number(body?.usage?.completion_tokens ?? 0),
    cached: Number(body?.usage?.prompt_cache_hit_tokens ?? 0),
  }
  return { data: JSON.parse(content.slice(start, end + 1)), usage }
}

/**
 * Map model output back onto the numbered candidates so links and sources stay
 * authoritative.
 * @param {unknown} raw @param {object[]} candidates @param {number} limit @returns {CuratedItem[]}
 */
function resolve(raw, candidates, limit) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue
    const id = Number.parseInt(String(entry.id ?? ''), 10)
    const primary = Number.isInteger(id) && id >= 1 && id <= candidates.length ? candidates[id - 1] : undefined
    const title = typeof entry.title === 'string' ? entry.title.trim() : primary?.title
    if (!title) continue
    const category = CATEGORIES.includes(entry.category) ? entry.category : inferCategory(title)
    out.push({
      title: clip(title, 80),
      category,
      summary: clip(typeof entry.summary === 'string' ? entry.summary : (primary?.summary ?? ''), 300),
      source: primary?.source ?? '综合',
      url: primary?.url ?? '',
      publishedAt: primary?.publishedAt ?? null,
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * True when the text is mostly Latin letters, i.e. worth translating.
 * @param {string} text @returns {boolean}
 */
function needsTranslation(text) {
  const letters = (text.match(/[A-Za-z]/g) ?? []).length
  return letters >= 8 && letters / Math.max(1, text.length) > 0.35
}

/**
 * Keyless translators, tried in order. Both are public endpoints, so failures
 * are expected and simply fall through to the next provider.
 * @param {string} text @returns {Promise<string>}
 */
async function translateViaMyMemory(text) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|zh-CN`
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) })
  if (!response.ok) throw new Error(`mymemory ${response.status}`)
  const data = await response.json()
  const out = String(data?.responseData?.translatedText ?? '').trim()
  if (out === '' || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(out)) throw new Error('mymemory empty')
  return out
}

/** @param {string} text @returns {Promise<string>} */
async function translateViaGoogle(text) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(text)}`
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) })
  if (!response.ok) throw new Error(`translate ${response.status}`)
  const data = await response.json()
  const parts = Array.isArray(data?.[0]) ? data[0] : []
  const joined = parts.map(part => (Array.isArray(part) ? part[0] : '')).join('').trim()
  if (joined === '') throw new Error('translate empty')
  return joined
}

/** @param {number} ms @returns {Promise<void>} */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Translate one string to Chinese, retrying across providers.
 * @param {string} text @returns {Promise<string>}
 */
async function translateText(text) {
  let lastError = new Error('translate failed')
  for (const translate of [translateViaMyMemory, translateViaGoogle]) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await translate(text)
        // Some providers answer 200 with the source text when they give up.
        if (!/[\u3400-\u9fff]/.test(result)) throw new Error('no chinese in result')
        return result
      } catch (error) {
        lastError = error
        await sleep(500 * (attempt + 1))
      }
    }
  }
  throw lastError
}

/**
 * Translate a section in place; failures keep the original text.
 * @param {CuratedItem[]} items @param {(...parts: unknown[]) => void} log
 * @returns {Promise<CuratedItem[]>}
 */
async function translateItems(items, log) {
  const out = []
  let translated = 0
  let wanted = 0
  for (const item of items) {
    const next = { ...item }
    try {
      if (needsTranslation(next.title)) {
        wanted += 1
        next.title = clip(await translateText(next.title), 80)
        translated += 1
      }
      if (needsTranslation(next.summary)) next.summary = clip(await translateText(next.summary), 300)
    } catch (error) {
      log(`curate: translate skipped (${error instanceof Error ? error.message : error})`)
    }
    await sleep(400)
    out.push(next)
  }
  if (wanted > 0) log(`curate: translated ${translated}/${wanted} headlines`)
  return out
}

/**
 * Curate the candidate pool into the two sections.
 * @param {{items: object[], apiKey?: string, model?: string, limit?: number, maxCandidates?: number, log?: (...parts: unknown[]) => void}} options
 * @returns {Promise<{sections: {domestic: CuratedItem[], world: CuratedItem[]}, llm: {used: boolean, model: string, error?: string}}>}
 */
export async function curate({ items, apiKey, model = 'deepseek-chat', limit = 10, maxCandidates = 45, log = () => {} }) {
  const isDomestic = item => {
    const text = `${item.title} ${item.summary}`
    const foreign = FOREIGN_SIGNAL.test(text)
    if (item.pool === 'world') return false
    if (item.pool === 'tech-en') return false
    if (item.pool === 'cn') return !foreign || CHINA_SIGNAL.test(text)
    if (item.pool === 'tech-cn') return !foreign || CHINA_SIGNAL.test(text)
    // mixed: the Chinese firehose, decide by what the headline is about
    return CHINA_SIGNAL.test(text) && !(foreign && !CHINA_SIGNAL.test(text))
  }
  const cnPool = items.filter(isDomestic)
  const worldPool = items.filter(item => !isDomestic(item))
  const cnCandidates = cnPool.slice(0, maxCandidates)
  const worldCandidates = worldPool.slice(0, maxCandidates)

  const fallback = async () => {
    const domestic = heuristicSection(cnPool, limit)
    const world = heuristicSection(worldPool, limit)
    if (process.env.TRANSLATE === 'off') {
      return { sections: { domestic, world }, llm: { used: false, model: '', error: 'no api key' } }
    }
    const translatedWorld = await translateItems(world, log)
    const translatedDomestic = await translateItems(domestic, log)
    return {
      sections: { domestic: translatedDomestic, world: translatedWorld },
      llm: { used: false, model: '', error: 'no api key' },
    }
  }

  if (!apiKey) {
    log('curate: no DEEPSEEK_API_KEY, using the heuristic ranking')
    return await fallback()
  }

  const prompt = [
    `今天的日期：${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())}`,
    '',
    '【候选标题 · 国内侧】（本节行首编号只用于输出的「国内」部分）',
    numbered(cnCandidates, cnCandidates.length),
    '',
    '【候选标题 · 国际侧】（本节行首编号只用于输出的「国外」部分）',
    numbered(worldCandidates, worldCandidates.length),
  ].join('\n')

  try {
    const { data: raw, usage } = await callModel({ key: apiKey, model, prompt })
    const domestic = resolve(raw['国内'] ?? raw.domestic, cnCandidates, limit)
    const world = resolve(raw['国外'] ?? raw.world, worldCandidates, limit)
    if (domestic.length === 0 && world.length === 0) throw new Error('模型没有选出任何条目')
    const cost = (usage.prompt / 1_000_000) * 3 + (usage.completion / 1_000_000) * 6
    log(
      `curate: model returned ${domestic.length} domestic + ${world.length} world; ` +
        `tokens in ${usage.prompt} (cached ${usage.cached}) out ${usage.completion}; ` +
        `cost ¥${cost.toFixed(4)}`,
    )
    return { sections: { domestic, world }, llm: { used: true, model } }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`curate: model path failed (${message}); falling back`)
    const result = await fallback()
    result.llm = { used: false, model: '', error: message }
    return result
  }
}
