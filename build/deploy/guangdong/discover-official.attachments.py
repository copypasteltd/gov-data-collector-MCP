#!/usr/bin/env python3
"""Acquire only attachment URLs observed in archived provincial pages."""
from pathlib import Path
import runpy, json, sys
from lxml import html
sys.stdout.reconfigure(encoding="utf-8")
module = runpy.run_path(str(Path(__file__).with_name("discover-official.py")))
root, fetch = module["ROOT"], module["fetch"]
for slug in ("sts", "mzs", "yjs", "yfs"):
    page = root / ("smzt-2024-"+slug+".html")
    doc = html.fromstring(page.read_bytes())
    images = doc.xpath('//div[contains(@class,"SinglePage")]//img/@src')
    assert len(images) == 1
    meta = fetch(images[0], "smzt-2024-"+slug+"-table", "2024-12-31 city county and township table; visual transcription required")
    print(json.dumps({"city_slug":slug,"body_path":meta["body_path"],"sha256":meta["sha256"]},ensure_ascii=False))
