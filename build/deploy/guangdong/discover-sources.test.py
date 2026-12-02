#!/usr/bin/env python3
"""Offline regression tests for source discovery safety and classification."""
import importlib.util, json, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('collector',Path(__file__).with_name('discover-sources.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class SourceDiscoveryTests(unittest.TestCase):
    def test_literal_official_links_only(self):
        p=m.parse('<a href="/real/">政务公开</a><a href="javascript:window.open(\'https://guessed.gov.cn/\')">政策库</a><a href="https://malicious.example/">政策库</a>','https://www.example.gov.cn/section/')
        r=m.classify_links('某市','city','某市',p,p.base)
        self.assertEqual([(x['kind'],x['sourceURL']) for x in r],[('govinfo','https://www.example.gov.cn/real/')])
    def test_department_not_main(self):
        p=m.parse('<a href="https://czj.example.gov.cn/">市财政局</a>','https://www.example.gov.cn/')
        r=m.classify_links('某市','city','某市',p,p.base)
        self.assertEqual(r[0]['scope'],'departmental');self.assertEqual(r[0]['kind'],'department_home')
    def test_article_not_catalog(self):
        p=m.parse('<a href="/content/post_123.html">财政局</a><a href="/content/post_124.html">镇街政策</a>','https://www.example.gov.cn/')
        self.assertEqual(m.classify_links('某市','city','某市',p,p.base),[])
    def test_city_named_catalog(self):
        p=m.parse('<a href="/gzzcwjk/">广州市政策文件库</a>','https://www.gz.gov.cn/')
        self.assertEqual(m.classify_links('广州市','city','广州市',p,p.base)[0]['kind'],'policy_catalog')
    def test_svg_title_not_page_title(self):
        p=m.parse('<html><title>市政府门户</title><svg><title>新闻图标</title></svg></html>','https://www.example.gov.cn/')
        self.assertEqual(p.title,'市政府门户')
    def test_unchecked_is_distinct(self):
        r=m.candidate('某市','city','某市','govinfo',{'sourceURL':'https://www.example.gov.cn/real/','label':'政府信息公开'},'https://www.example.gov.cn/')
        self.assertEqual(r['check_status'],'unchecked');self.assertIsNone(r['http_status']);self.assertIsNone(r['fetched_at'])
    def test_source_ownership_scope(self):
        self.assertEqual(m.OUT,m.ROOT/'build/data/guangdong/source-discovery')
if __name__=='__main__':unittest.main(verbosity=2)
