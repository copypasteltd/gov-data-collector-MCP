(() => {
  'use strict';

  const main = document.getElementById('main-content');
  const toastRegion = document.getElementById('toast-region');
  const filterKeys = ['q', 'region', 'topic', 'window'];
  const toolContract = [
    ['policy_search', '搜索政策内容，按查询条件返回匹配事项。'],
    ['policy_get', '读取一条政策及其原始文档、引用与缺口。'],
    ['research_start', '发起异步研究；结果默认私有。'],
    ['research_get', '通过 view=status / result / events / report 读取研究状态、结果、事件或完整报告。'],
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
    if (segments[0] === 'versions' && [2, 3].includes(segments.length) && segments.slice(1).every(id => id && !['.', '..'].includes(id))) {
      return { name: segments.length === 2 ? 'versions' : 'archive-detail', query, publicId: segments[1], ...(segments.length === 3 ? { policyId: segments[2] } : {}) };
    }
    if (segments.length === 1 && ['admin', 'maintenance', 'connect'].includes(segments[0])) return { name: segments[0], query };
    return { name: 'not-found', query };
  };
  const routeHref = (path, query = new URLSearchParams()) => '#' + path + (query.toString() ? '?' + query.toString() : '');
  const detailPath = (publicId, policyId) => '/policies/' + encodePart(publicId) + '/' + encodePart(policyId);
  const versionsPath = (publicId, policyId) => '/versions/' + encodePart(publicId) + (policyId === undefined ? '' : '/' + encodePart(policyId));
  const snapshotPolicyPath = (publicId, policyId) => '/api/publications/' + encodePart(publicId) + '/snapshot/policies/' + encodePart(policyId);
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
      const active = key === name || (['detail', 'coverage', 'versions', 'archive-detail'].includes(name) && key === 'policies');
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
  const recordedWindowStatus = (info) => info.recorded_status === undefined && !info.assessment_basis ? info.status : info.recorded_status;
  const windowBasis = (info) => ({ calendar_only: '日历判断', recorded_only: '研究记录（非实时）', insufficient_precision: '精度不足，待确认' }[info?.assessment_basis] || '研究记录（非实时）');
  const windowBadge = (info) => '<span class="topic-chip window-chip window-' + (['open', 'closed', 'upcoming', 'unknown', 'not_applicable'].includes(info?.status) ? info.status : 'unknown')
    + '">' + escapeHtml(windowBasis(info)) + ' · ' + escapeHtml(windowLabel(info?.status)) + '</span>';
  const windowMetadata = (info = {}) => windowBadge(info) + '<dl class="metadata-list"><dt>研究记录状态</dt><dd>' + text(windowLabel(recordedWindowStatus(info)))
    + '</dd><dt>开始（原文）</dt><dd>' + dateMarkup(info.start) + '</dd><dt>结束（原文）</dt><dd>' + dateMarkup(info.end)
    + '</dd><dt>窗口说明（原文）</dt><dd class="preserve-lines">' + text(info.note, '暂无窗口说明') + '</dd>'
    + (info.assessed_at ? '<dt>判断时点 as_at</dt><dd>' + dateMarkup(info.assessed_at) + '</dd>' : '')
    + (info.timezone ? '<dt>判断时区</dt><dd>' + text(info.timezone) + '</dd>' : '') + '</dl><p class="muted small preserve-lines">'
    + text(info.notice, '窗口仅依据已记录信息，不代表此刻实时读取或确认申报门户开放；办理窗口与政策适用性不同。') + '</p>';
  const publicScopeMarkup = (data) => '<section class="panel panel-pad maintenance-record"><h2>已公开研究范围</h2><p class="preserve-lines">'
    + text(data.public_scope, '未单独确认公开范围，不推定全面覆盖。') + '</p><p class="small">已公开研究基准时点：'
    + dateMarkup(data.as_of, '未单独确认公开基准时点') + '</p>' + (data.scope_notice ? '<p class="muted small preserve-lines">' + text(data.scope_notice) + '</p>' : '') + '</section>';
  const policyCardMarkup = (item, query) => '<a class="policy-card" href="' + policyHref(item, query) + '"><div class="card-top"><div><h3>'
    + text(item.title, '未命名事项') + '</h3><div class="origin-line">' + originBadge(item.origin) + '<span>' + text(item.region, '地区未标注') + '</span></div></div>' + windowBadge(item.window)
    + '</div><p class="card-summary">' + text(item.summary, '暂无摘要。') + '</p><div class="card-meta"><span>标注时间：' + dateMarkup(item.checked_at, '未标注时间')
    + '</span>' + maintenanceBadge(item.maintenance) + '<span>来源 ' + count(item.source_count) + ' 份</span><span>事项缺口 ' + count(item.gap_count) + ' 项</span></div><div class="card-topics">' + chipsMarkup(item.topics) + '</div></a>';
  const policyTableMarkup = (items, query, caption) => '<div class="policy-table-wrap panel" tabindex="0" role="region" aria-label="' + escapeHtml(caption) + '"><table class="policy-table"><caption>' + escapeHtml(caption)
    + '</caption><thead><tr><th scope="col">公开事项</th><th scope="col">地区 / 主题</th><th scope="col">窗口</th><th scope="col">最近标注时间</th><th scope="col">来源 / 缺口</th></tr></thead><tbody>'
    + items.map((item) => '<tr><th scope="row"><a class="table-title" href="' + policyHref(item, query) + '">' + text(item.title) + '</a><div class="table-summary">' + text(item.summary, '暂无摘要') + '</div>' + originBadge(item.origin) + maintenanceBadge(item.maintenance)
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
    return escapeHtml(routeHref(route.name === 'archive-detail' ? versionsPath(route.publicId, route.policyId) : detailPath(route.publicId, route.policyId), query));
  };
  const documentsMarkup = (policy, route, evidenceLinks = true) => {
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
        + (evidenceLinks ? '<a class="relation-link" href="' + documentEvidenceHref(route, doc.document_id) + '" data-document-link="' + escapeHtml(doc.document_id) + '">查看引用 ' + count(evidenceCount) + ' 条 ↓</a>' : '') + '</div>'
        + '<dl class="document-fingerprints"><dt>来源 SHA-256</dt><dd>' + text(doc.source_sha256, '未提供') + '</dd><dt>成员 SHA-256</dt><dd>' + text(doc.member_sha256, '未提供') + '</dd><dt>嵌套成员名称 / 路径</dt><dd>' + text(doc.member_path, '未提供') + '</dd></dl><p class="muted small">哈希仅为留存来源的核对元数据，不是法律认证。</p>'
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
    const archived = !!data.archive;
    const lines = [archived ? '政策摘要与来源（历史公开快照，第' + data.archive.version + '版；保存视图）' : '政策摘要与来源（当前公开副本）', raw(policy.title),
      '公开标识 public_id：' + raw(data.public_id), '事项标识 policy_id：' + raw(policy.policy_id),
      '资料来源标记：' + (data.origin === 'real' ? 'REAL · 真实研究公开数据，不是权威认证' : data.origin === 'demo' ? 'DEMO · 合成演示，不是真实政策' : '来源未确认'),
      '研究包状态：' + (data.partial === true ? '部分结果' : data.partial === false ? '未声明为部分结果；不等于完成核实或人工审定' : '未明确标注'),
      '地区：' + raw(policy.region), '主题：' + (stringArray(policy.topics).join('、') || '未标注'),
      '适用时点 as_of（原值）：' + raw(policy.as_of), '检查时间标注 checked_at（原值，非审定）：' + raw(policy.checked_at),
      '发布于（原值）：' + raw(data.published_at), '更新于（原值）：' + raw(data.updated_at),
      '已公开研究范围：' + raw(data.public_scope, '未单独确认公开范围，不推定全面覆盖。'), '已公开研究基准时点：' + raw(data.as_of, '未单独确认公开基准时点'),
      '公开范围提醒：' + raw(data.scope_notice, '不从私有目标或摘要推断研究覆盖。'),
      '', '【政策摘要】', raw(policy.summary, '尚未提供摘要。'), '', '【适用条件】', list(policy.conditions, '未提供条件说明，不代表没有限制。'),
      '', '【例外情况】', list(policy.exceptions, '未提供例外说明，不代表不存在例外。'), '', '【办理与下一步】', raw(policy.next_step, '暂无明确步骤，请回原文核实。'),
      '', '【办理窗口】', windowBasis(windowInfo) + '：' + windowLabel(windowInfo.status), '研究记录状态：' + windowLabel(recordedWindowStatus(windowInfo)),
      '开始（原值）：' + raw(windowInfo.start), '结束（原值）：' + raw(windowInfo.end), '说明：' + raw(windowInfo.note),
      ...(archived ? ['窗口为保存时记录，并非今天实际受理或政策效力。'] : ['判断时点 as_at：' + raw(windowInfo.assessed_at), '判断时区：' + raw(windowInfo.timezone), '判断提醒：' + raw(windowInfo.notice, '不是实时申报门户核验。')]),
      '窗口状态不等于政策适用性；日期未补精度或转换时区。', '', '【来源文档】'];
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
      '', '【研究生成时说明（历史记录，不代表当前发布状态；服务原值）】', raw(data.review_note, '机器整理，未声明人工审定。'),
      '这是研究参考副本。任务 completed 仅表示执行结束，不是出处核实、持续有效、人工审定或获批保证；请核对原文与正式办事口径。');
    const latestDeclaration = snapshotReviewMatches(data) && data.operational_review && data.operational_review.latest;
    const declaration = latestDeclaration && (!data.archive || (declarationValid(latestDeclaration) && latestDeclaration.public_id === data.public_id && latestDeclaration.version === data.archive.version && latestDeclaration.snapshot_sha256 === data.archive.snapshot_sha256 && latestDeclaration.approved_at === data.archive.reviewed_at)) ? latestDeclaration : null;
    if (declaration) lines.push('', '【运营复核声明（运营者自述，非身份认证或法律审定）】', '复核方式：' + raw(declaration.actor_kind), '声明修订：' + String(declaration.revision), '原审批时间：' + raw(declaration.approved_at), '声明时间：' + raw(declaration.declared_at), raw(declaration.statement), '限制：', list(declaration.limitations), '公开快照SHA-256：' + raw(declaration.snapshot_sha256), '本条声明SHA-256：' + raw(declaration.declaration_sha256));
    else lines.push('', '【运营复核声明】', '尚无本视图可用的运营复核声明；不推定人工或AI复核。');
    if (archived) lines.push('', '【历史公开快照核对】', '版本：' + data.archive.version, '原审阅时间 reviewed_at：' + raw(data.archive.reviewed_at), '快照 SHA-256：' + raw(data.archive.snapshot_sha256), data.archive.is_current ? '本快照对应当前公开版本，但仍是保存视图。' : '本快照不是当前公开版本。', '当前公开标识：' + raw(data.archive.current_public_id), raw(data.archive.notice), '仅保留所选快照的运营复核声明，不继承新声明；不展示当前来源巡检。');
    else lines.push('', ...inspectionCopyLines((data.maintenance || policy.maintenance)?.inspection));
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
  const declarationId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) && !['.', '..'].includes(id);
  const declarationSha = sha => typeof sha === 'string' && /^[a-f0-9]{64}$/i.test(sha);
  const declarationVersion = version => version === null || (Number.isSafeInteger(version) && version > 0);
  const declarationValid = item => item && declarationId(item.public_id) && declarationVersion(item.version) && Number.isSafeInteger(item.revision) && item.revision > 0
    && typeof item.declared_at === 'string' && typeof item.approved_at === 'string' && ['human', 'delegated_ai', 'unspecified'].includes(item.actor_kind)
    && typeof item.statement === 'string' && Array.isArray(item.limitations) && item.limitations.every(value => typeof value === 'string')
    && declarationSha(item.snapshot_sha256) && (item.previous_sha256 === null || declarationSha(item.previous_sha256)) && declarationSha(item.declaration_sha256);
  const declarationActor = kind => ({ human: '人工复核', delegated_ai: '受委托AI复核', unspecified: '方式未说明' }[kind] || '方式未知');
  const declarationNotice = '以下是运营者自述，非身份认证，非官方或法律审定；哈希仅是核对元数据，不是真实性或法律效力证明。';
  const declarationMarkup = (item, index = 0) => '<article class="declaration-entry"><h3>运营者声明：' + declarationActor(item.actor_kind) + '</h3><dl class="metadata-list"><dt>声明时间 declared_at</dt><dd>' + dateMarkup(item.declared_at) + '</dd><dt>原审批时间 approved_at</dt><dd>' + dateMarkup(item.approved_at) + '</dd><dt>公开版本 / 声明修订</dt><dd>' + text(item.version, '未受管版本') + ' / ' + count(item.revision) + '</dd></dl><h4>公开声明原文</h4><p class="preserve-lines" data-declaration-statement="' + index + '">' + escapeHtml(item.statement) + '</p><h4>限制与边界</h4><ul>' + item.limitations.map((line, i) => '<li class="preserve-lines" data-declaration-limit="' + index + ':' + i + '">' + escapeHtml(line) + '</li>').join('') + '</ul><dl class="metadata-list">' + [['快照 SHA-256', item.snapshot_sha256], ['前序声明 SHA-256', item.previous_sha256], ['本条声明 SHA-256', item.declaration_sha256]].map(([label, value]) => '<dt>' + label + '</dt><dd><code class="declaration-hash">' + text(value, 'null（链首）') + '</code></dd>').join('') + '</dl></article>';
  const declarationText = (root, items) => { root.querySelectorAll('[data-declaration-statement]').forEach(node => { node.textContent = items[Number(node.dataset.declarationStatement)].statement; }); root.querySelectorAll('[data-declaration-limit]').forEach(node => { const [i, j] = node.dataset.declarationLimit.split(':').map(Number); node.textContent = items[i].limitations[j]; }); };
  const archiveRef = id => declarationId(id);
  const archiveVersion = value => Number.isSafeInteger(value) && value > 0;
  const validArchive = (info, publicId) => info && info.mode === 'stored_public_snapshot' && archiveVersion(info.version)
    && typeof info.reviewed_at === 'string' && !!info.reviewed_at && typeof info.is_current === 'boolean'
    && archiveRef(info.current_public_id) && declarationSha(info.snapshot_sha256) && typeof info.notice === 'string'
    && info.is_current === (info.current_public_id === publicId);
  const snapshotReviewMatches = data => !data.archive || (data.operational_review
    && data.operational_review.public_id === data.public_id && data.operational_review.version === data.archive.version
    && data.operational_review.snapshot_sha256 === data.archive.snapshot_sha256 && data.operational_review.approved_at === data.archive.reviewed_at);
  const archiveWindowMetadata = (info = {}) => '<p><strong>保存时状态：' + text(windowLabel(info.status)) + '</strong></p><dl class="metadata-list"><dt>开始（原值）</dt><dd>' + dateMarkup(info.start)
    + '</dd><dt>结束（原值）</dt><dd>' + dateMarkup(info.end) + '</dd><dt>窗口说明（原文）</dt><dd class="preserve-lines">' + text(info.note, '暂无窗口说明')
    + '</dd></dl><p class="muted small">仅为保存时记录，不按今天重新判断；不代表今天实际受理或政策效力，未套用当前来源巡检。</p>';
  const archiveBanner = data => '<section class="archive-banner" role="note" aria-labelledby="archive-title"><h2 id="archive-title">历史公开快照 · 第' + count(data.archive.version) + '版</h2>'
    + '<p><strong>' + (data.archive.is_current ? '此版对应当前公开版本，但这里仍是保存视图。' : '此版不是当前公开版本。') + '</strong> 以下内容是保存时记录，不代表今天实际受理或政策效力；不展示当前来源巡检。</p>'
    + '<dl class="metadata-list"><dt>原审阅时间 reviewed_at</dt><dd>' + dateMarkup(data.archive.reviewed_at) + '</dd><dt>本版 public_id</dt><dd>' + text(data.public_id)
    + '</dd><dt>保存快照 SHA-256</dt><dd><code class="declaration-hash">' + text(data.archive.snapshot_sha256) + '</code></dd><dt>当前公开标识</dt><dd>' + text(data.archive.current_public_id)
    + '</dd></dl><p class="preserve-lines">' + text(data.archive.notice, '') + '</p><a class="relation-link" href="' + escapeHtml(routeHref(versionsPath(data.public_id))) + '">核对此系列的版本与实际事项入口</a></section>';
  const validateVersionsPage = (page, anchorId, before, previous) => {
    const invalid = () => { throw new ApiError('版本目录 metadata 或递减游标契约异常，分页状态未知；已停止继续加载。', 502, 'invalid_versions'); };
    if (!page || page.anchor_public_id !== anchorId || !archiveRef(page.current_public_id) || !Array.isArray(page.items)
      || page.items.length > 10 || !Number.isSafeInteger(page.total) || page.total < previous.length + page.items.length || typeof page.notice !== 'string') invalid();
    const versions = new Set(previous.map(item => item.version)), ids = new Set(previous.map(item => item.public_id));
    page.items.forEach((item, index) => {
      if (!item || !archiveVersion(item.version) || !archiveRef(item.public_id) || typeof item.title !== 'string'
        || typeof item.reviewed_at !== 'string' || !item.reviewed_at || typeof item.published_at !== 'string' || typeof item.updated_at !== 'string'
        || typeof item.partial !== 'boolean' || typeof item.is_current !== 'boolean' || item.is_current !== (item.public_id === page.current_public_id)
        || !Number.isSafeInteger(item.policy_count) || item.policy_count < 0 || !Number.isSafeInteger(item.evidence_count) || item.evidence_count < 0
        || !Array.isArray(item.policies) || item.policies.length !== item.policy_count
        || item.policies.some(ref => !ref || !archiveRef(ref.policy_id) || typeof ref.title !== 'string')
        || new Set(item.policies.map(ref => ref.policy_id)).size !== item.policies.length
        || versions.has(item.version) || ids.has(item.public_id) || (before !== null && item.version >= before)
        || (index > 0 && item.version >= page.items[index - 1].version)) invalid();
      versions.add(item.version); ids.add(item.public_id);
    });
    if (page.next_before_version !== null && (!archiveVersion(page.next_before_version) || !page.items.length
      || page.next_before_version !== page.items[page.items.length - 1].version || (before !== null && page.next_before_version >= before)
      || previous.length + page.items.length >= page.total)) invalid();
    if (page.next_before_version === null && previous.length + page.items.length !== page.total) invalid();
  };
  const versionItemMarkup = item => '<li class="version-entry" tabindex="-1"><article><header class="version-heading"><h2>第' + count(item.version) + '版 · ' + text(item.title)
    + '</h2><span class="topic-chip">' + (item.is_current ? '当前公开版 · 保存视图' : '历史保存版') + '</span></header><dl class="metadata-list"><dt>public_id</dt><dd>' + text(item.public_id)
    + '</dd><dt>原审阅时间</dt><dd>' + dateMarkup(item.reviewed_at) + '</dd><dt>发布 / 更新</dt><dd>' + dateMarkup(item.published_at) + ' / ' + dateMarkup(item.updated_at)
    + '</dd><dt>保存时范围</dt><dd>' + (item.partial ? '部分结果' : '未标为部分，不代表全面核实') + '；事项 ' + count(item.policy_count) + ' 项 / 保存引用记录 ' + count(item.evidence_count)
    + ' 条（事项与研究包均计，可能重复）</dd></dl><h3>本版实际事项</h3>' + (item.policies.length ? '<ul class="version-policy-links">' + item.policies.map(ref => '<li><a class="relation-link" href="' + escapeHtml(routeHref(versionsPath(item.public_id, ref.policy_id)))
      + '">' + text(ref.title, ref.policy_id) + ' · 查看第' + count(item.version) + '版保存详情</a></li>').join('') + '</ul>' : '<p class="muted">本版元数据未列出事项；不猜测事项标识。</p>')
    + '<p class="small"><a class="relation-link" href="/api/publications/' + encodePart(item.public_id) + '/snapshot">原始快照 API（辅助核对）</a></p></article></li>';
  const renderVersions = async route => {
    const request = startRequest();
    main.innerHTML = '<div class="page"><div class="shell versions-page"><nav class="breadcrumbs" aria-label="位置"><a href="#/policies">政策内容</a><span aria-hidden="true">/</span><span>历史公开快照</span></nav>'
      + '<h1>历史公开快照与版本目录</h1><p class="lead">按版本倒序读取保存元数据，每次最多10版，手动加载。目录只代表本系列公开留存，不代表整库完整；未读取部分仍未知。</p>'
      + '<p class="callout">保存内容不是今天实际受理或效力判断。若同系列当前公开副本已撤下，历史入口也会不可读（404），不表示没有历史。</p>'
      + '<p>查询标识：<span class="archive-ref">' + text(route.publicId) + '</span></p><p class="preserve-lines small" data-version-notice></p>'
      + '<p id="versions-status" role="status" aria-live="polite" aria-atomic="true">目录尚未读取；总数与历史范围未知。</p><ol class="versions-list" data-version-items aria-label="已读取的公开保存版本"></ol>'
      + '<div class="button-row"><button class="button button-secondary" type="button" data-load-versions aria-describedby="versions-status" aria-controls="version-items">读取版本目录（最多10版）</button><a class="button button-quiet" href="#/policies">返回公开政策目录</a></div></div></div>';
    const target = main.querySelector('[data-version-items]'), button = main.querySelector('[data-load-versions]'), status = main.querySelector('#versions-status'), notice = main.querySelector('[data-version-notice]');
    target.id = 'version-items';
    let items = [], before = null, total = null, currentId = null, pages = 0, done = false, stopped = false;
    const range = () => items.length ? '已读 ' + pages + ' 页、' + items.length + ' 版，版本范围 第' + items[0].version + '版至第' + items[items.length - 1].version + '版；' : '尚无已读版本；';
    const load = async manual => {
      if (button.disabled || done || stopped || !isCurrent(request)) return;
      button.disabled = true; target.setAttribute('aria-busy', 'true'); status.textContent = range() + '正在读取' + (before === null ? '第一页' : '更早版本') + '元数据…';
      try {
        const page = await apiGet('/api/publications/' + encodePart(route.publicId) + '/versions?limit=10' + (before === null ? '' : '&before_version=' + before), request.controller);
        if (!isCurrent(request)) return;
        validateVersionsPage(page, route.publicId, before, items);
        if (total !== null && (page.total !== total || page.current_public_id !== currentId)) throw new ApiError('分页期间版本总数或当前公开指针改变，历史范围未知；保留已读页并停止加载，请重新进入目录核对。', 502, 'invalid_versions');
        const batch = document.createElement('div'); batch.innerHTML = '<ol>' + page.items.map(versionItemMarkup).join('') + '</ol>';
        const firstNew = batch.querySelector('.version-entry'); const list = batch.querySelector('ol');
        while (list.firstChild) target.appendChild(list.firstChild);
        items = items.concat(page.items); pages += 1; total = page.total; currentId = page.current_public_id; before = page.next_before_version; done = before === null;
        notice.textContent = page.notice;
        status.textContent = '服务本系列总数 ' + total + ' 版；' + range() + (done ? '已到本次分页末尾；不代表整库完整。' : '更早版本尚未读取。');
        button.textContent = done ? '已到本次版本分页末尾' : '加载更早版本（最多10版）';
        if (manual && firstNew) firstNew.focus({ preventScroll: true });
      } catch (error) {
        if (error.name === 'AbortError' || !isCurrent(request)) return;
        stopped = error.code === 'invalid_versions' || error.status === 404;
        status.textContent = range() + '读取失败，历史与分页状态未知；保留已读页，不推断没有历史。' + (error.status === 404 ? '当前公开副本可能已撤下或标识不匹配；404 不表示无历史。' : error.message) + (stopped ? '已停止继续加载，请重新进入目录核对。' : '可手动重试同一页。');
        button.textContent = stopped ? '分页已停止（状态未知）' : '重试本页（保留已读版本）';
      } finally {
        if (button.isConnected) { button.disabled = done || stopped; target.setAttribute('aria-busy', 'false'); }
        if (isCurrent(request)) finishRender('历史公开快照与版本目录');
      }
    };
    button.addEventListener('click', () => load(true));
    await load(false);
  };
  const operationalReviewMarkup = data => {
    const info = data.operational_review, valid = snapshotReviewMatches(data) && info && info.public_id === data.public_id && ['declared', 'not_declared', 'unmanaged'].includes(info.status) && declarationVersion(info.version)
      && (info.status === 'declared' ? declarationValid(info.latest) && info.latest.public_id === info.public_id && info.latest.version === info.version && info.latest.snapshot_sha256 === info.snapshot_sha256 && info.latest.approved_at === info.approved_at : info.latest === null);
    return '<section class="panel panel-pad maintenance-record declaration-panel" id="operational-review"><h2>运营复核声明</h2><p class="callout">' + declarationNotice + '</p>' + (valid && info.status === 'declared' ? declarationMarkup(info.latest) : '<p>' + (valid && info.status === 'not_declared' ? '未登记公开复核方式；不据此推定人工/AI或未经过审批。' : valid && info.status === 'unmanaged' ? '未受管公开副本，复核方式未登记。' : '运营复核状态未知：服务未返回完整声明，不能据此推断为未登记。') + '</p>')
      + (valid && info.status !== 'declared' ? '<dl class="metadata-list"><dt>原审批时间 approved_at</dt><dd>' + dateMarkup(info.approved_at, '未登记') + '</dd><dt>本视图公开快照 SHA-256</dt><dd><code class="declaration-hash">' + text(info.snapshot_sha256, '未登记') + '</code></dd></dl>' : '') + (valid ? '<p class="muted small preserve-lines">' + text(info.notice, '') + '</p>' : '') + (valid && info.status !== 'unmanaged' && declarationId(data.public_id) ? '<p><a class="button button-secondary" href="' + escapeHtml(routeHref(versionsPath(data.public_id))) + '">查看历史公开快照与版本目录</a></p>' + (data.archive ? '<p class="small">本页声明仅绑定所选保存快照；不读取当前声明历史。</p>' : '<button type="button" class="button button-secondary" data-declaration-history>加载声明历史（每页最多20条）</button><p class="small" role="status" aria-live="polite" data-declaration-status>历史尚未读取；不推断有无记录。</p><div data-declaration-history-items></div>') : '') + '</section>';
  };
  const bindPublicDeclarations = (data, request) => {
    const panel = main.querySelector('#operational-review'); if (!panel) return;
    const latest = data.operational_review?.latest; if (snapshotReviewMatches(data) && declarationValid(latest)) declarationText(panel, [latest]);
    if (data.archive) return;
    const button = panel.querySelector('[data-declaration-history]'); if (!button) return;
    const status = panel.querySelector('[data-declaration-status]'), target = panel.querySelector('[data-declaration-history-items]'); let before = null, done = false;
    button.addEventListener('click', async () => { if (button.disabled || done) return; button.disabled = true; status.textContent = '正在读取本页声明历史…';
      try { const page = await apiGet('/api/publications/' + encodePart(data.public_id) + '/review-declarations?limit=20' + (before === null ? '' : '&before_revision=' + before), request.controller); if (!isCurrent(request)) return;
        if (page.public_id !== data.public_id || !declarationVersion(page.version) || !declarationSha(page.snapshot_sha256) || !Array.isArray(page.items) || page.items.length > 20 || !Number.isSafeInteger(page.total) || page.total < page.items.length
          || page.items.some((item, i) => !declarationValid(item) || item.public_id !== page.public_id || item.version !== page.version || item.snapshot_sha256 !== page.snapshot_sha256 || (before !== null && item.revision >= before) || (i > 0 && item.revision >= page.items[i - 1].revision))
          || (page.next_before_revision !== null && (!Number.isSafeInteger(page.next_before_revision) || page.next_before_revision < 1 || !page.items.length || page.next_before_revision > page.items[page.items.length - 1].revision || (before !== null && page.next_before_revision >= before)))) throw new ApiError('声明历史分页契约不完整，历史状态仍未知。');
        const batch = document.createElement('div'); batch.innerHTML = page.items.map((item, i) => declarationMarkup(item, i)).join(''); declarationText(batch, page.items); target.appendChild(batch); before = page.next_before_revision; done = before === null;
        status.textContent = '本页返回 ' + page.items.length + ' 条；服务记录总数 ' + page.total + ' 条。' + (done ? '已到本次分页末尾。' : '仍有历史，可继续读取下一页。') + ' ' + (page.notice || ''); button.textContent = done ? '已到声明历史末页' : '加载下一页（最多20条）';
      } catch (error) { if (error.name !== 'AbortError' && isCurrent(request)) status.textContent = '读取失败，历史状态未知；保留已读记录，不推断没有声明。' + error.message; }
      finally { if (button.isConnected) button.disabled = done; }
    });
  };
  const renderDetail = async (route) => {
    const request = startRequest();
    setLoading('正在读取政策、关联文档与原样引用…');
    try {
      const archived = route.name === 'archive-detail';
      const detailApiPath = archived ? snapshotPolicyPath(route.publicId, route.policyId) : '/api/catalog/' + encodePart(route.publicId) + '/' + encodePart(route.policyId);
      const data = await apiGet(detailApiPath, request.controller);
      if (!isCurrent(request)) return;
      const policy = data.policy;
      if (!policy || policy.policy_id !== route.policyId || data.public_id !== route.publicId || !['real', 'demo'].includes(data.origin)
        || !Array.isArray(policy.documents) || !Array.isArray(policy.evidence)
        || policy.documents.some((doc) => !doc || typeof doc.document_id !== 'string' || typeof doc.title !== 'string')
        || policy.evidence.some((item) => !item || typeof item.evidence_id !== 'string' || typeof item.document_id !== 'string' || typeof item.quote !== 'string')) {
        throw new ApiError('公开政策详情与路径或文档契约不一致，暂不展示。', 502, 'invalid_detail');
      }
      if (archived && (data.origin !== 'real' || !validArchive(data.archive, route.publicId) || !snapshotReviewMatches(data))) throw new ApiError('快照版本、原审阅时间或 SHA-256 与声明绑定不一致；保存状态未知，暂不展示正文或报告入口。', 502, 'invalid_archive');
      const contentNotes = detailContentNotes(data);
      const hasGaps = stringArray(policy.gaps).length > 0 || stringArray(data.research_gaps).length > 0 || contentNotes.length > 0;
      const backHref = escapeHtml(routeHref(archived ? versionsPath(route.publicId) : '/policies', archived ? new URLSearchParams() : catalogQuery(route.query)));
      const window = policy.window || {};
      const nextStepHref = safeHref(policy.next_step);
      const nextStepMarkup = nextStepHref ? '<a class="action-source-link" href="' + nextStepHref + '" target="_blank" rel="noopener noreferrer">' + text(policy.next_step) + ' ↗</a>' : text(policy.next_step, '暂无明确办理步骤，请回到原文核实。');
      main.innerHTML = '<div class="page"><div class="shell"><nav class="breadcrumbs" aria-label="位置"><a href="#/">总览</a><span aria-hidden="true">/</span><a href="' + backHref + '">政策内容</a><span aria-hidden="true">/</span><span>详情</span></nav>'
        + '<a class="back-link" href="' + backHref + '">' + (archived ? '← 返回此系列版本目录' : '← 返回目录，保留搜索与筛选') + '</a>' + (archived ? archiveBanner(data) : '') + originNote(data.origin) + warningsMarkup(data._warnings)
        + (data.partial === true || hasGaps ? '<div class="callout result-notice"><strong>' + (data.partial === true ? '部分研究结果' : '仍有待核实信息') + '</strong><p>执行结束不等于内容核实或人工审定，此公开副本不能视作该地区或主题的完整整理。请查看<button class="button button-quiet" type="button" data-gap-link>事项、研究包与字段缺失提醒</button>。</p></div>' : '')
        + '<header class="detail-header"><div><p class="eyebrow">' + text(policy.region, '地区未标注') + '</p><h1>' + text(policy.title) + '</h1><p class="lead preserve-lines">' + text(policy.summary, '尚未提供摘要。') + '</p>' + chipsMarkup(policy.topics)
        + '</div><dl class="detail-aside"><dt>最近标注时间</dt><dd>' + dateMarkup(policy.checked_at, '未标注时间') + '</dd><dt>适用时点 as_of</dt><dd>' + dateMarkup(policy.as_of, '未标注适用时点')
        + '</dd><dt>发布于</dt><dd>' + dateMarkup(data.published_at) + '</dd><dt>更新于</dt><dd>' + dateMarkup(data.updated_at) + '</dd></dl></header>'
        + '<section class="panel detail-tools"><a class="button button-secondary" href="' + detailApiPath + '/report" download>' + (archived ? '下载本版历史快照报告' : '下载完整核验报告') + '</a><p class="muted small">由已保存结果生成，不代替官方原件。</p></section>'
        + publicScopeMarkup(data) + operationalReviewMarkup(data) + (archived ? '' : maintenanceMetadata(data.maintenance || policy.maintenance)) + detailCopyMarkup() + '<div class="detail-grid"><div class="detail-main"><section class="content-block panel"><h2>条件与例外</h2><h3>适用条件</h3>' + bulletMarkup(policy.conditions, '未提供条件说明；不代表没有适用限制。')
        + '<h3>例外情况</h3>' + bulletMarkup(policy.exceptions, '未提供例外说明；不代表不存在例外。') + '<h3>办理与下一步</h3><div class="callout preserve-lines">' + nextStepMarkup + '</div></section>'
        + '<section class="content-block panel"><h2>主文、细则、通知与附件</h2><p class="muted small">只连接文档中实际声明的父子关系。缩进表示关系层级；未提供的文件与关系不会被补造。</p>' + documentsMarkup(policy, route) + '</section>'
        + '<section class="content-block panel"><h2>回到引用证据</h2><p class="muted small">以下片段保留 Policy.evidence 的原始文字。定位信息缺失时明确标注，不由页面补写。</p>' + evidenceMarkup(policy) + '</section></div>'
        + '<aside class="detail-side"><section class="content-block panel"><h2>' + (archived ? '保存时的办理窗口记录' : '办理窗口') + '</h2>' + (archived ? archiveWindowMetadata(window) : windowMetadata(window)) + '</section>'
        + '<section class="content-block panel" id="detail-gaps" tabindex="-1"><h2>仍需核实</h2><h3>当前事项缺口</h3>' + bulletMarkup(policy.gaps, '该事项没有列出额外缺口；不等于页面独立核实。')
        + '<h3>研究包整体缺口</h3><p class="muted small">以下来自同一研究包，可能涉及其他事项，不能只看当前事项的缺口数。</p>' + bulletMarkup(data.research_gaps, '研究包没有列出额外缺口，仍以原文与正式口径为准。')
        + (contentNotes.length ? '<h3>公开字段缺失提醒</h3><p class="muted small">仅提示当前公开字段能观察到的缺失，不代替原文核实或服务的研究结论。</p>' + bulletMarkup(contentNotes, '') : '')
        + '<h3>研究生成时说明（历史记录，不代表当前发布状态）</h3><p class="muted small preserve-lines" data-model-review-note>' + text(data.review_note, '机器整理，未声明人工审定。') + '</p><p class="muted small">公开与执行 completed 都不是出处核实、持续有效、人工审定或获批保证；仍须核对原文与正式办事口径。</p></section>'
        + '<section class="content-block panel"><h2>公开记录</h2><dl class="metadata-list"><dt>public_id</dt><dd>' + text(data.public_id) + '</dd><dt>policy_id</dt><dd>' + text(policy.policy_id)
        + '</dd><dt>来源文档</dt><dd>' + count(policy.documents.length) + ' 份</dd><dt>引用证据</dt><dd>' + count(policy.evidence.length) + ' 条</dd></dl></section></aside></div></div></div>';
      // HTML parsing normalizes CR/CRLF; set source quotes as text nodes verbatim.
      main.querySelectorAll('[data-evidence-quote]').forEach((node) => {
        node.textContent = policy.evidence[Number(node.getAttribute('data-evidence-quote'))].quote;
      });
      if (typeof data.review_note === 'string') main.querySelector('[data-model-review-note]').textContent = data.review_note;
      bindPublicDeclarations(data, request);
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
      if (error.status === 404 || error.code === 'not_found') setError(new ApiError(route.name === 'archive-detail' ? '此快照暂不可公开读取：同系列当前副本可能已撤下，或标识不匹配。404 不表示没有历史记录。' : '没有找到此公开事项。它可能尚未公开、已撤下，或 public_id / policy_id 不匹配。', 404), route.name === 'archive-detail' ? '历史快照不可公开读取（404）' : '公开事项不存在（404）');
      else setError(error, '政策详情暂时不可用');
    }
  };

  // Owner credentials live only in this closure. Public reads never use this helper.
  let ownerKey = '';
  let ownerEpoch = 0;
  let mutationPending = false;
  let ownerReviewStatus = 'pending';
  let ownerEvidenceCleanup = null;
  let candidatePage = { status: 'new', offset: 0, history: [] };
  const clearOwner = () => { ownerKey = ''; ownerEpoch += 1; if (ownerEvidenceCleanup) ownerEvidenceCleanup(); ownerReviewStatus = 'pending'; candidatePage = { status: 'new', offset: 0, history: [] }; main.querySelectorAll('input[type="password"]').forEach(node => { node.value = ''; }); main.querySelector('#review-detail')?.replaceChildren(); };
  const privateApi = async (path, controller, method = 'GET', body) => {
    if (!ownerKey || !(path === '/api/research' || path.startsWith('/api/research?') || path === '/api/admin/maintenance' || path.startsWith('/api/admin/maintenance/'))) throw new ApiError('请使用拥有者 API Key 进入运营。', 401);
    const epoch = ownerEpoch;
    let response;
    try { response = await fetch(path, { method, mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + ownerKey, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch (error) { if (error.name === 'AbortError') throw error; throw new ApiError('运营请求连接失败；操作结果未知，请刷新核对后再决定是否重试。'); }
    if (epoch !== ownerEpoch) throw new DOMException('Owner session ended', 'AbortError');
    if ([401, 403].includes(response.status)) { clearOwner(); throw new ApiError('Key 无效或没有拥有者权限，已清空本页凭据。请重新输入拥有者 API Key。', response.status); }
    let payload; try { payload = await response.json(); } catch (_error) { throw new ApiError('运营响应无法解析；请刷新核对操作状态。', response.status); }
    if (!response.ok || payload?.ok === false) { const message = String(payload?.error?.message || '运营操作未成功（HTTP ' + response.status + '）。'); throw new ApiError(ownerKey ? message.split(ownerKey).join('[已隐藏凭据]') : message, response.status, payload?.error?.code); }
    if (epoch !== ownerEpoch) throw new DOMException('Owner session ended', 'AbortError');
    if (payload?.ok !== true || !payload.data || typeof payload.data !== 'object') throw new ApiError('运营 API 响应契约不完整，不能确认操作结果。');
    return Object.assign({}, payload.data, { _warnings: array(payload.warnings) });
  };
  const downloadOwnerReport = async (researchId, request) => {
    if (!ownerKey) throw new ApiError('请重新输入拥有者 API Key。', 401);
    if (typeof researchId !== 'string' || !researchId || ['.', '..'].includes(researchId)) throw new ApiError('研究标识无效，未发送下载请求。');
    const epoch = ownerEpoch;
    let blobUrl = '', link;
    try {
      const response = await fetch('/api/research/' + encodePart(researchId) + '/report', { method: 'GET', mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: request.controller.signal,
        headers: { Accept: 'text/markdown', Authorization: 'Bearer ' + ownerKey } });
      if (epoch !== ownerEpoch || !isCurrent(request)) throw new DOMException('Owner session ended', 'AbortError');
      if ([401, 403].includes(response.status)) { clearOwner(); throw new ApiError('拥有者权限已失效，已清空本页凭据。请重新输入拥有者 API Key。', response.status); }
      if (!response.ok) throw new ApiError(response.status === 409 ? '报告尚未就绪：暂无可导出的已保存结果，请稍后刷新研究状态。' : response.status === 404 ? '未找到可访问的研究报告。' : '报告下载失败（HTTP ' + response.status + '），请稍后重试。', response.status);
      const blob = await response.blob();
      if (epoch !== ownerEpoch || !isCurrent(request)) throw new DOMException('Owner session ended', 'AbortError');
      if (!/^text\/markdown(?:;|$)/i.test(blob.type)) throw new ApiError('服务未返回 Markdown 报告，未下载。');
      blobUrl = URL.createObjectURL(blob); link = document.createElement('a'); link.href = blobUrl;
      link.download = 'research-' + (researchId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96) || 'report') + '.md';
      document.body.appendChild(link); link.click();
    } catch (error) { if (error.name === 'AbortError' || error instanceof ApiError) throw error; throw new ApiError('报告下载连接失败，请稍后重试。'); }
    finally { if (link) link.remove(); if (blobUrl) window.setTimeout(() => URL.revokeObjectURL(blobUrl), 0); }
  };
  const downloadOwnerArchive = async (sourceId, sha, request) => {
    if (!ownerKey || !/^[a-zA-Z0-9_-]{1,160}$/.test(sourceId) || !/^[a-f0-9]{64}$/.test(sha)) throw new ApiError('归档身份或拥有者权限无效。');
    const epoch = ownerEpoch; let objectUrl = '', link;
    try {
      const response = await fetch('/api/admin/maintenance/sources/' + encodePart(sourceId) + '/archives/' + sha, { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: request.controller.signal, headers: { Authorization: 'Bearer ' + ownerKey, Accept: 'application/octet-stream' } });
      if ([401,403].includes(response.status)) { clearOwner(); throw new ApiError('拥有者权限失效，已清空凭据。', response.status); }
      if (!response.ok) throw new ApiError('原件未留存、已淘汰或校验失败，未下载（HTTP ' + response.status + '）。', response.status);
      if (!/^application\/octet-stream(?:;|$)/i.test(response.headers.get('content-type') || '')) throw new ApiError('归档下载类型不正确。');
      const blob = await response.blob(); if (epoch !== ownerEpoch || !isCurrent(request)) throw new DOMException('Owner session ended', 'AbortError');
      objectUrl = URL.createObjectURL(blob); link = document.createElement('a'); link.href = objectUrl; link.download = 'source-' + sha + '.bin'; document.body.appendChild(link); link.click();
    } finally { if (link) link.remove(); if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0); }
  };
  const inspectionBoundary = '来源巡检与原研究是两条证据链：本期读取受限不撤销或改写前轮原生阅读及其引用。字节巡检不等于全文阅读、OCR或法定效力核验；已有hash仅可检测变更，不等于本期完整读取。';
  const inspectionLabels = { total: '登记来源', checked: '巡检已检查（非全文核验）', limited: '巡检读取受限', failed: '巡检响应异常', unobserved: '未观察', baseline_missing: '缺少字节基线', stale: '检查已过期', text_pending: '正文待处理', byte_only: '仅字节检查' };
  const inspectionNumber = value => Number.isSafeInteger(value) && value >= 0 ? String(value) : '未知';
  const inspectionBytes = value => Number.isSafeInteger(value) && value >= 0 ? String(value) + ' 字节（' + (value / 1048576).toFixed(2) + ' MiB）' : '未知';
  const inspectionCode = item => { const code = item.error_code ?? item.error?.code; return typeof code === 'string' && /^[a-z0-9_:.\-]{1,100}$/i.test(code) ? code : '未记录安全错误码'; };
  const inspectionState = item => { const state = item.inspection_state ?? item.state; return ['checked','limited','failed','unobserved'].includes(state) ? state : /body.*too.*large/i.test(inspectionCode(item)) ? 'limited' : ['checked','limited','failed','unobserved'].includes(item.status) ? item.status : 'unknown'; };
  const inspectionHttp = item => { const status = Object.prototype.hasOwnProperty.call(item, 'http_status') ? item.http_status : item.last_http_status; return Number.isInteger(status) && status >= 100 && status <= 599 ? 'HTTP ' + String(status) : '本次未取得HTTP状态'; };
  const inspectionFacts = item => [
    ['文档类型', typeof item.kind === 'string' ? kindLabel(item.kind) : '未知'], ['检查时间（服务原值）', typeof (item.last_checked_at ?? item.checked_at) === 'string' ? (item.last_checked_at ?? item.checked_at) : '未知'],
    ['HTTP响应', inspectionHttp(item)], ['巡检状态', inspectionLabels[inspectionState(item)] || '未知'], ['安全错误码', inspectionCode(item)], ['本地读取上限', inspectionBytes(item.byte_limit)], ['服务器声明长度（非实际下载数）', inspectionBytes(item.declared_bytes)],
    ['已有字节基线', item.baseline_available === true ? '已有hash可检测变更；不等于本期完整读取' : item.baseline_available === false ? '没有可用hash基线' : '未知'],
    ['仅字节检查 byte_only', item.byte_only === true ? '是；未核验全文、OCR或效力' : item.byte_only === false ? '否；仍不据此认定全文已核验' : '未知'], ['正文待处理 text_pending', item.text_pending === true ? '是；未完成巡检正文/OCR核验' : item.text_pending === false ? '否；不等于法定效力已核验' : '未知']
  ];
  const inspectionHint = item => inspectionState(item) === 'limited' ? inspectionHttp(item) + '；因本地读取限制未完整读取，本期无新基线；不代表官网失联或内容已核实。' : '巡检记录不等于官网内容或法定效力已核实。';
  const inspectionItemMarkup = item => '<article class="maintenance-change">' + externalAreaLink(item.source_url ?? item.url, item.source_url ?? item.url ?? '来源URL未提供') + '<dl class="metadata-list">' + inspectionFacts(item).map(([key, value]) => '<dt>' + escapeHtml(key) + '</dt><dd>' + escapeHtml(value) + '</dd>').join('') + '</dl><p class="small preserve-lines">' + escapeHtml(inspectionHint(item)) + (typeof item.status_hint === 'string' ? ' ' + escapeHtml(item.status_hint) : '') + '</p></article>';
  const inspectionCountsText = info => Object.entries(inspectionLabels).map(([key,label]) => label + '：' + inspectionNumber(info?.counts?.[key])).join(' · ');
  const inspectionMarkup = info => '<details class="inspection-facts"><summary>来源巡检事实与边界</summary><p class="small">' + escapeHtml(inspectionBoundary) + '</p><p class="small">' + escapeHtml(inspectionCountsText(info)) + '</p><p class="muted small preserve-lines">' + text(info?.notice, '本版最多展示30个已登记来源的巡检事实，不是全站巡检；缺失字段为未知，不作零处理。') + '</p>' + (methodRows(info?.items).map(inspectionItemMarkup).join('') || '<p class="small">未返回来源巡检条目；不推定未阅读原研究来源或不存在政策。</p>') + '</details>';
  const inspectionCopyLines = info => ['【来源巡检事实与边界】', inspectionBoundary, inspectionCountsText(info), typeof info?.notice === 'string' ? info.notice : '本版最多展示30个已登记来源，不是全站巡检；缺失为未知。', ...methodRows(info?.items).flatMap(item => ['来源URL：' + (safeUrl(item.source_url) ? item.source_url : '没有安全的HTTP(S)来源URL'), ...inspectionFacts(item).map(([key,value]) => key + '：' + value), inspectionHint(item), typeof item.status_hint === 'string' ? item.status_hint : ''])];
  const sourceCountsText = info => '巡检响应异常 ' + inspectionNumber(info?.unavailable_sources) + ' · 巡检读取受限 ' + inspectionNumber(info?.inspection_limited_sources) + ' · 需关注来源（全部错误） ' + inspectionNumber(info?.attention_sources) + ' · 历史失败记录 ' + inspectionNumber(info?.recorded_source_failures);
  const maintenanceLabel = (value) => ({ current_review: '最近复核', review_due: '到期复核', source_changed: '来源变化待复核', sources_unavailable: '巡检响应异常', inspection_limited: '巡检读取受限' }[value] || '维护状态未标注');
  const maintenanceBadge = (info) => info && typeof info === 'object' ? '<span class="maintenance-badge">' + text(maintenanceLabel(info.freshness)) + '</span>' : '';
  const maintenanceMetadata = (info) => !info || typeof info !== 'object' ? '' : '<section class="panel panel-pad maintenance-record"><h2>公开副本维护记录</h2>' + maintenanceBadge(info)
    + '<dl class="metadata-list"><dt>最近复核</dt><dd>' + dateMarkup(info.reviewed_at) + '</dd><dt>最近来源检查</dt><dd>' + dateMarkup(info.last_source_check_at) + '</dd><dt>最近来源变化</dt><dd>' + dateMarkup(info.last_source_change_at)
    + '</dd><dt>公开版本</dt><dd>' + text(info.version) + '</dd><dt>效力核验</dt><dd>' + (info.validity === 'needs_review' ? '需要复核，未作法定效力结论' : '未评估法定有效性') + '</dd></dl><p class="small preserve-lines">' + text(info.note, '来源状态不是政策效力结论。')
    + '</p><p class="muted small">巡检响应异常或读取受限不代表官网失联、没有政策或政策废止。复核仅对应已记录的结果与来源，不保证此刻法律适用性。</p>' + inspectionMarkup(info.inspection) + '</section>';
  const maintenanceShell = (admin, content) => '<div class="page"><div class="shell maintenance-page"><div class="section-head"><div><p class="eyebrow">来源 → 增量研究 → 人工复核</p><h1 class="catalog-title">' + (admin ? '运营控制台' : '来源维护状态') + '</h1></div><a class="button button-secondary" href="#/' + (admin ? 'maintenance' : 'admin') + '">' + (admin ? '查看公共状态' : '拥有者运营入口') + '</a></div>'
    + '<p class="lead">' + (admin ? '维护来源、检查增量与审核公开。登录不创建新账户，私有研究不会因进入此页而公开。' : '只读展示服务提供的维护记录，不触发来源抓取或模型研究。不把无法读取当作无政策。') + '</p>' + content + '</div></div>';
  const actualObject = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  const actualCount = (value) => Number.isSafeInteger(value) && value >= 0;
  const maintenanceHealth = (data) => {
    const usage = actualObject(data.usage), backlog = actualObject(data.backlog), discovery = actualObject(data.discovery);
    const metrics = (info, labels) => Object.entries(labels).filter(([key]) => actualCount(info[key]))
      .map(([key, label]) => '<div><dt>' + label + '</dt><dd>' + count(info[key]) + '</dd></div>').join('');
    const exhausted = usage ? ['checks_remaining', 'research_remaining'].filter(key => usage[key] === 0).map(key => key === 'checks_remaining' ? '来源检查' : '增量研究') : [];
    return (!usage && !backlog && !discovery) ? '' : '<section class="panel panel-pad maintenance-health"><h2>实际日用量与待处理队列</h2>'
      + (usage ? '<h3>已记录日用量' + (usage.day ? ' · ' + text(usage.day) + '（UTC）' : '') + '</h3><dl class="maintenance-status">'
        + metrics(usage, { checks: '检查实际已用', checks_remaining: '检查剩余', research: '研究实际已用', research_remaining: '研究剩余' }) + '</dl>'
        + (usage.resets_at ? '<p class="small">下一 UTC 日恢复时点：' + dateMarkup(usage.resets_at) + '</p>' : '')
        + (exhausted.length ? '<p class="callout">' + exhausted.join('、') + '预算已用尽，下一 UTC 日恢复，不是服务故障；另一类任务仍按自身预算与开关执行。</p>' : '') : '')
      + (backlog ? '<h3>队列分项（按服务记录，不相加推断总量）</h3><dl class="maintenance-status">' + metrics(backlog, {
        due_sources: '已到期来源', deferred_sources: '延期 / 退避来源', never_checked_sources: '从未检查来源', leased_sources: '检查中 / 租用来源',
        paused_reserved_runs: '暂停保留的研究（不提交）', eligible_reserved_runs: '可调度保留研究' }) + '</dl>' : '')
      + (discovery ? '<h3>文档发现队列（不代表已研究或已公开）</h3><dl class="maintenance-status">' + metrics(discovery, { new: '新候选', admitted: '已排队', dismissed: '已排除', parent_watches: '主题来源', active_children: '活跃子研究' }) + '</dl>' : '')
      + '<p class="muted small">仅展示 API 实际返回的字段；缺失不是零。从未检查、已到期、延期与暂停保留是不同状态。</p></section>';
  };
  const maintenanceRuntime = (data) => {
    const runtime = data.runtime || {}, budgets = runtime.budgets || {}, totals = data.counts || {};
    const state = runtime.stopped === true ? '服务已停' : runtime.enabled === false ? '维护暂停' : runtime.cycle_running === true ? '执行中' : runtime.cycle_running === false ? '等待下一周期' : '未提供';
    const fields = { checks_per_day: '日检查预算', researches_per_day: '日研究预算', pending_review_limit: '待审核上限' };
    const labels = { sources: '来源记录', source_count: '来源记录', watches: '维护主题', watch_count: '维护主题', pending_reviews: '待审核', pending_review_count: '待审核', researches: '研究记录', research_count: '研究记录', published: '已公开版本', active_watches: '启用主题', publications: '已公开版本' };
    const metrics = (info, names) => Object.entries(names).filter(([key]) => actualCount(info[key])).map(([key, label]) => '<div><dt>' + label + '</dt><dd>' + count(info[key]) + '</dd></div>').join('');
    return '<section class="panel panel-pad"><h2>本次服务状态</h2>' + warningsMarkup(data._warnings) + '<dl class="maintenance-status"><div><dt>持续维护 / 周期</dt><dd>' + state
      + '</dd></div><div><dt>受控增量研究</dt><dd>' + (runtime.auto_research === true ? '已启用' : runtime.auto_research === false ? '已暂停' : '未提供')
      + '</dd></div><div><dt>最近周期</dt><dd>' + dateMarkup(runtime.last_cycle_at) + '</dd></div>' + (runtime.next_cycle_at ? '<div><dt>下一周期</dt><dd>' + dateMarkup(runtime.next_cycle_at) + '</dd></div>' : '')
      + metrics(budgets, fields) + metrics(totals, labels) + '</dl><p class="small muted">来源最近检查 ' + dateMarkup(data.freshness?.last_checked_at) + ' · 最近变化 ' + dateMarkup(data.freshness?.last_changed_at)
      + '</p><p class="small">' + escapeHtml(sourceCountsText(totals)) + '</p><p class="small">最近错误：' + text(runtime.last_error, '未报告错误（不等于已验证正常）') + '</p><p class="callout">' + text(runtime.notice || data.note, '数量预算不等于实际 token 费用硬上限；来源巡检和任务完成不等于政策核实。') + '</p></section>' + maintenanceHealth(data);
  };
  const maintenanceRunMarkup = (item, runtime, watches) => {
    const watch = watches.find(row => row.watch_id === item.watch_id);
    const paused = item.status === 'reserved' && (runtime?.stopped === true || runtime?.enabled === false || runtime?.auto_research === false || watch?.enabled === false || watch?.auto_research === false);
    const label = paused ? '已暂停保留，不提交' : ({ reserved: '已保留，等待调度', paused: '已暂停，不提交', paused_reserved: '已暂停保留，不提交', queued: '已排队', submitting: '提交中，未确认前不重发', failed: '失败', completed: '已完成' })[item.status] || item.status;
    return '<p>' + text(item.research_id || item.run_id) + ' · ' + text(label) + ' · ' + text(item.error_code || item.error?.code || item.error?.message, '未报告错误')
      + (actualCount(item.attempt_count) ? ' · 已尝试 ' + count(item.attempt_count) + ' 次' : '')
      + (item.next_attempt_at ? ' · 退避 / 下一尝试 ' + dateMarkup(item.next_attempt_at) : '')
      + (item.status === 'reserved' ? ' · 暂停时仅保留，不提交；满足开关、预算与退避条件才可调度' : '')
      + (item.status === 'failed' ? ' <button class="button button-secondary" type="button" data-run-recover="' + escapeHtml(item.run_id) + '">按终结证据重收录</button>' : '') + '</p>';
  };
  const renderMaintenance = async () => {
    const request = startRequest(); main.innerHTML = maintenanceShell(false, loadingMarkup('正在读取公共维护记录…'));
    try {
      const data = await apiGet('/api/maintenance/public', request.controller);
      let changes, changeError; try { changes = await apiGet('/api/maintenance/changes?limit=30', request.controller); } catch (error) { changeError = error; }
      if (!isCurrent(request)) return;
      main.innerHTML = maintenanceShell(false, maintenanceRuntime(data) + '<section class="section panel panel-pad"><h2>最近来源检查 / 变化</h2><p class="muted small">本版最多展示 30 条已登记来源记录，并非全站巡检；HTTP 响应、读取范围、内容变化与法定效力是不同事实。</p>' + (changeError ? '<p role="alert">来源记录暂不可读，不能推断为没有变化。</p>' : warningsMarkup(changes?._warnings) + '<p class="small preserve-lines">' + text(changes?.notice, '仅本页已返回来源；未返回不表示没有检查或变化。') + '</p>' + (methodRows(changes?.items || changes?.changes).map((item) => '<div><p class="small">维护主题：' + text(item.watch_name || item.watchname) + ' · 服务状态：' + text(item.status) + ' · 最近变化 ' + dateMarkup(item.last_changed_at) + '</p>' + inspectionItemMarkup(item) + '</div>').join('') || '<p class="muted">没有返回可展示的来源记录；不代表不存在政策或变化。</p>')) + '</section>' + '<details class="section panel panel-pad"><summary>实际维护范围（' + inspectionNumber(Array.isArray(data.watches) ? data.watches.length : undefined) + '条）</summary><p class="muted small">巡检主题不是行政覆盖数；只有明确允许的主题才受预算约束发起增量研究，其余只检查来源。</p>' + methodRows(data.watches).map(watch=>'<article class="maintenance-change"><h3>' + text(watch.name) + '</h3><p>' + text(watch.region) + ' · ' + (watch.enabled?'巡检启用':'已暂停') + ' · ' + (watch.auto_research?'允许增量研究':'仅来源巡检') + '</p><p class="small">检查间隔 ' + count(watch.interval_hours) + '小时 · 最近检查 ' + dateMarkup(watch.last_checked_at) + ' · ' + escapeHtml(sourceCountsText(watch)) + '</p></article>').join('') + '</details>'); finishRender('来源维护状态');
    } catch (error) { if (error.name !== 'AbortError' && isCurrent(request)) setError(error, '公共维护状态暂不可读'); }
  };
  const ownerLogin = (message = '') => {
    main.innerHTML = maintenanceShell(true, '<section class="panel panel-pad owner-login"><h2>拥有者 API Key</h2><p>仅用于本站拥有者 API 的 Authorization 请求头。刷新或退出即清空；不写入浏览器存储、Cookie 或 URL。</p>'
      + (message ? '<p class="form-error" role="alert">' + escapeHtml(message) + '</p>' : '') + '<form data-owner-login autocomplete="off"><div class="field"><label for="owner-key">API Key</label><input id="owner-key" type="password" autocomplete="off" spellcheck="false" required aria-describedby="owner-key-help"></div><p class="muted small" id="owner-key-help">不需要用户名或密码账户；不要在共用设备保留此页面。</p><button class="button button-primary" type="submit">进入运营</button></form></section>');
    main.querySelector('[data-owner-login]').addEventListener('submit', (event) => { event.preventDefault(); const input = main.querySelector('#owner-key'); ownerKey = input.value.trim(); input.value = ''; ownerEpoch += 1; if (ownerKey) renderAdmin(); }); finishRender('运营登录');
  };
  const discoveryLabel = (mode) => ({ off: '关闭发现', review: '仅入候选（人工排队）', auto: '自动排入逐文档研究' }[mode] || mode || '关闭发现');
  const watchWriteBody = (watch) => {
    const body = {}; for (const key of ['name','region','objective','seed_urls','enabled','auto_research','interval_hours','freshness_days','dataset_id','area_id']) if (watch[key] !== undefined) body[key] = watch[key];
    body.discovery_mode = watch.parent_watch_id ? 'off' : watch.discovery_mode || 'off'; body.discovery_terms = stringArray(watch.discovery_terms); body.discovery_limit = watch.discovery_limit ?? 30; return body;
  };
  const candidateStatus = (status) => ({ new: '新候选', admitted: '已排队', dismissed: '已排除' }[status] || status || '未提供');
  const watchFormMarkup = () => '<details class="panel panel-pad maintenance-editor" id="watch-editor"><summary>新增 / 编辑维护主题</summary><form data-watch-form class="maintenance-form"><div class="field"><label for="watch-name">主题名称</label><input id="watch-name" name="name" maxlength="200" required></div><div class="field"><label for="watch-region">地区</label><input id="watch-region" name="region" maxlength="200" required></div><div class="field maintenance-wide"><label for="watch-objective">增量研究目标</label><textarea id="watch-objective" name="objective" maxlength="4000" rows="3" required></textarea></div><div class="field maintenance-wide"><label for="watch-urls">官方来源 URL（每行一条，1–12 条）</label><textarea id="watch-urls" name="seed_urls" rows="3" required></textarea><span class="muted small">仅标准端口的 gov.cn HTTP(S) URL；不输入含凭据的链接。</span></div>'
    + '<div class="field"><label for="watch-discovery-mode">具体文档发现模式</label><select id="watch-discovery-mode" name="discovery_mode" aria-describedby="watch-discovery-help"><option value="off">关闭发现</option><option value="review">仅入候选（人工排队）</option><option value="auto">自动排入逐文档研究</option></select></div><div class="field"><label for="watch-discovery-limit">每次发现上限（1–100）</label><input id="watch-discovery-limit" name="discovery_limit" type="number" min="1" max="100" step="1" value="30" required></div><div class="field maintenance-wide"><label for="watch-discovery-terms">授权发现词（每行一词，启用时 1–20 词，每词最多 60 字）</label><textarea id="watch-discovery-terms" name="discovery_terms" rows="3" aria-describedby="watch-discovery-help"></textarea></div><p id="watch-discovery-help" class="small muted maintenance-wide">仅在主题精确地区与授权词范围筛选官方具体文档，不认定为有效政策。仅入候选需运营者手动排队；自动模式只占用原每日研究额度，结果仍待人工审核，不自动公开。关闭发现不影响原主题级维护行为；子研究不可递归发现。</p><div class="field maintenance-wide"><label for="watch-parent">父主题标识（只读；子研究不可递归发现）</label><input id="watch-parent" readonly aria-readonly="true" placeholder="新建主题无父主题"></div>'
    + '<div class="field"><label for="watch-interval">来源检查间隔（小时）</label><input id="watch-interval" name="interval_hours" type="number" min="1" max="168" step="1" value="24" required></div><div class="field"><label for="watch-freshness">公开复核周期（天）</label><input id="watch-freshness" name="freshness_days" type="number" min="1" max="90" step="1" value="7" required></div><div class="field"><label for="watch-dataset">数据集标识（可选）</label><input id="watch-dataset" name="dataset_id"></div><div class="field"><label for="watch-area">地区节点标识（可选）</label><input id="watch-area" name="area_id"></div><label class="maintenance-check"><input name="enabled" type="checkbox">启用来源维护</label><label class="maintenance-check"><input name="auto_research" type="checkbox">允许受预算约束的增量研究（仍需人工审核）</label><div class="button-row maintenance-wide"><button class="button button-primary" type="submit">保存维护主题</button><button class="button button-secondary" type="reset">清空 / 新建</button><span data-watch-edit-label class="small muted">新建主题；默认未启用</span></div></form></details>';
  const watchListMarkup = (watches) => '<section class="section"><h2>维护主题</h2>' + (watches.map((watch, index) => '<article class="panel panel-pad maintenance-watch"><div class="section-head"><div><h3>' + text(watch.name) + '</h3><p class="small">' + text(watch.region) + ' · ' + (watch.enabled === true ? '维护已启用' : '维护未启用') + ' · 增量研究' + (watch.auto_research === true ? '已允许' : '未允许') + '</p></div><span class="maintenance-badge">' + (watch.dirty === true ? '来源变化待复核' : '以已记录结果为准') + '</span></div><p class="preserve-lines">' + text(watch.objective) + '</p>'
    + '<p class="small">' + escapeHtml(sourceCountsText(watch)) + '</p><p class="small">范围：' + (watch.parent_watch_id ? '子研究 · 父主题 ' + text(watch.parent_watch_id) : '主题来源') + ' · 发现模式：' + text(discoveryLabel(watch.parent_watch_id ? 'off' : watch.discovery_mode)) + ' · 每次发现上限 ' + count(watch.discovery_limit) + '</p><p class="small preserve-lines">授权词：' + text(stringArray(watch.discovery_terms).join('、'), '未配置') + '</p><p class="small">检查间隔 ' + count(watch.interval_hours) + ' 小时 · 复核周期 ' + count(watch.freshness_days) + ' 天 · 来源代次 ' + count(watch.source_generation) + '</p><p class="muted small">最近研究 ' + dateMarkup(watch.last_research_at) + ' · 研究标识 ' + text(watch.last_research_id) + ' · 当前公开标识 ' + text(watch.current_public_id) + '</p><ul class="method-source-links">' + stringArray(watch.seed_urls).map(url => '<li>' + externalAreaLink(url, url) + '</li>').join('') + '</ul><div class="button-row"><button class="button button-secondary" data-watch-edit="' + index + '">编辑</button><button class="button button-secondary" data-watch-check="' + index + '">排队检查来源</button><button class="button button-secondary" data-watch-stop="' + index + '"' + (watch.enabled === false ? ' disabled' : '') + '>停用维护</button></div></article>').join('') || '<p class="panel panel-pad muted">尚无维护主题；请登记地区、目标和官方来源。没有主题不代表没有政策。</p>') + '</section>';
  const candidateAdmissionBlockerLabels = Object.freeze({
    candidate_not_new: '候选已不是新候选；历史决定不可再次编辑',
    maintenance_paused: '维护服务已暂停，需恢复维护后重检',
    auto_research_disabled: '服务未允许自动增量研究',
    research_budget_exhausted: '原每日研究预算已用尽，等待预算恢复；不是系统故障',
    pending_capacity_full: '未终结研究已达到并发 / 待处理上限，需先释放执行槽',
    child_capacity_full: '尚未研究的子主题已达到上限，需先处理现有子研究',
    parent_nested: '父主题本身是子研究，不允许递归发现或登记',
    parent_paused: '父主题已暂停，当前未授权推进',
    parent_research_disabled: '父主题未允许增量研究',
    parent_discovery_off: '父主题已关闭具体文档发现，历史候选不构成当前授权',
    source_missing: '发现来源已不存在或无法关联当前登记来源',
    source_not_seed: '发现来源不是父主题当前授权的种子来源',
    source_retired: '发现来源已退役；保留历史候选不代表当前仍获授权',
    source_not_current: '发现来源不属于当前来源代次，需按当前来源重新核验',
    invalid_document: '当前文档分类未通过具体政策文档准入核验',
    terms_mismatch: '候选不匹配父主题当前授权发现词',
    parent_review_required: '父主题仅允许人工登记，不能自动推进',
    native_work_unsettled: '已有原生研究尚未确认终结，需先核对运行状态',
    research_queued: '已有研究排队等待处理，不再重复登记'
  });
  const candidateAdmissionBudgetKeys = ['research_used', 'research_limit', 'unresolved_runs', 'pending_limit', 'unresearched_children', 'child_limit'];
  const candidateAdmissionTime = value => typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value));
  const validCandidateAdmission = value => {
    const info = actualObject(value), budget = actualObject(info?.budget);
    const blockers = list => Array.isArray(list) && list.every(code => typeof code === 'string' && code.trim().length > 0);
    return Boolean(info && budget && typeof info.eligible === 'boolean' && typeof info.automatic_eligible === 'boolean'
      && blockers(info.blockers) && blockers(info.automatic_blockers)
      && info.eligible === (info.blockers.length === 0) && info.automatic_eligible === (info.automatic_blockers.length === 0)
      && (!info.automatic_eligible || info.eligible) && candidateAdmissionTime(info.checked_at)
      && (info.earliest_budget_reset_at === null || candidateAdmissionTime(info.earliest_budget_reset_at))
      && candidateAdmissionBudgetKeys.every(key => actualCount(budget[key])) && typeof info.notice === 'string');
  };
  const candidateBlockerLabel = code => Object.prototype.hasOwnProperty.call(candidateAdmissionBlockerLabels, code)
    ? candidateAdmissionBlockerLabels[code] : '未识别的准入门禁' + (/^[a-z_]{1,80}$/.test(code) ? '（' + code + '）' : '（安全标签）') + '；请刷新并由运营者核对，不推定可准入';
  const candidateAdmissionContent = (value, stale = false) => {
    const info = actualObject(value), budget = actualObject(info?.budget), valid = !stale && validCandidateAdmission(info);
    const mode = (label, eligible, blockers) => '<div class="candidate-admission-mode"><h5>' + label + ' <span class="candidate-admission-badge' + (!valid ? ' is-unknown' : eligible ? ' is-eligible' : ' is-blocked') + '">'
      + (!valid ? '未知 · 未确认' : eligible ? '本次门禁通过' : '当前受阻') + '</span></h5>'
      + (!valid ? '<p>准入元数据缺失、不完整或已失效，不能据此登记；排除候选仍可填写说明后提交。</p>' : blockers.length ? '<ul>' + blockers.map(code => '<li>' + escapeHtml(candidateBlockerLabel(code)) + '</li>').join('') + '</ul>' : '<p>本次未报告该模式的阻断原因；提交时服务仍会重新核验。</p>') + '</div>';
    const budgetBlocked = valid && [...info.blockers, ...info.automatic_blockers].includes('research_budget_exhausted');
    return '<h4>本次准入检查（不是研究完成/授权保留）</h4><p class="small">检查时间：' + (valid ? dateMarkup(info.checked_at) : '未知（需重新读取）') + '</p>'
      + (stale ? '<p class="candidate-admission-stale" role="status">状态可能已变化，旧准入检查已停用；请点击“刷新运营记录”重新读取，不自动重发决定。</p>' : '')
      + '<div class="candidate-admission-modes">' + mode('手动登记子研究', info?.eligible, info?.blockers) + mode('自动推进', info?.automatic_eligible, info?.automatic_blockers) + '</div>'
      + '<dl class="candidate-admission-budget"><div><dt>研究已用 / 每日上限</dt><dd>' + inspectionNumber(budget?.research_used) + ' / ' + inspectionNumber(budget?.research_limit) + '</dd></div><div><dt>未终结研究 / 待处理上限</dt><dd>' + inspectionNumber(budget?.unresolved_runs) + ' / ' + inspectionNumber(budget?.pending_limit) + '</dd></div><div><dt>未研究子主题 / 子主题上限</dt><dd>' + inspectionNumber(budget?.unresearched_children) + ' / ' + inspectionNumber(budget?.child_limit) + '</dd></div></dl>'
      + (budgetBlocked ? '<p class="small">最早预算恢复（UTC）：' + (candidateAdmissionTime(info.earliest_budget_reset_at) ? dateMarkup(new Date(info.earliest_budget_reset_at).toISOString()) : '未知（服务未提供时点）') + '。仅预算恢复时点；仍须满足主题授权、来源巡检、执行槽等门禁，不保证到点执行。</p>' : '')
      + '<p class="small preserve-lines">' + (valid ? text(info.notice, '本次只读准入检查不预留额度、不调用模型。') : '本次准入状态未知，不使用历史发现或旧状态推定授权。') + '</p>'
      + '<p class="small muted">手动登记只创建子研究，不在登记时扣研究额度，也不立即发起原生研究。自动推进门禁通过也不是费用或执行承诺；本页服务元数据不证明运行环境已就绪。</p>';
  };
  const candidateAdmissionMarkup = item => '<section class="candidate-admission" data-candidate-admission>' + candidateAdmissionContent(item.admission) + '</section>';
  const candidateListMarkup = (data, watches, error) => {
    const rows = methodRows(data?.items), next = actualCount(data?.offset) && actualCount(data?.next_offset) && data.next_offset > data.offset;
    return '<section class="section panel panel-pad maintenance-candidates" aria-labelledby="candidate-heading"><h2 id="candidate-heading">具体文档候选队列</h2><p class="callout">候选线索≠已研究/已公开/有效政策。候选持久记录并非当前授权，过往发现不代表当前仍可准入。来源退役、来源代次或授权词变化不删除历史候选。登记只创建子研究，等待受原预算约束的调度；不会立即开始或自动公开。</p>'
      + '<div class="field"><label for="candidate-status">候选状态</label><select id="candidate-status">' + ['new','admitted','dismissed'].map(status => '<option value="' + status + '"' + (candidatePage.status === status ? ' selected' : '') + '>' + candidateStatus(status) + '</option>').join('') + '</select></div>'
      + '<p class="muted small">每页最多 50 条，不是全部候选或政策历史。当前返回 ' + count(Array.isArray(data?.items) ? rows.length : undefined) + ' 条 · 筛选总数 ' + count(data?.total) + ' · 偏移 ' + count(data?.offset) + '。</p>'
      + (error ? '<p role="alert">候选暂不可读：' + text(error.message) + '；不能据此认定没有候选。</p>' : warningsMarkup(data?._warnings)
        + (rows.map((item, index) => '<article class="maintenance-candidate"><h3>' + text(item.title, '未提供标题') + '</h3><p class="small">' + externalAreaLink(item.url, item.url || '官方原文 URL 未提供') + '</p>'
          + '<p class="small">父主题：' + text(watches.find(watch => watch.watch_id === item.watch_id)?.name || item.watch_id) + ' · 文档类型：' + text(kindLabel(item.document_kind)) + ' · 状态：' + text(candidateStatus(item.status)) + '</p>'
          + '<p class="small muted">首次发现 ' + dateMarkup(item.first_seen) + ' · 最近发现 ' + dateMarkup(item.last_seen) + ' · 子研究 ' + text(item.child_watch_id, '未返回子研究标识') + '</p><p class="small preserve-lines">决定说明：' + text(item.decision_note, '未提供') + '</p>' + (item.status === 'new' ? candidateAdmissionMarkup(item) : '<p class="small muted">历史决定仅供回看，不编辑已登记或已排除的候选。</p>')
          + (item.status === 'new' && typeof item.candidate_id === 'string' && item.candidate_id && !['.','..'].includes(item.candidate_id) ? '<form data-candidate-form="' + index + '"><div class="field"><label for="candidate-note-' + index + '">本条登记 / 排除说明（必填，最多 2000 字）</label><textarea id="candidate-note-' + index + '" name="note" rows="2" maxlength="2000" required></textarea></div>'
            + '<div class="button-row"><button type="button" class="button button-primary" name="decision" value="admit" aria-describedby="candidate-admit-help-' + index + '"' + (validCandidateAdmission(item.admission) && item.admission.eligible === true ? '' : ' disabled') + '>手动登记子研究</button><button type="button" class="button button-secondary" name="decision" value="dismiss">排除候选</button></div><p id="candidate-admit-help-' + index + '" class="small muted">只有完整且本次手动门禁通过才可登记；未知或受阻请先核对原因并刷新。排除不依赖准入通过。</p></form>' : '') + '</article>').join('') || '<p class="muted">本页未返回候选；不代表没有官方文档或政策。</p>'))
      + '<div class="button-row"><button type="button" class="button button-secondary" data-candidate-back' + (candidatePage.history.length ? '' : ' disabled') + '>上一页</button><button type="button" class="button button-secondary" data-candidate-next' + (next && !error ? '' : ' disabled') + '>下一页</button></div></section>';
  };
  const reviewListMarkup = (reviews) => '<section class="section panel panel-pad"><h2>运营审核记录</h2><div class="field"><label for="owner-review-status">审核状态（主动选择后读取）</label><select id="owner-review-status">' + [['pending','待审核'],['approved','已批准'],['rejected','已驳回']].map(([value,label]) => '<option value="' + value + '"' + (ownerReviewStatus === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div><p class="muted small">当前筛选最多读取 50 条，不是全部审核历史。已批准 / 已驳回记录仅供回看；批准只公开该结果快照，确认永不自动勾选。</p>' + (reviews.map(review => '<div class="maintenance-review-row"><div><strong>' + text(review.result?.summary || review.research_id || review.review_id) + '</strong><p class="small muted">' + text(review.review_id) + ' · ' + dateMarkup(review.created_at) + ' · ' + text(review.status) + '</p></div><button class="button button-secondary" data-review-id="' + escapeHtml(review.review_id) + '">核对结果与来源</button></div>').join('') || '<p class="muted">本次筛选没有返回审核记录；不代表没有其他状态或全部历史。</p>') + '</section><section id="review-detail" class="section" tabindex="-1"></section>';
  const reviewOperation = review => {
    const operation = review.operation_status;
    if (!declarationSha(review.result_sha256) || !validSupplementStatus(operation, review.research_id, review.review_id, review.result_sha256) || operation.review_status !== review.status || operation.run_id !== review.run_id) return { valid: false, approve: false, reject: false };
    const settled = operation.run_status === 'awaiting_review' && operation.research_status === 'completed';
    const terminal = operation.once_used === true && operation.run_status === 'awaiting_review' && ['failed','cancelled'].includes(operation.research_status);
    return { valid: true, approve: settled && operation.can_approve === true && !operation.blockers.includes('result_changed'), reject: (settled || terminal) && operation.can_reject === true };
  };
  const reviewOperationMarkup = review => { const gate = reviewOperation(review), operation = review.operation_status; return !gate.valid ? '<p class="callout" role="alert">状态未提供请刷新，不可提交。状态标识或结果摘要不一致时须重读全文并重新确认。</p>' : '<p class="callout" role="status">运行：' + text(operation.run_status) + ' · 研究：' + text(operation.research_status) + ' · 当前阶段：' + text(operation.research_stage) + '。' + (gate.approve || gate.reject ? '仅开放服务器明确允许的决定；提交时再次核对摘要。' : '运行中、补证准备中、中断、未知或结果变化时不可提交；明确终结失败 / 取消的补证仅可按服务门禁驳回，不可批准。') + '</p>'; };
  const reviewEvidenceMarkup = (policy) => '<div class="evidence-list">' + (methodRows(policy.evidence).map(item => '<article class="evidence-item"><blockquote>' + text(item.quote, '未提供引用原文') + '</blockquote><p class="small muted">evidence_id：' + text(item.evidence_id) + ' · document_id：' + text(item.document_id) + ' · 定位：' + text(item.locator, '未提供，不补造') + '</p></article>').join('') || '<p class="muted">没有返回引用片段；不能视为内容已核实。</p>') + '</div>';
  const reviewDetailMarkup = (review, watches) => {
    const result = review.result || {}, watch = watches.find(item => item.watch_id === review.watch_id), gate = reviewOperation(review);
    return '<article class="panel panel-pad maintenance-review"><h2>核对留存结果后再决定公开</h2><p class="callout">当前审核的是已记录结果，不是此刻重新读取的原文。' + (watch?.dirty === true ? '此主题有来源变化，需重新核对变化。' : '仍需核对结果产生后是否有来源变化。') + ' 来源异常不是无政策；内容变化不是废止结论。</p>' + warningsMarkup(review._warnings)
      + '<dl class="metadata-list"><dt>审核标识</dt><dd>' + text(review.review_id) + '</dd><dt>研究标识</dt><dd>' + text(review.research_id) + '</dd><dt>状态</dt><dd>' + text(review.status) + '</dd><dt>留存摘要 SHA-256</dt><dd>' + text(review.result_sha256) + '</dd><dt>研究范围</dt><dd>' + text(result.scope) + '</dd><dt>适用时点</dt><dd>' + dateMarkup(result.as_of) + '</dd></dl><p>' + originBadge(result.origin) + ' ' + (result.partial === true ? '部分结果，存在覆盖边界' : result.partial === false ? '未声明部分结果，不等于已核实' : '部分结果状态未提供，按缺口待核') + '</p><p class="preserve-lines">' + text(result.summary, '没有摘要') + '</p>'
      + (methodRows(review.duplicate_candidates).length ? '<section class="callout"><h3>可能重复的公开事项（需对照，不自动合并）</h3><p>' + text(review.duplicate_notice) + '</p>' + methodRows(review.duplicate_candidates).map(item=>'<p><a href="' + policyHref(item,new URLSearchParams()) + '">' + text(item.title) + ' →</a></p>').join('') + '</section>' : '')
      + methodRows(result.policies).map(policy => '<section class="maintenance-review-policy"><h3>' + text(policy.title) + '</h3><p>' + text(policy.region) + '</p><p class="preserve-lines">' + text(policy.summary) + '</p><h4>适用条件</h4>' + bulletMarkup(policy.conditions, '未提供条件，不代表没有限制。') + '<h4>例外情况</h4>' + bulletMarkup(policy.exceptions, '未提供例外，不代表不存在例外。') + '<h4>办理窗口</h4>' + windowMetadata(policy.window || {}) + '<h4>主文 / 通知 / 细则 / 附件与全部来源</h4>' + documentsMarkup(policy, { publicId: review.public_id || '', policyId: policy.policy_id || '', query: new URLSearchParams() }, false) + '<h4>全部原文引用</h4>' + reviewEvidenceMarkup(policy) + '<h4>事项缺口</h4>' + bulletMarkup(policy.gaps, '未列出缺口，不代表已经核实。') + '</section>').join('')
      + '<h3>研究包证据（含未关联项）</h3>' + reviewEvidenceMarkup(result) + '<h3>研究包缺口</h3>' + bulletMarkup(result.gaps, '未列出缺口，不代表穷尽。') + '<h3>整理说明</h3><p class="preserve-lines">' + text(result.review_note || review.review_note) + '</p>' + (evidenceResearchId(review.research_id) ? '<button type="button" class="button button-secondary" data-evidence-research-id="' + escapeHtml(review.research_id) + '">查看补证资格与私有原快照</button>' : '') + reviewOperationMarkup(review) + (review.status !== 'pending' ? '<p class="callout">此记录已不是待审核状态，仅供回看，不可提交。</p>' : !gate.valid || (!gate.approve && !gate.reject) ? '' : '<form data-review-form><div class="field"><label for="review-note">本次复核 / 驳回说明</label><textarea id="review-note" name="note" rows="3" maxlength="2000" required></textarea></div><label class="maintenance-check"><input name="privacy_checked" type="checkbox">已核对全部内容不含私有目标、身份或敏感信息</label><label class="maintenance-check"><input name="acknowledge_gaps" type="checkbox">已核对部分结果、适用条件、窗口和全部缺口，接受明确保留的边界</label><label class="maintenance-check"><input name="acknowledge_source_change" type="checkbox">已核对留存结果后的来源变化；知悉批准不代表当前法定有效</label><label class="maintenance-check"><input name="confirm_public" type="checkbox">明确同意将此结果快照对外公开</label><div class="button-row"><button class="button button-primary" type="submit" name="decision" value="approve"' + (gate.approve ? '' : ' disabled') + '>确认审核并公开</button><button class="button button-secondary" type="submit" name="decision" value="reject"' + (gate.reject ? '' : ' disabled') + '>驳回（不公开）</button></div></form>') + '</article>';
  };
  const declarationOwnerMarkup = () => '<section class="section panel panel-pad declaration-panel" id="owner-declaration"><h2>声明当前已公开受管副本</h2><p class="callout">不修改政策正文、原审核时间或历史快照；仅追加新的公开声明，不认证身份/法律结论。未来待审批结果仍使用原审核流程，本表单不批准、不发布研究。</p><form data-declaration-subject class="button-row"><div class="field"><label for="declaration-public-id">public_id（仅标识，不填 URL 或 Key）</label><input id="declaration-public-id" name="public_id" maxlength="128" pattern="[A-Za-z0-9][A-Za-z0-9._-]{0,127}" autocomplete="off" required></div><button type="submit" class="button button-secondary">读取 / 重新读取公开副本</button></form><p data-declaration-owner-status role="status" aria-live="polite" class="preserve-lines">尚未读取；不能提交声明。</p><div data-declaration-subject-content></div></section>';
  const declarationSingleLine = value => !Array.from(value).some(char => { const n = char.charCodeAt(0); return n < 32 || n >= 127 && n <= 159; });
  const declarationFormMarkup = () => '<form data-declaration-form class="maintenance-form"><div class="field maintenance-wide"><label for="declaration-actor">本次声明的复核方式（必须主动选择）</label><select id="declaration-actor" name="actor_kind" required><option value="" selected disabled>请选择，不预设人工或 AI</option><option value="human">人工复核</option><option value="delegated_ai">受委托AI复核</option><option value="unspecified">方式未说明</option></select></div><div class="field maintenance-wide"><label for="declaration-statement">公开声明原文（单段1–1500字，不含换行或控制字符）</label><textarea id="declaration-statement" name="statement" maxlength="1500" rows="4" required></textarea></div><div class="field maintenance-wide"><label for="declaration-limitations">限制与边界（每行一条，至少1条、最多10条，每条最多500字）</label><textarea id="declaration-limitations" name="limitations" rows="4" required></textarea></div>' + [['confirm_public_statement','明确同意将本次声明及边界对外公开'],['privacy_checked','已核对声明不含私有目标、身份信息、Key或私有运营备注'],['no_legal_certification','知悉这是运营者自述，非身份认证、官方或法律审定']].map(([key,label]) => '<label class="maintenance-check maintenance-wide"><input type="checkbox" name="' + key + '">' + label + '</label>').join('') + '<div class="button-row maintenance-wide"><button class="button button-primary" type="submit">追加公开声明（不修改原审批）</button></div></form>';
  const declarationSubjectMarkup = subject => {
    const publication = subject.publication, policies = publication.policies, docs = policies.flatMap(policy => array(policy.documents)), quotes = policies.flatMap(policy => array(policy.evidence)).concat(array(publication.evidence));
    return '<h3>' + text(publication.title) + '</h3><dl class="metadata-list"><dt>public_id / 版本</dt><dd>' + text(subject.public_id) + ' / ' + count(subject.version) + '</dd><dt>原审批时间</dt><dd>' + dateMarkup(subject.approved_at) + '</dd><dt>最新声明修订</dt><dd>' + count(subject.latest_revision) + '</dd><dt>当前公开快照 SHA-256</dt><dd><code class="declaration-hash">' + text(subject.snapshot_sha256) + '</code></dd><dt>公开文档 / 引用</dt><dd>' + count(docs.length) + ' 份 / ' + count(quotes.length) + ' 条（含研究包引用，不推定去重）</dd></dl>' + publicScopeMarkup(publication) + '<p class="preserve-lines">' + text(subject.notice, '') + '</p><details class="declaration-snapshot"><summary>展开并核对当前公开全文、文档与全部引用</summary>' + policies.map(policy => '<section class="maintenance-review-policy"><h3>' + text(policy.title) + '</h3><p>' + text(policy.region) + '</p><p class="preserve-lines">' + text(policy.summary) + '</p><h4>适用条件</h4>' + bulletMarkup(policy.conditions, '未列出不代表没有限制。') + '<h4>例外情况</h4>' + bulletMarkup(policy.exceptions, '未列出不代表没有例外。') + '<h4>办理窗口</h4>' + windowMetadata(policy.window || {}) + '<h4>办理与下一步（公开原文）</h4><p class="preserve-lines">' + text(policy.next_step) + '</p>' + documentsMarkup(policy, {}, false) + reviewEvidenceMarkup(policy) + '<h4>事项缺口</h4>' + bulletMarkup(policy.gaps, '未列出不代表已穷尽。') + '</section>').join('') + '<h3>研究包引用与缺口</h3>' + reviewEvidenceMarkup(publication) + bulletMarkup(publication.gaps, '未列出不代表没有缺口。') + '<h3>研究生成时说明（历史记录，不代表当前发布状态）</h3><p class="preserve-lines" data-subject-model-note>' + text(publication.review_note) + '</p></details>' + declarationFormMarkup();
  };
  const bindOwnerDeclaration = (request, failure) => {
    const panel = main.querySelector('#owner-declaration'), lookup = panel.querySelector('[data-declaration-subject]'), input = lookup.elements.public_id, target = panel.querySelector('[data-declaration-subject-content]'), status = panel.querySelector('[data-declaration-owner-status]'), epoch = ownerEpoch;
    let subject = null, busy = false; const current = () => ownerKey && epoch === ownerEpoch && isCurrent(request);
    input.addEventListener('input', () => { subject = null; target.replaceChildren(); status.textContent = '标识已修改，需主动重新读取后才能声明。'; });
    lookup.addEventListener('submit', async event => { event.preventDefault(); if (busy || !current()) return; subject = null; target.replaceChildren(); const id = input.value.trim();
      if (!declarationId(id)) { status.textContent = 'public_id 仅允许字母、数字、点、下划线和连字符，最多128字；未发送请求。'; return; }
      busy = true; input.disabled = true; const button = lookup.querySelector('button'); button.disabled = true; panel.setAttribute('aria-busy', 'true'); status.textContent = '正在读取当前已公开受管副本…';
      try { const value = await privateApi('/api/admin/maintenance/publications/' + encodePart(id) + '/review-subject', request.controller); if (!current()) return;
        if (value.public_id !== id || !Number.isSafeInteger(value.version) || value.version < 1 || !declarationSha(value.snapshot_sha256) || !Number.isSafeInteger(value.latest_revision) || value.latest_revision < 0 || typeof value.approved_at !== 'string' || value.publication?.public_id !== id || !Array.isArray(value.publication?.policies) || value.publication.policies.some(policy => !policy || !Array.isArray(policy.documents) || !Array.isArray(policy.evidence))) throw new ApiError('公开副本或 CAS 元数据不完整，不能提交声明。');
        subject = value; target.innerHTML = declarationSubjectMarkup(subject); const quotes = value.publication.policies.flatMap(policy => array(policy.evidence)).concat(array(value.publication.evidence)); target.querySelectorAll('.evidence-item blockquote').forEach((node,i) => { node.textContent = typeof quotes[i]?.quote === 'string' ? quotes[i].quote : '未提供引用原文'; }); if (typeof value.publication.review_note === 'string') target.querySelector('[data-subject-model-note]').textContent = value.publication.review_note; status.textContent = '已读取当前公开快照；核对全文后主动选择复核方式并逐项确认。';
      } catch (error) { subject = null; target.replaceChildren(); if (current() && error.name !== 'AbortError') status.textContent = '读取失败，公开副本状态未知；未启用声明提交。' + error.message; failure(error); }
      finally { busy = false; if (panel.isConnected) { input.disabled = false; button.disabled = false; panel.removeAttribute('aria-busy'); } }
    });
    target.addEventListener('submit', async event => { const form = event.target.closest('[data-declaration-form]'); if (!form) return; event.preventDefault(); if (busy || !current() || !subject) return;
      const values = new FormData(form), actor_kind = String(values.get('actor_kind') || ''), statement = String(values.get('statement') || ''), limitations = String(values.get('limitations') || '').split(/\r?\n/).filter(line => line.trim());
      if (!['human','delegated_ai','unspecified'].includes(actor_kind) || !statement.trim() || statement.length > 1500 || !declarationSingleLine(statement) || limitations.length < 1 || limitations.length > 10 || limitations.some(line => line.length > 500 || !declarationSingleLine(line)) || ['confirm_public_statement','privacy_checked','no_legal_certification'].some(key => !values.has(key))) { status.textContent = '请主动选择复核方式，填写单段1–1500字声明（不含换行/控制字符）和1–10条边界（每行一条、各最多500字），并逐项勾选3项确认；未发送请求。'; return; }
      const checkedSubject = subject, body = { expected_revision: checkedSubject.latest_revision, expected_snapshot_sha256: checkedSubject.snapshot_sha256, actor_kind, statement, limitations, confirm_public_statement: true, privacy_checked: true, no_legal_certification: true }; busy = true; form.querySelectorAll('input,select,textarea,button').forEach(node => { node.disabled = true; }); lookup.querySelector('button').disabled = true; input.disabled = true; panel.setAttribute('aria-busy','true'); status.textContent = '正在追加公开声明，请勿重复提交…';
      try { const result = await privateApi('/api/admin/maintenance/publications/' + encodePart(checkedSubject.public_id) + '/review-declarations', request.controller, 'POST', body); if (!current()) return; subject = null; target.replaceChildren(); status.textContent = '服务已受理公开声明；本页缓存的声明对象已清空，请主动重新读取核对后再登记下一条。' + (typeof result.notice === 'string' ? ' ' + result.notice : ''); }
      catch (error) { subject = null; if (current()) { target.replaceChildren(); status.textContent = error.status === 409 ? '声明修订或公开快照已变化（409）。请点击“读取 / 重新读取公开副本”并核对后重新填写；不会自动重发。' : '操作结果未知，请主动重新读取核对；不会自动重发。' + error.message; } failure(error); }
      finally { busy = false; if (panel.isConnected) { lookup.querySelector('button').disabled = false; input.disabled = false; panel.removeAttribute('aria-busy'); } }
    });
  };
  const evidenceResearchId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);
  const supplementBlockers = { review_not_pending: '审核已不是待审核状态', run_not_awaiting_review: '运行尚未等待审核', research_not_completed: '研究尚未完成', partial_required: '仅部分结果可补证', native_session_missing: '原会话不可继续', already_published: '已经公开', supplement_used: '原会话补证机会已使用', unsettled_work: '仍有未结束或未知的工作', result_changed: '留存结果已变化，请重新核对全文', attachment_hints_missing: '未找到可用附件线索', runtime_unavailable: '运行服务当前不可用', supplement_not_supported: '运行服务不支持原会话补证', supplement_preparing: '补证正在准备中' };
  const validSupplementStatus = (value, researchId, reviewId, digest) => {
    if (!actualObject(value) || value.research_id !== researchId || !evidenceResearchId(value.review_id) || !evidenceResearchId(value.run_id) || (reviewId !== undefined && value.review_id !== reviewId) || !declarationSha(value.result_sha256) || (digest !== undefined && value.result_sha256 !== digest)) return false;
    if (!['pending','approved','rejected'].includes(value.review_status) || ['run_status','research_status','research_stage'].some(key => typeof value[key] !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value[key])) || ['once_used','eligible','can_approve','can_reject','runtime_ready','supports_supplement'].some(key => typeof value[key] !== 'boolean') || !actualCount(value.history_count) || !actualCount(value.hint_count)) return false;
    return Array.isArray(value.blockers) && value.blockers.every(code => typeof code === 'string' && /^[a-z_]{1,100}$/.test(code)) && Array.isArray(value.hints) && value.hints.every(hint => actualObject(hint) && typeof hint.parent_url === 'string' && Array.isArray(hint.attachments) && hint.attachments.every(item => actualObject(item) && ['url','title','kind'].every(key => typeof item[key] === 'string'))) && typeof value.checked_at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value.checked_at) && Number.isFinite(Date.parse(value.checked_at)) && typeof value.notice === 'string';
  };
  const supplementEligible = value => value?.eligible === true && value.review_status === 'pending' && value.run_status === 'awaiting_review' && value.research_status === 'completed' && value.once_used === false && value.blockers.length === 0 && value.runtime_ready === true && value.supports_supplement === true;
  const ownerEvidenceMarkup = () => '<section id="owner-evidence" class="section panel panel-pad owner-evidence" tabindex="-1"><h2>原会话补证与私有原快照</h2><p class="callout">仅拥有者 / 管理员可读。资格是读取时的瞬时建议，不是预留或授权；提交时服务器再次核对状态与结果摘要。读取按钮不调用模型，不自动提交或公开。</p><form data-evidence-lookup class="button-row" autocomplete="off"><div class="field"><label for="evidence-research-id">research_id（仅已观察到的标识，不填 URL 或 Key）</label><input id="evidence-research-id" name="research_id" maxlength="160" pattern="[A-Za-z0-9_-]{1,160}" autocomplete="off" spellcheck="false" required></div><button type="submit" class="button button-secondary">读取补证资格与原快照</button></form><p data-owner-evidence-status role="status" aria-live="polite" class="preserve-lines">资格未知 · 私有历史未知；尚未主动读取。</p><div data-supplement-status-content></div><div data-evidence-history-content></div></section>';
  const supplementStatusMarkup = value => '<h3>最新读取的状态（不是持续监控）</h3><dl class="metadata-list"><dt>研究 / 审核 / 运行</dt><dd>' + text(value.research_id) + ' / ' + text(value.review_id) + ' / ' + text(value.run_id) + '</dd><dt>审核状态</dt><dd>' + text(value.review_status) + '</dd><dt>研究状态 / 当前阶段</dt><dd>' + text(value.research_status) + ' / ' + text(value.research_stage) + '</dd><dt>运行状态</dt><dd>' + text(value.run_status) + '</dd><dt>一次补证已用</dt><dd>' + (value.once_used ? '是（不重置）' : '否') + '</dd><dt>原快照数 / 附件线索数</dt><dd>' + count(value.history_count) + ' / ' + count(value.hint_count) + '</dd><dt>运行服务就绪 / 支持补证</dt><dd>' + (value.runtime_ready ? '是' : '否') + ' / ' + (value.supports_supplement ? '是' : '否') + '</dd><dt>结果 SHA-256</dt><dd><code class="declaration-hash">' + text(value.result_sha256) + '</code></dd><dt>读取时点</dt><dd>' + dateMarkup(value.checked_at) + '</dd></dl><p class="preserve-lines">' + text(value.notice, '') + '</p>' + (value.blockers.length ? '<ul class="bullet-list">' + value.blockers.map(code => '<li>' + text(supplementBlockers[code] || '存在未识别门禁，不能据此提交') + '（' + text(code) + '）</li>').join('') + '</ul>' : '') + '<h4>实际附件线索（未读，不代表已核实）</h4>' + (value.hints.map(hint => '<div class="maintenance-change"><p>父页线索：<span class="preserve-lines">' + text(hint.parent_url) + '</span></p><ul>' + hint.attachments.map(item => '<li><span class="preserve-lines">' + text(item.title, '标题未提供') + ' · ' + text(item.kind) + ' · ' + text(item.url) + '</span>（未读线索）</li>').join('') + '</ul></div>').join('') || '<p>本次返回 0 条附件线索；不等于不存在附件。</p>') + (supplementEligible(value) ? '<form data-supplement-form><fieldset><legend>主动申请一次原会话补证</legend><div class="field"><label for="supplement-note">私有补证说明（必填，1–2000 字）</label><textarea id="supplement-note" name="note" rows="4" minlength="1" maxlength="2000" required></textarea></div><label class="maintenance-check"><input type="checkbox" name="confirm_supplement">我明确同意原会话仅一次额外模型轮次；结果未知不重发，不自动公开，不重置一次限制。</label><button type="submit" class="button button-primary">申请原会话一次补证（不公开）</button></fieldset></form>' : '<p class="callout">当前不可申请补证。运行中、准备中或未知状态均不重发；已公开或已用过补证的记录没有补证表单。请按需主动重新读取。</p>');
  const privateHistoryMarkup = history => '<h3>私有原快照历史</h3><p class="small preserve-lines">' + text(history.notice) + '</p><p class="small muted">目前最多保留 1 个完整原快照，由服务器复核摘要；0 是本次真实返回 0，不从当前摘要补造历史。原快照不是当前结果，不会随本页公开。</p>' + (history.items.map(item => {
    const result = item.result_json;
    return '<article class="private-evidence-revision"><h4>原快照修订 ' + count(item.revision) + '</h4><dl class="metadata-list"><dt>原快照 SHA-256</dt><dd><code class="declaration-hash">' + text(item.result_sha256) + '</code></dd><dt>记录时间</dt><dd>' + dateMarkup(item.recorded_at) + '</dd><dt>实际保存原因</dt><dd class="preserve-lines">' + text(item.reason) + '</dd><dt>原研究范围</dt><dd class="preserve-lines">' + text(result.scope) + '</dd><dt>原适用时点</dt><dd>' + dateMarkup(result.as_of) + '</dd></dl><h4>原摘要</h4><p class="preserve-lines">' + text(result.summary) + '</p>' + methodRows(result.policies).map(policy => '<section class="maintenance-review-policy"><h3>' + text(policy.title) + '</h3><p>' + text(policy.region) + '</p><p class="preserve-lines">' + text(policy.summary) + '</p><h4>适用条件</h4>' + bulletMarkup(policy.conditions, '未列出不代表没有限制。') + '<h4>例外情况</h4>' + bulletMarkup(policy.exceptions, '未列出不代表没有例外。') + '<h4>办理窗口</h4>' + windowMetadata(policy.window || {}) + '<h4>原文档</h4>' + privateEvidenceDocuments(policy) + '<h4>全部原文引用与定位</h4>' + reviewEvidenceMarkup(policy) + '<h4>原事项缺口</h4>' + bulletMarkup(policy.gaps, '未列出不代表已穷尽。') + '</section>').join('') + '<h4>原研究包全部引用与定位</h4>' + reviewEvidenceMarkup(result) + '<h4>原研究包缺口</h4>' + bulletMarkup(result.gaps, '未列出不代表没有缺口。') + '</article>';
  }).join('') || '<p>本次返回 0 个原快照；没有可展示的私有原快照。</p>');
  const privateEvidenceDocuments = policy => '<ul class="bullet-list">' + (methodRows(policy.documents).map(doc => '<li><strong>' + text(doc.title) + '</strong> · ' + text(kindLabel(doc.kind)) + '<dl class="metadata-list"><dt>文档 / 父文档</dt><dd>' + text(doc.document_id) + ' / ' + text(doc.parent_document_id, '无父文档记录') + '</dd><dt>关系</dt><dd>' + text(doc.relation) + '</dd><dt>原文 URL（只展示，不外送私稿）</dt><dd>' + text(doc.source_url) + '</dd><dt>原阅读时点</dt><dd>' + dateMarkup(doc.read_at) + '</dd><dt>来源 / 成员摘要</dt><dd>' + text(doc.source_sha256) + ' / ' + text(doc.member_sha256) + '</dd><dt>成员路径（来源元数据）</dt><dd>' + text(doc.member_path) + '</dd></dl></li>').join('') || '<li>原快照没有返回文档；不代表不存在文档。</li>') + '</ul>';
  const validEvidenceHistory = (value, researchId) => actualObject(value) && value.research_id === researchId && evidenceResearchId(value.review_id) && typeof value.notice === 'string' && Array.isArray(value.items) && value.items.length <= 1 && value.items.every(item => actualObject(item) && Number.isSafeInteger(item.revision) && item.revision >= 1 && declarationSha(item.result_sha256) && typeof item.reason === 'string' && typeof item.recorded_at === 'string' && actualObject(item.result_json) && Array.isArray(item.result_json.policies) && item.result_json.policies.every(policy => actualObject(policy) && Array.isArray(policy.documents) && Array.isArray(policy.evidence)));
  const bindOwnerEvidence = (request, failure, invalidateReview) => {
    const panel = main.querySelector('#owner-evidence'), lookup = panel.querySelector('[data-evidence-lookup]'), input = lookup.elements.research_id, status = panel.querySelector('[data-owner-evidence-status]'), statusTarget = panel.querySelector('[data-supplement-status-content]'), historyTarget = panel.querySelector('[data-evidence-history-content]'), epoch = ownerEpoch;
    let subject = null, history = null, busy = false, sequence = 0;
    const current = () => ownerKey && epoch === ownerEpoch && isCurrent(request);
    const clear = () => { subject = null; history = null; sequence += 1; statusTarget.replaceChildren(); historyTarget.replaceChildren(); };
    ownerEvidenceCleanup = () => { clear(); input.value = ''; status.textContent = ''; ownerEvidenceCleanup = null; };
    const open = id => { if (!current() || busy) return; clear(); input.value = evidenceResearchId(id) ? id : ''; status.textContent = '资格未知 · 私有历史未知；请主动点击“读取补证资格与原快照”。'; panel.hidden = false; panel.focus(); input.focus(); };
    main.querySelector('[data-owner-evidence]').addEventListener('click', () => open(''));
    main.addEventListener('click', event => { const button = event.target.closest('[data-evidence-research-id]'); if (button) open(button.dataset.evidenceResearchId); }, { signal: request.controller.signal });
    input.addEventListener('input', () => { clear(); status.textContent = '标识已修改，资格与私有历史均未知；需主动重新读取。'; });
    lookup.addEventListener('submit', async event => {
      event.preventDefault(); if (busy || !current()) return; clear(); const id = input.value.trim(), selected = sequence;
      if (!evidenceResearchId(id) || id === ownerKey) { status.textContent = '仅允许已观察到的 research_id：1–160 个字母、数字、下划线或连字符；不填 URL 或 Key。未发送请求。'; return; }
      busy = true; panel.setAttribute('aria-busy', 'true'); input.disabled = true; lookup.querySelector('button').disabled = true; status.textContent = '正在独立读取资格与私有历史；任一读取失败不视为空记录…';
      const path = '/api/admin/maintenance/research/' + encodePart(id);
      try {
        const [s, h] = await Promise.allSettled([privateApi(path + '/supplement-status', request.controller), privateApi(path + '/evidence-history', request.controller)]);
        if (!current() || selected !== sequence) return;
        if (s.status === 'fulfilled' && validSupplementStatus(s.value, id)) { subject = s.value; statusTarget.innerHTML = supplementStatusMarkup(subject); } else statusTarget.innerHTML = '<p class="callout" role="alert">最新补证资格未知：读取失败或标识 / 状态 / 摘要契约不完整；不可提交。请主动重新读取，不自动重发。</p>';
        if (h.status === 'fulfilled' && validEvidenceHistory(h.value, id)) { history = h.value; if (subject && history.review_id !== subject.review_id) { subject = null; statusTarget.innerHTML = '<p class="callout" role="alert">资格与历史审核标识不一致，状态未知；请主动重新读取。</p>'; } historyTarget.innerHTML = privateHistoryMarkup(history); const quotes = history.items.flatMap(item => item.result_json.policies.flatMap(policy => methodRows(policy.evidence)).concat(methodRows(item.result_json.evidence))); historyTarget.querySelectorAll('.evidence-item blockquote').forEach((node, index) => { node.textContent = typeof quotes[index]?.quote === 'string' ? quotes[index].quote : '未提供引用原文'; }); } else historyTarget.innerHTML = '<p class="callout" role="alert">私有原快照历史未知：读取或服务器校验未成功；不能当作 0 条，也不使用当前结果替代。</p>';
        status.textContent = (subject ? '已读取资格（瞬时建议，提交时再次核对）' : '最新资格未知') + ' · ' + (history ? '私有原快照实际返回 ' + history.items.length + ' 个' : '私有历史未知') + '。';
      } finally { busy = false; if (panel.isConnected) { input.disabled = false; lookup.querySelector('button').disabled = false; panel.removeAttribute('aria-busy'); } if (!ownerKey && isCurrent(request)) failure(new ApiError('拥有者权限已失效，已清空私有内容。', 401)); }
    });
    statusTarget.addEventListener('submit', async event => {
      const form = event.target.closest('[data-supplement-form]'); if (!form) return; event.preventDefault(); if (busy || mutationPending || !current() || !subject || !supplementEligible(subject)) return;
      const values = new FormData(form), note = String(values.get('note') || '').trim();
      if (!note || note.length > 2000 || !values.has('confirm_supplement')) { status.textContent = '请填写1–2000字私有补证说明，并主动确认一次额外模型轮次、未知不重发与不自动公开；未发送请求。'; return; }
      const checked = subject; subject = null; history = null; busy = true; mutationPending = true; invalidateReview('正在申请补证；旧审核上下文已清空。请主动重读全文后再决定。'); panel.setAttribute('aria-busy', 'true'); lookup.querySelector('button').disabled = true; input.disabled = true; form.querySelector('fieldset').disabled = true; status.textContent = '正在提交一次补证申请，请勿重复提交；受理不等于完成，不自动公开…';
      try { await privateApi('/api/admin/maintenance/research/' + encodePart(checked.research_id) + '/supplement-evidence', request.controller, 'POST', { confirm_supplement: true, note, expected_result_sha256: checked.result_sha256 }); if (!current()) return; clear(); status.textContent = '服务已受理原会话一次补证；只是受理，不是完成，也未自动公开。可提交上下文已清空，请主动重新读取核对。'; }
      catch (error) { if (current()) { clear(); status.textContent = [404,409].includes(error.status) ? '对象或状态已变化（' + error.status + '），可提交上下文已清空；请主动重新读取并核对，不自动重发。' : '补证操作结果未知，可提交上下文已清空；请主动重新读取核对，未知不重发。'; } failure(error.name === 'AbortError' ? error : new ApiError('补证请求未确认；请主动重新读取核对，未知不重发。', error.status)); }
      finally { busy = false; mutationPending = false; if (panel.isConnected) { input.disabled = false; lookup.querySelector('button').disabled = false; panel.removeAttribute('aria-busy'); } }
    });
    return { invalidate: () => { if (current()) { clear(); status.textContent = '运营状态已变化；资格与私有历史未知，请主动重新读取。'; } } };
  };
  const renderAdmin = async () => {
    const request = startRequest(); if (!ownerKey) { ownerLogin(); return; }
    main.innerHTML = maintenanceShell(true, '<div class="button-row"><button class="button button-secondary" data-owner-logout>退出并清空 Key</button></div>' + loadingMarkup('正在验证拥有者权限并读取维护记录…'));
    const logout = () => { clearOwner(); renderAdmin(); };
    main.querySelector('[data-owner-logout]').addEventListener('click', logout);
    try {
      const data = await privateApi('/api/admin/maintenance', request.controller);
      const watchData = Array.isArray(data.watches) ? { items: data.watches } : await privateApi('/api/admin/maintenance/watches', request.controller);
      const reviewData = await privateApi('/api/admin/maintenance/reviews?status=' + ownerReviewStatus + '&limit=50', request.controller);
      let candidates, candidateError; try { candidates = await privateApi('/api/admin/maintenance/candidates?status=' + candidatePage.status + '&limit=50&offset=' + candidatePage.offset, request.controller); if (!Array.isArray(candidates.items)) throw new ApiError('候选响应缺少列表，不能确认队列状态。'); } catch (error) { if (!ownerKey || error.name === 'AbortError') throw error; candidateError = error; }
      if (!isCurrent(request) || !ownerKey) return;
      const watches = methodRows(watchData.items);
      main.innerHTML = maintenanceShell(true, '<div class="button-row maintenance-toolbar"><button class="button button-secondary" data-owner-refresh>刷新运营记录</button><button class="button button-secondary" data-owner-research>查看拥有者研究状态</button><button class="button button-secondary" data-owner-archives>查看私有巡检原件</button><button type="button" class="button button-secondary" data-owner-evidence>原会话补证与私有原快照</button><button class="button button-secondary" data-owner-logout>退出并清空 Key</button></div><p id="admin-feedback" role="status" aria-live="polite" class="small"></p>' + maintenanceRuntime(data) + (methodRows(data.recent_failures).length ? '<details class="panel panel-pad maintenance-editor"><summary>最近巡检异常 / 读取受限记录（保留历史，不自动重试）</summary>' + methodRows(data.recent_failures).map(item => '<div><p>' + text(item.watch_name, '来源检查') + '</p>' + inspectionItemMarkup(item) + '</div>').join('') + '</details>' : '')  + (methodRows(data.runs).length ? '<details class="panel panel-pad maintenance-editor" open><summary>维护研究运行与格式收录</summary><p class="muted small">暂停保留不提交；失败按已记录退避时间等待，不阻塞来源检查。不明 / 未确认研究不会自动重发。仅格式失败且已有真实原生 completed/wait 终结证据时可重新校验原结果；不执行新模型研究。</p>' + methodRows(data.runs).map(item => maintenanceRunMarkup(item, data.runtime, watches)).join('') + '</details>' : '') + declarationOwnerMarkup() + watchFormMarkup() + watchListMarkup(watches) + candidateListMarkup(candidates, watches, candidateError) + warningsMarkup(reviewData._warnings) + reviewListMarkup(methodRows(reviewData.items)) + ownerEvidenceMarkup() + '<div id="owner-archives" class="section"></div><div id="owner-research" class="section"></div>');
      main.querySelector('[data-owner-logout]').addEventListener('click', logout); main.querySelector('[data-owner-refresh]').addEventListener('click', renderAdmin);
      const feedback = (message) => { if (isCurrent(request)) main.querySelector('#admin-feedback').textContent = message; };
      const failure = (error) => { if (error.name === 'AbortError' || !isCurrent(request)) return; if (!ownerKey) ownerLogin(error.message); else feedback(error.message); };
      let candidateAdmissionStale = false;
      const invalidateCandidateAdmissions = () => {
        candidateAdmissionStale = true;
        main.querySelectorAll('[data-candidate-form] button[value="admit"]').forEach(button => { button.disabled = true; });
        main.querySelectorAll('[data-candidate-admission]').forEach(panel => { panel.innerHTML = candidateAdmissionContent(null, true); });
      };
      const perform = async (button, path, method, body, acknowledgement) => { if (mutationPending) { feedback('已有操作处理中，请等待并核对状态。'); return; } mutationPending = true; invalidateCandidateAdmissions(); evidenceControls.invalidate(); invalidateReview('状态可能变化，旧审核确认已清空；请主动重新读取全文并重新确认。'); button.disabled = true; feedback('请求处理中，请勿重复提交…'); try { const result = await privateApi(path, request.controller, method, body); if (!isCurrent(request)) return; showToast([acknowledgement || '服务已受理；请核对刷新后的状态。', typeof result.notice === 'string' ? result.notice : '', ...stringArray(result._warnings)].filter(Boolean).join(' ')); await renderAdmin(); } catch (error) { if (path.startsWith('/api/admin/maintenance/candidates/') && [409,429].includes(error.status)) feedback('候选决定未受理（HTTP ' + error.status + '）：' + error.message + '。未自动重发；旧准入检查已停用，请刷新运营记录并重新核对。预算等待不是系统故障，不会提高或重置额度。'); else if (acknowledgement && error.status === 409 && /budget|quota|额度|预算/i.test(error.code + ' ' + error.message)) feedback('原每日研究额度已用尽，本次未新增排队；额度不会重置，请按服务返回的恢复时点稍后处理。'); else failure(error); } finally { mutationPending = false; if (button.isConnected) button.disabled = button.matches('[data-candidate-form] button[value="admit"]') && candidateAdmissionStale; } };
      let editWatch = null;
      let reviewSelection = 0;
      const invalidateReview = message => { reviewSelection += 1; const target = main.querySelector('#review-detail'); target.replaceChildren(); if (message) { const node = document.createElement('p'); node.className = 'callout'; node.setAttribute('role', 'status'); node.textContent = message; target.appendChild(node); } };
      const evidenceControls = bindOwnerEvidence(request, failure, invalidateReview);
      main.querySelector('#owner-review-status').addEventListener('change', event => { if (!['pending','approved','rejected'].includes(event.target.value)) return; ownerReviewStatus = event.target.value; renderAdmin(); });
      bindOwnerDeclaration(request, failure);
      main.querySelector('#candidate-status').addEventListener('change', event => { candidatePage = { status: event.target.value, offset: 0, history: [] }; renderAdmin(); });
      main.querySelector('[data-candidate-next]').addEventListener('click', () => { if (!candidateError && actualCount(candidates?.offset) && actualCount(candidates?.next_offset) && candidates.next_offset > candidates.offset) { candidatePage.history.push(candidatePage.offset); candidatePage.offset = candidates.next_offset; renderAdmin(); } });
      main.querySelector('[data-candidate-back]').addEventListener('click', () => { if (candidatePage.history.length) { candidatePage.offset = candidatePage.history.pop(); renderAdmin(); } });
      main.querySelectorAll('[data-candidate-form]').forEach(candidateForm => {
        candidateForm.addEventListener('submit', event => event.preventDefault());
        candidateForm.addEventListener('click', event => { const button = event.target.closest('button[name="decision"]'); if (!button || button.disabled || mutationPending || !ownerKey || !isCurrent(request)) return; const item = methodRows(candidates?.items)[Number(candidateForm.dataset.candidateForm)], decision = button.value, note = String(new FormData(candidateForm).get('note') || '').trim();
          if (!item || item.status !== 'new' || typeof item.candidate_id !== 'string' || !item.candidate_id || ['.','..'].includes(item.candidate_id) || !['admit','dismiss'].includes(decision)) return;
          if (decision === 'admit' && (candidateError || candidateAdmissionStale || !validCandidateAdmission(item.admission) || item.admission.eligible !== true)) { button.disabled = true; feedback('本次准入未知、受阻或已失效，未发送登记；请刷新运营记录后重新核对。排除候选仍可填写说明后提交。'); return; }
          if (!note || note.length > 2000) { feedback('请填写本条候选的决定说明（1–2000 字），未发送决定。'); candidateForm.elements.note.focus(); return; }
          perform(button, '/api/admin/maintenance/candidates/' + encodePart(item.candidate_id) + '/' + decision, 'POST', { note }, decision === 'admit' ? '已受理子研究登记；登记时不扣研究额度、不立即发起原生研究，后续仍受原预算与执行门禁约束，结果待审核、不自动公开。' : '已受理排除候选；未公开。');
        });
      });
      const form = main.querySelector('[data-watch-form]');
      form.addEventListener('reset', () => { editWatch = null; for (const key of ['discovery_mode','discovery_terms','discovery_limit']) form.elements.namedItem(key).disabled = false; form.elements.discovery_terms.required = false; form.querySelector('#watch-parent').value = ''; form.querySelector('[data-watch-edit-label]').textContent = '新建主题；默认未启用'; });
      form.elements.discovery_mode.addEventListener('change', () => { form.elements.discovery_terms.required = !editWatch?.parent_watch_id && form.elements.discovery_mode.value !== 'off'; });
      main.querySelectorAll('[data-watch-edit]').forEach(button => button.addEventListener('click', () => { editWatch = watches[Number(button.dataset.watchEdit)]; for (const key of ['name','region','objective','interval_hours','freshness_days','dataset_id','area_id']) form.elements.namedItem(key).value = editWatch[key] == null ? '' : editWatch[key]; form.elements.seed_urls.value = stringArray(editWatch.seed_urls).join('\n'); form.elements.discovery_mode.value = editWatch.parent_watch_id ? 'off' : editWatch.discovery_mode || 'off'; form.elements.discovery_terms.value = stringArray(editWatch.discovery_terms).join('\n'); form.elements.discovery_limit.value = editWatch.discovery_limit ?? 30; for (const key of ['discovery_mode','discovery_terms','discovery_limit']) form.elements.namedItem(key).disabled = Boolean(editWatch.parent_watch_id); form.elements.discovery_terms.required = !editWatch.parent_watch_id && form.elements.discovery_mode.value !== 'off'; form.querySelector('#watch-parent').value = editWatch.parent_watch_id || ''; for (const key of ['enabled','auto_research']) form.elements.namedItem(key).checked = editWatch[key] === true; form.querySelector('[data-watch-edit-label]').textContent = '编辑 ' + editWatch.watch_id; main.querySelector('#watch-editor').open = true; form.elements.namedItem('name').focus(); }));
      form.addEventListener('submit', event => { event.preventDefault(); const values = new FormData(form);
        const seedUrls = String(values.get('seed_urls')).split(/\r?\n/).map(value => value.trim()).filter(Boolean); if (seedUrls.length < 1 || seedUrls.length > 12 || seedUrls.some(value => { const url = safeUrl(value); return !url || !/(^|\.)gov\.cn$/i.test(url.hostname) || (url.port && !['80','443'].includes(url.port)); })) { feedback('请输入 1–12 条无凭据、标准端口的官方 gov.cn 来源 URL。'); return; }
        const discoveryMode = editWatch?.parent_watch_id ? 'off' : String(values.get('discovery_mode') || 'off'), discoveryTerms = editWatch?.parent_watch_id ? stringArray(editWatch.discovery_terms) : String(values.get('discovery_terms') || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean), discoveryLimit = editWatch?.parent_watch_id ? editWatch.discovery_limit ?? 30 : Number(values.get('discovery_limit'));
        if (!['off','review','auto'].includes(discoveryMode) || discoveryTerms.length > 20 || discoveryTerms.some(value => value.length > 60) || (discoveryMode !== 'off' && !discoveryTerms.length) || !Number.isInteger(discoveryLimit) || discoveryLimit < 1 || discoveryLimit > 100) { feedback('发现配置需选择有效模式、1–100 的整数上限；启用时填 1–20 个授权词，每词最多 60 字。'); return; }
        const body = { discovery_mode: discoveryMode, discovery_terms: discoveryTerms, discovery_limit: discoveryLimit, name: String(values.get('name')).trim(), region: String(values.get('region')).trim(), objective: String(values.get('objective')).trim(), seed_urls: seedUrls, enabled: values.has('enabled'), auto_research: values.has('auto_research'), interval_hours: Number(values.get('interval_hours')), freshness_days: Number(values.get('freshness_days')), dataset_id: String(values.get('dataset_id') || '').trim() || null, area_id: String(values.get('area_id') || '').trim() || null }; perform(event.submitter, '/api/admin/maintenance/watches' + (editWatch ? '/' + encodePart(editWatch.watch_id) : ''), editWatch ? 'PUT' : 'POST', watchWriteBody(body)); });
      main.querySelectorAll('[data-watch-check]').forEach(button => button.addEventListener('click', () => perform(button, '/api/admin/maintenance/watches/' + encodePart(watches[Number(button.dataset.watchCheck)].watch_id) + '/check', 'POST', {})));
      main.querySelectorAll('[data-watch-stop]').forEach(button => button.addEventListener('click', () => { const watch = watches[Number(button.dataset.watchStop)]; const body = watchWriteBody(watch); body.enabled = false; perform(button, '/api/admin/maintenance/watches/' + encodePart(watch.watch_id), 'PUT', body); }));
      main.querySelector('[data-owner-research]').addEventListener('click', async event => { const button = event.currentTarget; if (button.disabled) return; button.disabled = true; try { const tasks = await privateApi('/api/research', request.controller); if (isCurrent(request)) main.querySelector('#owner-research').innerHTML = '<section class="panel panel-pad"><h2>拥有者研究状态</h2><p class="muted small">由已保存结果生成，不代替官方原件。是否就绪由下载接口判断，任务状态不代表有无留存结果。</p>' + warningsMarkup(tasks._warnings) + ((methodRows(tasks.items || tasks.researches).map(item => '<p class="owner-research-row"><span>' + text(item.research_id) + ' · ' + text(item.status) + ' · ' + text(item.stage) + '</span>' + (typeof item.research_id === 'string' && item.research_id ? ' <button type="button" class="button button-secondary" data-owner-report="' + escapeHtml(item.research_id) + '">下载我的报告</button>' + (evidenceResearchId(item.research_id) ? ' <button type="button" class="button button-secondary" data-evidence-research-id="' + escapeHtml(item.research_id) + '">查看补证资格与私有原快照</button>' : '') : '') + '</p>').join('')) || '<p>没有返回可展示任务；不代表已穷尽研究。</p>') + '</section>'; } catch (error) { failure(error); } finally { if (button.isConnected) button.disabled = false; } });
      main.querySelector('#owner-research').addEventListener('click', async event => {
        const button = event.target.closest('[data-owner-report]'); if (!button || button.disabled) return;
        button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = '正在准备报告…'; feedback('正在准备已保存的研究报告…');
        try { await downloadOwnerReport(button.dataset.ownerReport, request); feedback('已提交 Markdown 下载；报告由已保存结果生成，不代替官方原件。'); }
        catch (error) { failure(error); }
        finally { if (button.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = '下载我的报告'; } }
      });
      main.querySelectorAll('[data-run-recover]').forEach(button=>button.addEventListener('click',()=>perform(button,'/api/admin/maintenance/runs/'+encodePart(button.dataset.runRecover)+'/recover-result','POST',{confirm_recover:true})));
      const archivePanel = main.querySelector('#owner-archives');
      main.querySelector('[data-owner-archives]').addEventListener('click', async event => {
        const button = event.currentTarget; button.disabled = true;
        try { const sources = await privateApi('/api/admin/maintenance/sources?archived=true', request.controller); if (!isCurrent(request)) return;
          archivePanel.innerHTML = '<section class="panel panel-pad"><h2>私有巡检原件（有界留存）</h2><p class="callout">不将原件直接作为网页执行。默认每来源最近2版、总计64MiB；未捕获或已淘汰的历史不能恢复。哈希不是官方真实性或法律效力证明。</p><p>' + text(sources.notice) + '</p>' + methodRows(sources.items).map(source=>'<p class="preserve-lines">' + externalAreaLink(source.url,source.title || source.url) + ' · ' + text(source.source_id) + ' <button type="button" class="button button-secondary" data-archive-source="' + escapeHtml(source.source_id) + '">查看留存版本</button></p>').join('') + '<div id="archive-versions" tabindex="-1"></div></section>';
        } catch(error) { failure(error); } finally { if (button.isConnected) button.disabled = false; }
      });
      archivePanel.addEventListener('click',async event=>{const button=event.target.closest('[data-archive-source],[data-archive-download]');if(!button||button.disabled)return;button.disabled=true;try{
        if(button.dataset.archiveDownload){await downloadOwnerArchive(button.dataset.archiveSourceId,button.dataset.archiveDownload,request);feedback('已下载经过SHA-256复核的私有原件；请作为不可信来源数据读取，不执行。');return;}
        const id=button.dataset.archiveSource,result=await privateApi('/api/admin/maintenance/sources/'+encodePart(id)+'/archives',request.controller);if(!isCurrent(request))return;const target=archivePanel.querySelector('#archive-versions');target.innerHTML='<h3>来源留存版本</h3><p>'+text(result.notice)+'</p>'+(methodRows(result.items).map(item=>'<p>'+text(item.sha256)+' · '+count(item.bytes)+' bytes · '+dateMarkup(item.last_seen)+' <button type="button" class="button button-secondary" data-archive-download="'+escapeHtml(item.sha256)+'" data-archive-source-id="'+escapeHtml(id)+'">下载校验后原件</button></p>').join('')||'<p>该来源没有已留存原件；不从摘要或304补造历史。</p>');target.focus();
      }catch(error){failure(error);}finally{if(button.isConnected)button.disabled=false;}});
      main.querySelectorAll('[data-review-id]').forEach(button => button.addEventListener('click', async () => {
        invalidateReview('正在重新读取审核全文；此前确认已清空。'); const selected = reviewSelection; button.disabled = true; try { const review = await privateApi('/api/admin/maintenance/reviews/' + encodePart(button.dataset.reviewId), request.controller); if (!isCurrent(request) || selected !== reviewSelection) return; if (review.review_id !== button.dataset.reviewId || !review.result || !Array.isArray(review.result.policies)) throw new ApiError('审核详情标识或留存结果不完整，不能提交批准。'); const target = main.querySelector('#review-detail'); target.innerHTML = reviewDetailMarkup(review, watches); const quotes = methodRows(review.result.policies).flatMap(policy => methodRows(policy.evidence)).concat(methodRows(review.result.evidence)); target.querySelectorAll('.evidence-item blockquote').forEach((node, index) => { node.textContent = typeof quotes[index]?.quote === 'string' ? quotes[index].quote : '未提供引用原文'; }); target.focus();
          const reviewForm = target.querySelector('[data-review-form]'); if (reviewForm) reviewForm.addEventListener('submit', event => { event.preventDefault(); if (selected !== reviewSelection || !isCurrent(request) || mutationPending || !ownerKey) return; const values = new FormData(reviewForm), decision = event.submitter?.value, approve = decision === 'approve', gate = reviewOperation(review); if (!['approve','reject'].includes(decision) || review.status !== 'pending' || !gate.valid || (approve ? !gate.approve : !gate.reject)) { invalidateReview('状态或留存摘要变化 / 未提供，不能提交；请主动重读全文并重新确认。'); return; } if (approve && ['privacy_checked','acknowledge_gaps','acknowledge_source_change','confirm_public'].some(key => !values.has(key))) { feedback('公开前必须由审核者逐项勾选隐私、缺口、来源变化与对外公开确认；未发送批准。'); return; } const note = String(values.get('note') || '').trim(); if (!note || note.length > 2000) { feedback('请填写1–2000字复核或驳回说明，未发送决定。'); return; } perform(event.submitter, '/api/admin/maintenance/reviews/' + encodePart(review.review_id) + (approve ? '/approve' : '/reject'), 'POST', approve ? { expected_result_sha256: review.result_sha256, confirm_public: true, privacy_checked: true, acknowledge_gaps: true, acknowledge_source_change: true, note } : { expected_result_sha256: review.result_sha256, note }); });
        } catch (error) { failure(error); } finally { if (button.isConnected) button.disabled = false; }
      })); finishRender('运营控制台');
    } catch (error) { if (error.name === 'AbortError' || !isCurrent(request)) return; if (!ownerKey) ownerLogin(error.message); else { main.innerHTML = maintenanceShell(true, '<div class="button-row"><button class="button button-secondary" data-owner-logout>退出并清空 Key</button></div>' + errorMarkup(error, '运营记录暂不可读')); main.querySelector('[data-owner-logout]').addEventListener('click', logout); bindRetry(); finishRender('运营控制台'); } }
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
    const views = 'research_get({ research_id: "<research_id>", view: "status" })\nresearch_get({ research_id: "<research_id>", view: "result" })\nresearch_get({ research_id: "<research_id>", view: "events" })\nresearch_get({ research_id: "<research_id>", view: "report" })';
    return '<section class="content-block panel"><h2>接入参数示意</h2><p class="muted small">在自己的 MCP 客户端中填写。客户端字段因实现而异，以下不是特定产品兼容承诺。API Key 仅以占位字符展示。</p><pre class="code-block"><code>' + escapeHtml(connection) + '</code></pre></section>'
      + '<section class="content-block panel"><h2>异步研究输入 / 输出</h2><h3>research_start 的输入示意</h3><pre class="code-block"><code>' + escapeHtml(input) + '</code></pre><p class="muted small">从返回结果中取 research_id，再按需要选择 view。示例中的尖括号是占位符，不是真实任务。</p>'
      + '<h3>输出读取示意</h3><pre class="code-block"><code>' + escapeHtml(output) + '</code></pre><p class="muted small">这里只摘录后续调用所需字段；占位符不是实际响应，也不是完整的 MCP 消息封装。</p>'
      + '<pre class="code-block"><code>' + escapeHtml(views) + '</code></pre><p class="muted small">status 用于确认状态与待回答问题；result 用于获取已产生的研究结果；events 用于查看过程记录；report 返回由已保存结果生成的完整报告，不代替官方原件。返回字段以服务工具契约为准。</p></section>';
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
      + toolListMarkup(service) + '</section>' + '<section class="content-block panel" id="mcp-skill-guide"><h2>用完整 Skill 开始</h2><p>先查已有政策，再按需要创建一次专项研究；保留原文、条件、例外和未读缺口。技能提供七工具契约、任务模板、跨会话取回与标准库客户端，服务地址和 Key 由运营者提供。</p><div class="button-row"><a class="button button-secondary" href="/skill.md" target="_blank" rel="noopener noreferrer">读取本站 Skill ↗</a><a class="relation-link" href="/skills/policy-research-mcp/references/quickstart.md" target="_blank" rel="noopener noreferrer">本站快速开始 ↗</a><a class="button button-secondary" href="/skills/policy-research-mcp.zip" download>下载完整 Skill 包</a></div><p class="small">适合扶持初筛、人才支持、落地比较、材料准备、政策变化核对、专业证据底稿与覆盖缺口评估。查不到不等于没有政策，研究完成不等于已满足申报资格。</p><pre class="code-block"><code>使用 $policy-research-mcp，先查询已有的人才补贴。\n逐项列出条件、互斥、原文证据和未读附件，不启动新研究。</code></pre><p class="small">在 Chat 中指定当前网站的 <code>/skill.md</code> 即可读取说明；它会转到完整技能路径，后续引用文档也由本站提供。不自动跟随跳转的客户端可直接使用 <code>/skills/policy-research-mcp/SKILL.md</code>。</p><p class="muted small">读取技能不等于客户端已连接 MCP。请配置本页端点，服务 Key 只放在请求头；新研究按明确目标与权限执行，报告从已有结果取回。</p></section>' + connectExamplesMarkup(endpoint) + '</div><aside class="detail-side"><section class="content-block panel"><h2>异步使用路径</h2><ol class="workflow-list"><li><strong>research_start</strong><span>在自己的客户端发起研究，保留返回的标识。</span></li>'
      + '<li><strong>research_get</strong><span>以 status / result / events 读取进度与结果。</span></li><li><strong>research_reply</strong><span>若状态为 needs_input，回答服务返回的问题。</span></li><li><strong>research_cancel</strong><span>需要停止时请求取消，再查询确认最终状态。</span></li></ol>'
      + '<div class="callout">取消请求可被受理，但底层停止可能尚未确认并停留在 cancel_pending。不要把“请求已提交”当作“运行已停止”。</div></section>'
      + '<section class="content-block panel"><h2>使用边界</h2><ul class="note-list"><li>应用提供普通 HTTP 内部监听。外部 CF 连接由用户自行负责，本页不设计外部接入层。</li><li>不声称所有 Chat 已兼容，客户端能力需要逐一核实。</li><li>研究客户端的 API Key 只放在客户端请求头，不放入 URL；拥有者也可在运营入口临时输入，凭据仅留在页面内存。</li><li>研究默认私有。拥有者明确公开后，官网只展示政策及引用，不带私有目标、备注、Key 或会话事件。</li></ul></section>'
      + '<section class="content-block panel"><h2>公开 API</h2><p class="muted small">公共页面只读取本站公开 API，不会从浏览器调用研究工具；运营入口需拥有者 Key，并独立确认每次操作。</p><pre class="code-block"><code>GET /api/service\nGET /api/catalog?q=&amp;region=&amp;topic=&amp;window=&amp;limit=20&amp;offset=0\nGET /api/catalog/&lt;public_id&gt;/&lt;policy_id&gt;</code></pre><p class="muted small">两个 ID 分别进行 URL 编码。列表总数与分布来自同一查询的 summary，详情保留原始 documents 与 evidence。</p></section></aside></div></div></div>';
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
    if (route.name === 'versions') return renderVersions(route);
    if (route.name === 'detail' || route.name === 'archive-detail') return renderDetail(route);
    if (route.name === 'admin') return renderAdmin();
    if (route.name === 'maintenance') return renderMaintenance();
    if (route.name === 'connect') return renderConnect();
    return renderNotFound();
  };

  document.querySelector('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start', behavior: 'auto' });
  });
  window.addEventListener('hashchange', () => { routeHasChanged = true; renderCurrentRoute(); });
  window.addEventListener('pagehide', () => { if (activeController) activeController.abort(); clearOwner(); if (parseRoute().name === 'admin') main.replaceChildren(); });
  window.addEventListener('pageshow', (event) => { if (event.persisted) renderCurrentRoute(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderCurrentRoute, { once: true });
  else renderCurrentRoute();
})();
