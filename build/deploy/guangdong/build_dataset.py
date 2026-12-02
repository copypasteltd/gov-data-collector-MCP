#!/usr/bin/env python3
"""Offline Guangdong geography assembly. Reads archived evidence; never calls DB/network.

Owns only this file and build/data/guangdong/datasets. Re-run after evidence authors
finish. A legal annual register, an observed service directory, and policy research
are intentionally separate dimensions. No official administrative codes are made up.
"""
from __future__ import annotations
import argparse
import collections
import copy
import csv
import datetime as dt
import hashlib
import json
import pathlib
import re
import sys
import unicodedata
import urllib.parse
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'data' / 'guangdong'
OUT = DATA / 'datasets'
COUNT_KEYS = ('province', 'city', 'county', 'township', 'town', 'rural_township', 'ethnic_township', 'street')
TOWN_KINDS = ('town', 'township', 'ethnic_township', 'street')
KINDS = {'prefecture_city': 'city', 'county_level_city': 'county_city', 'county_node': 'county'}
LEVELS = {'province': 1, 'city': 2, 'county': 3, 'township': 4}
SERVICE_BASE = 'https://www.gdzwfw.gov.cn/'
NOTICE = '行政名录完整性、来源登记/检查、公开政策研究是独立维度；来源不是政策覆盖，source_count=0表示本次尚未发现来源，不表示没有政策。政务服务目录不是法定区划名册或独立乡镇政策库。'
# Public builds never bind an operator's existing business results.
POLICY_IDS = ()


def read_json(path, default=None):
    if not path.exists():
        if default is not None:
            return copy.deepcopy(default)
        raise FileNotFoundError(path)
    return json.loads(path.read_text(encoding='utf-8-sig'))


def digest_bytes(raw):
    return hashlib.sha256(raw).hexdigest()


def digest_file(path):
    return digest_bytes(path.read_bytes())


def dump_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def unique(items):
    result = []
    seen = set()
    for item in items:
        key = json.dumps(item, ensure_ascii=False, sort_keys=True)
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def stable_id(prefix, *parts):
    material = json.dumps(parts, ensure_ascii=False, separators=(',', ':'))
    return prefix + '-' + digest_bytes(material.encode('utf-8'))[:16]


def valid_url(value):
    if not isinstance(value, str):
        return False
    p = urllib.parse.urlsplit(value)
    return p.scheme in ('http', 'https') and bool(p.netloc) and not p.username and not p.password


def observed_service_url(raw):
    raw = str(raw or '').strip()
    if not raw:
        return None
    if raw.startswith('//'):
        value = 'https:' + raw
    else:
        value = urllib.parse.urljoin(SERVICE_BASE, raw)
    return value if valid_url(value) else None


def clean(value):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', str(value or ''))).strip('·•,，;；')


def town_short(value):
    # Suffix normalization is a MATCH key, never a change of official literal name.
    value = clean(value)
    value = re.sub(r'(街道办事处|镇人民政府|乡人民政府|街道办|人民政府|办事处)$', '', value)
    return re.sub(r'(民族乡|街道|街|镇|乡)$', '', value)


def county_kind(node):
    if node.get('kind') != 'county_node':
        return KINDS.get(node['kind'], node['kind'])
    name = node['name']
    if name.endswith('自治县'):
        return 'autonomous_county'
    if name.endswith('区'):
        return 'district'
    if name.endswith('市'):
        return 'county_city'
    if name.endswith('县'):
        return 'county'
    raise ValueError('Cannot infer county kind: ' + name)


def counts(nodes):
    result = {k: 0 for k in COUNT_KEYS}
    result['non_admin'] = 0
    for n in nodes:
        if not n['is_administrative']:
            result['non_admin'] += 1
            continue
        level = n['level']
        result[{1: 'province', 2: 'city', 3: 'county', 4: 'township'}[level]] += 1
        if level == 4:
            key = 'rural_township' if n['kind'] == 'township' else n['kind']
            result[key] += 1
    return result


def delta(expected, actual):
    return {'missing': {k: max(0, expected[k] - actual[k]) for k in expected},
            'excess': {k: max(0, actual[k] - expected[k]) for k in expected}}


def evidence(url, title, sha=None, as_of=None, locator=None):
    if not valid_url(url):
        raise ValueError('Evidence must keep a real archived URL: ' + str(url))
    return {'url': url, 'title': title, 'sha256': sha, 'as_of': as_of, 'locator': locator}


def max_date(values):
    values = [str(v) for v in values if v]
    return max(values, key=lambda s: dt.datetime.fromisoformat(s.replace('Z', '+00:00'))) if values else None


def annual_inputs():
    official = DATA / 'raw-official'
    baseline = read_json(official / 'official-2024-topology.json')
    summary = read_json(official / 'official-2025-summary.json')
    metas = []
    for path in sorted(official.glob('*.meta.json')):
        value = read_json(path)
        if value.get('sha256') and value.get('url'):
            metas.append(value)
    meta_sha = {m['sha256']: m for m in metas}
    index = read_json(official / 'smzt-2024-index.meta.json')
    return baseline, summary, meta_sha, index


def make_official_nodes(baseline, year, index):
    result = []
    ids = {}
    raw_by_id = {}
    for raw in baseline['nodes']:
        level = LEVELS[raw['level']]
        kind = county_kind(raw)
        parent = ids.get(raw.get('parentId'))
        if raw.get('parentId') and not parent:
            raise ValueError('Baseline is not parent-first: ' + raw['id'])
        area_id = stable_id('gd' + str(year), raw['name'], parent, kind)
        ids[raw['id']] = area_id
        raw_by_id[area_id] = raw
        city = raw.get('cityName') or (raw['name'] if level == 2 else None)
        county = raw['name'] if level == 3 else (raw.get('parentName') if level == 4 and raw.get('parentLevel') == 'county' else None)
        url = raw.get('sourceBodyUrl') or raw.get('sourceUrl') or index['url']
        sha = raw.get('sourceBodySha256') or index['sha256']
        raw_name = raw.get('rawName')
        locator = '2024年度表；' + (city or '广东省')
        if raw.get('sourceRowIndex') is not None:
            locator += '；表行索引(原解析器)=' + str(raw['sourceRowIndex'])
        if raw.get('sourceCategory'):
            locator += '；分类=' + raw['sourceCategory']
        if raw_name:
            locator += '；rawName=' + raw_name + '；规范后缀全名=' + raw['name']
        node = {'area_id': area_id, 'parent_id': parent, 'name': raw['name'], 'level': level,
                'kind': kind, 'is_administrative': True, 'city_name': city, 'county_name': county,
                'service_code': None, 'aliases': [raw_name] if raw_name and raw_name != raw['name'] else [],
                'verification': 'official_annual', 'evidence': [evidence(url, '广东省民政厅2024年度行政区划：' + (city or '广东省'), sha, '2024-12-31', locator)], 'gaps': []}
        if raw['name'] == '鲘溪乡' and city == '揭阳市':
            node['gaps'].append('保留省民政2024表原字鲘溪乡；与本级后溪乡的拼写差异尚待可归档官方正文核验，未擅改法定名称。')
        result.append(node)
    return result, raw_by_id


def expected_annual(baseline):
    c = baseline['coverage']
    t = c['townshipTypes']
    return {'province': c['province'], 'city': c['city'], 'county': c['county'], 'township': c['township'],
            'town': t.get('town', 0), 'rural_township': t.get('township', 0), 'ethnic_township': t.get('ethnic_township', 0), 'street': t.get('street', 0)}


def expected_summary(summary):
    c, t = summary['counts'], summary['counts']['township']
    return {'province': c['province'], 'city': c['city'], 'county': c['county'], 'township': t['total'],
            'town': t['town'], 'rural_township': t['township'], 'ethnic_township': t['ethnicTownship'], 'street': t['street']}


def city_expected(nodes, baseline, summary, historical):
    output = {}
    annual = {c['cityName']: c for c in baseline['coverage']['cityCounts']}
    current = {c['name']: c for c in summary['cities']}
    for node in nodes:
        if node['level'] != 2 or not node['is_administrative']:
            continue
        if historical:
            raw = annual[node['name']]
            t = raw['townshipCounts']
            value = {'county': raw['countyCount'], 'township': raw['total'], 'town': t.get('town', 0),
                     'rural_township': t.get('township', 0), 'ethnic_township': t.get('ethnic_township', 0), 'street': t.get('street', 0)}
        else:
            raw = current[node['name']]
            t = raw['townshipCounts']
            value = {'county': len(raw['countyNames']), 'township': t['total'], 'town': t['town'],
                     'rural_township': t['township'], 'ethnic_township': t['ethnicTownship'], 'street': t['street']}
        output[node['name']] = value
        output[node['area_id']] = copy.deepcopy(value)
    return output


def changes_for_observation(nodes, cutoff):
    path = DATA / 'change-evidence' / 'changes.json'
    payload = read_json(path, default=[])
    raw_changes = payload if isinstance(payload, list) else payload.get('changes', [])
    ledger = []
    for raw in raw_changes:
        city = raw.get('cityName') or raw.get('city')
        parent_name = raw.get('parentName') or raw.get('county')
        removals, additions = raw.get('remove', []), raw.get('add', [])
        retained = raw.get('retained', [])
        row = {'city': city, 'parent': parent_name, 'status': raw.get('status'), 'remove': removals, 'add': additions,
               'retained': retained, 'effective_on': raw.get('effective_on'), 'published_on': raw.get('published_on'),
               'source_url': raw.get('source_url'), 'sha256': raw.get('sha256'), 'fetched_at': raw.get('fetched_at'),
               'applied': False, 'gaps': list(raw.get('gaps', []))}
        status = raw.get('status')
        observed_date = raw.get('effective_on') or raw.get('published_on')
        sufficient = status == 'enacted' and valid_url(raw.get('source_url')) and bool(re.fullmatch(r'[a-fA-F0-9]{64}', raw.get('sha256') or '')) and bool(raw.get('title')) and bool(raw.get('fetched_at'))
        if not sufficient or not observed_date or str(observed_date)[:10] > cutoff:
            row['gaps'].append('未应用：仅已归档正式实施正文且日期不晚于观察截止的变更可进入观察名录。')
            ledger.append(row)
            continue
        parents = [n for n in nodes if n['is_administrative'] and n['city_name'] == city and n['name'] == parent_name and n['level'] in (2, 3)]
        if len(parents) != 1:
            row['gaps'].append('未应用：无法唯一定位法定父节点。')
            ledger.append(row)
            continue
        parent = parents[0]
        children = [n for n in nodes if n['parent_id'] == parent['area_id'] and n['is_administrative']]
        missing = [name for name in removals + retained if not any(n['name'] == name for n in children)]
        if missing:
            row['gaps'].append('未应用：基线未唯一找到变更对象：' + '、'.join(missing))
            ledger.append(row)
            continue
        quote = str(raw.get('quote') or '')
        ev = evidence(raw['source_url'], raw['title'], raw['sha256'], str(observed_date)[:10],
                      '正式实施变更；published_on=' + str(raw.get('published_on')) + '；effective_on=' + str(raw.get('effective_on')) + '；' + quote)
        old_by_name = {n['name']: n for n in children}
        nodes[:] = [n for n in nodes if not (n['parent_id'] == parent['area_id'] and n['name'] in removals and n['is_administrative'])]
        for item in additions:
            name = item['name'] if isinstance(item, dict) else item
            kind = item.get('kind', raw.get('kind')) if isinstance(item, dict) else raw.get('kind')
            kind = {'镇': 'town', '街道': 'street', '乡': 'township'}.get(kind, kind)
            if kind not in TOWN_KINDS:
                kind = 'street' if name.endswith('街道') else ('town' if name.endswith('镇') else ('township' if name.endswith('乡') else kind))
            if kind not in TOWN_KINDS:
                raise ValueError('Unsupported change kind: ' + str(kind))
            existing = next((n for n in nodes if n['parent_id'] == parent['area_id'] and n['name'] == name and n['is_administrative']), None)
            if existing is None:
                existing = copy.deepcopy(old_by_name.get(name)) if name in old_by_name else None
                if existing is None:
                    existing = {'area_id': stable_id('gd2026', name, parent['area_id'], kind), 'parent_id': parent['area_id'],
                                'name': name, 'level': 4, 'kind': kind, 'is_administrative': True, 'city_name': city,
                                'county_name': parent_name if parent['level'] == 3 else None, 'service_code': None,
                                'aliases': [], 'verification': 'official_change_reconciled', 'evidence': [], 'gaps': []}
                nodes.append(existing)
            existing['verification'] = 'official_change_reconciled'
            existing['evidence'] = unique(existing['evidence'] + [ev])
            existing['gaps'].append('名称按正式实施公告归并；未恢复公告中村界/界线几何，历史同名节点不代表边界不变。')
        for name in retained:
            node = next(n for n in nodes if n['parent_id'] == parent['area_id'] and n['name'] == name and n['is_administrative'])
            node['verification'] = 'official_change_reconciled'
            node['evidence'] = unique(node['evidence'] + [ev])
        parent['evidence'] = unique(parent['evidence'] + [ev])
        if not raw.get('effective_on'):
            row['gaps'].append('精确生效日期未载；只按正式已实施公告发布日期之前已观察到的状态纳入，不能反推2025年末。')
        row['applied'] = True
        ledger.append(row)
    return ledger


def service_records():
    records = []
    for path in sorted((DATA / 'raw-service-directory').glob('*.json')):
        if not re.fullmatch(r'[0-9]+', path.stem):
            continue
        record = read_json(path)
        if not isinstance(record.get('data', {}).get('hall'), list):
            continue
        record['_path'] = str(path.relative_to(ROOT)).replace('\\', '/')
        records.append(record)
    return records


def service_entities(records):
    entities = {}
    for record in records:
        for index, raw in enumerate(record['data']['hall']):
            code = str(raw.get('ORGAREACODE') or '').strip()
            if not code:
                continue
            entry = entities.setdefault(code, {'code': code, 'observations': []})
            entry['observations'].append({'record': record, 'index': index, 'raw': raw})
    return entities


def service_evidence(observation):
    record, raw = observation['record'], observation['raw']
    locator = 'POST regCode=' + str(record['requested_code']) + '; data.hall[' + str(observation['index']) + ']'
    for key in ('ORGAREACODE', 'ORGUPAREACODE', 'ORGSNAME', 'ORGNAME', 'ORGTYPE', 'SITES_URL'):
        locator += '; ' + key + '=' + str(raw.get(key) or '')
    locator += '; fetched_at=' + record['fetched_at'] + '; directory only, not legal register'
    return evidence(record['source_url'], '广东政务服务网官方分厅目录（观察而非法定区划）', record.get('sha256'), record['fetched_at'][:10], locator)


def entity_names(entity, city=None, county=None):
    names = []
    for observation in entity['observations']:
        raw = observation['raw']
        for key in ('ORGSNAME', 'ORGNAME'):
            name = clean(raw.get(key))
            if not name:
                continue
            names.append(name)
            trimmed = name
            for prefix in ('广东省', city, county):
                if prefix and trimmed.startswith(prefix):
                    trimmed = trimmed[len(prefix):]
            names.append(trimmed)
            # Parentheses explicitly carry an observed alternative label, not a guessed alias.
            names += re.findall(r'[(]([^()]+)[)]', name)
    return set(filter(None, names))


def legal_match(entity, nodes, parent, city_name, level):
    legal = [n for n in nodes if n['is_administrative'] and n['level'] == level]
    county = parent['name'] if parent and parent['level'] == 3 else None
    names = entity_names(entity, city_name, county)
    if level in (2, 3):
        candidates = [n for n in legal if clean(n['name']) in names and (level == 2 or n['city_name'] == city_name)]
        if parent:
            candidates = [n for n in candidates if n['parent_id'] == parent['area_id']]
        return (candidates[0], 'official_full_name_parent') if len(candidates) == 1 else (None, 'unmatched_or_ambiguous')
    legal = [n for n in legal if n['city_name'] == city_name]
    def matches(n):
        aliases = set(clean(x) for x in [n['name']] + n['aliases'])
        if aliases.intersection(names):
            return True
        return bool(set(town_short(x) for x in aliases).intersection(town_short(x) for x in names))
    same_parent = [n for n in legal if parent and n['parent_id'] == parent['area_id'] and matches(n)]
    if len(same_parent) == 1:
        return same_parent[0], 'same_legal_parent_name_or_raw_alias'
    if len(same_parent) > 1:
        return None, 'ambiguous_under_legal_parent'
    fallback = [n for n in legal if matches(n)]
    if len(fallback) == 1:
        return fallback[0], 'same_city_unique_management_parent_mismatch'
    return None, 'unmatched_or_ambiguous'


def add_source(sources, source):
    # Identity is exactly URL + area association; do not count a shared URL twice per area.
    source['source_id'] = stable_id('gdsrc', source['url'], source['area_id'])
    key = source['source_id']
    if key not in sources:
        sources[key] = source
        return
    old = sources[key]
    old['gaps'] = unique(old['gaps'] + source['gaps'])
    if old['kind'] != source['kind']:
        old['gaps'] = unique(old['gaps'] + ['同一URL/area另被标注为' + source['kind'] + '；去重保存一次，不重复计政策库。'])
    rank = {'unavailable': 0, 'unmatched': 1, 'official_link_observed': 2, 'http_checked': 3}
    if rank[source['check_status']] > rank[old['check_status']]:
        for field in ('check_status', 'http_status', 'title', 'checked_at'):
            old[field] = source[field]
    if old['service_code'] != source['service_code'] and source['service_code'] is not None:
        old['gaps'] = unique(old['gaps'] + ['同一来源URL对应多个服务代码；主service_code未乱选。'])
        old['service_code'] = None


def attach_services(nodes, records, sources, historical=False):
    entities = service_entities(records)
    root = next(n for n in nodes if n['is_administrative'] and n['level'] == 1)
    code_node = {'440000': root}
    choices = collections.defaultdict(set)
    matches = []
    candidate_rows = []
    pending = dict(entities)
    # Known province code is an API request key, not an invented civil-affairs code.
    choices[root['area_id']].add('440000')
    root_record = next((r for r in records if r['requested_code'] == '440000'), None)
    if root_record:
        root['evidence'].append(evidence(root_record['source_url'], '广东政务服务目录省级请求键', root_record['sha256'], root_record['fetched_at'][:10], 'POST regCode=440000; fetched_at=' + root_record['fetched_at']))
    for _ in range(5):
        progressed = False
        for code, entity in list(pending.items()):
            ob = entity['observations'][0]
            raw, rec = ob['raw'], ob['record']
            parent_code = str(raw.get('ORGUPAREACODE') or rec['requested_code'])
            parent = code_node.get(parent_code)
            if parent is None:
                continue
            city_name = raw.get('city') or (parent['name'] if parent['level'] == 2 else parent.get('city_name'))
            if parent['level'] == 1:
                level = 2
            elif parent['level'] == 2:
                level = 4 if ('镇街' in str(raw.get('ORGTYPE')) or len(code) > 6) else 3
            else:
                level = 4
            matched, method = legal_match(entity, nodes, parent, city_name, level)
            if matched:
                code_node[code] = matched
                choices[matched['area_id']].add(code)
                for observation in entity['observations']:
                    ev = service_evidence(observation)
                    matched['evidence'] = unique(matched['evidence'] + [ev])
                if method == 'same_city_unique_management_parent_mismatch':
                    mismatch = '服务目录管理父级为' + parent['name'] + '（code=' + parent_code + '），法定父级保持' + str(matched['county_name'] or matched['city_name']) + '；仅同市唯一名称匹配，不改legal parent。'
                    matched['gaps'] = unique(matched['gaps'] + [mismatch])
                matches.append({'service_code': code, 'area_id': matched['area_id'], 'name': matched['name'], 'city': matched['city_name'],
                                'management_parent_code': parent_code, 'management_parent_name': parent['name'], 'legal_parent_id': matched['parent_id'], 'method': method})
            else:
                name = clean(raw.get('ORGSNAME') or raw.get('ORGNAME'))
                if not name:
                    name = '未具名服务单位-' + code
                candidate_id = stable_id('gdsvc2024' if historical else 'gdsvc2026', name, parent['area_id'], code)
                if parent['level'] >= level:
                    raise ValueError('Cannot parent service candidate at same/higher level: ' + code)
                node = {'area_id': candidate_id, 'parent_id': parent['area_id'], 'name': name, 'level': level,
                        'kind': 'service_unit', 'is_administrative': False, 'city_name': city_name,
                        'county_name': parent['name'] if parent['level'] == 3 and parent['is_administrative'] else parent.get('county_name'),
                        'service_code': code, 'aliases': sorted(entity_names(entity) - {name}), 'verification': 'service_observed',
                        'evidence': unique([service_evidence(o) for o in entity['observations']]),
                        'gaps': ['官方服务API真实出现但未唯一匹配本版法定行政名录；可能为功能/管理区域、旧名、版本差异或名称歧义，未核为法定行政单位，不计法定分母。']}
                if historical:
                    node['gaps'].append('服务目录采集于2026；该非行政观察节点不是2024年末法定快照成员。')
                nodes.append(node)
                code_node[code] = node
                choices[candidate_id].add(code)
                candidate_rows.append({'service_code': code, 'area_id': candidate_id, 'name': name, 'city': city_name, 'parent': parent['name'], 'reason': method})
            del pending[code]
            progressed = True
        if not progressed:
            break
    for code, entity in pending.items():
        # Preserve unresolved row as a non-admin candidate under its known city/root,
        # with the missing management parent explicit rather than inventing legal ancestry.
        raw = entity['observations'][0]['raw']
        city_name = raw.get('city')
        city = next((n for n in nodes if n['level'] == 2 and n['is_administrative'] and n['name'] == city_name), root)
        name = clean(raw.get('ORGSNAME') or raw.get('ORGNAME')) or '未具名服务单位-' + code
        level = 4 if len(code) > 6 else 3
        node = {'area_id': stable_id('gdsvc2024' if historical else 'gdsvc2026', name, city['area_id'], code), 'parent_id': city['area_id'],
                'name': name, 'level': level, 'kind': 'service_unit', 'is_administrative': False, 'city_name': city_name,
                'county_name': None, 'service_code': code, 'aliases': [], 'verification': 'candidate',
                'evidence': unique([service_evidence(o) for o in entity['observations']]),
                'gaps': ['服务目录管理父级未解析，临时附于已知市/省候选分支；不是法定parent，不计行政分母。']}
        nodes.append(node)
        code_node[code] = node
        choices[node['area_id']].add(code)
        candidate_rows.append({'service_code': code, 'area_id': node['area_id'], 'name': name, 'city': city_name, 'parent': city['name'], 'reason': 'unresolved_management_parent'})
    by_id = {n['area_id']: n for n in nodes}
    conflicts = []
    for area, codes in choices.items():
        node = by_id[area]
        if len(codes) == 1:
            node['service_code'] = next(iter(codes))
        else:
            node['service_code'] = None
            msg = '多个不同服务代码匹配同一行政名称，service_code留空而非任挑：' + ','.join(sorted(codes))
            node['gaps'] = unique(node['gaps'] + [msg])
            conflicts.append({'area_id': area, 'name': node['name'], 'codes': sorted(codes)})
    missing_codes = []
    for n in nodes:
        if n['is_administrative'] and not n['service_code']:
            missing_codes.append({'area_id': n['area_id'], 'name': n['name'], 'city': n['city_name'], 'county': n['county_name']})
            if not choices.get(n['area_id']):
                n['gaps'].append('本次服务目录尚未唯一匹配该法定节点；未编造服务代码或网页入口。')
    for code, entity in entities.items():
        node = code_node.get(code)
        for ob in entity['observations']:
            raw, rec = ob['raw'], ob['record']
            url = observed_service_url(raw.get('SITES_URL'))
            if not url:
                if node:
                    node['gaps'] = unique(node['gaps'] + ['官方目录该行SITES_URL缺失或非HTTP(S)，未猜测网页根地址。'])
                continue
            gaps = ['链接由官方服务目录提供；API成功只证明该链接被目录列出，未独立HTTP验证目标页，不代表独立政策库。',
                    '原目录ORGSNAME=' + str(raw.get('ORGSNAME') or '') + '；ORGNAME=' + str(raw.get('ORGNAME') or '') + '；管理父级code=' + str(raw.get('ORGUPAREACODE') or '')]
            if historical:
                gaps.append('这是2026采集的服务入口覆盖层，不是2024历史时点的网站可用性证明。')
            add_source(sources, {'source_id': '', 'area_id': node['area_id'] if node else None, 'name': str(raw.get('ORGSNAME') or raw.get('ORGNAME') or code),
                                'kind': 'service_directory', 'url': url, 'discovered_from': rec['source_url'],
                                'check_status': 'official_link_observed', 'http_status': None, 'title': None, 'checked_at': rec['fetched_at'],
                                'service_code': code, 'gaps': gaps})
    # Root request is itself archived provenance for code 440000. Do not invent a homepage.
    if root_record:
        add_source(sources, {'source_id': '', 'area_id': root['area_id'], 'name': '广东省服务目录API（POST regCode=440000）',
                            'kind': 'service_directory', 'url': root_record['source_url'], 'discovered_from': root_record['source_url'],
                            'check_status': 'http_checked', 'http_status': root_record.get('http_status'), 'title': '广东政务服务分厅目录API',
                            'checked_at': root_record['fetched_at'], 'service_code': '440000',
                            'gaps': ['此HTTP检查仅为目录API请求，不是任何分厅网页/政策库的可用性验证；服务代码不是民政行政代码。']})
    return {'unique_entities': len(entities), 'matched_legal_entities': len(matches), 'service_candidates': candidate_rows,
            'management_parent_mismatches': [m for m in matches if m['method'] == 'same_city_unique_management_parent_mismatch'],
            'service_code_conflicts': conflicts, 'administrative_without_unique_service_code': missing_codes,
            'matches': matches}


def match_government_row(row, nodes):
    city, name = clean(row.get('city')), clean(row.get('name'))
    level = {'province': 1, 'city': 2, 'county': 3, 'township': 4}.get(row.get('level'))
    kind = row.get('kind')
    if kind == 'department_home' or row.get('slot_eligible') is False or row.get('scope') in ('departmental', 'external_official_reference') or row.get('owner_scope') in ('departmental_reference', 'external_department', 'external_official_reference'):
        return None, '部门引用不作为所附城市政府主站/本地政策来源；保留未映射。'
    legal = [n for n in nodes if n['is_administrative'] and n['level'] == level and (level == 1 or n['city_name'] == city)]
    candidates = [n for n in legal if clean(n['name']) == name]
    parent = clean(row.get('parent_county') or row.get('parent_name') or row.get('county'))
    if level == 4:
        if not parent:
            return None, '乡镇来源缺可核parent，未仅凭同市短名冒配。'
        candidates = [n for n in candidates if clean(n['county_name'] or n['city_name']) == parent]
        if not candidates:
            candidates = [n for n in legal if clean(n['county_name'] or n['city_name']) == parent and town_short(n['name']) == town_short(name)]
    elif level == 3 and parent and parent != city:
        return None, '县级来源声明parent与city不一致，待人工核验。'
    identity = str(row.get('identity_check') or '')
    if any(word in identity for word in ('mismatch', 'wrong_identity', 'unverified_identity')):
        return None, 'HTTP响应地区身份未匹配：' + identity
    return (candidates[0], None) if len(candidates) == 1 else (None, '未按官方全名+同市/法定父级唯一匹配；保留来源行，不推断为行政单位。')


def attach_government_sources(nodes, sources):
    path = DATA / 'source-discovery' / 'sources-rows.json'
    rows = read_json(path, default=[])
    audits = []
    kinds = {'home': 'government_home', 'township_home': 'government_home', 'department_home': 'government_home',
             'county_directory': 'govinfo', 'township_directory': 'township_directory', 'govinfo': 'govinfo', 'policy_catalog': 'policy_catalog'}
    for index, row in enumerate(rows):
        url, discovered = row.get('url'), row.get('discovered_from')
        if not valid_url(url) or not valid_url(discovered):
            audits.append({'row': index, 'name': row.get('name'), 'url': url, 'area_id': None, 'reason': '原来源URL/发现URL不是HTTP(S)，不合契约，保留审计未造URL。'})
            continue
        node, reason = match_government_row(row, nodes)
        raw_status, http = str(row.get('check_status') or ''), row.get('http_status')
        if (isinstance(http, int) and http != 200) or raw_status in ('fetch_failed', 'challenge_or_error_page', 'http_error'):
            status = 'unavailable'
        elif http == 200 and row.get('checked_at') and (row.get('raw_path') or raw_status.startswith('http_')):
            status = 'http_checked' if node else 'unmatched'
        elif reason:
            status = 'unmatched'
        else:
            status = 'official_link_observed'
        gaps = ['原发现分类=' + str(row.get('kind')) + '；原检查状态=' + raw_status + '；网页入口登记/HTTP检查不等于政策内容研究完成。']
        if reason:
            gaps.append(reason)
        if raw_status == 'unchecked':
            gaps.append('仅从官方页面发现链接，尚未独立抓取目标页。')
        if row.get('shared_source'):
            gaps.append('父级共享目录/栏目，不能声称独立镇级政策库。')
        if row.get('kind') in ('county_directory', 'township_directory'):
            gaps.append('这是行政/镇街目录入口，不是该层级独立政策库。')
        source = {'source_id': '', 'area_id': node['area_id'] if node else None, 'name': str(row.get('label') or row.get('name') or '官方来源'),
                  'kind': kinds.get(row.get('kind'), 'govinfo'), 'url': url, 'discovered_from': discovered,
                  'check_status': status, 'http_status': http if isinstance(http, int) and 100 <= http <= 599 else None,
                  'title': row.get('title'), 'checked_at': row.get('checked_at'), 'service_code': None, 'gaps': gaps}
        add_source(sources, source)
        audits.append({'row': index, 'name': row.get('name'), 'city': row.get('city'), 'parent': row.get('parent_county') or row.get('parent_name'),
                       'url': url, 'raw_kind': row.get('kind'), 'raw_status': raw_status, 'area_id': source['area_id'],
                       'source_id': source['source_id'], 'mapped_status': status, 'reason': reason})
    return {'input_rows': len(rows), 'input_sha256': digest_file(path) if path.exists() else None, 'row_audit': audits,
            'unmapped_rows': sum(a.get('area_id') is None for a in audits), 'excluded_invalid_url_rows': sum('不合契约' in str(a.get('reason')) for a in audits)}


def validate_structure(dataset):
    nodes = dataset['nodes']
    by_id = {n['area_id']: n for n in nodes}
    if len(by_id) != len(nodes):
        raise ValueError('Duplicate area IDs')
    codes = [n['service_code'] for n in nodes if n['service_code']]
    if len(codes) != len(set(codes)):
        raise ValueError('Duplicate service codes')
    for n in nodes:
        if not n['area_id'].isascii():
            raise ValueError('Non-ASCII internal ID')
        if n['parent_id']:
            parent = by_id.get(n['parent_id'])
            if not parent or parent['level'] >= n['level']:
                raise ValueError('Orphan/reversed parent: ' + n['area_id'])
            if n['is_administrative']:
                direct = n['level'] == 4 and parent['level'] == 2 and parent['name'] in ('东莞市', '中山市')
                if not parent['is_administrative'] or not (n['level'] == parent['level'] + 1 or direct):
                    raise ValueError('Illegal administrative parent')
        elif n['level'] != 1:
            raise ValueError('Only province may have null parent')
        if n['is_administrative'] and not n['evidence']:
            raise ValueError('Missing official evidence')
        for ev in n['evidence']:
            if not valid_url(ev['url']):
                raise ValueError('Bad evidence URL')
    sources = dataset['sources']
    if len({s['source_id'] for s in sources}) != len(sources):
        raise ValueError('Duplicate source IDs')
    for s in sources:
        if s['area_id'] and s['area_id'] not in by_id:
            raise ValueError('Unresolved source area')
        if s['check_status'] == 'http_checked' and (s['http_status'] != 200 or not s['checked_at']):
            raise ValueError('False HTTP check claim')
    # Each stored node service_code has its own matched source row/evidence.
    for n in nodes:
        if n['service_code'] and not any(s['area_id'] == n['area_id'] and s['service_code'] == n['service_code'] for s in sources):
            ev_ok = any(('ORGAREACODE=' + n['service_code']) in (e['locator'] or '') for e in n['evidence'])
            if not ev_ok:
                raise ValueError('Service code without own provenance: ' + n['name'])
    actual = counts(nodes)
    if actual['province'] != 1:
        raise ValueError('Expected one legal province root')
    if dataset['status'] == 'reconciled':
        if any(actual[k] != dataset['expected'][k] for k in COUNT_KEYS):
            raise ValueError('False reconciled totals')
        for c in dataset['summary']['cities']:
            if any(c['actual'][k] != v for k, v in c['expected'].items()):
                raise ValueError('False reconciled city totals')
    return {'valid_structure': True, 'ascii_internal_ids': True, 'official_code_invented': False, 'service_code_provenance_checked': True,
            'unique_service_codes': True, 'legal_parent_preserved': True, 'counts': actual}


def finish_summary(dataset, city_map, services, government, ledger, input_hashes):
    nodes = dataset['nodes']
    actual = counts(nodes)
    sources = dataset['sources']
    city_rows = []
    for city in [n for n in nodes if n['is_administrative'] and n['level'] == 2]:
        children = [n for n in nodes if n['city_name'] == city['name'] and n['level'] != 2]
        observed = counts(children)
        expected = city_map[city['name']]
        difference = delta(expected, observed)
        city_rows.append({'area_id': city['area_id'], 'name': city['name'], 'expected': expected, 'actual': observed,
                          'missing_by_level': difference['missing'], 'excess_by_level': difference['excess'],
                          'exact_reference_counts': not any(difference['missing'].values()) and not any(difference['excess'].values())})
    source_by_area = collections.Counter(s['area_id'] for s in sources if s['area_id'])
    source_kinds = collections.Counter(s['kind'] for s in sources)
    checked = collections.Counter(s['check_status'] for s in sources)
    by_level = {}
    for level in (1, 2, 3, 4):
        group = [n for n in nodes if n['is_administrative'] and n['level'] == level]
        by_level[str(level)] = {'administrative_nodes': len(group), 'nodes_with_registered_sources': sum(n['area_id'] in source_by_area for n in group),
                                'nodes_without_registered_sources': sum(n['area_id'] not in source_by_area for n in group)}
    d = delta(dataset['expected'], actual)
    dataset['summary'] = {'registry_dimension': 'official_annual_historical' if dataset['as_of'] == '2024-12-31' else 'observed_reconciliation_not_certified_current_legal_register',
                          'current_legal_status_guaranteed': False, 'expected_reference_as_of': '2024-12-31' if dataset['as_of'] == '2024-12-31' else '2025-12-31',
                          'counts': actual, 'missing_by_level': d['missing'], 'excess_by_level': d['excess'],
                          'city_expected': city_map, 'cities': city_rows,
                          'county_kind_counts': dict(collections.Counter(n['kind'] for n in nodes if n['is_administrative'] and n['level'] == 3)),
                          'source_coverage': {'source_count': len(sources), 'nodes_with_sources': len(source_by_area), 'by_kind': dict(source_kinds), 'by_check_status': dict(checked),
                                              'unmatched_sources': sum(s['area_id'] is None for s in sources), 'administrative_by_level': by_level,
                                              'service_directory_target_http_checks': 0, 'notice': NOTICE},
                          'service_directory': {k: v for k, v in services.items() if k not in ('matches', 'service_candidates')},
                          'government_source_discovery': {k: v for k, v in government.items() if k != 'row_audit'},
                          'change_ledger': ledger, 'input_sha256': input_hashes,
                          'research_coverage': {'mapped_existing_publications': len(POLICY_IDS), 'mapped_policy_items': len(POLICY_IDS), 'research_context_areas': 1 if POLICY_IDS else 0,
                                                'local_policy_items': 0, 'national_items_as_local': 0, 'county_township_propagated_links': 0,
                                                'policy_research_complete': False, 'notice': NOTICE}}
    return city_rows


def build_dataset(baseline, annual_summary, meta_sha, index, records, historical, cutoff):
    year = 2024 if historical else 2026
    nodes, raw_by_id = make_official_nodes(baseline, year, index)
    ledger = [] if historical else changes_for_observation(nodes, cutoff)
    sources = {}
    services = attach_services(nodes, records, sources, historical)
    government = attach_government_sources(nodes, sources)
    expected = expected_annual(baseline) if historical else expected_summary(annual_summary)
    reference = index if historical else annual_summary['source']
    main_url = reference['url']
    raw_sha = reference['sha256']
    table_url = main_url if historical else reference['imageUrl']
    official_fetched = []
    for n in nodes:
        for ev in n['evidence']:
            meta = meta_sha.get(ev['sha256'])
            if meta:
                official_fetched.append(meta.get('fetched_at'))
    times = official_fetched + [r.get('fetched_at') for r in records] + [a.get('fetched_at') for a in ledger] + [s.get('checked_at') for s in sources.values()]
    times += [annual_summary['source'].get('fetched_at')] if not historical else [index['fetched_at']]
    gaps = [NOTICE, '未进行对所有县镇政策正文的穷尽研究；公开构建只增加可追溯名录/入口，不包含任何部署实例的业务研究结果或公开关系。',
            '省民政原表无行政代码；area_id为内部ASCII稳定ID，service_code仅官方服务目录代码，不冒称民政行政区划代码。',
            '2026采集的网站入口与服务目录是独立覆盖层，不能反推2024/2025时点网站状态；父级共享目录不等于独立镇政策库。']
    if historical:
        gaps.append('reconciled仅指2024-12-31历史法定名录及逐市类型数量校核，不保证2026当前法律状态/政策研究全覆盖。')
    else:
        gaps += ['这是截至' + cutoff + '归档证据的观察名录，不是2025年度完整乡镇逐名名册，也未穷尽2026全部调整；即使数量恰为1609仍保持partial。',
                 'expected和city_expected引用2025-12-31年度统计（21市/122县级/1609乡级）；实际名单叠加2026封开实施公告，参考分母与观察名单时点不同，不能据此声称2025全名单reconciled。',
                 '封开正式合并公告网页2026-03发布、正文署名2026-03-09；精确生效日未载，不能倒套2025年末，跨版总量冲突尚待官方解释。',
                 '另纳入四会市2026-03-12正式公告（地豆/罗源合并新地豆）：观察乡级总数1608、镇1109，比2025参考各少1；肇庆市观察103乡级/85镇，对应2025参考104/86。不是缺造一个镇，不得硬凑分母。']
        gaps += [str(c['city']) + '/' + str(c['parent']) + '：' + '；'.join(c['gaps']) for c in ledger if not c['applied']]
    dataset = {'dataset_id': 'gd-2024-annual' if historical else 'gd-2026-observed',
               'name': '广东省2024年度完整行政名录（历史快照）' if historical else '广东县镇观察名录（2024基线+已归档实施变更，非当前全量法律保证）',
               'as_of': '2024-12-31' if historical else cutoff, 'fetched_at': max_date(times),
               'authority': '广东省民政厅年度名录；政府正式实施公告；广东政务服务网及政府门户入口（观察维度独立）',
               'source_url': main_url, 'expected': expected, 'status': 'reconciled' if historical else 'partial',
               'summary': {}, 'evidence': [evidence(table_url, '广东省民政厅' + ('2024年度区划目录' if historical else '2025年度行政区划统计总表（仅分母/县级名称）'), raw_sha,
                                             '2024-12-31' if historical else '2025-12-31', '年度官方统计；乡级逐名基线另见各node.evidence')],
               'gaps': gaps, 'nodes': sorted(nodes, key=lambda n: (n['level'], n['city_name'] or '', n['county_name'] or '', n['name'], n['area_id'])),
               'sources': sorted(sources.values(), key=lambda s: s['source_id']), 'policy_links': []}
    guangzhou = next(n for n in nodes if n['is_administrative'] and n['level'] == 2 and n['name'] == '广州市')
    for public_id in POLICY_IDS:
        dataset['policy_links'].append({'public_id': public_id, 'policy_id': 'pub-policy-' + public_id + '-0', 'area_id': guangzhou['area_id'],
                                        'applicability_kind': 'national', 'relation': 'research_context',
                                        'evidence': '手工来自既有存储结果的公开publication/policy索引；国家政策在广州官方转载/附件中进入研究语境，不是广州地方政策，不向县镇扩散；导入端须再次校验真实公开结果仍存在且ID/证据一致。'})
    input_paths = [DATA / 'raw-official' / 'official-2024-topology.json', DATA / 'raw-official' / 'official-2025-summary.json', DATA / 'raw-service-directory' / 'manifest.json']
    if not historical:
        input_paths.append(DATA / 'change-evidence' / 'changes.json')
    input_paths.append(DATA / 'source-discovery' / 'sources-rows.json')
    input_hashes = {str(p.relative_to(ROOT)).replace('\\', '/'): digest_file(p) for p in input_paths if p.exists()}
    city_map = city_expected(nodes, baseline, annual_summary, historical)
    finish_summary(dataset, city_map, services, government, ledger, input_hashes)
    validation = validate_structure(dataset)
    return dataset, {'validation': validation, 'services': services, 'government_sources': government}


def csv_file(path, rows, fields):
    with path.open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for raw in rows:
            row = {k: raw.get(k) for k in fields}
            for k, v in row.items():
                if isinstance(v, (dict, list)):
                    row[k] = json.dumps(v, ensure_ascii=False, separators=(',', ':'))
                elif isinstance(v, str) and v.startswith(('=', '+', '-', '@')):
                    row[k] = "'" + v
            writer.writerow(row)


def self_test():
    assert observed_service_url('//www.gdzwfw.gov.cn?region=440100') == 'https://www.gdzwfw.gov.cn?region=440100'
    assert observed_service_url('/portal/v2/country-hall?region=1') == 'https://www.gdzwfw.gov.cn/portal/v2/country-hall?region=1'
    assert observed_service_url('') is None
    assert observed_service_url('javascript:alert(1)') is None
    assert town_short('北京街道办事处') == '北京'
    assert town_short('长宁镇人民政府') == '长宁'
    assert stable_id('gd2026', '长宁镇', 'parent', 'town').isascii()
    assert stable_id('gd2026', '长宁镇', 'parent', 'town') != stable_id('gd2026', '长宁镇', 'other', 'town')
    print(json.dumps({'self_test': 'passed', 'tests': 8}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--historical-only', action='store_true')
    parser.add_argument('--observed-as-of', default='2026-12-02', help='Observation cutoff, never a certified legal-current guarantee')
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    dt.date.fromisoformat(args.observed_as_of)
    OUT.mkdir(parents=True, exist_ok=True)
    baseline, annual_summary, meta_sha, index = annual_inputs()
    records = service_records()
    datasets, audit = [], {}
    for historical in ([True] if args.historical_only else [True, False]):
        dataset, quality = build_dataset(baseline, annual_summary, meta_sha, index, records, historical, args.observed_as_of)
        name = dataset['dataset_id']
        dump_json(OUT / (name + '.json'), dataset)
        audit[name] = quality
        datasets.append(dataset)
        csv_file(OUT / (name + '-nodes.csv'), dataset['nodes'], ['area_id', 'parent_id', 'name', 'level', 'kind', 'is_administrative', 'city_name', 'county_name', 'service_code', 'aliases', 'verification', 'evidence', 'gaps'])
        csv_file(OUT / (name + '-sources.csv'), dataset['sources'], ['source_id', 'area_id', 'name', 'kind', 'url', 'discovered_from', 'check_status', 'http_status', 'title', 'checked_at', 'service_code', 'gaps'])
        city_rows = []
        for c in dataset['summary']['cities']:
            row = {'name': c['name'], 'area_id': c['area_id'], 'exact_reference_counts': c['exact_reference_counts']}
            for k in ('county', 'township', 'town', 'rural_township', 'ethnic_township', 'street'):
                row['expected_' + k], row['actual_' + k] = c['expected'][k], c['actual'][k]
            city_rows.append(row)
        csv_file(OUT / (name + '-city-counts.csv'), city_rows, list(city_rows[0]))
    summaries = {d['dataset_id']: {'dataset_id': d['dataset_id'], 'as_of': d['as_of'], 'fetched_at': d['fetched_at'], 'status': d['status'],
                                  'expected': d['expected'], 'actual': d['summary']['counts'], 'source_coverage': d['summary']['source_coverage'],
                                  'city_count_checks_exact': sum(c['exact_reference_counts'] for c in d['summary']['cities']),
                                  'city_count_checks_total': len(d['summary']['cities']), 'research_coverage': d['summary']['research_coverage'],
                                  'applied_changes': [c for c in d['summary']['change_ledger'] if c['applied']], 'unapplied_changes': [c for c in d['summary']['change_ledger'] if not c['applied']],
                                  'current_legal_status_guaranteed': False, 'gaps': d['gaps']} for d in datasets}
    summary = {'schema_version': 1, 'generated_at': dt.datetime.now(dt.timezone.utc).isoformat(), 'notice': NOTICE,
               'default_dataset_id': 'gd-2026-observed' if not args.historical_only else 'gd-2024-annual',
               'service_directory_archived_requests': len(records), 'service_directory_failures': read_json(DATA / 'raw-service-directory' / 'manifest.json').get('failed'),
               'datasets': summaries}
    dump_json(OUT / 'summary.json', summary)
    dump_json(OUT / 'data-quality.json', {'notice': NOTICE, 'datasets': audit})
    lines = ['# 广东行政名录与来源登记交付', '', NOTICE, '', '## 统计核验', '', '|数据集|状态|省/市/县级/乡级|镇/乡/民族乡/街道|逐市数量与参考一致|来源记录|', '|---|---|---|---|---|---|']
    for d in datasets:
        s, c = d['summary'], d['summary']['counts']
        lines.append('|' + d['dataset_id'] + '|' + d['status'] + '|' + '/'.join(str(c[k]) for k in ('province', 'city', 'county', 'township')) + '|' + '/'.join(str(c[k]) for k in ('town', 'rural_township', 'ethnic_township', 'street')) + '|' + str(sum(x['exact_reference_counts'] for x in s['cities'])) + '/21|' + str(len(d['sources'])) + '|')
    lines += ['', '## 不可扩大的结论', '', '- 2024 reconciled仅指该年度历史法定名录，不是当前2026全量法律保证。', '- 2026 observed无论计数是否与2025分母相等都保持partial；封开正式公告与2025年末统计的跨版时点冲突不可抹平。', '- 174个目录请求0失败不代表每个目标网页HTTP可达，不代表全县镇政策抓取完成。', '- 未匹配服务单位作为非行政候选保留，不计法定分母，不能一概认作功能区。', '- service_code来自逐行服务目录证据；多个不同代码命中同area则null，不任挑。', '- 公开构建不包含部署实例的研究结果或publication关联；national适用性不自动传播为县镇已研究。', '- fetched_at来自原件真实采集/检查时间；报告generated_at只是本地构建时间。', '', '## 文件', '', '- [summary.json](summary.json)：最终统计与声明。', '- [data-quality.json](data-quality.json)：匹配审计、管理归属差异、候选与服务码歧义。']
    for d in datasets:
        name = d['dataset_id']
        lines += ['- [' + name + '.json](' + name + '.json)：可导入契约数据。', '- [' + name + '-city-counts.csv](' + name + '-city-counts.csv)：逐市精确分型对账。']
    lines += ['', '## 本轮具体限制', '']
    for d in datasets:
        lines += ['### ' + d['dataset_id'], ''] + ['- ' + gap for gap in d['gaps']] + ['']
    (OUT / 'report.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    inventory_paths = [p for p in sorted(OUT.iterdir()) if p.is_file() and p.name not in ('manifest.json', 'guangdong-geography-report.zip')]
    manifest = {'schema_version': 1, 'created_at': summary['generated_at'], 'default_dataset_id': summary['default_dataset_id'],
                'no_network_db_ssh_docker_wsl_used': True,
                'files': [{'name': p.name, 'bytes': p.stat().st_size, 'sha256': digest_file(p)} for p in inventory_paths]}
    dump_json(OUT / 'manifest.json', manifest)
    with zipfile.ZipFile(OUT / 'guangdong-geography-report.zip', 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in inventory_paths + [OUT / 'manifest.json']:
            archive.write(path, arcname=path.name)
    print(json.dumps({'default_dataset_id': summary['default_dataset_id'], 'datasets': {key: {'status': value['status'], 'actual': value['actual'], 'source_count': value['source_coverage']['source_count'], 'city_exact': value['city_count_checks_exact'], 'applied_changes': len(value['applied_changes'])} for key, value in summaries.items()}, 'summary_path': str(OUT / 'summary.json')}, ensure_ascii=True))


if __name__ == '__main__':
    main()
