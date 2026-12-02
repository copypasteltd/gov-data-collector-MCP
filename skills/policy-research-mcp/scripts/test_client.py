"""Local-only tests: no external services, credentials, runtime or bytecode files."""
import contextlib
import io
import json
import os
import socket
import sys
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from unittest.mock import patch
sys.dont_write_bytecode = True
import policy_mcp as m


class Tests(unittest.TestCase):
    def setUp(self):
        self.seen, self.redirect, self.sse, self.wrong = [], None, False, False
        self.names, self.wrapper = sorted(m.TOOLS), {"ok": True, "data": {"report": "首行\r\n次行\r\n"}}
        self.error, self.http_status, self.notify_status = None, None, 204
        owner = self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_): pass
            def do_POST(self):
                msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                owner.seen.append((msg, dict(self.headers)))
                if owner.redirect or owner.http_status:
                    self.send_response(307 if owner.redirect else owner.http_status)
                    if owner.redirect: self.send_header("Location", owner.redirect)
                    self.end_headers(); return
                if "id" not in msg:
                    self.send_response(owner.notify_status); self.end_headers(); return
                method = msg["method"]
                result = ({"protocolVersion": "2025-06-18"} if method == "initialize" else
                          {"tools": [{"name": n} for n in owner.names]} if method == "tools/list" else
                          {"structuredContent": owner.wrapper, "content": [{"type": "text", "text": "poison"}]})
                reply = {"jsonrpc": "2.0", "id": 999 if owner.wrong else msg["id"],
                         "error" if owner.error else "result": owner.error or result}
                raw = json.dumps(reply, ensure_ascii=False).encode("utf-8")
                if owner.sse:
                    raw = b': keepalive\r\ndata: {"jsonrpc":"2.0","method":"note"}\r\n\r\ndata: ' + raw + b'\r\n\r\n'
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream" if owner.sse else "application/json")
                self.send_header("Mcp-Session-Id", "mock-session")
                self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.thread = Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        self.thread.start(); self.url = "http://127.0.0.1:%d/mcp" % self.server.server_port
    def tearDown(self):
        self.server.shutdown(); self.thread.join(); self.server.server_close()
    def cli(self, *args, key="mock-secret"):
        out, err = io.StringIO(), io.StringIO()
        with patch.dict(os.environ, {"POLICY_MCP_URL": "invalid", "POLICY_MCP_API_KEY": key}, clear=False), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = m.main(["--url", self.url, *args])
        self.assertNotIn("mock-secret", out.getvalue() + err.getvalue())
        self.assertNotIn(self.url, out.getvalue() + err.getvalue())
        return code, out.getvalue() + err.getvalue()
    def test_initialize_headers_auth_and_exact_seven(self):
        self.assertEqual(self.cli("check")[0], 0)
        self.assertEqual([x[0]["method"] for x in self.seen], ["initialize", "notifications/initialized", "tools/list"])
        init = self.seen[0][0]; self.assertEqual(init["id"], 1)
        self.assertEqual(init["params"]["protocolVersion"], "2025-03-26"); self.assertEqual(init["params"]["capabilities"], {})
        headers = {k.lower(): v for k, v in self.seen[-1][1].items()}
        self.assertEqual(headers["authorization"], "Bearer mock-secret")
        self.assertEqual(headers["mcp-protocol-version"], "2025-06-18"); self.assertEqual(headers["mcp-session-id"], "mock-session")
        self.assertEqual(headers["accept"], "application/json, text/event-stream")
        for names in (self.names[:-1], self.names + [self.names[0]], self.names[:-1] + ["unknown"]):
            self.names = names; self.assertIn("tool_set_mismatch", self.cli("check")[1])
    def test_anonymous_and_401_private_and_passthrough(self):
        self.notify_status = 202; self.assertEqual(self.cli("tools", key="")[0], 0)
        self.assertIn("key_required", self.cli("call", "research_list", "--args", "{}", key="")[1])
        self.http_status = 401; self.assertIn("http_401", self.cli("call", "policy_search", "--args", "{}", key="")[1])
        self.http_status = None
        args = {"objective": "only explicit", "idempotency_key": "unchanged-key"}
        self.assertEqual(self.cli("call", "research_start", "--args", json.dumps(args))[0], 0)
        self.assertEqual(self.seen[-1][0]["params"]["arguments"], args)
    def test_tool_errors_and_structured_precedence(self):
        self.wrapper = {"ok": False, "error": {"code": "forbidden", "message": "mock-secret"}}
        code, output = self.cli("call", "policy_search", "--args", "{}")
        self.assertEqual(code, 1); self.assertIn("forbidden", output)
        for result in ({"isError": True, "content": []}, {"content": [{"type": "text", "text": json.dumps(self.wrapper)}]}):
            with self.assertRaises(m.ClientError): m.tool_data({"result": result})
        self.error = {"code": -32602, "message": "mock-secret"}
        self.assertIn("rpc_-32602", self.cli("tools")[1])
    def test_redirect_never_forwarded(self):
        self.redirect = self.url + "/target"
        self.assertIn("redirect_refused", self.cli("check")[1]); self.assertEqual(len(self.seen), 1)
    def test_write_timeout_never_retried(self):
        client = m.Client(self.url, "mock-secret")
        with patch.object(client.opener, "open", side_effect=socket.timeout) as opened:
            with self.assertRaisesRegex(m.ClientError, "outcome unknown.*research_get/research_list"):
                client.call("research_start", {"objective": "x", "idempotency_key": "keep"})
            self.assertEqual(opened.call_count, 1)
    def test_report_crlf_exclusive_and_response(self):
        stored = {}
        def exclusive(path, mode):
            self.assertEqual(mode, "xb")
            if path in stored: raise FileExistsError()
            class Sink(io.BytesIO):
                def close(sink): stored[path] = sink.getvalue(); super().close()
            return Sink()
        with patch("builtins.open", side_effect=exclusive), patch.object(os.path, "lexists", return_value=False):
            args = ("call", "research_get", "--args", '{"research_id":"abc","view":"report"}', "--output", "response", "--report-output", "report")
            self.assertEqual(self.cli(*args)[0], 0)
            self.assertEqual(stored["report"], self.wrapper["data"]["report"].encode("utf-8"))
            self.assertEqual(json.loads(stored["response"])["result"]["structuredContent"], self.wrapper)
            self.assertIn("output_exists", self.cli(*args)[1]); self.assertEqual(len(stored), 2)
    def test_explicit_result_display_and_actual_service_codes(self):
        self.wrapper = {"ok": True, "data": {"items": [{"title": "真实字段"}]}, "warnings": ["partial remains"]}
        code, output = self.cli("call", "policy_search", "--args", "{}", "--print-data")
        self.assertEqual(code, 0); self.assertEqual(json.loads(output), self.wrapper)
        for code in ("not_ready", "invalid_state", "idempotency_conflict", "runtime_unavailable"):
            self.wrapper = {"ok": False, "error": {"code": code, "message": "mock-secret"}}
            result, output = self.cli("call", "policy_search", "--args", "{}")
            self.assertEqual(result, 1); self.assertIn(code, output)
    def test_sse_and_wrong_id(self):
        self.sse = True; self.assertEqual(self.cli("check")[0], 0)
        self.wrong = True; self.assertIn("response_id_mismatch", self.cli("check")[1])
    def test_limits_urls_and_invalid_args(self):
        for suffix in ("?query", "#fragment", "?", "#"):
            with self.assertRaises(m.ClientError): m.Client(self.url + suffix)
        for url in ("file:///mcp", "http://user:secret@localhost/mcp"):
            with self.assertRaises(m.ClientError): m.Client(url)
        self.assertIn("invalid_args", self.cli("call", "policy_search", "--args", "[]")[1])
        self.assertIn("usage", self.cli("call", "unknown", "--args", "{}")[1])
        with patch.object(m, "LIMIT", 10): self.assertIn("response_too_large", self.cli("tools")[1])


if __name__ == "__main__":
    unittest.main()
