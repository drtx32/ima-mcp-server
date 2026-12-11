import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAttachmentTools } from "./attachments.mjs";

const bytes = Buffer.from("synthetic attachment");
const signedHeaders = Object.fromEntries([
  "X-IMA-Create-URL-Time", "X-IMA-Platform", "X-IMA-Resource-Category",
  "X-IMA-Sign", "X-IMA-Trace-ID", "X-IMA-UID-SHA256",
].map(k => [k, "synthetic"]));
const cases = [
  ["https://pkb.ima.myqcloud.com/asset", signedHeaders, [], null],
  ["https://skb.ima.myqcloud.com/asset", signedHeaders, [], null],
  ["https://skb.ima.myqcloud.com.example.org/asset", signedHeaders, [], /下载域名不在允许列表/],
  ["http://skb.ima.myqcloud.com/asset", signedHeaders, [], /下载域名不在允许列表/],
  ["https://bucket.cos.ap-shanghai.myqcloud.com/asset", signedHeaders, [], /请求头不在允许范围/],
  ["https://explicit.example.org/asset", signedHeaders, ["explicit.example.org"], /请求头不在允许范围/],
  ["https://skb.ima.myqcloud.com/asset", {"X-Unrelated": "a"}, [], /请求头不在允许范围/],
];
for (const [url, headers, extraHosts, error] of cases) {
  test("download host/header boundary: " + url + " " + (error ? Object.keys(headers).length : "allowed"), async () => {
    const root = await mkdtemp(join(tmpdir(), "ima-host-test-"));
    let requests = 0;
    try {
      const { download_file } = createAttachmentTools({
        root, extraHosts,
        imaPost: async () => ({ media_type: 5, url_info: { url, headers } }),
        request: async (target, options) => {
          requests++;
          assert.equal(target.href, url);
          assert.equal(options.redirect, "error");
          for (const k of Object.keys(headers)) assert.equal(options.headers.get(k), headers[k]);
          return new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } });
        },
      });
      const call = download_file({ media_id: "synthetic", file_name: "example.xlsx" });
      if (error) {
        await assert.rejects(call, error);
        assert.equal(requests, 0);
      } else {
        const result = await call;
        assert.equal(requests, 1);
        assert.equal(result.file_size, bytes.length);
        assert.equal(result.sha256, createHash("sha256").update(bytes).digest("hex"));
        assert.deepEqual(await readFile(join(root, result.workspace_path)), bytes);
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
}
