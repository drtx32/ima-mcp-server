import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const reads = [
  "get_addable_knowledge_base_list", "get_knowledge_base", "get_knowledge_list",
  "get_media_info", "get_note_content", "search_knowledge", "search_knowledge_base",
];
async function catalog(workspace) {
  const env = { IMA_CLIENT_ID: "test-only", IMA_API_KEY: "test-only" };
  if (workspace) env.IMA_WORKSPACE_PATH = workspace;
  const client = new Client({ name: "ima-contract-test", version: "1" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [new URL("./server.mjs", import.meta.url).pathname],
      env, stderr: "pipe",
    }));
    assert.equal(client.getServerVersion().version, "1.1.1");
    const { tools } = await client.listTools();
    return new Map(tools.map(t => [t.name, t]));
  } finally { await client.close(); }
}
for (const attachments of [false, true]) {
  test("stdio tool contract with attachments " + attachments, async () => {
    const dir = attachments ? await mkdtemp(join(tmpdir(), "ima-tool-contract-")) : null;
    try {
      const tools = await catalog(dir);
      assert.equal(tools.size, attachments ? 10 : 8);
      for (const name of reads) {
        const t = tools.get(name);
        assert.equal(t.inputSchema.type, "object");
        assert.deepEqual(t.annotations, {
          readOnlyHint: true, destructiveHint: false, openWorldHint: false,
        });
      }
      assert.deepEqual(Object.keys(tools.get("search_knowledge_base").inputSchema.properties),
        ["query", "cursor", "limit"]);
      for (const name of ["import_urls", ...(attachments ? ["upload_file", "download_file"] : [])]) {
        const t = tools.get(name);
        assert.equal(t.annotations.readOnlyHint, false);
        assert.equal(t.annotations.destructiveHint, false);
      }
      if (!attachments) {
        assert(!tools.has("upload_file"));
        assert(!tools.has("download_file"));
      }
    } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
  });
}
