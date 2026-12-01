(() => {
  'use strict';

  const main = document.getElementById('main-content');
  const toastRegion = document.getElementById('toast-region');
  const filterKeys = ['q', 'region', 'topic', 'window'];
  const toolContract = [
    ['policy_search', '搜索政策内容，按查询条件返回匹配事项。'],
    ['policy_get', '读取一条政策及其原始文档、引用与缺口。'],
    ['research_start', '发起异步研究；结果默认私有。'],
    ['research_get', '通过 view=status / result / events 读取研究状态、结果或事件。'],
    ['research_list', '列出当前用户的研究记录。'],
    ['research_reply', '在研究需要补充信息时提交回答。'],
    ['research_cancel', '请求取消研究；受理请求不等于底层运行已停止。']
  ];
  let activeController = null;
  let renderSequence = 0;
  let routeHasChanged = false;
  let pendingFocusId = '';

  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const text = (value, fallback = '未标注') => value == null || value === '' ? fallback : escapeHtml(value);
  const array = (value) => Array.isArray(value) ? value : [];
  const stringArray = (value) => array(value).filter((item) => typeof item === 'string');
  const nonnegativeInteger = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
  };
  const count = (value) => value != null && Number.isSafeInteger(Number(value)) && Number(value) >= 0
    ? Number(value).toLocaleString('zh-CN') : '—';
  const encodePart = (value) => encodeURIComponent(String(value == null ? '' : value)).replace(/'/g, '%27');
  const safeUrl = (value) => {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      return url;
    } catch (_error) { return null; }
  };
  const safeHref = (value) => {
    const url = safeUrl(value);
    return url ? escapeHtml(url.href) : null;
  };
  const dateMarkup = (value, fallback = '未标注') => {
    if (value == null || value === '') return escapeHtml(fallback);
    // Keep the service's precision and timezone; never invent a day or local offset.
    const raw = String(value);
    const machineReadable = /^\d{4}-\d{2}(?:-\d{2})?$/.test(raw)
      || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/i.test(raw);
    const label = escapeHtml(raw);
    return machineReadable ? '<time class="date-value" title="服务原值；未补日期或转换时区，不代表页面独立审核" datetime="' + label + '">' + label + '</time>'
      : '<span class="date-value" title="服务原值；未补日期或转换时区，不代表页面独立审核">' + label + '</span>';
  };
  const windowLabel = (value) => ({ open: '开放', closed: '已关闭', upcoming: '即将开始', unknown: '待确认', not_applicable: '不适用' }[value] || value || '待确认');
  const kindLabel = (value) => ({ main: '主文', primary: '主文', main_text: '主文', detail: '细则', rule: '细则', rules: '细则', notice: '通知', guidance: '办理指引', attachment: '附件' }[value] || value || '未分类文档');
  const originBadge = (origin) => '<span class="origin-badge' + (origin === 'demo' ? ' demo' : origin === 'real' ? '' : ' uncertain') + '">'
    + (origin === 'demo' ? 'DEMO · 演示数据' : origin === 'real' ? 'REAL · 公开数据' : '来源未确认') + '</span>';
  const originNote = (origin) => '<div class="origin-line">' + originBadge(origin)
    + '<span>' + (origin === 'demo' ? '当前是演示集合，不是真实政策；不与 REAL 统计混合。' : origin === 'real' ? '仅展示明确公开的政策与引用。' : '数据来源尚未确认。') + '</span></div>';
  const warningsMarkup = (messages) => {
    const notes = stringArray(messages);
    return notes.length ? '<details class="callout service-notes"><summary>服务提醒（' + count(notes.length) + '）</summary><ul>'
      + notes.map((message) => '<li>' + escapeHtml(message) + '</li>').join('') + '</ul></details>' : '';
  };
  const showToast = (message) => {
    const node = document.createElement('div');
    node.className = 'toast';
    node.textContent = message;
    toastRegion.appendChild(node);
    window.setTimeout(() => node.remove(), 4000);
  };

  class ApiError extends Error {
    constructor(message, status = 0, code = 'request_failed') {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
    }
  }

  const validateCatalog = (data) => {
    const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
    const invalid = () => { throw new ApiError('公开库响应缺少完整的分页、summary 或 facets 信息，不能据此显示总览。', 502, 'invalid_catalog'); };
    if (!Array.isArray(data.items) || !validCount(data.total) || !validCount(data.offset)
      || !validCount(data.limit) || data.limit < 1 || !data.summary || !data.facets) invalid();
    if (data.next_offset !== null && (!validCount(data.next_offset) || data.next_offset <= data.offset)) invalid();
    const summary = data.summary;
    if (!validCount(summary.policy_count) || summary.policy_count !== data.total
      || !validCount(summary.region_count) || !validCount(summary.topic_count)) invalid();
    ['regions', 'topics', 'windows'].forEach((key) => {
      if (!Array.isArray(summary[key]) || summary[key].some((row) => !row || typeof row.name !== 'string' || !validCount(row.count))) invalid();
      if (!Array.isArray(data.facets[key]) || data.facets[key].some((value) => typeof value !== 'string')) invalid();
    });
    if (!['real', 'demo'].includes(data.origin)) invalid();
    if (data.items.some((item) => !item || typeof item.policy_id !== 'string' || !item.policy_id
      || typeof item.public_id !== 'string' || !item.public_id || typeof item.title !== 'string'
      || ['.', '..'].includes(item.public_id) || ['.', '..'].includes(item.policy_id))) invalid();
    if (data.items.some((item) => item.origin !== data.origin)) {
      throw new ApiError('服务返回了混合或来源不明的集合。为避免把演示数据计入真实库，本次不展示统计或事项。', 502, 'mixed_origin');
    }
  };

  const apiGet = async (path, controller) => {
    if (!path.startsWith('/api/')) throw new ApiError('只允许读取本站公开 API。');
    let response;
    try {
      response = await fetch(path, {
        method: 'GET', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
        cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError('无法连接本站公开 API。服务可能尚未运行；没有使用演示数据替代。');
    }
    let payload;
    try { payload = await response.json(); } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError('服务返回了无法解析的内容。', response.status, 'invalid_response');
    }
    if (!response.ok || (payload && payload.ok === false)) {
      const error = payload && payload.error ? payload.error : {};
      throw new ApiError(error.message || ('请求失败（HTTP ' + response.status + '）。'), response.status, error.code);
    }
    if (!payload || payload.ok !== true || !payload.data || typeof payload.data !== 'object') {
      throw new ApiError('服务返回的公开 API 契约不完整。', response.status, 'invalid_response');
    }
    const data = Object.assign({}, payload.data, { _warnings: array(payload.warnings) });
    if (path.startsWith('/api/catalog?')) validateCatalog(data);
    return data;
  };
  const startRequest = () => {
    if (activeController) activeController.abort();
    activeController = new AbortController();
    renderSequence += 1;
    main.setAttribute('aria-busy', 'true');
    return { controller: activeController, sequence: renderSequence, hash: window.location.hash };
  };
  // A hash can change before its hashchange handler runs. Do not paint that old response.
  const isCurrent = (request) => request.sequence === renderSequence && !request.controller.signal.aborted
    && request.hash === window.location.hash;

  const parseRoute = () => {
    const raw = window.location.hash.slice(1) || '/';
    const split = raw.indexOf('?');
    const path = split < 0 ? raw : raw.slice(0, split);
    const query = new URLSearchParams(split < 0 ? '' : raw.slice(split + 1));
    let segments;
    try { segments = path.split('/').filter(Boolean).map(decodeURIComponent); }
    catch (_error) { return { name: 'not-found', query }; }
    if (!segments.length) return { name: 'home', query };
    if (segments[0] === 'policies' && segments.length === 1) {
      return { name: query.get('view') === 'coverage' ? 'coverage' : 'policies', query };
    }
    if (segments[0] === 'policies' && segments.length === 3 && !['.', '..'].includes(segments[1]) && !['.', '..'].includes(segments[2])) {
      return { name: 'detail', query, publicId: segments[1], policyId: segments[2] };
    }
    if (segments[0] === 'connect' && segments.length === 1) return { name: 'connect', query };
    return { name: 'not-found', query };
  };
  const routeHref = (path, query = new URLSearchParams()) => '#' + path + (query.toString() ? '?' + query.toString() : '');
  const detailPath = (publicId, policyId) => '/policies/' + encodePart(publicId) + '/' + encodePart(policyId);
  const catalogQuery = (query) => {
    const clean = new URLSearchParams();
    filterKeys.forEach((key) => { if (query.get(key)) clean.set(key, query.get(key)); });
    const offset = nonnegativeInteger(query.get('offset'));
    if (offset) clean.set('offset', String(offset));
    return clean;
  };
  const policyHref = (item, query) => escapeHtml(routeHref(detailPath(item.public_id, item.policy_id), catalogQuery(query)));
  const navigate = (href) => {
    if (window.location.hash === href) renderCurrentRoute();
    else window.location.hash = href;
  };
  const finishRender = (title) => {
    document.title = title + ' · 政策挖掘解读';
    main.setAttribute('aria-busy', 'false');
    if (pendingFocusId) {
      const target = document.getElementById(pendingFocusId);
      if (target) target.focus({ preventScroll: true });
      else main.focus({ preventScroll: true });
      pendingFocusId = '';
    } else if (routeHasChanged) {
      main.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    routeHasChanged = false;
  };
  const setActiveNav = (name) => {
    document.querySelectorAll('[data-route-link]').forEach((link) => {
      const key = link.getAttribute('data-route-link');
      const active = key === name || (['detail', 'coverage'].includes(name) && key === 'policies');
      if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
  };
  const loadingMarkup = (label) => '<div class="loading-line" role="status"><span class="spinner" aria-hidden="true"></span><span>' + escapeHtml(label) + '</span></div>';
  const setLoading = (label) => { main.innerHTML = '<div class="page"><div class="shell">' + loadingMarkup(label) + '</div></div>'; };
  const errorMarkup = (error, title) => '<section class="error-state" role="alert"><h2>' + escapeHtml(title)
    + '</h2><p>' + escapeHtml(error.message || '暂时无法读取数据。') + '</p><div class="button-row"><button type="button" class="button button-secondary" data-retry>重新读取</button><a class="button button-quiet" href="#/policies">返回政策目录</a></div></section>';
  const bindRetry = () => {
    main.querySelectorAll('[data-retry]').forEach((button) => button.addEventListener('click', () => renderCurrentRoute()));
  };
  const setError = (error, title) => {
    main.innerHTML = '<div class="page"><div class="shell">' + errorMarkup(error, title) + '</div></div>';
    bindRetry();
    finishRender(title);
  };
  const emptyMarkup = (title, message, action = true) => '<section class="empty-state panel"><div><div class="empty-mark" aria-hidden="true">∅</div><h3>'
    + escapeHtml(title) + '</h3><p>' + escapeHtml(message) + '</p>' + (action ? '<a class="button button-primary" href="#/connect">通过 MCP 开始研究</a>' : '') + '</div></section>';

  const statsMarkup = (summary, filtered = false) => '<div class="stats-grid" aria-label="' + (filtered ? '完整匹配集合指标' : '全部公开库指标') + '">'
    + '<div class="stat"><div class="stat-label">' + (filtered ? '匹配事项' : '公开事项') + '</div><div class="stat-value">' + count(summary.policy_count) + '</div><div class="stat-note">完整集合，不是当前页条数</div></div>'
    + '<div class="stat"><div class="stat-label">地区标签</div><div class="stat-value">' + count(summary.region_count) + '</div><div class="stat-note">按标签去重；不是行政覆盖</div></div>'
    + '<div class="stat"><div class="stat-label">主题标签</div><div class="stat-value">' + count(summary.topic_count) + '</div><div class="stat-note">一个事项可以属于多个主题</div></div>'
    + '<div class="stat"><div class="stat-label">最近标注时间</div><div class="stat-value stat-date">' + dateMarkup(summary.latest_checked_at, '未标注时间') + '</div><div class="stat-note">按来源时间标记排序，非实际审定时间</div></div></div>';
  const distributionHref = (query, key, value) => {
    const next = catalogQuery(query);
    next.delete('offset');
    next.set(key, value);
    return escapeHtml(routeHref('/policies', next));
  };
  const barsMarkup = (rows, title, key, query) => {
    const groups = array(rows);
    const max = groups.reduce((result, row) => Math.max(result, row.count), 1);
    const name = (row) => key === 'window' ? windowLabel(row.name) : row.name;
    const rowLink = (row) => '<a href="' + distributionHref(query, key, row.name) + '">' + escapeHtml(name(row)) + '</a>';
    return '<section class="distribution-panel panel" aria-labelledby="chart-' + key + '"><div class="distribution-title"><h3 id="chart-' + key + '">'
      + title + '分布</h3><span>单位：事项</span></div>'
      + (groups.length ? '<div class="bar-list">' + groups.map((row) => '<a class="bar-item" href="' + distributionHref(query, key, row.name) + '" aria-label="筛选' + title + '：' + escapeHtml(name(row)) + '，' + count(row.count) + '项">'
        + '<span class="bar-label">' + escapeHtml(name(row)) + '</span><progress class="bar-track" aria-hidden="true" value="'
        + row.count + '" max="' + max + '"></progress><span class="bar-count">' + count(row.count) + '</span></a>').join('')
        + '</div><details class="chart-data"><summary>查看' + title + '数据表</summary><table class="chart-table"><caption>' + title + '完整分布数据表</caption><thead><tr><th scope="col">名称</th><th scope="col">事项数</th></tr></thead><tbody>'
        + groups.map((row) => '<tr><th scope="row">' + rowLink(row) + '</th><td>' + count(row.count) + '</td></tr>').join('') + '</tbody></table></details>'
        : '<p class="muted small">暂无' + title + '分布；未以合成数据填充。</p>') + '</section>';
  };
  const summaryMarkup = (summary, query) => '<div class="distribution-grid">'
    + barsMarkup(summary.regions, '地区标签', 'region', query) + barsMarkup(summary.topics, '主题', 'topic', query)
    + barsMarkup(summary.windows, '窗口', 'window', query)
    + '<aside class="distribution-panel panel"><div class="distribution-title"><h3>如何读这张总览</h3><span>统计口径</span></div><ul class="note-list"><li>图表和数据表来自后端完整匹配集合，不随分页缩减。</li><li>地区标签不等于行政地区数量或行政覆盖；同一政策可有多个标签。</li><li>一条政策可以有多个主题，分组相加不等于政策总数。</li><li>窗口状态描述办理窗口，不等于政策当前是否适用。</li><li>最近标注时间按匹配集合的来源时间标记排序，保留原始精度与时区；不代表全库最近实际审定。</li><li>点击分组可在政策目录中继续筛选。</li></ul></aside></div>';
  const chipsMarkup = (topics) => '<span class="chip-row">' + (stringArray(topics).length
    ? stringArray(topics).map((topic) => '<span class="topic-chip">' + escapeHtml(topic) + '</span>').join('') : '<span class="muted small">主题未标注</span>') + '</span>';
  const windowBadge = (window) => '<span class="topic-chip window-chip window-' + (['open', 'closed', 'upcoming', 'unknown', 'not_applicable'].includes(window && window.status) ? window.status : 'unknown')
    + '">' + escapeHtml(windowLabel(window && window.status)) + '</span>';
  const policyCardMarkup = (item, query) => '<a class="policy-card" href="' + policyHref(item, query) + '"><div class="card-top"><div><h3>'
    + text(item.title, '未命名事项') + '</h3><div class="origin-line">' + originBadge(item.origin) + '<span>' + text(item.region, '地区未标注') + '</span></div></div>' + windowBadge(item.window)
    + '</div><p class="card-summary">' + text(item.summary, '暂无摘要。') + '</p><div class="card-meta"><span>标注时间：' + dateMarkup(item.checked_at, '未标注时间')
    + '</span><span>来源 ' + count(item.source_count) + ' 份</span><span>事项缺口 ' + count(item.gap_count) + ' 项</span></div><div class="card-topics">' + chipsMarkup(item.topics) + '</div></a>';
  const policyTableMarkup = (items, query, caption) => '<div class="policy-table-wrap panel" tabindex="0" role="region" aria-label="' + escapeHtml(caption) + '"><table class="policy-table"><caption>' + escapeHtml(caption)
    + '</caption><thead><tr><th scope="col">公开事项</th><th scope="col">地区 / 主题</th><th scope="col">窗口</th><th scope="col">最近标注时间</th><th scope="col">来源 / 缺口</th></tr></thead><tbody>'
    + items.map((item) => '<tr><th scope="row"><a class="table-title" href="' + policyHref(item, query) + '">' + text(item.title) + '</a><div class="table-summary">' + text(item.summary, '暂无摘要') + '</div>' + originBadge(item.origin)
      + '</th><td><div class="table-region">' + text(item.region, '地区未标注') + '</div>' + chipsMarkup(item.topics) + '</td><td>' + windowBadge(item.window) + '</td><td>' + dateMarkup(item.checked_at, '未标注时间')
      + '</td><td><span class="table-count">来源 ' + count(item.source_count) + ' 份</span><span class="table-count">事项缺口 ' + count(item.gap_count) + ' 项</span></td></tr>').join('')
    + '</tbody></table></div><div class="policy-mobile-list policy-list">' + items.map((item) => policyCardMarkup(item, query)).join('') + '</div>';

  const catalogPath = (query, limit, offset) => {
    const params = new URLSearchParams();
    filterKeys.forEach((key) => { if (query.get(key)) params.set(key, query.get(key)); });
    params.set('limit', String(limit));
    params.set('offset', String(nonnegativeInteger(offset)));
    return '/api/catalog?' + params.toString();
  };
  const filterFormMarkup = (query, facets, disabled = false) => {
    const disabledAttr = disabled ? ' disabled' : '';
    const options = (facet, key, placeholder) => {
      const values = Array.from(new Set(stringArray(facets[facet])));
      const selected = query.get(key) || '';
      if (selected && !values.includes(selected)) values.unshift(selected);
      return '<option value="">' + placeholder + '</option>' + values.map((value) => '<option value="' + escapeHtml(value) + '"'
        + (selected === value ? ' selected' : '') + '>' + escapeHtml(key === 'window' ? windowLabel(value) : value) + '</option>').join('');
    };
    return '<section class="filters panel" aria-label="筛选公开政策"><form class="filters-form" data-filter-form><div class="field"><label for="filter-q">关键词</label><input id="filter-q" name="q" type="search"'
      + disabledAttr + ' value="' + escapeHtml(query.get('q') || '') + '" placeholder="搜索标题、摘要或主题" autocomplete="off"></div>'
      + '<div class="field"><label for="filter-region">地区标签（非行政覆盖）</label><select id="filter-region" name="region"' + disabledAttr + '>' + options('regions', 'region', '全部地区标签') + '</select></div>'
      + '<div class="field"><label for="filter-topic">主题</label><select id="filter-topic" name="topic"' + disabledAttr + '>' + options('topics', 'topic', '全部主题') + '</select></div>'
      + '<div class="field"><label for="filter-window">办理窗口</label><select id="filter-window" name="window"' + disabledAttr + '>' + options('windows', 'window', '全部窗口') + '</select></div>'
      + '<div class="filter-actions"><button class="button button-primary" type="submit"' + disabledAttr + '>应用筛选</button><a class="button button-secondary" href="#/policies">清除</a></div></form></section>';
  };
  const bindFilterForm = () => {
    const form = main.querySelector('[data-filter-form]');
    if (!form) return;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = new URLSearchParams();
      const values = new FormData(form);
      filterKeys.forEach((key) => { const value = String(values.get(key) || '').trim(); if (value) next.set(key, value); });
      pendingFocusId = 'filter-q';
      form.querySelectorAll('input,select,button').forEach((control) => { control.disabled = true; });
      navigate(routeHref('/policies', next));
    });
  };
  const paginationMarkup = (query, data) => {
    const previous = catalogQuery(query);
    const next = catalogQuery(query);
    const hasPrevious = data.offset > 0;
    const hasNext = data.next_offset !== null;
    const outOfRange = data.offset > 0 && data.offset >= data.total;
    const lastOffset = data.total ? Math.floor((data.total - 1) / data.limit) * data.limit : 0;
    previous.set('offset', String(outOfRange ? lastOffset : Math.max(0, data.offset - data.limit)));
    if (hasNext) next.set('offset', String(data.next_offset));
    const link = (enabled, label, params) => enabled ? '<a class="button button-secondary" href="' + escapeHtml(routeHref('/policies', params)) + '">' + label + '</a>'
      : '<button class="button button-secondary" type="button" disabled>' + label + '</button>';
    return '<nav class="pagination" aria-label="政策结果分页">' + link(hasPrevious, outOfRange ? (data.total ? '返回末页' : '返回第一页') : '上一页', previous)
      + '<span class="page-number">' + (outOfRange ? '当前分页位置已失效' : data.total ? '第 ' + (Math.floor(data.offset / data.limit) + 1) + ' / ' + Math.ceil(data.total / data.limit) + ' 页' : '暂无页码') + '</span>' + link(hasNext, '下一页', next) + '</nav>';
  };

  const homePageMarkup = (content) => '<div class="page"><div class="shell"><section class="hero"><div class="hero-copy"><p class="eyebrow">MCP 政策研究 · 可追溯解读</p>'
    + '<h1>带着问题研究，<br>沿着证据解读。</h1><p class="lead">在自己的 MCP 客户端中发起政策挖掘与解读，异步查看进度、回答补充问题并读取结果。这里也可以浏览由拥有者明确公开的研究资料。</p>'
    + '<div class="button-row"><a class="button button-primary" href="#/connect">接入 MCP 开始研究 <span aria-hidden="true">↗</span></a><a class="button button-secondary" href="#/policies">浏览公开政策</a><a class="button button-quiet" href="#/policies?view=coverage">广东县镇覆盖 →</a></div>'
    + '<p class="hero-origin muted small">研究默认私有；接入页按本次服务响应区分配置、能力与未核实状态。公开库为空不代表研究服务未运行。</p></div>'
    + '<aside class="hero-aside"><div><div class="aside-label">问题 → 研究 → 原文引用</div><div class="aside-rule"></div><h2>研究在你的 Chat 里，<br>公开由拥有者决定。</h2>'
    + '<p>公开库不等于全国政策覆盖。未公开的研究、用户目标与私有会话，不进入这里的统计。</p></div><div class="aside-label">MCP RESEARCH · PUBLIC EVIDENCE</div></aside></section>'
    + content + '</div></div>';
  const renderHome = async () => {
    const request = startRequest();
    main.innerHTML = homePageMarkup(loadingMarkup('正在读取公开库；内容未知，不以零条代替…'));
    try {
      const data = await apiGet(catalogPath(new URLSearchParams(), 6, 0), request.controller);
      if (!isCurrent(request)) return;
      main.innerHTML = homePageMarkup(originNote(data.origin) + warningsMarkup(data._warnings) + statsMarkup(data.summary)
        + '<section class="section"><div class="section-head"><div><p class="eyebrow">公开资料分布</p><h2>当前公开库的形状</h2></div><p>全部公开事项 · 分组可点选</p></div>'
        + summaryMarkup(data.summary, new URLSearchParams()) + '</section><section class="section"><div class="section-head"><div><p class="eyebrow">公开内容摘选</p><h2>沿着资料继续阅读</h2></div><a class="button button-quiet" href="#/policies">完整目录 →</a></div>'
        + (data.items.length ? policyTableMarkup(data.items, new URLSearchParams(), '公开目录首页摘选') : emptyMarkup('公开库目前为空', '还没有明确公开的政策结果。可以在自己的 MCP 客户端中完成研究，再由拥有者选择公开。这里不会用演示政策填满空库。'))
        + '</section><div class="page-note">公开资料用于研究参考，不替代原文和正式办事口径；最近标注时间不等于实际审定或持续有效承诺。日期保留服务原值的精度与时区，不补成具体日期。</div>');
      finishRender('MCP 政策研究与公开总览');
    } catch (error) {
      if (error.name === 'AbortError' || !isCurrent(request)) return;
      main.innerHTML = homePageMarkup(errorMarkup(error, '公开库暂时不可读（不等于空库）'));
      bindRetry();
      finishRender('MCP 政策研究与公开总览');
    }
  };

  const catalogHeading = () => '<div class="breadcrumbs"><a href="#/">总览</a><span aria-hidden="true">/</span><span>政策内容</span></div><div class="section-head"><div><p class="eyebrow">公开政策目录</p><h1 class="catalog-title">从问题出发，找到依据。</h1><p class="muted">搜索与筛选同一个公开集合，打开事项可追溯来源。</p></div></div>' + catalogTabs('catalog');
  const renderPolicies = async (route) => {
    const request = startRequest();
    const query = catalogQuery(route.query);
    main.innerHTML = '<div class="page"><div class="shell">' + catalogHeading() + filterFormMarkup(query, {}, true) + loadingMarkup('正在读取匹配事项与完整集合统计…') + '</div></div>';
    try {
      const data = await apiGet(catalogPath(query, 20, query.get('offset')), request.controller);
      if (!isCurrent(request)) return;
      const noPage = data.total > 0 && !data.items.length;
      main.innerHTML = '<div class="page"><div class="shell">' + catalogHeading() + originNote(data.origin) + warningsMarkup(data._warnings)
        + filterFormMarkup(query, data.facets) + statsMarkup(data.summary, true)
        + '<section class="section"><div class="section-head"><div><h2>匹配事项</h2><p role="status">共 ' + count(data.total) + ' 项 · 本页 ' + count(data.items.length) + ' 项'
        + (data.items.length ? ' · 显示 ' + count(data.offset + 1) + '–' + count(data.offset + data.items.length) + ' 项' : '') + '</p></div></div>'
        + (data.items.length ? policyTableMarkup(data.items, query, '当前页匹配事项') : emptyMarkup(noPage ? '这一页没有事项' : '没有匹配的公开事项', noPage ? '当前分页位置已经超出匹配集合。使用下方“返回末页”可保留筛选并回到有效位置，也可以重新应用筛选。' : '可以修改关键词或清除筛选。若整个公开库仍为空，可通过 MCP 研究后由拥有者明确选择公开。'))
        + paginationMarkup(query, data) + '</section><section class="section"><div class="section-head"><div><p class="eyebrow">同一匹配集合</p><h2>筛选后的分布</h2></div><p>使用全部匹配事项的 summary，不使用本页计数</p></div>'
        + summaryMarkup(data.summary, query) + '</section></div></div>';
      bindFilterForm();
      finishRender('政策内容');
    } catch (error) {
      if (error.name === 'AbortError' || !isCurrent(request)) return;
      main.innerHTML = '<div class="page"><div class="shell">' + catalogHeading() + filterFormMarkup(query, {}) + errorMarkup(error, '政策目录暂时不可用') + '</div></div>';
      bindFilterForm();
      bindRetry();
      finishRender('政策内容');
    }
  };

  // Administrative registry, source discovery and policy research are independent axes.
  const areaCountLabels = {
    province: '省级', city: '地级市', county: '县级', township: '乡级合计',
    town: '镇', rural_township: '乡', ethnic_township: '民族乡', street: '街道', non_admin: '非行政节点'
  };
  const areaKindLabels = {
    province: '省', city: '地级市', district: '市辖区', county_city: '县级市', county: '县',
    autonomous_county: '自治县', town: '镇', township: '乡', ethnic_township: '民族乡',
    street: '街道', functional_area: '功能区', service_unit: '服务单位'
  };
  const areaLevelLabels = { 1: '省级', 2: '市级', 3: '县级', 4: '乡级（镇 / 乡 / 街道）' };
  const validAreaCount = (value) => Number.isSafeInteger(value) && value >= 0;
  const validAreaNode = (node) => node && typeof node.area_id === 'string' && node.area_id
    && typeof node.name === 'string' && [1, 2, 3, 4].includes(node.level)
    && typeof node.is_administrative === 'boolean' && Object.hasOwn(areaKindLabels, node.kind);
  const coverageQuery = (query, changes = {}) => {
    const clean = new URLSearchParams({ view: 'coverage' });
    ['dataset_id', 'area', 'q', 'level', 'administrative_only', 'offset'].forEach((key) => {
      if (query.get(key)) clean.set(key, query.get(key));
    });
    Object.entries(changes).forEach(([key, value]) => {
      if (value == null || value === '') clean.delete(key); else clean.set(key, String(value));
    });
    return clean;
  };
  const coverageHref = (query, changes = {}) => escapeHtml(routeHref('/policies', coverageQuery(query, changes)));
  const areaSelectionHref = (query, areaId) => coverageHref(query, { area: areaId, q: '', level: '', offset: '' });
  const catalogTabs = (active) => '<nav class="content-tabs" aria-label="政策内容视图">'
    + '<a href="#/policies"' + (active === 'catalog' ? ' aria-current="page"' : '') + '>公开政策目录</a>'
    + '<a href="#/policies?view=coverage"' + (active === 'coverage' ? ' aria-current="page"' : '') + '>广东行政与研究覆盖</a></nav>';
  const coverageHeading = () => '<nav class="breadcrumbs" aria-label="位置"><a href="#/">总览</a><span aria-hidden="true">/</span>'
    + '<a href="#/policies">政策内容</a><span aria-hidden="true">/</span><span>行政与研究覆盖</span></nav>'
    + '<p class="eyebrow">广东 · 行政拓扑与公开证据</p><h1 class="catalog-title">地区有层级，覆盖有边界。</h1>'
    + '<p class="lead">逐级查看市、县、镇与街道，分别核对行政名录、官方来源和已公开研究。记录了一个地区，不等于研究完了当地政策。</p>'
    + catalogTabs('coverage');
  const externalAreaLink = (url, label) => {
    const href = safeHref(url);
    return href ? '<a class="action-source-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' + text(label, '打开来源') + ' ↗</a>'
      : '<span class="muted">' + text(label, '来源未标注') + '（没有可打开的 HTTP(S) 链接）</span>';
  };
  const methodRows = (items) => array(items).filter((item) => item && typeof item === 'object' && !Array.isArray(item));
  const methodStrings = (value) => typeof value === 'string' ? [value] : stringArray(value);
  const methodContentFor = (content, datasetId) => content && typeof content === 'object' && !Array.isArray(content)
    && typeof content.content_id === 'string' && content.content_id && (!datasetId || content.dataset_id === datasetId) ? content : null;
  const methodStatusLabel = (value) => ({ recorded: '资料记录（不等于已核政策）', verified: '本项已核验（非政策穷尽）', partial: '部分核验', unverified: '尚未核验', open: '待核验', pending: '待处理', in_progress: '进行中',
    planned: '已规划', blocked: '有阻碍', resolved: '已解决（仍以验收为准）', completed: '已记录完成（非全部政策完成）', deferred: '暂缓' }[value] || value || '未标注');
  const methodPriorityLabel = (value) => ({ P0: '优先核验 P0', P1: '重点补全 P1', P2: '后续完善 P2', critical: '紧急', high: '高优先级', medium: '中优先级', low: '低优先级' }[value] || value || '未标注优先级');
  const methodChecklist = (title, values) => '<h4>' + escapeHtml(title) + '</h4>' + areaGapsMarkup(methodStrings(values), '未登记；不代表没有要求或缺口。');
  const methodLinksMarkup = (urls) => methodStrings(urls).length ? '<ul class="method-source-links">' + methodStrings(urls)
    .map((url, index) => '<li>' + externalAreaLink(url, '证据来源 ' + (index + 1)) + '</li>').join('') + '</ul>' : '<p class="muted small">未登记来源链接，不能视为已核验。</p>';
  const methodAreaNames = (data) => new Map(array(data.cities).concat(array(data.method_areas)).filter(area => area && typeof area.area_id === 'string' && typeof area.name === 'string').map(area => [area.area_id, [area.city_name, area.county_name, area.name].filter((name,index,all)=>name && all.indexOf(name)===index).join(' / ')]));
  const methodAreaLinks = (item, query, names = new Map()) => '<div class="method-area-links">' + (stringArray(item.area_ids).length
    ? stringArray(item.area_ids).map((id) => '<a href="' + coverageHref(query, { area: id, q: '', level: '', offset: '' }) + '">' + text(names.get(id) || id) + ' →</a>').join('')
    : '<span class="muted small">全局适用</span>') + '</div>';
  const methodItemsMarkup = (items) => methodRows(items).map((item) => '<details class="method-record"><summary>' + text(item.title, '未命名方法项')
    + (item.status ? ' <span class="area-status">' + text(methodStatusLabel(item.status)) + '</span>' : '') + '</summary><p class="preserve-lines">' + text(item.body, '正文未登记') + '</p>'
    + (item.checks != null ? methodChecklist('核验要点', item.checks) : '') + (item.acceptance != null ? methodChecklist('验收条件', item.acceptance) : '')
    + (item.evidence_urls != null || item.source_urls != null ? methodLinksMarkup(item.evidence_urls || item.source_urls) : '') + '</details>').join('')
    || '<p class="muted small">未登记内容；无登记不等于没有缺口。</p>';
  const methodIssuesMarkup = (items, query, names, filterable = false) => methodRows(items).map((item, index) => '<details class="method-record"'
    + (filterable ? ' data-method-issue="' + index + '"' : '') + '><summary>' + text(item.title, '未命名待核项') + ' <span class="area-status">'
    + text(methodPriorityLabel(item.priority)) + ' · ' + text(methodStatusLabel(item.status)) + '</span></summary><p class="muted small">类型：' + text(item.kind) + '</p>'
    + methodAreaLinks(item, query, names) + '<p class="preserve-lines">' + text(item.body, '正文未登记') + '</p>' + methodChecklist('下一步核验', item.next_steps)
    + methodChecklist('验收条件', item.acceptance) + methodLinksMarkup(item.source_urls) + '</details>').join('')
    || '<p class="muted small">未登记适用待核项；无登记不等于无缺口。</p>';
  const methodChangesMarkup = (items, query, names) => methodRows(items).map((item) => '<details class="method-record"><summary>' + text(item.title, '未命名区划变更')
    + '</summary><p class="muted small">' + text([item.city_name, item.county_name].filter((name) => typeof name === 'string' && name).join(' / '), '地区名称未登记') + '</p>'
    + methodAreaLinks(item, query, names) + '<dl class="area-inline-meta"><dt>变更前</dt><dd class="preserve-lines">' + text(methodStrings(item.before).join('、')) + '</dd><dt>变更后</dt><dd class="preserve-lines">' + text(methodStrings(item.after).join('、'))
    + '</dd><dt>正式公告日期</dt><dd>' + dateMarkup(item.announcement_on) + '</dd><dt>页面发布日期</dt><dd>' + dateMarkup(item.published_on) + '</dd><dt>正式生效日期</dt><dd>' + dateMarkup(item.effective_on)
    + '</dd><dt>TLS 证据状态</dt><dd>' + (item.tls_verified === true ? '已验证（非内容已核或政策穷尽）' : item.tls_verified === false ? '未通过 TLS 验证' : '未提供') + '</dd></dl>'
    + '<blockquote class="preserve-lines">' + text(item.quote, '未登记原文引文，不补造') + '</blockquote>' + externalAreaLink(item.source_url, '查看正式变更与时间证据')
    + methodChecklist('证据缺口', item.gaps) + '</details>').join('') || '<p class="muted small">未登记关联变更，不代表没有发生变更。</p>';
  const methodGroup = (title, items, markup, wide = false) => '<details class="method-group' + (wide ? ' method-group-wide' : '') + '"><summary>'
    + escapeHtml(title) + '（' + count(methodRows(items).length) + '）</summary>' + markup + '</details>';
  const methodVersionMarkup = (data) => {
    const content = methodContentFor(data.system_content, data.dataset.dataset_id);
    return '<div class="method-version-line"><strong>系统方法同步</strong> ' + (content ? '已发布版本 ' + text(content.content_id) + ' · 更新于 ' + dateMarkup(content.updated_at)
      : '当前数据集尚未同步方法内容；不借用其他年份版本。') + '<p class="muted small">当前数据集：' + text(data.dataset.name || data.dataset.dataset_id)
      + '。版本发布不代表全部政策已经研究或核验。</p><button class="button button-quiet" type="button" data-coverage-focus="coverage-methods">查看研究方法与补全路径 ↓</button></div>';
  };
  const methodIssueFilters = (items, names) => {
    const issues = methodRows(items);
    const select = (key, title, values, label) => '<div class="field"><label for="method-issue-' + key + '">' + title + '</label><select id="method-issue-' + key + '" name="' + key
      + '"><option value="">全部</option>' + values.map((value) => '<option value="' + escapeHtml(value) + '">' + text(label(value)) + '</option>').join('') + '</select></div>';
    const values = (key) => Array.from(new Set(issues.map((item) => item[key]).filter((value) => typeof value === 'string' && value)));
    const areas = Array.from(new Set(issues.flatMap((item) => stringArray(item.area_ids))));
    return '<form class="method-issue-filters" data-method-issue-filters aria-describedby="method-issue-help">' + select('priority', '优先级', values('priority'), methodPriorityLabel)
      + select('status', '状态', values('status'), methodStatusLabel) + select('area', '适用地区', ['*'].concat(areas), (id) => id === '*' ? '仅全局适用' : names.get(id) || id)
      + '<button class="button button-secondary" type="button" data-method-reset>重置筛选</button></form><p class="muted small" id="method-issue-help">仅筛选本版本登记项；选择地区时保留全局适用项。地区链接进入同一数据集的行政树。</p>'
      + '<p class="small" id="method-issue-status" role="status" aria-live="polite" aria-atomic="true">显示 ' + count(issues.length) + ' / ' + count(issues.length) + ' 条登记待核项。</p>';
  };
  const systemMethodsMarkup = (data, query) => {
    const content = methodContentFor(data.system_content, data.dataset.dataset_id);
    const heading = '<section class="coverage-methods panel panel-pad" id="coverage-methods" tabindex="-1" aria-labelledby="coverage-methods-title"><p class="eyebrow">系统内方法 · 与数据集版本绑定</p><h2 id="coverage-methods-title">研究方法与补全路径</h2>';
    if (!content) return heading + '<p class="muted">当前数据集尚未同步研究方法内容；历史快照可能没有对应版本，不混用其他年份。无内容不代表没有研究缺口。</p></section>';
    const names = methodAreaNames(data);
    return heading + '<h3>' + text(content.title, '当前版本研究方法') + '</h3><p class="preserve-lines">' + text(content.notice, '方法与待核项仅提供研究边界，不是政策穷尽证明。')
      + '</p><p class="muted small">适用范围：' + text(content.scope) + ' · 数据集：' + text(content.dataset_id) + ' · 内容版本：' + text(content.content_id) + ' · 更新于 ' + dateMarkup(content.updated_at)
      + '</p><p class="muted small">研究工作流会读取本版本方法与地区待核项；网页只展示内容和复制研究参数，不自动启动任务。</p><div class="method-groups">'
      + methodGroup('核验原则', content.principles, methodItemsMarkup(content.principles)) + methodGroup('研究工作流', content.workflow, methodItemsMarkup(content.workflow))
      + methodGroup('补全工作线与验收条件', content.workstreams, methodItemsMarkup(content.workstreams), true)
      + methodGroup('正式区划变更与时间证据', content.changes, '<p class="muted small">公告、网页发布、生效是不同时间字段；缺失不补造，TLS 验证不等于内容核验。</p>' + methodChangesMarkup(content.changes, query, names), true)
      + methodGroup('全局待核事项', content.issues, methodIssueFilters(content.issues, names) + methodIssuesMarkup(content.issues, query, names, true)
        + '<p class="muted small" id="method-issue-empty" hidden>此筛选下没有登记项；不代表没有缺口。</p>', true) + '</div></section>';
  };
  const areaMethodsMarkup = (detail, query, systemContent) => {
    const localContent = methodContentFor(detail.system_content);
    const content = localContent && systemContent && localContent.content_id === systemContent.content_id
      && (!localContent.dataset_id || localContent.dataset_id === systemContent.dataset_id) ? localContent : null;
    return '<section class="area-detail-section area-methods"><h3>本地区核验方法 / 待补 / 下一步</h3>' + (content
      ? '<p class="muted small">适用内容：' + text(content.title) + ' · ' + text(content.content_id) + '。待核项由服务按本节点或全局适用关系返回，变更仅含本节点或上级市县关联。</p>'
        + methodGroup('本地区核验方法（通用原则）', content.principles, methodItemsMarkup(content.principles)) + methodGroup('研究工作流', content.workflow, methodItemsMarkup(content.workflow))
        + methodGroup('本地区待补与验收条件', content.issues, methodIssuesMarkup(content.issues, query)) + methodGroup('关联区划变更', content.changes, methodChangesMarkup(content.changes, query))
      : '<p class="muted small">本数据集的地区方法尚未同步；不回退到其他年份，也不以无登记推断无缺口。</p>')
      + methodGroup('下一步建议与验收条件', detail.next_steps, '<p class="muted small">由来源检查槽、适用待核项及候选 / 非行政分类生成，仅为建议，不是自动任务。</p>' + methodItemsMarkup(detail.next_steps)) + '</section>';
  };
  const bindMethodIssueFilters = (items) => {
    const form = main.querySelector('[data-method-issue-filters]');
    if (!form) return;
    const issues = methodRows(items);
    const update = () => {
      const values = new FormData(form);
      let visible = 0;
      main.querySelectorAll('[data-method-issue]').forEach((row) => {
        const item = issues[Number(row.getAttribute('data-method-issue'))];
        const ids = stringArray(item && item.area_ids);
        const area = values.get('area');
        const matches = item && (!values.get('priority') || item.priority === values.get('priority')) && (!values.get('status') || item.status === values.get('status'))
          && (!area || (area === '*' ? !ids.length : !ids.length || ids.includes(area)));
        row.hidden = !matches;
        if (matches) visible += 1;
      });
      const status = main.querySelector('#method-issue-status');
      const empty = main.querySelector('#method-issue-empty');
      if (status) status.textContent = '显示 ' + visible + ' / ' + issues.length + ' 条登记待核项。';
      if (empty) empty.hidden = visible > 0 || !issues.length;
    };
    form.addEventListener('submit', (event) => { event.preventDefault(); update(); });
    form.addEventListener('change', update);
    form.querySelector('[data-method-reset]').addEventListener('click', () => { form.reset(); update(); });
  };
  const areaStatusLabel = (value) => ({
    partial: '部分数据 · 仍有缺口', reconciled: '已按数据集基准对账（非实时）',
    official_annual: '官方年度名录', official_change_reconciled: '官方变更已对账',
    service_observed: '政务目录观察（非内容核实）', candidate: '候选 · 待核实', recorded: '资料记录（不等于已核政策）',
    not_started: '未开始研究', source_verified: '来源 HTTP 已响应（非内容穷尽）'
  }[value] || value || '尚未标注');
  const areaBadge = (value) => '<span class="area-status">' + text(areaStatusLabel(value)) + '</span>';
  const areaGapsMarkup = (gaps, empty) => stringArray(gaps).length
    ? '<ul class="bullet-list">' + stringArray(gaps).map((gap) => '<li>' + escapeHtml(gap) + '</li>').join('') + '</ul>'
    : '<p class="muted small">' + escapeHtml(empty) + '</p>';
  const areaEvidenceMarkup = (items) => array(items).length
    ? '<ul class="area-evidence-list">' + array(items).map((item) => '<li>'
      + externalAreaLink(item.url, item.title) + '<dl class="area-inline-meta"><dt>基准时间</dt><dd>' + dateMarkup(item.as_of)
      + '</dd><dt>原文定位</dt><dd>' + text(item.locator, '未标注，不补造') + '</dd><dt>SHA-256</dt><dd>' + text(item.sha256, '未提供') + '</dd></dl></li>').join('') + '</ul>'
    : '<p class="muted small">尚未提供该节点的区划证据，不能仅凭名称或计数当作已核实。</p>';
  const validateAreaSummary = (data) => {
    if (!data.dataset || !data.counts || !data.coverage || !data.coverage.registry
      || !data.coverage.sources || !data.coverage.research || !Array.isArray(data.cities)
      || Object.keys(areaCountLabels).some((key) => !validAreaCount(data.counts[key]))
      || typeof data.dataset.dataset_id !== 'string' || !data.dataset.dataset_id) {
      throw new ApiError('行政覆盖响应缺少数据集、完整计数或三维覆盖信息；不以零或示例替代。', 502, 'invalid_area_summary');
    }
  };
  const validateAreaPage = (data) => {
    if (!Array.isArray(data.items) || data.items.some((node) => !validAreaNode(node))
      || !validAreaCount(data.total) || !validAreaCount(data.offset) || !validAreaCount(data.limit) || data.limit < 1
      || (data.next_offset !== null && (!validAreaCount(data.next_offset) || data.next_offset <= data.offset))) {
      throw new ApiError('地区分页响应不完整，不能据此展示行政树。', 502, 'invalid_area_page');
    }
  };
  const missingAreaMarkup = (missing, query) => {
    const levelMap = { province: 1, city: 2, county: 3, township: 4, town: 4, rural_township: 4, ethnic_township: 4, street: 4 };
    const rows = Object.entries(missing || {}).filter(([key, value]) => Object.hasOwn(areaCountLabels, key) && validAreaCount(value));
    return rows.length ? '<div class="coverage-gap-links">' + rows.map(([key, value]) => {
      const label = areaCountLabels[key] + '缺额 ' + count(value);
      return value > 0 && levelMap[key] ? '<a href="' + coverageHref(query, { area: '', q: '', level: levelMap[key], offset: '' }) + '">' + label + ' · 查看该层级 →</a>'
        : '<span>' + label + '</span>';
    }).join('') + '</div>' : '<p class="muted small">未直接计算缺额；观察名录与年度参考时点不同，不以数量差推断漏导入或实时完整。</p>';
  };
  const areaCountTable = (actual, expected) => '<div class="area-table-wrap" tabindex="0" role="region" aria-label="行政登记数与官方年度基线对照"><table class="area-count-table">'
    + '<caption>登记数与基线对照（非政策覆盖率）</caption><thead><tr><th scope="col">层级 / 类别</th><th scope="col">已登记</th><th scope="col">年度参考</th><th scope="col">计数说明</th></tr></thead><tbody>'
    + Object.entries(areaCountLabels).map(([key, label]) => '<tr><th scope="row">' + label + '</th><td>' + count(actual[key]) + '</td><td>' + count(expected && expected[key])
      + '</td><td>' + (key === 'non_admin' ? '功能区、服务单位等，不进行政分母' : key === 'township' ? '镇、乡、民族乡、街道合计' : '按数据集口径，不代表政策已研究') + '</td></tr>').join('')
    + '</tbody></table></div>';
  const coverageSummaryMarkup = (data, query) => {
    const dataset = data.dataset;
    const expected = data.expected || dataset.expected;
    const registry = data.coverage.registry;
    const sources = data.coverage.sources;
    const research = data.coverage.research;
    const baselineLabel = dataset.as_of === '2025-12-31' ? '官方年度基线 · 2025-12-31（不是实时现状）' : '数据集基准（不是实时现状）';
    const gaps = Array.from(new Set(stringArray(dataset.gaps).concat(stringArray(registry.gaps))));
    return '<section class="coverage-dataset panel panel-pad" aria-labelledby="coverage-dataset-title"><div class="section-head"><div><p class="eyebrow">数据集基准</p><h2 id="coverage-dataset-title">' + text(dataset.name, '广东行政区划数据集')
      + '</h2></div>' + areaBadge(dataset.status) + '</div><p class="muted small">' + baselineLabel + '。数量相等不等于证据齐全，也不证明当前年度没有变更。</p>'
      + '<dl class="coverage-dataset-meta"><div><dt>基准时间 as_of</dt><dd>' + dateMarkup(dataset.as_of) + '</dd></div><div><dt>版本 / 数据集标识</dt><dd>'
      + text(dataset.version || dataset.dataset_id) + '</dd></div><div><dt>来源机构</dt><dd>' + text(dataset.authority, '服务未标注') + '</dd></div><div><dt>基线来源</dt><dd>'
      + externalAreaLink(dataset.source_url, '查看官方基线') + '</dd></div></dl>' + methodVersionMarkup(data) + '<div class="button-row">' + array(data.snapshots).map(snapshot => '<a class="button button-secondary" href="' + coverageHref(query, { dataset_id: snapshot.dataset_id, area: '', q: '', level: '', offset: '' }) + '">' + text(snapshot.name || snapshot.dataset_id) + (snapshot.dataset_id === dataset.dataset_id ? ' · 正在查看' : '') + '</a>').join('') + '</div></section>'
      + '<div class="coverage-dimensions"><section class="coverage-dimension panel"><p class="eyebrow">01 / 行政登记</p><h2>名录有多少</h2>' + areaBadge(registry.status)
      + '<p>市 <strong>' + count(data.counts.city) + ' / ' + count(expected && expected.city) + '</strong> · 县级 <strong>' + count(data.counts.county) + ' / ' + count(expected && expected.county)
      + '</strong><br>乡级 <strong>' + count(data.counts.township) + ' / ' + count(expected && expected.township) + '</strong> <span class="muted small">登记 / 基线</span></p>'
      + '<button class="button button-quiet" type="button" data-coverage-focus="coverage-gaps">查看登记缺口与对照 ↓</button></section>'
      + '<section class="coverage-dimension panel"><p class="eyebrow">02 / 来源发现</p><h2>找到哪些入口</h2><p><strong>' + count(sources.nodes_with_sources) + '</strong> 个节点有关联来源 · <strong>' + count(sources.source_count)
      + '</strong> 条来源</p><p class="muted small">HTTP 已检查 ' + count(sources.checked_sources) + ' · 尚未匹配 ' + count(sources.unmatched_sources)
      + '。政务办事页不等于政策目录；HTTP 响应不等于全文读取或穷尽。</p></section>'
      + '<section class="coverage-dimension panel"><p class="eyebrow">03 / 公开研究</p><h2>实际研究了什么</h2><p>上下文地区 <strong>' + count(research.context_areas) + '</strong> · 全库公开事项 <strong>' + count(research.public_policy_items)
      + '</strong> · 地方政策 <strong>' + count(research.local_policy_items) + '</strong></p><p class="muted small">' + text(research.notice, '研究上下文不是政策属地或适用范围；未开始研究不等于没有政策。') + '</p></section></div>'
      + '<details class="coverage-gaps panel panel-pad" id="coverage-gaps" tabindex="-1"' + (gaps.length || dataset.status === 'partial' ? ' open' : '') + '><summary>登记缺口、证据边界与年度对照</summary>'
      + '<p class="muted small">' + text(registry.comparison_notice) + ' 参考时点：' + dateMarkup(registry.expected_as_of) + '</p>' + missingAreaMarkup(registry.missing_by_level, query) + areaGapsMarkup(gaps, '服务未列出额外缺口；不代表已穷尽行政变更或来源。')
      + areaCountTable(data.counts, expected) + '<details class="area-evidence"><summary>查看基线证据</summary>' + areaEvidenceMarkup(dataset.evidence) + '</details></details>';
  };
  const cityCoverageMarkup = (cities, query) => '<details class="coverage-cities panel panel-pad"><summary>按地级市查看登记 / 应有与研究上下文（' + count(cities.length) + '）</summary>'
    + '<p class="muted small">县级应有数为 0 可以是市直管镇街结构，不应补造县层。东莞、中山可直接从市进入镇街；功能区单列，不计行政分母。</p>'
    + '<ul class="city-coverage-grid">' + cities.filter(validAreaNode).map((city) => '<li><a href="' + areaSelectionHref(query, city.area_id) + '"><strong>' + text(city.name) + ' →</strong>'
      + '<span>县级 ' + count(city.actual && city.actual.county) + ' / ' + count(city.expected && city.expected.county) + ' · 乡级 ' + count(city.actual && city.actual.township) + ' / ' + count(city.expected && city.expected.township)
      + '</span><span>来源 ' + count(city.source_count) + ' · 研究上下文事项 ' + count(city.context_policy_count) + '</span></a></li>').join('') + '</ul></details>';
  const areaBrowserForm = (query) => '<form class="area-filter-form" data-area-filter-form><div class="field"><label for="area-q">搜索当前数据集中的地区</label><input id="area-q" name="q" type="search" autocomplete="off" placeholder="地区名称 / 代码；重名看市、县路径" value="'
    + escapeHtml(query.get('q') || '') + '"></div><div class="field"><label for="area-level">层级</label><select id="area-level" name="level"><option value="">所有层级</option>'
    + Object.entries(areaLevelLabels).map(([key, label]) => '<option value="' + key + '"' + (query.get('level') === key ? ' selected' : '') + '>' + label + '</option>').join('')
    + '</select></div><div class="field"><label for="area-admin">节点范围</label><select id="area-admin" name="administrative_only"><option value="true"' + (query.get('administrative_only') !== 'false' ? ' selected' : '')
    + '>仅行政节点</option><option value="false"' + (query.get('administrative_only') === 'false' ? ' selected' : '') + '>含功能区 / 服务单位</option></select></div>'
    + '<div class="button-row"><button class="button button-primary" type="submit">查找地区</button><a class="button button-secondary" href="' + coverageHref(query, { q: '', level: '', offset: '' }) + '">重置</a></div></form>';
  const areaCrumbsMarkup = (detail, query) => '<nav class="breadcrumbs area-breadcrumbs" aria-label="行政层级"><a href="' + coverageHref(query, { area: '', q: '', level: '', offset: '' }) + '">全部地级市</a>'
    + array(detail && detail.breadcrumbs).map((node) => '<span aria-hidden="true">/</span>' + (detail.node.area_id === node.area_id ? '<span aria-current="location">' + text(node.name) + '</span>'
      : '<a href="' + areaSelectionHref(query, node.area_id) + '">' + text(node.name) + '</a>')).join('') + '</nav>';
  const areaPathLabel = (node) => [node.city_name, node.county_name, node.name]
    .filter((value, index, values) => typeof value === 'string' && value && (index === 2 || !values.slice(index + 1).includes(value))).join(' / ');
  const areaPagePagination = (query, data) => {
    const link = (offset, label) => '<a class="button button-secondary" href="' + coverageHref(query, { offset }) + '">' + label + '</a>';
    const outOfRange = data.offset > 0 && data.offset >= data.total;
    return '<nav class="pagination" aria-label="地区分页">' + (data.offset > 0 ? link(outOfRange ? 0 : Math.max(0, data.offset - data.limit), outOfRange ? '返回第一页' : '上一页') : '')
      + '<span class="page-number">' + (data.total ? '第 ' + count(Math.floor(data.offset / data.limit) + 1) + ' 页 · 共 ' + count(data.total) + ' 个匹配节点' : '没有匹配节点')
      + '</span>' + (data.next_offset !== null ? link(data.next_offset, '下一页') : '') + '</nav>';
  };
  const areaListMarkup = (data, query) => {
    if (!data.items.length) return '<div class="area-empty"><h3>这一级没有匹配节点</h3><p>可能是叶节点、筛选无结果或数据仍有缺口；不表示当地没有政策。</p>' + areaPagePagination(query, data) + '</div>';
    return '<ul class="area-node-list">' + data.items.map((node) => '<li><a class="area-node" href="' + areaSelectionHref(query, node.area_id) + '"><span class="area-node-heading"><strong>' + text(node.name)
      + '</strong><span class="area-kind' + (!node.is_administrative ? ' non-admin' : '') + '">' + text(areaKindLabels[node.kind]) + (!node.is_administrative ? ' · 不计行政分母' : '') + '</span></span>'
      + '<span class="area-node-path">' + text(areaPathLabel(node), node.name) + ' · ' + text(node.area_id) + '</span><span class="area-node-meta"><span>子节点 ' + count(node.child_count)
      + '</span><span>来源 ' + count(node.source_count) + '</span><span>关联公开事项 ' + count(node.public_policy_item_count) + '</span><span>' + text(areaStatusLabel(node.verification))
      + '</span><span class="area-node-arrow">详情 / 下一级 →</span></span></a></li>').join('') + '</ul>' + areaPagePagination(query, data);
  };
  const areaSourceMarkup = (sources) => {
    const kinds = { government_home: '政府首页', policy_catalog: '政策目录', govinfo: '政府信息公开', service_directory: '官方政务办事页（不是政策目录）', township_directory: '镇街导航目录', functional_area: '功能区来源' };
    const states = { http_checked: 'HTTP 已检查（非内容穷尽）', official_link_observed: '官方链接已观察（未证实可读）', unmatched: '尚未匹配到行政节点', unavailable: '暂不可用' };
    if (!sources.length) return '<p class="muted">尚未关联来源；不代表该地区没有官方网站或政策。</p>';
    return '<ul class="area-source-list">' + sources.map((source) => '<li><div class="area-source-title">' + externalAreaLink(source.url, source.name) + '</div><p class="small">'
      + text(kinds[source.kind] || source.kind, '来源类型未标注') + ' · ' + text(states[source.check_status] || source.check_status, '检查状态未标注') + '</p>'
      + (source.title ? '<p class="muted small">返回标题：' + text(source.title) + '</p>' : '')
      + '<dl class="area-inline-meta"><dt>HTTP 状态</dt><dd>' + (source.http_status == null ? '未取得' : text(source.http_status)) + '</dd><dt>检查于</dt><dd>' + dateMarkup(source.checked_at)
      + '</dd><dt>发现自</dt><dd>' + externalAreaLink(source.discovered_from, source.discovered_from || '未提供发现链') + '</dd></dl>'
      + (stringArray(source.gaps).length ? '<details><summary>来源缺口 ' + count(source.gaps.length) + '</summary>' + areaGapsMarkup(source.gaps, '') + '</details>' : '') + '</li>').join('') + '</ul>';
  };
  const areaPolicyLinksMarkup = (links) => {
    const publicLinks = links.filter((link) => link && link.origin === 'real' && typeof link.public_id === 'string' && link.public_id
      && typeof link.policy_id === 'string' && link.policy_id && !['.', '..'].includes(link.public_id) && !['.', '..'].includes(link.policy_id));
    if (!publicLinks.length) return '<div class="area-empty"><h3>未开始 / 尚无关联公开研究</h3><p>not_started 不是“无政策”或“政策无效”。私有研究不计入这里；不将国家政策自动下传所有镇街。</p></div>';
    const relations = { research_context: '研究上下文（不是属地政策）', issuer_location: '发布机构所在地（非适用范围）', explicit_applicability: '已声明适用关系（仍须读证据）' };
    const applicability = { national: '国家政策', subnational: '地方政策', unknown: '适用层级待核实' };
    return '<ul class="area-policy-list">' + publicLinks.map((link) => '<li><a class="table-title" href="' + policyHref(link, new URLSearchParams()) + '">' + text(link.title, '公开政策事项') + ' →</a>'
      + '<p class="small">' + text(relations[link.relation] || link.relation, '关系未标注') + ' · ' + text(applicability[link.applicability_kind] || link.applicability_kind, '适用层级待核实')
      + '</p><p class="muted small">公开标识：' + text(link.public_id) + ' / ' + text(link.policy_id) + '<br>地区原标签：' + text(link.region) + '</p>'
      + (link.summary ? '<p class="muted">' + text(link.summary) + '</p>' : '') + '<p class="small preserve-lines">关系依据：' + text(link.evidence, '尚未提供，不补造适用范围') + '</p></li>').join('') + '</ul>';
  };
  const areaResearchInput = (detail) => {
    const region = array(detail.breadcrumbs).map((node) => node.name).join(' / ');
    // Only schema-confirmed fields. A template is copied, never submitted by the website.
    return JSON.stringify({ name: 'research_start', arguments: {
      objective: '<请替换为你的具体政策问题，并在发送前核对研究范围>',
      region, idempotency_key: '<请替换为你生成的唯一请求标识>'
    } }, null, 2);
  };
  const areaSourceSlotsMarkup = (slots) => {
    const labels = { government_home: '政府主站', policy_catalog: '政策目录', govinfo: '政务公开', service_directory: '政务服务入口', township_directory: '镇街目录' };
    if (!array(slots).length) return '';
    return '<div class="area-source-slots"><h3>来源完整性检查槽</h3><p class="muted small">未发现不是不存在；有入口不等于读过全部政策。共享办事页不能补成独立镇级政策库。</p><dl class="metadata-list">' + array(slots).map(slot => '<dt>' + text(labels[slot.kind] || slot.kind) + '</dt><dd>' + (slot.registered ? '已登记 ' + count(slot.registered) + ' · HTTP检查 ' + count(slot.http_checked) + ' · 异常 ' + count(slot.unavailable) : '本轮尚未发现／登记') + '</dd>').join('') + '</dl></div>';
  };
  const areaDetailMarkup = (detail, query, systemContent) => {
    if (!detail) return '<aside class="panel panel-pad area-detail-empty"><p class="eyebrow">选择一个地区</p><h2>先看区划，再看证据。</h2><p class="muted">从左侧进入地区，查看本节点来源、区划依据、仍需核实的缺口与实际公开政策关系。</p><p class="muted small">按真实 parent_id 逐级读取，不用名称拼接行政树；同名镇街请核对市 / 县路径。</p></aside>';
    const node = detail.node;
    const summary = detail.children_summary || {};
    const fullPath = array(detail.breadcrumbs).map((item) => item.name).join(' / ');
    return '<aside class="area-detail panel panel-pad" id="area-detail" tabindex="-1"><p class="eyebrow">当前节点 · 不代表政策穷尽</p><h2>' + text(node.name) + '</h2><p class="area-detail-path">' + text(fullPath) + '</p>'
      + '<div class="chip-row">' + areaBadge(node.verification) + '<span class="area-kind' + (!node.is_administrative ? ' non-admin' : '') + '">' + text(areaKindLabels[node.kind])
      + (node.is_administrative ? ' · 行政节点' : ' · 非行政，不计分母') + '</span></div>'
      + '<dl class="metadata-list"><dt>area_id / 实际父节点</dt><dd>' + text(node.area_id) + ' / ' + text(node.parent_id, '根节点') + '</dd><dt>政务服务代码（不等于行政区划代码）</dt><dd>'
      + text(node.service_code, '未提供') + '</dd><dt>直接子节点</dt><dd>' + count(summary.total == null ? node.child_count : summary.total) + ' · 县级 ' + count(summary.county) + ' · 乡级 '
      + count(summary.township) + ' · 非行政 ' + count(summary.non_admin) + '</dd></dl>'
      + (node.kind === 'city' ? '<p class="muted small">真实树可以由市直接连接镇街；没有县层不自动算缺失。</p>' : '')
      + '<section class="area-detail-section"><h3>按此地区继续研究</h3><button class="button button-primary" type="button" data-copy-area-research aria-describedby="area-copy-help area-copy-status">按此地区研究</button>'
      + '<p class="muted small" id="area-copy-help">仅复制 MCP research_start JSON 模板；region 使用上方完整路径。请在自己的客户端替换问题与唯一标识后发送；研究工作流会读取系统方法与地区待核项。网页不创建或启动任务。</p>'
      + '<p class="copy-status small" id="area-copy-status" role="status" aria-live="polite" aria-atomic="true"></p><details class="copy-fallback" id="area-copy-fallback" hidden><summary>手动复制研究 JSON</summary><pre class="copy-text" id="area-copy-text" tabindex="0" aria-label="地区研究 MCP JSON 模板"></pre></details></section>'
      + '<section class="area-detail-section"><h3>仍需核实的节点缺口</h3>' + areaGapsMarkup(node.gaps, '节点未列出额外缺口；不等于来源、行政变更或政策已穷尽。') + '</section>'
      + areaMethodsMarkup(detail, query, systemContent) + areaSourceSlotsMarkup(detail.source_slots)
      + '<details class="area-detail-section" open><summary>关联来源（' + count(detail.sources.length) + '）</summary><p class="muted small">服务目录是发现入口，不是政策目录。HTTP 检查仅表示本次请求结果。</p>' + areaSourceMarkup(detail.sources) + '</details>'
      + '<details class="area-detail-section"><summary>区划证据（' + count(array(node.evidence).length) + '）</summary>' + areaEvidenceMarkup(node.evidence) + '</details>'
      + '<section class="area-detail-section"><h3>实际公开政策关系</h3><p class="muted small">广州研究上下文中的国家政策，不等于广州地方政策，也不自动适用于所有下级地区。</p>' + areaPolicyLinksMarkup(detail.policy_links) + '</section></aside>';
  };
  const bindAreaResearchCopy = (detail) => {
    const button = main.querySelector('[data-copy-area-research]');
    const status = main.querySelector('#area-copy-status');
    const fallback = main.querySelector('#area-copy-fallback');
    const code = main.querySelector('#area-copy-text');
    if (!button || !status || !fallback || !code) return;
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      const content = areaResearchInput(detail);
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(content);
        if (!button.isConnected) return;
        status.textContent = '已复制研究 JSON 模板。尚未发起研究；请在 MCP 客户端填写问题与唯一标识后发送。';
        fallback.hidden = true;
      } catch (_error) {
        if (!button.isConnected) return;
        code.textContent = content;
        fallback.hidden = false;
        fallback.open = true;
        code.focus();
        try {
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(code);
          if (selection) { selection.removeAllRanges(); selection.addRange(range); }
        } catch (_selectionError) { /* Keep every byte visible even without selection support. */ }
        status.textContent = '自动复制不可用；请手动复制下方 JSON。网页没有发起研究。';
      } finally {
        if (button.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); }
      }
    });
  };
  const bindCoverage = (query, detail, systemContent) => {
    bindRetry();
    bindMethodIssueFilters(systemContent && systemContent.issues);
    const form = main.querySelector('[data-area-filter-form]');
    if (form) form.addEventListener('submit', (event) => {
      event.preventDefault();
      const values = new FormData(form);
      const next = coverageQuery(query, { q: String(values.get('q') || '').trim(), level: String(values.get('level') || ''),
        administrative_only: String(values.get('administrative_only') || 'true'), offset: '' });
      pendingFocusId = 'area-q';
      form.querySelectorAll('input,select,button').forEach((control) => { control.disabled = true; });
      navigate(routeHref('/policies', next));
    });
    main.querySelectorAll('[data-coverage-focus]').forEach((button) => button.addEventListener('click', () => {
      const target = document.getElementById(button.getAttribute('data-coverage-focus'));
      if (!target) return;
      if (target.tagName === 'DETAILS') target.open = true;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start', behavior: 'auto' });
    }));
    if (detail) bindAreaResearchCopy(detail);
  };
  const renderCoverage = async (route) => {
    const request = startRequest();
    const query = coverageQuery(route.query);
    const pageShell = (content) => '<div class="page"><div class="shell">' + coverageHeading() + content + '</div></div>';
    main.innerHTML = pageShell(loadingMarkup('正在读取行政基准、来源发现与公开研究；不预填覆盖数字…'));
    try {
      const summaryParams = new URLSearchParams();
      if (query.get('dataset_id')) summaryParams.set('dataset_id', query.get('dataset_id'));
      const data = await apiGet('/api/areas/summary' + (summaryParams.size ? '?' + summaryParams.toString() : ''), request.controller);
      if (!isCurrent(request)) return;
      if (data.dataset === null) {
        main.innerHTML = pageShell('<section class="panel panel-pad"><h2>行政数据集尚未导入</h2><p>当前没有可用行政名录，不能用空结果推断全省没有地区或政策。</p>'
          + areaGapsMarkup(data.coverage && data.coverage.registry && data.coverage.registry.gaps, '请待行政数据集导入后重新读取。')
          + '<button class="button button-secondary" type="button" data-retry>重新读取</button></section>');
        bindRetry();
        finishRender('广东行政与研究覆盖');
        return;
      }
      validateAreaSummary(data);
      // Pin all dependent reads/links to the exact dataset returned by summary.
      query.set('dataset_id', data.dataset.dataset_id);
      const systemContent = methodContentFor(data.system_content, data.dataset.dataset_id);
      const summary = warningsMarkup(data._warnings) + coverageSummaryMarkup(data, query) + systemMethodsMarkup(data, query) + cityCoverageMarkup(data.cities, query);
      main.innerHTML = pageShell(summary + loadingMarkup('正在按实际父子关系读取地区；仅加载当前层级…'));
      const detailTask = query.get('area') ? apiGet('/api/areas/' + encodePart(query.get('area')) + '?dataset_id=' + encodePart(data.dataset.dataset_id), request.controller) : Promise.resolve(null);
      const params = new URLSearchParams({ dataset_id: data.dataset.dataset_id, administrative_only: query.get('administrative_only') === 'false' ? 'false' : 'true', limit: '100', offset: String(nonnegativeInteger(query.get('offset'))) });
      const searching = Boolean(query.get('q') || query.get('level'));
      if (searching) {
        if (query.get('q')) params.set('q', query.get('q'));
        if (query.get('level')) params.set('level', query.get('level'));
      } else if (query.get('area')) params.set('parent_id', query.get('area'));
      const [detail, nodes] = await Promise.all([detailTask, apiGet('/api/areas?' + params.toString(), request.controller)]);
      if (!isCurrent(request)) return;
      validateAreaPage(nodes);
      if (detail && (!validAreaNode(detail.node) || detail.node.area_id !== query.get('area')
        || !Array.isArray(detail.breadcrumbs) || detail.breadcrumbs.some((node) => !validAreaNode(node))
        || !detail.breadcrumbs.length || detail.breadcrumbs[0].level !== 1
        || detail.breadcrumbs[detail.breadcrumbs.length - 1].area_id !== detail.node.area_id
        || new Set(detail.breadcrumbs.map((node) => node.area_id)).size !== detail.breadcrumbs.length
        || detail.breadcrumbs.some((node, index) => index > 0 && node.parent_id !== detail.breadcrumbs[index - 1].area_id)
        || !Array.isArray(detail.sources) || !Array.isArray(detail.policy_links))) {
        throw new ApiError('地区详情或完整行政路径与选择的 area_id 不一致，暂不展示或复制。', 502, 'invalid_area_detail');
      }
      const browser = '<section class="section" aria-labelledby="area-browser-title"><div class="section-head"><div><p class="eyebrow">逐级查看 · 按需读取</p><h2 id="area-browser-title">行政树与地区证据</h2></div><p>基于 area_id / parent_id，不按重名推断归属</p></div>'
        + '<div class="panel panel-pad area-browser-controls">' + areaBrowserForm(query) + areaCrumbsMarkup(detail, query)
        + '<p class="muted small" role="status">' + (searching ? '在当前数据集全域查找；选择结果后恢复逐级浏览。' : detail ? '下方仅列当前节点的直接子节点。' : '下方从地级市开始；进入地区后再读取下一级。')
        + ' 本页 ' + count(nodes.items.length) + ' / 匹配 ' + count(nodes.total) + '。非行政节点不计行政分母。</p>'
        + (detail ? '<button class="button button-quiet" type="button" data-coverage-focus="area-detail">查看当前节点来源、证据与研究关系 ↓</button>' : '') + '</div>'
        + '<div class="area-browser-grid"><div>' + areaListMarkup(nodes, query) + '</div>' + areaDetailMarkup(detail, query, systemContent) + '</div></section>';
      main.innerHTML = pageShell(summary + warningsMarkup(nodes._warnings) + (detail ? warningsMarkup(detail._warnings) : '') + browser
        + '<p class="page-note">行政登记、来源发现、公开政策研究是三个独立维度。未研究不等于无政策；年度对账不等于实时完整；公开数量不包含私有研究。</p>');
      bindCoverage(query, detail, systemContent);
      finishRender(detail ? detail.node.name + ' · 行政与研究覆盖' : '广东行政与研究覆盖');
    } catch (error) {
      if (error.name === 'AbortError' || !isCurrent(request)) return;
      main.innerHTML = pageShell(errorMarkup(error, '行政覆盖暂时不可读（不等于没有地区或政策）'));
      bindRetry();
      finishRender('广东行政与研究覆盖');
    }
  };

  const orderedDocuments = (documents) => {
    const list = array(documents);
    const byId = new Map(list.map((doc) => [doc.document_id, doc]));
    const children = new Map();
    list.forEach((doc) => {
      if (doc.parent_document_id && byId.has(doc.parent_document_id)) {
        if (!children.has(doc.parent_document_id)) children.set(doc.parent_document_id, []);
        children.get(doc.parent_document_id).push(doc);
      }
    });
    const output = [];
    const seen = new Set();
    const walk = (doc, depth) => {
      if (seen.has(doc.document_id)) return;
      seen.add(doc.document_id);
      output.push({ doc, depth });
      array(children.get(doc.document_id)).forEach((child) => walk(child, depth + 1));
    };
    list.filter((doc) => !doc.parent_document_id || !byId.has(doc.parent_document_id)).forEach((doc) => walk(doc, 0));
    list.forEach((doc) => walk(doc, 0));
    return output;
  };
  const documentEvidenceHref = (route, documentId) => {
    const query = catalogQuery(route.query);
    query.set('document', documentId);
    return escapeHtml(routeHref(detailPath(route.publicId, route.policyId), query));
  };
  const documentsMarkup = (policy, route) => {
    const docs = array(policy.documents);
    if (!docs.length) return '<p class="muted">尚未公开主文、细则、通知或附件。没有文档不代表不存在相关文件。</p>';
    const byId = new Map(docs.map((doc) => [doc.document_id, doc]));
    return '<ol class="relation-list" aria-label="按实际父子关系排列的文档列表">' + orderedDocuments(docs).map(({ doc, depth }) => {
      const href = safeHref(doc.source_url);
      const parent = byId.get(doc.parent_document_id);
      const evidenceCount = array(policy.evidence).filter((item) => item.document_id === doc.document_id).length;
      return '<li class="relation-item relation-depth-' + Math.min(depth, 3) + '"><span class="relation-node" aria-hidden="true">' + (depth ? '↳' : '•') + '</span><div>'
        + '<div class="relation-kind">' + escapeHtml(kindLabel(doc.kind)) + ' <span class="raw-kind">(' + text(doc.kind, '未分类') + ')</span></div><div class="relation-title">' + text(doc.title) + '</div>'
        + '<div class="relation-meta">' + (doc.parent_document_id ? '上级文档：' + text(parent ? parent.title : doc.parent_document_id) + (parent ? '' : '（未公开于此事项）') : '没有声明上级文档')
        + (doc.relation ? ' · 关系：' + text(doc.relation) : '') + '</div><div class="relation-actions">'
        + (href ? '<a class="relation-link" href="' + href + '" target="_blank" rel="noopener noreferrer">阅读原文 ↗</a>' : '<span class="relation-meta">没有可打开的原文链接</span>')
        + '<a class="relation-link" href="' + documentEvidenceHref(route, doc.document_id) + '" data-document-link="' + escapeHtml(doc.document_id) + '">查看引用 ' + count(evidenceCount) + ' 条 ↓</a></div>'
        + '<details class="document-metadata"><summary>原始文档字段</summary><dl><dt>document_id</dt><dd>' + text(doc.document_id) + '</dd><dt>parent_document_id</dt><dd>' + text(doc.parent_document_id, 'null')
        + '</dd><dt>relation</dt><dd>' + text(doc.relation, 'null') + '</dd><dt>read_at</dt><dd>' + text(doc.read_at, 'null') + '</dd><dt>source_url</dt><dd>' + text(doc.source_url, 'null') + '</dd></dl></details></div></li>';
    }).join('') + '</ol>';
  };
  const evidenceItemMarkup = (item, index) => '<article class="evidence-item" id="evidence-' + index + '" tabindex="-1"><blockquote data-evidence-quote="' + index + '">'
    + text(item.quote, '该证据未提供引用片段。') + '</blockquote><div class="evidence-meta"><span>evidence_id：' + text(item.evidence_id)
    + '</span><span>document_id：' + text(item.document_id) + '</span><span>定位：' + text(item.locator, '未标注') + '</span></div></article>';
  const evidenceMarkup = (policy) => {
    const docs = array(policy.documents);
    const evidence = array(policy.evidence);
    const docIds = new Set(docs.map((doc) => doc.document_id));
    const groups = docs.map((doc, docIndex) => {
      const matches = evidence.map((item, index) => ({ item, index })).filter(({ item }) => item.document_id === doc.document_id);
      return '<section class="document-evidence" id="document-evidence-' + docIndex + '" tabindex="-1"><h3>' + text(doc.title) + '</h3>'
        + '<p class="muted small">document_id：' + text(doc.document_id) + ' · 引用 ' + count(matches.length) + ' 条</p>'
        + (matches.length ? '<div class="evidence-list">' + matches.map(({ item, index }) => evidenceItemMarkup(item, index)).join('') + '</div>'
          : '<div class="callout">这份文档还没有公开引用片段。不能把文档链接本身视作对结论的完整验证。</div>') + '</section>';
    }).join('');
    const orphans = evidence.map((item, index) => ({ item, index })).filter(({ item }) => !docIds.has(item.document_id));
    return (evidence.length ? '' : '<div class="callout">当前事项尚无公开引用片段；不代表结论已核实。</div>') + groups
      + (orphans.length ? '<section class="document-evidence"><h3>尚未关联到公开文档的引用</h3><p class="muted small">保留原始 document_id，不补造来源关系。</p><div class="evidence-list">'
        + orphans.map(({ item, index }) => evidenceItemMarkup(item, index)).join('') + '</div></section>' : '');
  };
  const focusDocumentEvidence = (documentId, policy) => {
    if (!documentId) return;
    const index = array(policy.documents).findIndex((doc) => doc.document_id === documentId);
    const target = document.getElementById('document-evidence-' + index);
    if (!target) { showToast('此链接对应的文档未包含在当前公开事项中。'); return; }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  const bindDocumentLinks = (route, policy) => {
    main.querySelectorAll('[data-document-link]').forEach((link) => link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (window.location.hash === link.getAttribute('href')) {
        event.preventDefault();
        focusDocumentEvidence(link.getAttribute('data-document-link'), policy);
      }
    }));
  };
  const bulletMarkup = (values, empty) => stringArray(values).length
    ? '<ul class="bullet-list">' + stringArray(values).map((value) => '<li>' + escapeHtml(value) + '</li>').join('') + '</ul>' : '<p class="muted">' + empty + '</p>';
  // These are observations about this public payload, not a new review or proof.
  const detailContentNotes = (data) => {
    const policy = data.policy;
    const docs = array(policy.documents);
    const citations = array(policy.evidence);
    const notes = [];
    if (!docs.length) notes.push('尚未提供来源文档，无法沿资料链核对事项内容。');
    const missingUrls = docs.filter((doc) => !safeUrl(doc.source_url));
    if (missingUrls.length) notes.push('有' + missingUrls.length + '份文档缺少原文来源链接，需逐项查看documents[].source_url。');
    const unread = docs.filter((doc) => typeof doc.read_at !== 'string' || !doc.read_at.trim());
    if (unread.length) notes.push('有' + unread.length + '份文档未标注实际读取时间，需逐项查看documents[].read_at；不能视为已阅读全文。');
    if (!citations.length) notes.push('尚未提供关联原文引用；仅有摘要或链接不代表结论已核实。');
    if (citations.some((item) => !item.locator)) notes.push('部分原文引用没有定位信息，需回来源文档查找；未补造页码或段落。');
    if (typeof policy.checked_at !== 'string' || !policy.checked_at.trim()) notes.push('未提供内容检查时间标注（checked_at），无法据此判断是否已核查；非空时间标记本身也不等于已核实。');
    if (typeof data.partial !== 'boolean') notes.push('公开副本未明确标注研究是否为部分结果，不能推断为完整研究。');
    if (!Array.isArray(policy.gaps) || !Array.isArray(data.research_gaps)) notes.push('公开副本未完整提供事项或研究包缺口字段，不能将其当作无缺口。');
    if (typeof data.review_note !== 'string' || !data.review_note.trim()) notes.push('公开副本没有整理说明；仍是研究参考，不代表人工审定。');
    const listed = new Set(stringArray(policy.gaps).concat(stringArray(data.research_gaps)));
    return notes.filter((note) => !listed.has(note));
  };
  const detailCopyMarkup = () => '<section class="detail-tools panel" aria-label="带走当前公开资料"><button class="button button-secondary" type="button" data-copy-policy aria-describedby="policy-copy-help policy-copy-status" aria-controls="policy-copy-fallback">复制政策摘要与来源</button>'
    + '<p class="muted small" id="policy-copy-help">只复制当前已加载的公开内容，包含全部原文引用、条件、例外及缺口，可能较长；不查询其他服务，也不包含 Key 或私有研究。</p>'
    + '<p class="copy-status small" id="policy-copy-status" role="status" aria-live="polite" aria-atomic="true"></p>'
    + '<details class="copy-fallback" id="policy-copy-fallback" data-copy-fallback hidden><summary>手动复制完整公开文本（含全部引用）</summary><p class="muted small" id="policy-copy-manual-help">自动复制不可用。下方保留完整文本；可使用 Ctrl+C 或 ⌘C 复制，或自行选择所需内容。</p>'
    + '<pre class="copy-text" id="policy-copy-text" tabindex="0" role="region" aria-label="完整政策摘要、来源、引用与缺口" aria-describedby="policy-copy-manual-help"></pre></details></section>';
  const policyCopyText = (data, notes) => {
    const policy = data.policy;
    const raw = (value, fallback = '未标注') => typeof value === 'string' && value !== '' ? value : fallback;
    const list = (values, empty) => stringArray(values).length ? stringArray(values).map((value) => '- ' + value).join('\n') : empty;
    const windowInfo = policy.window || {};
    const docs = array(policy.documents);
    const byId = new Map(docs.map((doc) => [doc.document_id, doc]));
    // Deliberately select public fields; never stringify the response or location URL.
    const lines = ['政策摘要与来源（当前公开副本）', raw(policy.title),
      '公开标识 public_id：' + raw(data.public_id), '事项标识 policy_id：' + raw(policy.policy_id),
      '资料来源标记：' + (data.origin === 'real' ? 'REAL · 真实研究公开数据，不是权威认证' : data.origin === 'demo' ? 'DEMO · 合成演示，不是真实政策' : '来源未确认'),
      '研究包状态：' + (data.partial === true ? '部分结果' : data.partial === false ? '未声明为部分结果；不等于完成核实或人工审定' : '未明确标注'),
      '地区：' + raw(policy.region), '主题：' + (stringArray(policy.topics).join('、') || '未标注'),
      '适用时点 as_of（原值）：' + raw(policy.as_of), '检查时间标注 checked_at（原值，非审定）：' + raw(policy.checked_at),
      '发布于（原值）：' + raw(data.published_at), '更新于（原值）：' + raw(data.updated_at),
      '', '【政策摘要】', raw(policy.summary, '尚未提供摘要。'), '', '【适用条件】', list(policy.conditions, '未提供条件说明，不代表没有限制。'),
      '', '【例外情况】', list(policy.exceptions, '未提供例外说明，不代表不存在例外。'), '', '【办理与下一步】', raw(policy.next_step, '暂无明确步骤，请回原文核实。'),
      '', '【办理窗口】', '状态：' + windowLabel(windowInfo.status), '开始（原值）：' + raw(windowInfo.start), '结束（原值）：' + raw(windowInfo.end),
      '说明：' + raw(windowInfo.note), '窗口状态不等于政策适用性；日期未补精度或转换时区。', '', '【来源文档】'];
    if (!docs.length) lines.push('尚未公开来源文档，不代表不存在相关文件。');
    docs.forEach((doc, index) => {
      lines.push(String(index + 1) + '. ' + raw(doc.title), 'document_id：' + raw(doc.document_id), '类型：' + kindLabel(doc.kind),
        '原文来源：' + (safeUrl(doc.source_url) ? doc.source_url : '没有可打开的 HTTP(S) 原文链接'), '实际读取 read_at（原值）：' + raw(doc.read_at),
        '上级文档：' + raw(doc.parent_document_id, '未声明'), '关系：' + raw(doc.relation, '未声明'), '');
    });
    lines.push('【全部公开原文引用（无删节）】');
    if (!array(policy.evidence).length) lines.push('尚无公开引用片段，不代表结论已核实。');
    array(policy.evidence).forEach((item, index) => {
      const doc = byId.get(item.document_id);
      lines.push('引用 ' + (index + 1) + ' · evidence_id：' + raw(item.evidence_id), 'document_id：' + raw(item.document_id),
        '来源文档：' + raw(doc && doc.title, '未关联到当前公开文档'), '定位：' + raw(item.locator, '未标注，不补造页码或段落'),
        '--- 原文开始 ---', item.quote, '--- 原文结束 ---', '');
    });
    lines.push('【当前事项缺口】', list(policy.gaps, '未列出额外缺口，不等于已核实。'), '', '【研究包整体缺口】',
      '可能涉及同研究包的其他事项，不仅限当前事项。', list(data.research_gaps, '未列出额外缺口，仍以原文与正式口径为准。'),
      '', '【公开字段缺失提醒】', list(notes, '页面未发现额外的结构缺失；不是内容审核结论。'), '', '【本次服务提醒】', list(data._warnings, '无额外服务提醒。'),
      '', '【整理说明（服务原值）】', raw(data.review_note, '机器整理，未声明人工审定。'),
      '这是研究参考副本。任务 completed 仅表示执行结束，不是出处核实、持续有效、人工审定或获批保证；请核对原文与正式办事口径。');
    return lines.join('\n');
  };
  const bindPolicyCopy = (data, notes) => {
    const button = main.querySelector('[data-copy-policy]');
    const status = main.querySelector('#policy-copy-status');
    const fallback = main.querySelector('[data-copy-fallback]');
    const fullText = main.querySelector('#policy-copy-text');
    if (!button || !status || !fallback || !fullText) return;
    const showManual = (content, reason) => {
      if (!button.isConnected) return;
      // textContent preserves every quote including its boundary whitespace; no HTML.
      fullText.textContent = content;
      fallback.hidden = false;
      fallback.open = true;
      fullText.focus();
      let selected = false;
      try {
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(fullText);
          selection.removeAllRanges();
          selection.addRange(range);
          selected = true;
        }
      } catch (_error) { /* The full text stays visible for manual selection. */ }
      status.textContent = reason + (selected ? '完整文本已选中，请按 Ctrl+C 或 ⌘C；没有删减引用。' : '下方是完整文本，请手动选择并复制；没有删减引用。');
    };
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = '正在准备复制…';
      status.textContent = '正在准备当前公开内容与全部原文引用。';
      try {
        const content = policyCopyText(data, notes);
        // Bound automatic clipboard work without silently dropping long evidence.
        if (content.length > 240000) {
          showManual(content, '文本较长，未尝试自动写入剪贴板。');
          return;
        }
        try {
          if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard unavailable');
          await navigator.clipboard.writeText(content);
          if (!button.isConnected) return;
          fallback.hidden = true;
          fallback.open = false;
          fullText.textContent = '';
          status.textContent = '已复制政策摘要、全部来源与原文引用，以及事项和研究包缺口。';
        } catch (_error) {
          showManual(content, '自动复制不可用或未获许可。');
        }
      } catch (_error) {
        if (button.isConnected) status.textContent = '无法准备完整文本，未复制或省略引用。请从下方来源与证据区手动选择。';
      } finally {
        if (button.isConnected) {
          button.disabled = false;
          button.removeAttribute('aria-busy');
          button.textContent = '再次复制摘要与来源';
        }
      }
    });
  };
  const renderDetail = async (route) => {
    const request = startRequest();
    setLoading('正在读取政策、关联文档与原样引用…');
    try {
      const data = await apiGet('/api/catalog/' + encodePart(route.publicId) + '/' + encodePart(route.policyId), request.controller);
      if (!isCurrent(request)) return;
      const policy = data.policy;
      if (!policy || policy.policy_id !== route.policyId || data.public_id !== route.publicId || !['real', 'demo'].includes(data.origin)
        || !Array.isArray(policy.documents) || !Array.isArray(policy.evidence)
        || policy.documents.some((doc) => !doc || typeof doc.document_id !== 'string' || typeof doc.title !== 'string')
        || policy.evidence.some((item) => !item || typeof item.evidence_id !== 'string' || typeof item.document_id !== 'string' || typeof item.quote !== 'string')) {
        throw new ApiError('公开政策详情与路径或文档契约不一致，暂不展示。', 502, 'invalid_detail');
      }
      const contentNotes = detailContentNotes(data);
      const hasGaps = stringArray(policy.gaps).length > 0 || stringArray(data.research_gaps).length > 0 || contentNotes.length > 0;
      const backHref = escapeHtml(routeHref('/policies', catalogQuery(route.query)));
      const window = policy.window || {};
      const nextStepHref = safeHref(policy.next_step);
      const nextStepMarkup = nextStepHref ? '<a class="action-source-link" href="' + nextStepHref + '" target="_blank" rel="noopener noreferrer">' + text(policy.next_step) + ' ↗</a>' : text(policy.next_step, '暂无明确办理步骤，请回到原文核实。');
      main.innerHTML = '<div class="page"><div class="shell"><nav class="breadcrumbs" aria-label="位置"><a href="#/">总览</a><span aria-hidden="true">/</span><a href="' + backHref + '">政策内容</a><span aria-hidden="true">/</span><span>详情</span></nav>'
        + '<a class="back-link" href="' + backHref + '">← 返回目录，保留搜索与筛选</a>' + originNote(data.origin) + warningsMarkup(data._warnings)
        + (data.partial === true || hasGaps ? '<div class="callout result-notice"><strong>' + (data.partial === true ? '部分研究结果' : '仍有待核实信息') + '</strong><p>执行结束不等于内容核实或人工审定，此公开副本不能视作该地区或主题的完整整理。请查看<button class="button button-quiet" type="button" data-gap-link>事项、研究包与字段缺失提醒</button>。</p></div>' : '')
        + '<header class="detail-header"><div><p class="eyebrow">' + text(policy.region, '地区未标注') + '</p><h1>' + text(policy.title) + '</h1><p class="lead preserve-lines">' + text(policy.summary, '尚未提供摘要。') + '</p>' + chipsMarkup(policy.topics)
        + '</div><dl class="detail-aside"><dt>最近标注时间</dt><dd>' + dateMarkup(policy.checked_at, '未标注时间') + '</dd><dt>适用时点 as_of</dt><dd>' + dateMarkup(policy.as_of, '未标注适用时点')
        + '</dd><dt>发布于</dt><dd>' + dateMarkup(data.published_at) + '</dd><dt>更新于</dt><dd>' + dateMarkup(data.updated_at) + '</dd></dl></header>'
        + detailCopyMarkup() + '<div class="detail-grid"><div class="detail-main"><section class="content-block panel"><h2>条件与例外</h2><h3>适用条件</h3>' + bulletMarkup(policy.conditions, '未提供条件说明；不代表没有适用限制。')
        + '<h3>例外情况</h3>' + bulletMarkup(policy.exceptions, '未提供例外说明；不代表不存在例外。') + '<h3>办理与下一步</h3><div class="callout preserve-lines">' + nextStepMarkup + '</div></section>'
        + '<section class="content-block panel"><h2>主文、细则、通知与附件</h2><p class="muted small">只连接文档中实际声明的父子关系。缩进表示关系层级；未提供的文件与关系不会被补造。</p>' + documentsMarkup(policy, route) + '</section>'
        + '<section class="content-block panel"><h2>回到引用证据</h2><p class="muted small">以下片段保留 Policy.evidence 的原始文字。定位信息缺失时明确标注，不由页面补写。</p>' + evidenceMarkup(policy) + '</section></div>'
        + '<aside class="detail-side"><section class="content-block panel"><h2>办理窗口</h2>' + windowBadge(window) + '<dl class="metadata-list"><dt>开始</dt><dd>' + dateMarkup(window.start) + '</dd><dt>结束</dt><dd>' + dateMarkup(window.end)
        + '</dd><dt>窗口说明</dt><dd class="preserve-lines">' + text(window.note, '暂无窗口说明') + '</dd></dl><p class="muted small">办理窗口与政策当前适用性不是同一个字段。</p></section>'
        + '<section class="content-block panel" id="detail-gaps" tabindex="-1"><h2>仍需核实</h2><h3>当前事项缺口</h3>' + bulletMarkup(policy.gaps, '该事项没有列出额外缺口；不等于页面独立核实。')
        + '<h3>研究包整体缺口</h3><p class="muted small">以下来自同一研究包，可能涉及其他事项，不能只看当前事项的缺口数。</p>' + bulletMarkup(data.research_gaps, '研究包没有列出额外缺口，仍以原文与正式口径为准。')
        + (contentNotes.length ? '<h3>公开字段缺失提醒</h3><p class="muted small">仅提示当前公开字段能观察到的缺失，不代替原文核实或服务的研究结论。</p>' + bulletMarkup(contentNotes, '') : '')
        + '<h3>整理说明</h3><p class="muted small preserve-lines">' + text(data.review_note, '机器整理，未声明人工审定。') + '</p><p class="muted small">公开与执行 completed 都不是出处核实、持续有效、人工审定或获批保证；仍须核对原文与正式办事口径。</p></section>'
        + '<section class="content-block panel"><h2>公开记录</h2><dl class="metadata-list"><dt>public_id</dt><dd>' + text(data.public_id) + '</dd><dt>policy_id</dt><dd>' + text(policy.policy_id)
        + '</dd><dt>来源文档</dt><dd>' + count(policy.documents.length) + ' 份</dd><dt>引用证据</dt><dd>' + count(policy.evidence.length) + ' 条</dd></dl></section></aside></div></div></div>';
      // HTML parsing normalizes CR/CRLF; set source quotes as text nodes verbatim.
      main.querySelectorAll('[data-evidence-quote]').forEach((node) => {
        node.textContent = policy.evidence[Number(node.getAttribute('data-evidence-quote'))].quote;
      });
      bindDocumentLinks(route, policy);
      bindPolicyCopy(data, contentNotes);
      const gapLink = main.querySelector('[data-gap-link]');
      if (gapLink) gapLink.addEventListener('click', (event) => {
        event.preventDefault();
        const target = main.querySelector('#detail-gaps');
        if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'start', behavior: 'auto' }); }
      });
      finishRender(policy.title || '政策详情');
      focusDocumentEvidence(route.query.get('document'), policy);
    } catch (error) {
      if (error.name === 'AbortError' || !isCurrent(request)) return;
      if (error.status === 404 || error.code === 'not_found') setError(new ApiError('没有找到此公开事项。它可能尚未公开、已撤下，或 public_id / policy_id 不匹配。', 404), '公开事项不存在（404）');
      else setError(error, '政策详情暂时不可用');
    }
  };

  const toolListMarkup = (service) => {
    const declared = new Map(array(service && service.tools).map((tool) => [tool.name, tool]));
    return '<p class="muted small">七项工具契约。' + (service ? '描述与只读属性取自本次服务响应；清单声明不代表已完成端到端验证。' : '当前未核实服务声明，以下是接口用途说明，不是可用性承诺。')
      + '</p><ul class="tool-list">' + toolContract.map(([name, purpose]) => {
        const tool = declared.get(name);
        return '<li class="tool-item"><div class="tool-name">' + name + '</div><div class="tool-description">' + (tool ? text(tool.description, purpose) : escapeHtml(purpose))
          + '</div><div class="read-only">' + (tool && tool.read_only === true ? '只读' : tool && tool.read_only === false ? '操作型' : '声明待核') + '</div></li>';
      }).join('') + '</ul>';
  };
  const connectExamplesMarkup = (endpoint) => {
    const connection = JSON.stringify({ url: endpoint || '<服务尚未返回端点>', transport: 'streamable-http', headers: { Authorization: 'Bearer ********' } }, null, 2);
    const input = JSON.stringify({ objective: '<你的研究问题>', idempotency_key: '<你生成的唯一请求标识>', region: '<可选地区>' }, null, 2);
    const output = JSON.stringify({ research_id: '<服务返回的研究标识>', status: '<服务当前返回的状态>' }, null, 2);
    const views = 'research_get({ research_id: "<research_id>", view: "status" })\nresearch_get({ research_id: "<research_id>", view: "result" })\nresearch_get({ research_id: "<research_id>", view: "events" })';
    return '<section class="content-block panel"><h2>接入参数示意</h2><p class="muted small">在自己的 MCP 客户端中填写。客户端字段因实现而异，以下不是特定产品兼容承诺。API Key 仅以占位字符展示。</p><pre class="code-block"><code>' + escapeHtml(connection) + '</code></pre></section>'
      + '<section class="content-block panel"><h2>异步研究输入 / 输出</h2><h3>research_start 的输入示意</h3><pre class="code-block"><code>' + escapeHtml(input) + '</code></pre><p class="muted small">从返回结果中取 research_id，再按需要选择 view。示例中的尖括号是占位符，不是真实任务。</p>'
      + '<h3>输出读取示意</h3><pre class="code-block"><code>' + escapeHtml(output) + '</code></pre><p class="muted small">这里只摘录后续调用所需字段；占位符不是实际响应，也不是完整的 MCP 消息封装。</p>'
      + '<pre class="code-block"><code>' + escapeHtml(views) + '</code></pre><p class="muted small">status 用于确认状态与待回答问题；result 用于获取已产生的研究结果；events 用于查看过程记录。返回字段以服务工具契约为准。</p></section>';
  };
  const runtimeCapabilitiesMarkup = (runtime) => {
    const capability = (key, supported, unsupported) => !runtime || typeof runtime[key] !== 'boolean'
      ? '服务尚未明确声明，不推断为支持。' : runtime[key] ? supported : unsupported;
    return '<h3>本次声明的能力与限制</h3><dl class="metadata-list"><dt>补充回答 · supports_reply</dt><dd>'
      + capability('supports_reply', '服务声明支持；仅在任务返回 needs_input 与问题标识后补充回答。', '未声明支持补充回答；不要假定 research_reply 能继续底层会话。')
      + '</dd><dt>底层取消 · supports_cancel</dt><dd>'
      + capability('supports_cancel', '服务声明支持取消；仍须查询最终状态确认底层已停止。', '没有已证实的底层单会话取消能力。请求可停留在 cancel_pending，不能当作已停止。')
      + '</dd><dt>轮次硬限制 · supports_max_turns</dt><dd>'
      + capability('supports_max_turns', '服务声明支持 max_turns 硬限制；仍需核实具体任务的执行状态。', '未提供 max_turns 硬限制；该值仅作为研究说明，不是自动停止或费用封顶保证。')
      + '</dd></dl><p class="callout">max_runtime_seconds 到限只会请求取消，不保证底层立即停止，也不构成硬费用上限。配置存在、工具有声明与任务真正就绪是不同状态。</p>';
  };
  const connectMarkup = (service, error, loading) => {
    const candidate = service && safeUrl(service.mcp_url);
    const endpoint = candidate && !candidate.search && !candidate.hash ? candidate.href : '';
    const runtime = service && service.runtime;
    const states = { unconfigured: '运行时未配置', not_started: '配置已提供；将在首个研究时启动原生SDK', ready: '原生SDK握手已完成；模型和来源仍按任务结果核对', unavailable: '原生运行时不可用；不会自动重放研究', closed: '原生运行时已关闭' };
    const status = runtime && Object.hasOwn(states, runtime.state) ? states[runtime.state] : runtime && runtime.configured === true ? '配置已提供；尚无握手状态' : '运行时配置与握手状态未确认';
    return '<div class="page"><div class="shell"><section class="connect-hero"><p class="eyebrow">MCP 接入说明</p><h1>在你的 Chat 里研究，<br>在这里读公开结果。</h1><p class="lead">官网是资料窗口，不是研究入口限制。支持 MCP 的客户端可以直接使用工具，异步发起、查询和补充研究，无需在官网创建任务。</p>'
      + (service ? originNote(service.origin) : '') + '</section>' + (error ? errorMarkup(error, '服务元数据暂时不可读') : loading ? loadingMarkup('正在读取动态端点、运行时信息与工具清单…') : '')
      + '<section class="endpoint-card"><h2>本次服务返回的端点</h2><div class="endpoint-line"><code class="endpoint-value" id="mcp-endpoint" tabindex="0">' + (endpoint ? escapeHtml(endpoint) : '端点未确认，不猜测线上地址')
      + '</code><button class="button button-secondary" type="button" data-copy-endpoint' + (!endpoint || loading ? ' disabled' : '') + '>复制端点</button></div><p class="endpoint-note">传输：'
      + (service ? text(service.transport) : '待服务响应确认') + ' · 路径：' + (service ? text(service.mcp_path) : '/mcp（契约路径）') + '</p></section>'
      + warningsMarkup(service ? array(service.notes).concat(service._warnings) : []) + '<div class="connect-grid"><div class="detail-main"><section class="content-block panel"><h2>服务与运行时</h2><p class="runtime-status">'
      + status + '</p><p class="muted">' + text(runtime && runtime.message, '尚未读取运行时说明；不显示为就绪。') + '</p><dl class="metadata-list"><dt>服务名</dt><dd>' + text(service && service.name)
      + '</dd><dt>服务版本</dt><dd>' + text(service && service.version) + '</dd><dt>运行时类型</dt><dd>' + text(runtime && runtime.kind)
      + '</dd><dt>运行时版本</dt><dd>' + text(runtime && runtime.version, '服务未返回版本，不推断运行成功') + '</dd></dl>' + runtimeCapabilitiesMarkup(runtime) + '</section><section class="content-block panel"><h2>七项工具，两个工作面</h2>'
      + toolListMarkup(service) + '</section>' + connectExamplesMarkup(endpoint) + '</div><aside class="detail-side"><section class="content-block panel"><h2>异步使用路径</h2><ol class="workflow-list"><li><strong>research_start</strong><span>在自己的客户端发起研究，保留返回的标识。</span></li>'
      + '<li><strong>research_get</strong><span>以 status / result / events 读取进度与结果。</span></li><li><strong>research_reply</strong><span>若状态为 needs_input，回答服务返回的问题。</span></li><li><strong>research_cancel</strong><span>需要停止时请求取消，再查询确认最终状态。</span></li></ol>'
      + '<div class="callout">取消请求可被受理，但底层停止可能尚未确认并停留在 cancel_pending。不要把“请求已提交”当作“运行已停止”。</div></section>'
      + '<section class="content-block panel"><h2>使用边界</h2><ul class="note-list"><li>应用提供普通 HTTP 内部监听。外部 CF 连接由用户自行负责，本页不设计外部接入层。</li><li>不声称所有 Chat 已兼容，客户端能力需要逐一核实。</li><li>API Key 只放在自己的客户端配置中，不提交给此网页，不放入 URL。</li><li>研究默认私有。拥有者明确公开后，官网只展示政策及引用，不带私有目标、备注、Key 或会话事件。</li></ul></section>'
      + '<section class="content-block panel"><h2>公开 API</h2><p class="muted small">官网只读取本站公开 API，不会从浏览器调用研究工具。</p><pre class="code-block"><code>GET /api/service\nGET /api/catalog?q=&amp;region=&amp;topic=&amp;window=&amp;limit=20&amp;offset=0\nGET /api/catalog/&lt;public_id&gt;/&lt;policy_id&gt;</code></pre><p class="muted small">两个 ID 分别进行 URL 编码。列表总数与分布来自同一查询的 summary，详情保留原始 documents 与 evidence。</p></section></aside></div></div></div>';
  };
  const bindConnect = (service) => {
    bindRetry();
    const candidate = service && safeUrl(service.mcp_url);
    const endpoint = candidate && !candidate.search && !candidate.hash ? candidate.href : '';
    const button = main.querySelector('[data-copy-endpoint]');
    if (!button || !endpoint) return;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(endpoint);
        showToast('MCP 端点已复制');
      } catch (_error) {
        const node = document.getElementById('mcp-endpoint');
        if (node) {
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(node);
          if (selection) { selection.removeAllRanges(); selection.addRange(range); }
          node.focus();
        }
        showToast('自动复制不可用，端点已选中；请手动复制。');
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });
  };
  const renderConnect = async () => {
    const request = startRequest();
    main.innerHTML = connectMarkup(null, null, true);
    try {
      const service = await apiGet('/api/service', request.controller);
      if (!isCurrent(request)) return;
      main.innerHTML = connectMarkup(service, null, false);
      bindConnect(service);
      finishRender('MCP 接入');
    } catch (error) {
      if (error.name === 'AbortError' || !isCurrent(request)) return;
      main.innerHTML = connectMarkup(null, error, false);
      bindConnect(null);
      finishRender('MCP 接入');
    }
  };
  const renderNotFound = () => {
    startRequest();
    main.innerHTML = '<div class="page"><div class="shell">' + emptyMarkup('这个页面不存在（404）', '可以返回公开政策目录，或从首页继续浏览。', false) + '<div class="button-row not-found-actions"><a class="button button-primary" href="#/">返回总览</a><a class="button button-secondary" href="#/policies">公开政策目录</a></div></div></div>';
    finishRender('页面不存在');
  };
  const renderCurrentRoute = () => {
    const route = parseRoute();
    setActiveNav(route.name);
    if (route.name === 'home') return renderHome();
    if (route.name === 'policies') return renderPolicies(route);
    if (route.name === 'coverage') return renderCoverage(route);
    if (route.name === 'detail') return renderDetail(route);
    if (route.name === 'connect') return renderConnect();
    return renderNotFound();
  };

  document.querySelector('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start', behavior: 'auto' });
  });
  window.addEventListener('hashchange', () => { routeHasChanged = true; renderCurrentRoute(); });
  window.addEventListener('pagehide', () => { if (activeController) activeController.abort(); });
  window.addEventListener('pageshow', (event) => { if (event.persisted) renderCurrentRoute(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderCurrentRoute, { once: true });
  else renderCurrentRoute();
})();
