#!/usr/bin/env python3
"""Bounded public Guangdong civil-affairs acquisition; never execute page scripts.
Stores exact HTTP entity bytes, not normalized fetched text.
"""
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError
from urllib.parse import urlparse
from datetime import datetime, timezone
import hashlib, json, sys, time, re
from urllib.parse import urljoin
from lxml import html

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2] / "data" / "guangdong" / "raw-official"
ROOT.mkdir(parents=True, exist_ok=True)

def fetch(url, slug, coverage="unassessed"):
    if urlparse(url).scheme != "https" or not (urlparse(url).hostname or "").endswith(".gov.cn"):
        raise ValueError("Only public official HTTPS hosts are permitted")
    suffix = Path(urlparse(url).path).suffix.lower()
    body_path = ROOT / (slug + (suffix if suffix in (".jpg", ".png", ".pdf", ".json") else ".html"))
    meta_path = ROOT / (slug + ".meta.json")
    if body_path.exists() and meta_path.exists():
        m = json.loads(meta_path.read_text(encoding="utf-8"))
        if hashlib.sha256(body_path.read_bytes()).hexdigest() != m["sha256"]:
            raise ValueError("Stored digest mismatch: " + str(body_path))
        return m
    attempts = []
    for attempt in range(2):
        try:
            req = Request(url, headers={"User-Agent":"Guangdong-public-data-registry/1.0 (bounded research fetch)", "Accept-Encoding":"identity"})
            with urlopen(req, timeout=35) as response:
                body = response.read(12 * 1024 * 1024 + 1)
                if len(body) > 12 * 1024 * 1024:
                    raise ValueError("Response exceeds 12 MiB bound")
                meta = {"url":url, "final_url":response.geturl(), "http_status":response.status, "fetched_at":datetime.now(timezone.utc).isoformat(), "sha256":hashlib.sha256(body).hexdigest(), "bytes":len(body), "content_type":response.headers.get("Content-Type"), "headers":dict(response.headers), "body_path":body_path.name, "source_tier":"primary_official", "coverage":coverage, "attempts":attempts}
            body_path.write_bytes(body)
            meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2)+"\n",encoding="utf-8")
            return meta
        except (URLError, HTTPError, TimeoutError) as exc:
            attempts.append({"attempt":attempt+1,"error":str(exc),"at":datetime.now(timezone.utc).isoformat()})
            if attempt == 1:
                (ROOT / (slug+".failure.json")).write_text(json.dumps({"url":url,"attempts":attempts},ensure_ascii=False,indent=2),encoding="utf-8")
                raise
            time.sleep(1)

def acquire_baseline():
    records = []
    for url, slug, coverage in [
        ("https://smzt.gd.gov.cn/qhgk/gsqh/", "smzt-annual-index", "observed annual navigation; newest listed is 2025"),
        ("https://smzt.gd.gov.cn/qhgk/gsqh/2025nd/content/post_4849400.html", "smzt-2025-summary-page", "2025 annual summary image wrapper; published 2026-01-28"),
        ("https://smzt.gd.gov.cn/qhgk/gsqh/2024nd/index.html", "smzt-2024-index", "legal administrative division annual snapshot as of 2024-12-31"),
        ("https://smzt.gd.gov.cn/img/1/1573/1573773/4849400.jpg", "smzt-2025-summary-image", "2025-12-31 annual summary; visually transcribed separately")
    ]:
        records.append(fetch(url, slug, coverage))
    index = html.fromstring((ROOT / "smzt-2024-index.html").read_bytes())
    city_links = []
    for a in index.xpath("//a[@href]"):
        href = urljoin("https://smzt.gd.gov.cn/qhgk/gsqh/2024nd/index.html", a.get("href"))
        m = re.fullmatch(r"https://smzt\.gd\.gov\.cn/qhgk/gsqh/2024nd/([a-z]+)/index\.html", href)
        if m and a.text_content().strip().endswith("市"):
            city_links.append({"name":a.text_content().strip(),"slug":m.group(1),"url":href})
    assert len(city_links) == 21, city_links
    for city in city_links:
        record = fetch(city["url"], "smzt-2024-"+city["slug"], "city county/town names; legal annual snapshot as of 2024-12-31")
        records.append(record)
        doc = html.fromstring((ROOT / record["body_path"]).read_bytes())
        rows = [[re.sub(r"\s+", " ", td.text_content()).strip() for td in tr.xpath("./td|./th")] for tr in doc.xpath('//div[contains(@class,"SinglePage")]//table//tr')]
        (ROOT / ("smzt-2024-"+city["slug"]+".rows.json")).write_text(json.dumps({"city":city["name"],"source_url":city["url"],"body_sha256":record["sha256"],"rows":rows},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        print(json.dumps({"city":city["name"],"rows":len(rows),"bytes":record["bytes"]},ensure_ascii=False))
    (ROOT / "acquisition-manifest.json").write_text(json.dumps({"max_concurrent_official_requests":1,"max_attempts_per_url":2,"records":records,"city_links":city_links},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")

if __name__ == "__main__":
    if len(sys.argv) == 2 and sys.argv[1] == "--baseline":
        acquire_baseline()
    else:
        if len(sys.argv) < 3:
            raise SystemExit("Usage: discover-official.py --baseline | URL SLUG [COVERAGE]")
        print(json.dumps(fetch(sys.argv[1], sys.argv[2],sys.argv[3] if len(sys.argv)>3 else "unassessed"),ensure_ascii=False))
