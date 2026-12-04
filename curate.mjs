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
  '2. 「国内」指发生在中国大陆及港澳台的事件，主体必须是中国或与中国直接相关；外国政府、外国公司、国际组织的事，即使由国内媒体报道，也归入「国外」。',
  '3. 权威性优先：同类事件里优先选中国政府网、新华社、人民日报等官方口径；自媒体解读、股票行情、公司公告优先级最低。',
  '4. 同一事件只保留一条最有代表性的；多家媒体报道同一事件时合并为一条。',
  '5. 软文、抽奖、广告、活动预告、娱乐八卦、单纯赛事比分不要选。',
  '6. 国内最多 10 条、国外最多 20 条；国内宁缺毋滥，重要新闻不够就少给几条，不要拿小事凑数。',
  '7. 「国外」的选稿重点：美国、欧盟、日本、英国等主要大国的政治外交与军事动向；美联储、欧洲央行、日本央行的货币政策；苹果、英伟达、英特尔、微软、OpenAI、台积电、三星等前沿科技公司的重要进展；俄乌、中东等重大冲突与安全事件。王室绯闻、明星八卦、博览会开幕、旅游推介这类软新闻不选。',
  '8. 国家领导人会面、谈判、峰会、通话、联合声明，以及开战、停火、空袭、政变这类重大事件，优先级最高，必须优先入选并排在前面。',
  '9. 硬新闻必收（命中就选，不许以“地方性”“不够典型”为由排除）：元首会晤与联合声明、央行利率决议（加息/降息/降准）、中央文件与部委印发的新规、开战停火空袭政变与重大恐袭、判终身监禁或死刑的重大案件、地震海啸台风等重大灾害。',
  '10. 严禁用行情稿凑数：指数涨跌、成交额、开盘收盘、个股异动、概念板块、大宗商品报价、酒类等消费品调价、券商评级调整，一律不选，即使候选里有。',
  '11. 「国内」尽量装满：够 10 条就选 10 条；只有确实不足 8 条时才少给。部委新规、中央文件、重大司法判决、科技突破、重大民生政策优先，不要因为觉得“不够重大”而漏掉。',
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
  { category: '法治', pattern: /判决|宣判|罪名|谋杀|终身监禁|检察机关|起诉|法院|裁决|上诉|批捕|终身监禁/i },
  { category: '经济金融', pattern: /经济|金融|股|市场|央行|利率|汇率|贸易|关税|通胀|GDP|楼市|房价|财政|投资|企业|银行|债|油价|金价|ETF|基金/i },
  { category: '科技', pattern: /科技|芯片|半导体|人工智能|AI|机器人|航天|卫星|火箭|疫苗|药物|算法|互联网|大模型|手机|操作系统|量子|新能源/i },
  { category: '军事安全', pattern: /军|军事|导弹|战舰|航母|演习|战争|停火|冲突|袭击|国防|安全|核|恐怖/i },
  { category: '灾害与社会', pattern: /地震|洪水|台风|暴雨|火灾|爆炸|事故|灾害|疫情|死亡|遇难|救援|抗议|罢工|选举|判决|逮捕|失踪/i },
  { category: '政治外交', pattern: /外交|总统|总理|主席|会谈|访问|峰会|议会|政府|政策|法案|制裁|联合国|条约/i },
]

/** Copy that is almost always promotional rather than news. */
const NOISE = /涨停|跌停|ETF|净值|基金|券商晨会|评级|目标价|发布会预告|抽奖|福利|优惠|直播预告|招股|申购|中签|彩票|午评|收评|早评|盘前|盘中|开盘|收盘|飘绿|飘红|涨超|跌超|涨逾|跌逾|涨幅|跌幅|个股|行情|龙虎榜|概念股|异动|指数集体/

/**
 * Signals that a headline is about China. Applied headline-first: a summary
 * mentioning "中国" for context must not drag a foreign story to the domestic
 * side, which is how Meta and 苹果 pieces used to leak in.
 */
const CHINA_SIGNAL = /中国|中方|我国|国内|全国|国家|中央|国务院|人大|政协|两会|十五五|十四五|北京|上海|天津|重庆|广东|江苏|浙江|山东|河南|四川|湖北|湖南|福建|安徽|河北|陕西|辽宁|吉林|黑龙江|江西|山西|云南|贵州|广西|海南|甘肃|青海|宁夏|新疆|西藏|内蒙古|香港|澳门|台湾|华北|华东|华南|华中|西南|西北|东北|江南|江淮|黄淮|京津冀|长三角|珠三角|成渝|中东部|习近平|李强|政治局|发改委|工信部|商务部|财政部|证监会|央行|人民银行|统计局|卫健委|教育部|交通部|农业农村部|国资委|外汇局|海关总署|应急管理部|市场监管总局|最高人民法院|最高人民检察院|公安部|纪委|反腐|约谈|人民币|A股|沪深|港交所|阿里|腾讯|百度|字节|华为|小米|蔚来|比亚迪|京东|美团|拼多多|网易|滴滴|宁德时代|中芯|大疆|小红书|微博|知乎|快手|成都|深圳|广州|杭州|南京|武汉|西安|苏州|长沙|合肥|青岛|厦门|宁波|无锡|郑州|济南|福州|昆明|贵阳|南宁|海口|兰州|银川|西宁|乌鲁木齐|拉萨|呼和浩特|沈阳|长春|哈尔滨|石家庄|太原/

/**
 * Places, actors and companies that mark a headline as foreign. Foreign firms
 * matter as much as foreign states: "Meta 与苹果关系缓和" is world news even
 * though it never names a country.
 */
const FOREIGN_SIGNAL = /美国|美方|美联储|白宫|五角大楼|国会|参议院|众议院|俄罗斯|俄军|俄方|乌克兰|日本|韩国|朝鲜|印度|巴基斯坦|以色列|伊朗|英国|法国|德国|欧盟|北约|联合国|菲律宾|越南|泰国|尼泊尔|缅甸|叙利亚|土耳其|巴西|阿根廷|墨西哥|加拿大|澳大利亚|新西兰|非洲|欧洲|中东地区|当地时间|海外|塞尔维亚|武契奇|匈牙利|波兰|荷兰|西班牙|意大利|瑞士|瑞典|挪威|丹麦|芬兰|奥地利|比利时|葡萄牙|希腊|埃及|南非|沙特|阿联酋|卡塔尔|伊拉克|阿富汗|印度尼西亚|印尼|马来西亚|新加坡|柬埔寨|蒙古|哈萨克斯坦|智利|秘鲁|委内瑞拉|古巴|哥伦比亚|Meta|苹果|谷歌|微软|OpenAI|英伟达|特斯拉|亚马逊|三星|台积电|高通|波音|空客|路透社|法新社|美联社|彭博社/

/** Editorial weight of a source; official desks outrank aggregators. */
const SOURCE_AUTHORITY = { 中国政府网: 3, 中国新闻网: 2, 界面新闻: 2 }

/** Officialdom and macro data are what a "重要新闻" digest is expected to lead with. */
const IMPORTANT = /习近平|李强|政治局|国务院|常务会议|两会|人大|政协|央行|人民银行|降准|降息|LPR|证监会|财政部|发改委|统计局|市场监管总局|CPI|PPI|GDP|PMI|进出口|外贸|十五五|规划|改革|部署|印发|通知|政策|监管|约谈|处罚|反腐|落马|外长|国防部|人民币|汇率|楼市|房地产|就业|物价|粮食|能源/

/** What the world side should lead with: major powers, chip/AI giants, live conflicts. */
const WORLD_FOCUS = /美国|白宫|美联储|特朗普|欧盟|欧洲央行|日本|日本央行|英国|德国|法国|北约|俄乌|俄罗斯|乌克兰|中东地区|以色列|伊朗|苹果|英伟达|英特尔|微软|OpenAI|谷歌|台积电|三星|特斯拉|亚马逊|半导体|芯片|人工智能|导弹|军演|关税|制裁|央行/

/** World-side soft news: royalty, celebrities, trade fairs — not what a digest leads with. */
const WORLD_NOISE = /王室|王妃|王子|公主|明星|选美|博览会|旅游|美食|婚礼|名媛|宠物|时装周|论坛|商会|露宿|街头艺术|节庆/

/**
 * Leader-level diplomacy and security escalations: the stories a desk reader
 * actually opens the page for, whatever industry beat they displace.
 */
const TOP_SUMMIT = /(?:习近平|特朗普|普京|拜登|马克龙|默茨|斯塔默|泽连斯基|莫迪|李在明|石破茂|高市早苗|黄循财|埃尔多安|王储|外长|国务卿|国防部长)[^。]{0,30}(?:会面|会谈|会见|峰会|通话|访问|共同出席|联合声明|签署|同框)/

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
 * Longest run of characters two headlines share. Three desks rewriting
 * "日本即将在北海道部署远程导弹" keep the phrase itself, so a long common
 * run means one event wearing three different openings.
 * @param {string} left @param {string} right @returns {number}
 */
function longestSharedRun(left, right) {
  const a = left.replace(/[\s\u3000]+/g, '')
  const b = right.replace(/[\s\u3000]+/g, '')
  let best = 0
  let previous = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array(b.length + 1).fill(0)
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1
        if (current[j] > best) best = current[j]
      }
    }
    previous = current
  }
  return best
}

/**
 * Who a world headline is about, and what it is about. Two desks covering the
 * same actor's same move ("日本 … 部署远程导弹" three ways) share both.
 */
const ENTITY_MENTION = /日本|美国|英国|欧盟|德国|法国|印度|俄罗斯|乌克兰|以色列|伊朗|韩国|朝鲜|土耳其|巴西|加拿大|澳大利亚|特朗普|拜登|黄仁勋|库克|马斯克|奥特曼|英伟达|苹果|英特尔|微软|台积电|三星|谷歌|OpenAI|北约|联合国|美联储|欧洲央行|日本央行/
const TOPIC_MENTION = /导弹|军演|部署|战争|冲突|袭击|空袭|制裁|关税|出口管制|芯片|半导体|人工智能|AI|听证会|加息|降息|通胀|法案|选举|大选|财报|裁员|反垄断|罢工/

/**
 * Merge near-duplicate headlines, preferring the earliest copy.
 * @param {object[]} items @returns {object[]}
 */
function mergeDuplicates(items) {
  const kept = []
  for (const item of items) {
    const key = titleKey(item.title)
    // Same opening words ("印度央行…" three times) is the same story from one
    // desk, even when the wording diverges too much for the bigram score.
    const head = key.slice(0, 4)
    const actors = item.title.match(ENTITY_MENTION) ?? []
    const topics = item.title.match(TOPIC_MENTION) ?? []
    const index = kept.findIndex(existing => {
      const other = titleKey(existing.title)
      if (head.length === 4 && other.slice(0, 4) === head) return true
      if (similarity(other, key) > 0.62) return true
      if (longestSharedRun(existing.title, item.title) >= 8) return true
      // Same actor plus same kind of move: one event, several rewrites.
      if (actors.length === 0 || topics.length === 0) return false
      const sameActor = actors.some(name => existing.title.includes(name))
      const sameTopic = topics.some(topic => existing.title.includes(topic))
      return sameActor && sameTopic
    })
    // Same event from several desks: keep the one an editor would have picked.
    if (index === -1) kept.push(item)
    else if (score(item) > score(kept[index])) kept[index] = item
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
  if (SOURCE_AUTHORITY[item.source] !== undefined) value += SOURCE_AUTHORITY[item.source] * 1.6
  if (IMPORTANT.test(item.title)) value += 3
  if (NOISE.test(item.title)) value -= 6
  // A heads-of-state meeting or a live escalation outranks any industry beat.
  if (TOP_SUMMIT.test(item.title)) value += 7
  if (/战争|空袭|政变|恐袭|停火|和谈|冲突升级/.test(item.title)) value += 4
  if (item.pool === 'world' || item.pool === 'tech-en') {
    if (WORLD_FOCUS.test(item.title)) value += 2.5
    if (WORLD_NOISE.test(item.title)) value -= 5
  }
  return value
}

/**
 * Headlines that need no editorial judgement: if one of these happened today it
 * belongs on the page and near the top. The model does not get to veto them.
 */
const MUST_INCLUDE = /(?:习近平|特朗普|普京|拜登|马克龙|泽连斯基|莫迪)[^。]{0,24}(?:会面|会谈|会见|峰会|通话|联合声明)|宣战|开战|停火协议|停火生效|空袭|政变|恐袭|加息|降息|降准|LPR|中央文件|中办[、和]?国办|国务院印发|中办印发|部委印发|判终身监禁|判处死刑|宣告无罪|最高检发布|市场监管总局[、和]财政部|地震|海啸|台风登陆|特大事故|坠机|矿难/

/**
 * Heuristic section: must-include headlines first, then everything else by score.
 * @param {object[]} pool @param {number} limit @returns {CuratedItem[]}
 */
function heuristicSection(pool, limit) {
  const ranked = mergeDuplicates([...pool].sort((left, right) => score(right) - score(left)))
  const must = ranked.filter(item => MUST_INCLUDE.test(item.title))
  const rest = ranked.filter(item => !MUST_INCLUDE.test(item.title))
  return [...must, ...rest].slice(0, limit).map(item => ({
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
export async function curate({ items, apiKey, model = 'deepseek-chat', limit = 10, worldLimit = 15, maxCandidates = 70, log = () => {} }) {
/** Terms that can only be about China itself, strong enough to outweigh a foreign actor. */
const HARD_CHINA = /中国|中方|我国|国务院|习近平|李强|政治局|全国人大|全国政协|海关总署|商务部|财政部|证监会|发改委|工信部|统计局|市场监管总局|人民银行|中央经济/

  const isDomestic = item => {
    // A Chinese desk's world feed sometimes carries plain domestic stories
    // (weather over 中东部); a China marker wins over the feed's own label.
    if ((item.pool === 'world' || item.pool === 'tech-en') && CHINA_SIGNAL.test(item.title) && !FOREIGN_SIGNAL.test(item.title)) return true
    if (item.pool === 'world' || item.pool === 'tech-en') return false
    const text = `${item.title} ${item.summary}`
    // Chinese-language copy is the norm for the domestic desks; English copy is
    // never a domestic story even when the feed is a Chinese outlet.
    if (!/[\u4e00-\u9fff]/.test(item.title)) return false
    // A foreign actor outranks generic financial vocabulary: 印度央行 is world
    // news even though 央行 sits in the China word list.
    if (FOREIGN_SIGNAL.test(item.title) && !HARD_CHINA.test(item.title)) return false
    // Headline first, summary second: summaries mention 中国 for context and used
    // to pull foreign stories onto the domestic side.
    if (CHINA_SIGNAL.test(item.title)) return true
    if (FOREIGN_SIGNAL.test(item.title)) return false
    if (CHINA_SIGNAL.test(text)) return true
    // No China marker and a clear foreign actor: world news carried by a Chinese
    // desk (Meta, 苹果, 白宫 …). Everything else stays domestic.
    return !FOREIGN_SIGNAL.test(text)
  }
  const cnPool = items.filter(isDomestic)
  const worldPool = items.filter(item => !isDomestic(item))
  /** Feed order is arbitrary; show the model the highest-scoring slice. */
  const ranked = pool => pool.map(item => ({ item, value: score(item) })).sort((a, b) => b.value - a.value).map(entry => entry.item)
  const cnCandidates = ranked(cnPool).slice(0, maxCandidates)
  const worldCandidates = ranked(worldPool).slice(0, maxCandidates)

  const fallback = async () => {
    const domestic = heuristicSection(cnPool, limit)
    const world = heuristicSection(worldPool, worldLimit)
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
    const world = resolve(raw['国外'] ?? raw.world, worldCandidates, worldLimit)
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
