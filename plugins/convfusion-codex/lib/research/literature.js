export const OPENALEX_WORKS_ENDPOINT = 'https://api.openalex.org/works';
export const OPENALEX_MAX_PER_PAGE = 50;
export const OPENALEX_DEFAULT_PER_PAGE = 20;
export const ABSTRACT_MAX_CHARS = 600;
export const OPENALEX_MIN_INTERVAL_MS = 200;
export const OPENALEX_MAX_RETRIES = 3;
export const OPENALEX_BACKOFF_BASE_MS = 800;
export const OPENALEX_BACKOFF_MAX_MS = 8000;
export const LITERATURE_FIELDS = ['any', 'title_abstract', 'title'];
const FIELD_ALIASES = {
    title_and_abstract: 'title_abstract',
};
export function normalizeField(field) {
    const v = (field ?? '').trim().toLowerCase();
    if (v in FIELD_ALIASES)
        return FIELD_ALIASES[v];
    return LITERATURE_FIELDS.includes(v) ? v : 'any';
}
export function normalizePerPage(perPage) {
    if (perPage === undefined || !Number.isFinite(perPage))
        return OPENALEX_DEFAULT_PER_PAGE;
    return Math.min(OPENALEX_MAX_PER_PAGE, Math.max(1, Math.floor(perPage)));
}
function sortParam(sort) {
    if (sort === 'cited')
        return 'cited_by_count:desc';
    if (sort === 'recent')
        return 'publication_date:desc';
    return undefined;
}
export function buildOpenAlexUrl(query, apiKey, mailto) {
    const p = new URLSearchParams();
    p.set('per-page', String(normalizePerPage(query.perPage)));
    const field = normalizeField(query.field);
    const text = query.query.trim();
    const filters = [];
    if (field === 'title_abstract')
        filters.push(`title_and_abstract.search:${text}`);
    else if (field === 'title')
        filters.push(`title.search:${text}`);
    else
        p.set('search', text);
    const from = query.yearFrom;
    const to = query.yearTo;
    if (typeof from === 'number' && typeof to === 'number')
        filters.push(`publication_year:${from}-${to}`);
    else if (typeof from === 'number')
        filters.push(`publication_year:>${from - 1}`);
    else if (typeof to === 'number')
        filters.push(`publication_year:<${to + 1}`);
    if (query.openAccessOnly)
        filters.push('is_oa:true');
    if (filters.length > 0)
        p.set('filter', filters.join(','));
    const sort = sortParam(query.sort);
    if (sort)
        p.set('sort', sort);
    p.set('select', 'id,doi,title,display_name,publication_year,publication_date,primary_location,open_access,authorships,cited_by_count,abstract_inverted_index,type');
    const key = (apiKey ?? '').trim();
    if (key)
        p.set('api_key', key);
    else if ((mailto ?? '').trim())
        p.set('mailto', (mailto ?? '').trim());
    return `${OPENALEX_WORKS_ENDPOINT}?${p.toString()}`;
}
export function redactOpenAlexUrl(url) {
    return url.replace(/([?&])api_key=[^&]*/g, '$1api_key=***');
}
export function reconstructAbstract(inverted, maxChars = ABSTRACT_MAX_CHARS) {
    if (!inverted || typeof inverted !== 'object' || Array.isArray(inverted))
        return undefined;
    const slots = [];
    for (const [word, positions] of Object.entries(inverted)) {
        if (!Array.isArray(positions))
            continue;
        for (const pos of positions) {
            if (typeof pos === 'number' && Number.isInteger(pos) && pos >= 0)
                slots[pos] = word;
        }
    }
    const text = slots.filter((w) => typeof w === 'string').join(' ').trim();
    if (!text)
        return undefined;
    return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}
function authorNames(authorships, limit = 4) {
    if (!Array.isArray(authorships))
        return [];
    return authorships
        .slice(0, limit)
        .map((a) => {
        const name = a?.author?.display_name;
        return typeof name === 'string' ? name : '';
    })
        .filter(Boolean);
}
export function mapWork(raw) {
    if (!raw || typeof raw !== 'object')
        return undefined;
    const w = raw;
    const title = typeof w.display_name === 'string' ? w.display_name : typeof w.title === 'string' ? w.title : '';
    const id = typeof w.id === 'string' ? w.id : '';
    if (!id && !title)
        return undefined;
    const primary = w.primary_location;
    const venue = primary?.source?.display_name;
    const oa = w.open_access;
    const oaUrl = typeof oa?.oa_url === 'string' && oa.oa_url ? oa.oa_url : undefined;
    const oaStatus = typeof oa?.oa_status === 'string' && oa.oa_status ? oa.oa_status : undefined;
    const landing = typeof primary?.landing_page_url === 'string' && primary.landing_page_url ? primary.landing_page_url : undefined;
    const pdf = typeof primary?.pdf_url === 'string' && primary.pdf_url ? primary.pdf_url : undefined;
    return {
        id,
        title: title || '(无标题)',
        ...(typeof w.publication_year === 'number' ? { year: w.publication_year } : {}),
        ...(typeof w.doi === 'string' && w.doi ? { doi: w.doi } : {}),
        ...(typeof venue === 'string' && venue ? { venue } : {}),
        authors: authorNames(w.authorships),
        ...(Array.isArray(w.authorships) ? { authorCount: w.authorships.length } : {}),
        ...(typeof w.cited_by_count === 'number' ? { citedByCount: w.cited_by_count } : {}),
        ...(oaUrl ? { openAccessUrl: oaUrl } : {}),
        ...(oaStatus ? { openAccessStatus: oaStatus } : {}),
        ...(landing ? { landingPageUrl: landing } : {}),
        ...(pdf ? { pdfUrl: pdf } : {}),
        ...(typeof w.type === 'string' ? { type: w.type } : {}),
        ...(reconstructAbstract(w.abstract_inverted_index) ? { abstract: reconstructAbstract(w.abstract_inverted_index) } : {}),
    };
}
export function mapOpenAlexResponse(body, ctx) {
    const b = (body ?? {});
    const meta = (b.meta ?? {});
    const rawResults = Array.isArray(b.results) ? b.results : [];
    const results = rawResults.map(mapWork).filter((r) => r !== undefined);
    return {
        query: ctx.query,
        source: 'openalex',
        retrievedAt: ctx.retrievedAt ?? new Date().toISOString(),
        total: typeof meta.count === 'number' ? meta.count : results.length,
        returned: results.length,
        requestUrl: redactOpenAlexUrl(ctx.requestUrl),
        usedApiKey: ctx.usedApiKey,
        field: normalizeField(ctx.field),
        results,
    };
}
export function isLiteratureError(v) {
    return typeof v === 'object' && v !== null && v.error === true;
}
export const OPENALEX_TIMEOUT_MS = 20000;
function sleep(ms) {
    return new Promise((res) => setTimeout(res, ms));
}
let openAlexLastStartedAt = 0;
let openAlexQueueTail = Promise.resolve();
export function runOpenAlexSlot(task, opts) {
    const minInterval = opts?.minIntervalMs ?? OPENALEX_MIN_INTERVAL_MS;
    const wait = opts?.wait ?? sleep;
    const prev = openAlexQueueTail;
    let release;
    openAlexQueueTail = new Promise((res) => (release = res));
    return (async () => {
        await prev;
        try {
            const gap = Math.max(0, openAlexLastStartedAt + minInterval - Date.now());
            if (gap > 0)
                await wait(gap);
            openAlexLastStartedAt = Date.now();
            return await task();
        }
        finally {
            release();
        }
    })();
}
export function parseRetryAfter(header, now = Date.now()) {
    if (!header)
        return undefined;
    const v = header.trim();
    if (/^\d+$/.test(v)) {
        const secs = Number(v);
        return Number.isFinite(secs) && secs >= 0 ? Math.min(secs * 1000, OPENALEX_BACKOFF_MAX_MS) : undefined;
    }
    const t = Date.parse(v);
    return Number.isFinite(t) ? Math.max(0, Math.min(t - now, OPENALEX_BACKOFF_MAX_MS)) : undefined;
}
export function openAlexBackoffMs(attempt) {
    return Math.min(OPENALEX_BACKOFF_BASE_MS * 2 ** Math.max(0, attempt), OPENALEX_BACKOFF_MAX_MS);
}
function isRetryableStatus(status) {
    return status === 429 || (status >= 500 && status <= 599);
}
async function openAlexFetchOnce(doFetch, url, headers, timeoutMs) {
    const ac = new AbortController();
    let timer;
    try {
        return await Promise.race([
            doFetch(url, { headers, signal: ac.signal }),
            new Promise((_res, rej) => {
                timer = setTimeout(() => {
                    ac.abort();
                    rej(new Error(`timeout after ${timeoutMs}ms`));
                }, timeoutMs);
            }),
        ]);
    }
    finally {
        if (timer !== undefined)
            clearTimeout(timer);
    }
}
export async function searchOpenAlex(query, deps) {
    const text = query.query.trim();
    if (!text)
        return { error: true, kind: 'no-query', message: '检索式不能为空。' };
    const key = deps.apiKey().trim();
    const url = buildOpenAlexUrl(query, key, deps.mailto?.());
    const doFetch = deps.fetchImpl ?? globalThis.fetch;
    const timeoutMs = deps.timeoutMs ?? OPENALEX_TIMEOUT_MS;
    const maxRetries = deps.maxRetries ?? OPENALEX_MAX_RETRIES;
    const mailtoForUA = (deps.mailto?.() ?? 'no-mailto').trim() || 'no-mailto';
    const productUA = (deps.userAgent ?? 'ConvFusion (no-version)').trim() || 'ConvFusion (no-version)';
    const headers = {
        'user-agent': `${productUA} (${mailtoForUA})`,
        accept: 'application/json',
    };
    return runOpenAlexSlot(async () => {
        for (let attempt = 0;; attempt++) {
            let res;
            try {
                res = await openAlexFetchOnce(doFetch, url, headers, timeoutMs);
            }
            catch (e) {
                return {
                    error: true,
                    kind: 'network',
                    message: e instanceof Error && e.message.startsWith('timeout after')
                        ? `OpenAlex 请求超时（${Math.round(timeoutMs / 1000)} 秒无响应）。`
                        : `无法连接 OpenAlex：${e instanceof Error ? e.message : String(e)}`,
                };
            }
            if (res.ok) {
                const body = await res.json();
                return mapOpenAlexResponse(body, {
                    query: text,
                    requestUrl: url,
                    usedApiKey: Boolean(key),
                    field: query.field,
                });
            }
            if (isRetryableStatus(res.status) && attempt < maxRetries) {
                const retryAfter = res.headers?.get?.('retry-after');
                const delay = parseRetryAfter(retryAfter) ?? openAlexBackoffMs(attempt);
                await (deps.wait ?? sleep)(delay);
                continue;
            }
            if (res.status === 429) {
                return {
                    error: true,
                    kind: 'http',
                    status: 429,
                    message: `OpenAlex 限流（HTTP 429）：已自动串行重试 ${maxRetries} 次仍被限流，请稍后再试。` +
                        `若频繁触发，可在【设置】-【ConvFusion】-【系统设置】配置 OpenAlex API Key 进入更高配额池。`,
                };
            }
            return {
                error: true,
                kind: 'http',
                status: res.status,
                message: res.status === 401 || res.status === 403
                    ? `OpenAlex 拒绝了这次请求（HTTP ${res.status}）：API Key 可能无效或已过期。请在【设置】-【ConvFusion】-【系统设置】检查。`
                    : `OpenAlex 返回 HTTP ${res.status}。`,
            };
        }
    }, { wait: deps.wait });
}
//# sourceMappingURL=literature.js.map