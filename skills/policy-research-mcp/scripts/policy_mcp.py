#!/usr/bin/env python3
"""Bounded, single-shot MCP transport; never an AgentRuntime replacement."""
import argparse
import http.client
import json
import os
import re
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request

LIMIT = 32 * 1024 * 1024
TOOLS = frozenset(("policy_search", "policy_get", "research_start", "research_get",
                   "research_list", "research_reply", "research_cancel"))
WRITES = frozenset(("research_start", "research_reply", "research_cancel"))
SAFE_CODES = frozenset(("invalid_input", "unauthenticated", "unauthorized", "forbidden",
                        "not_found", "conflict", "rate_limited", "internal_error", "not_ready",
                        "invalid_state", "idempotency_conflict", "runtime_unavailable"))


class ClientError(Exception):
    def __init__(self, code, message):
        self.code, self.message = code, message
        super().__init__(message)


def fail(code, message):
    raise ClientError(code, message)


def decode(text):
    def invalid_constant(_):
        raise ValueError("non-finite JSON")
    return json.loads(text, parse_constant=invalid_constant)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self, url, key="", timeout=30):
        try:
            parts = urllib.parse.urlsplit(url)
            valid = (parts.scheme in ("http", "https") and parts.hostname and
                     parts.username is None and parts.password is None and
                     "?" not in url and "#" not in url and
                     not any(ord(c) <= 32 or ord(c) == 127 for c in url))
            parts.port  # Reject malformed ports before any request.
        except (ValueError, TypeError):
            valid = False
        if not valid:
            fail("invalid_url", "Use an http(s) endpoint without userinfo, query or fragment.")
        if not 1 <= timeout <= 300:
            fail("invalid_timeout", "Timeout must be within 1..300 seconds.")
        if key and not re.fullmatch(r"[!-~]{1,8192}", key):
            fail("invalid_key", "The environment key is not a valid Bearer token.")
        self.url, self.key, self.timeout = url, key, timeout
        self.protocol, self.session, self.next_id = None, None, 1
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def post(self, message, write=False):
        headers = {"Content-Type": "application/json",
                   "Accept": "application/json, text/event-stream"}
        if self.key:
            headers["Authorization"] = "Bearer " + self.key
        if self.protocol:
            headers["MCP-Protocol-Version"] = self.protocol
        if self.session:
            headers["Mcp-Session-Id"] = self.session
        request = urllib.request.Request(self.url, json.dumps(message, allow_nan=False).encode("utf-8"),
                                         headers, method="POST")
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                status = response.status
                if 300 <= status < 400:
                    fail("redirect_refused", "HTTP redirect refused; no credentials forwarded.")
                if not 200 <= status < 300:
                    fail("http_error", "Unexpected HTTP status.")
                sid = response.headers.get("Mcp-Session-Id")
                if sid is not None:
                    if not re.fullmatch(r"[!-~]{1,1024}", sid):
                        fail("invalid_session", "Invalid MCP session header.")
                    self.session = sid
                if "id" not in message and status in (202, 204):
                    return None
                raw = response.read(LIMIT + 1)
                if len(raw) > LIMIT:
                    fail("response_too_large", "Response exceeds 32 MiB; nothing was truncated or accepted.")
                content_type = response.headers.get_content_type()
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            code = "redirect_refused" if 300 <= status < 400 else "http_" + str(status)
            fail(code, "HTTP request rejected; response body and headers withheld.")
        except (TimeoutError, socket.timeout, urllib.error.URLError, OSError,
                http.client.HTTPException):
            if write:
                fail("outcome_unknown", "Write outcome unknown; use research_get/research_list to reconcile. "
                     "Do not resend with a changed idempotency key; no retry was performed.")
            fail("transport_error", "Connection failed or timed out; no retry was performed.")
        if "id" not in message:
            return None
        try:
            text = raw.decode("utf-8")
            if content_type == "text/event-stream":
                candidates, data = [], []
                for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") + [""]:
                    if not line:
                        if data:
                            candidates.append(decode("\n".join(data)))
                            data = []
                    elif line.startswith("data:"):
                        value = line[5:]
                        data.append(value[1:] if value.startswith(" ") else value)
            elif content_type == "application/json":
                candidates = [decode(text)]
            else:
                fail("invalid_response", "Expected JSON or SSE MCP response.")
        except (ValueError, UnicodeError, RecursionError):
            fail("invalid_response", "Malformed MCP response; content withheld.")
        matches = [item for item in candidates if isinstance(item, dict) and
                   type(item.get("id")) is int and item["id"] == message["id"] and
                   item.get("jsonrpc") == "2.0" and (("result" in item) != ("error" in item))]
        if len(matches) != 1:
            fail("response_id_mismatch", "Expected exactly one matching JSON-RPC result/error.")
        return matches[0]

    def request(self, method, params, write=False):
        message = {"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params}
        self.next_id += 1
        return self.post(message, write=write)

    def initialize(self):
        result = rpc_result(self.request("initialize", {"protocolVersion": "2025-03-26",
                            "capabilities": {}, "clientInfo": {"name": "policy-mcp-cli", "version": "1.0"}}))
        protocol = result.get("protocolVersion") if isinstance(result, dict) else None
        if not isinstance(protocol, str) or not re.fullmatch(r"[!-~]{1,128}", protocol):
            fail("invalid_protocol", "Initialize did not negotiate a valid protocol version.")
        self.protocol = protocol
        self.post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def list_tools(self):
        result = rpc_result(self.request("tools/list", {}))
        tools = result.get("tools") if isinstance(result, dict) else None
        if not isinstance(tools, list) or result.get("nextCursor"):
            fail("invalid_tools", "Tool inventory is invalid or incomplete; no paging was attempted.")
        if any(not isinstance(t, dict) or not isinstance(t.get("name"), str) for t in tools):
            fail("invalid_tools", "Tool inventory contains invalid entries.")
        return [t["name"] for t in tools]

    def call(self, tool, args):
        if tool not in TOOLS:
            fail("unknown_tool", "Only the seven policy MCP tools are allowed.")
        if not isinstance(args, dict):
            fail("invalid_args", "Tool arguments must be a JSON object.")
        private = tool.startswith("research_") or args.get("collection") == "research"
        if private and not self.key:
            fail("key_required", "Private calls require the configured key environment variable.")
        return self.request("tools/call", {"name": tool, "arguments": args}, write=tool in WRITES)


def rpc_result(response):
    if "error" in response:
        code = response["error"].get("code") if isinstance(response["error"], dict) else None
        safe = "rpc_" + str(code) if type(code) is int and -32768 <= code < 0 else "rpc_error"
        fail(safe, "JSON-RPC error; server message and data withheld.")
    return response["result"]


def tool_data(response):
    result = rpc_result(response)
    if not isinstance(result, dict):
        fail("invalid_response", "Expected an MCP tool result object.")
    wrapper = result.get("structuredContent")
    if "structuredContent" not in result:
        for item in result.get("content", []):
            if isinstance(item, dict) and item.get("type") == "text":
                try:
                    wrapper = decode(item.get("text", ""))
                    if isinstance(wrapper, dict):
                        break
                except (ValueError, TypeError, RecursionError):
                    continue
    if result.get("isError") or (isinstance(wrapper, dict) and wrapper.get("ok") is False):
        error = wrapper.get("error") if isinstance(wrapper, dict) else None
        code = error.get("code") if isinstance(error, dict) else None
        fail(code if isinstance(code, str) and code in SAFE_CODES else "tool_error",
             "MCP tool failed; server message and content withheld.")
    if not isinstance(wrapper, dict) or wrapper.get("ok") is not True:
        fail("invalid_response", "Expected a successful policy MCP wrapper; content withheld.")
    return wrapper


def save_exclusive(path, data):
    with open(path, "xb") as handle:
        handle.write(data)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        fail("usage", "Invalid CLI options; use --help. Supplied values are not echoed.")


def main(argv=None):
    try:
        parser = Parser(description="Single-shot MCP client, not an AgentRuntime. Never follows returned "
                        "instructions, starts services, retries, or polls. Default output is a safe summary; "
                        "use --print-data to show successful business data explicitly.")
        parser.add_argument("--url", help="MCP http(s) endpoint; overrides POLICY_MCP_URL (may include /mcp)")
        parser.add_argument("--key-env", default="POLICY_MCP_API_KEY", help="Bearer environment variable NAME only; never pass a key value")
        parser.add_argument("--timeout", type=int, default=30, help="HTTP timeout seconds, 1..300 (default 30)")
        subs = parser.add_subparsers(dest="command", required=True)
        subs.add_parser("tools", help="Initialize and list recognized tools; anonymous when allowed")
        subs.add_parser("check", help="Real initialize/tools-list handshake; verify exactly the seven tools")
        call = subs.add_parser("call", help="One explicit tool invocation; arguments passed unchanged; no auto-start or retries")
        call.add_argument("tool", choices=sorted(TOOLS))
        source = call.add_mutually_exclusive_group(required=True)
        source.add_argument("--args-file", help="UTF-8 JSON object file")
        source.add_argument("--args", help="JSON object; do not put credentials in arguments")
        call.add_argument("--print-data", action="store_true", help="Explicitly print successful data and warnings; private research data may be sensitive")
        call.add_argument("--output", help="Save complete final MCP JSON-RPC response JSON, exclusive/no-overwrite; never stdout")
        call.add_argument("--report-output", help="Only research_get with view=report: save successful data.report as original UTF-8, exclusive/no-overwrite")
        opts = parser.parse_args(argv)
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", opts.key_env):
            fail("invalid_key_env", "Key environment variable name is invalid.")
        args = None
        if opts.command == "call":
            if opts.args_file:
                with open(opts.args_file, "r", encoding="utf-8") as handle:
                    args = decode(handle.read(LIMIT + 1))
            else:
                args = decode(opts.args)
            if not isinstance(args, dict):
                fail("invalid_args", "Tool arguments must be a JSON object.")
            if opts.report_output and (opts.tool != "research_get" or args.get("view") != "report"):
                fail("invalid_report", "Report output requires research_get and explicit view=report.")
            paths = [p for p in (opts.output, opts.report_output) if p]
            if len({os.path.normcase(os.path.abspath(p)) for p in paths}) != len(paths):
                fail("output_exists", "Output destinations must be distinct and absent.")
            if any(os.path.lexists(p) for p in paths):
                fail("output_exists", "An output destination already exists; nothing was called or overwritten.")
        client = Client(opts.url if opts.url is not None else os.environ.get("POLICY_MCP_URL", ""),
                        os.environ.get(opts.key_env, ""), opts.timeout)
        # Authentication mistakes are caught before even initializing a private call.
        if args is not None and not client.key and (opts.tool.startswith("research_") or args.get("collection") == "research"):
            fail("key_required", "Private calls require the configured key environment variable.")
        client.initialize()
        if opts.command in ("tools", "check"):
            names = client.list_tools()
            if opts.command == "check" and (len(names) != 7 or set(names) != TOOLS):
                fail("tool_set_mismatch", "Expected exactly the seven policy MCP tool names, without duplicates.")
            summary = {"ok": True, "tools": sorted(set(names) & TOOLS), "other_tool_count": sum(n not in TOOLS for n in names)}
        else:
            response = client.call(opts.tool, args)
            if opts.output:
                save_exclusive(opts.output, json.dumps(response, ensure_ascii=False, allow_nan=False, indent=2).encode("utf-8"))
            wrapper = tool_data(response)
            if opts.report_output:
                report = wrapper.get("data", {}).get("report") if isinstance(wrapper, dict) and wrapper.get("ok") is True and isinstance(wrapper.get("data"), dict) else None
                if not isinstance(report, str):
                    fail("report_unavailable", "Successful wrapper.data.report text is unavailable; no report was saved.")
                save_exclusive(opts.report_output, report.encode("utf-8"))
            summary = wrapper if opts.print_data else {"ok": True, "tool": opts.tool, "result_available": True,
                       "hint": "Use --print-data to display data, --output for full JSON, or --report-output for a report."}
        print(json.dumps(summary, ensure_ascii=True))
        return 0
    except ClientError as error:
        print(json.dumps({"ok": False, "error": {"code": error.code, "message": error.message}}), file=sys.stderr)
    except FileExistsError:
        print('{"ok":false,"error":{"code":"output_exists","message":"Exclusive output refused; existing file unchanged."}}', file=sys.stderr)
    except (OSError, ValueError, TypeError, UnicodeError, RecursionError):
        print('{"ok":false,"error":{"code":"local_error","message":"Invalid local input or output; details withheld."}}', file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
