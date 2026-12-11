import { createHash, createHmac, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import path from "node:path";

const MiB = 1024 * 1024;
const MAX_BYTES = 32 * MiB;
const fileTypes = {
  pdf: [1,"application/pdf"], doc: [3,"application/msword"],
  docx: [3,"application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ppt: [4,"application/vnd.ms-powerpoint"],
  pptx: [4,"application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  xls: [5,"application/vnd.ms-excel"],
  xlsx: [5,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  csv: [5,"text/csv"], md: [7,"text/markdown"], markdown: [7,"text/markdown"],
  png: [9,"image/png"], jpg: [9,"image/jpeg"], jpeg: [9,"image/jpeg"],
  webp: [9,"image/webp"], txt: [13,"text/plain"], xmind: [14,"application/x-xmind"],
};
const hash = (algorithm, data) => createHash(algorithm).update(data).digest("hex");
const hmac = (key, value) => createHmac("sha1", key).update(value).digest("hex");
const fail = (message) => { throw new Error(message); };
const own = (object, key) => Object.hasOwn(object, key);
function id(value, label) {
  if (typeof value !== "string" || !/^[\w-]{1,128}$/.test(value)) fail(`无效的 ${label}`);
  return value;
}
function fileName(value) {
  if (typeof value !== "string" || Buffer.byteLength(value) > 200 ||
      !value || value.startsWith(".") || /[<>:"/\\|?*\x00-\x1f\x7f]/u.test(value) ||
      value.trim() !== value || value.endsWith(".")) fail("需要一个有效的文件名，不接受路径");
  return value;
}
async function workspaceDir(root, subdir) {
  if (!root || !path.isAbsolute(root)) fail("未配置 IMA_WORKSPACE_PATH（绝对路径）");
  const canonical = await realpath(root);
  if (canonical !== path.resolve(root)) fail("Workspace 根目录不能使用符号链接");
  const full = path.join(canonical, subdir);
  for (const dir of [canonical, full]) {
    if (dir === full) await mkdir(dir, { mode: 0o700 }).catch(e => { if (e.code !== "EEXIST") throw e; });
    const st = await lstat(dir);
    if (!st.isDirectory() || (st.mode & 0o077) ||
        (typeof process.getuid === "function" && st.uid !== process.getuid())) {
      fail("Workspace 必须是服务账户拥有的私有目录（0700），不能使用符号链接");
    }
  }
  return full;
}
const IMA_RESOURCE_HOSTS = new Set(["pkb.ima.myqcloud.com", "skb.ima.myqcloud.com"]);

function safeDownloadURL(raw, extraHosts) {
  let url;
  try { url = new URL(raw); } catch { fail("IMA 未返回可下载的原件地址"); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !(host === "ima.qq.com" || IMA_RESOURCE_HOSTS.has(host) || /^[a-z0-9-]+\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(host) ||
        extraHosts.includes(host))) fail("IMA 原件的下载域名不在允许列表；请使用 IMA 客户端");
  return url;
}
const IMA_RESOURCE_HEADERS = new Set([
  "x-ima-create-url-time", "x-ima-platform", "x-ima-resource-category",
  "x-ima-sign", "x-ima-trace-id", "x-ima-uid-sha256",
]);
function safeHeaders(raw = {}, hostname) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("IMA 原件请求头格式无效");
  const headers = new Headers();
  for (const [k,v] of Object.entries(raw)) {
    if ((!/^(authorization|referer|user-agent|x-cos-[a-z0-9-]+)$/i.test(k) &&
        !(IMA_RESOURCE_HOSTS.has(hostname) && IMA_RESOURCE_HEADERS.has(k.toLowerCase()))) ||
        typeof v !== "string" || v.length > 8192 || /[\r\n\0]/.test(v)) fail("IMA 原件请求头不在允许范围");
    headers.set(k,v);
  }
  return headers;
}
export function cosPutRequest(credential, bytes, contentType, now = Math.floor(Date.now()/1000)) {
  const c = credential ?? {};
  if (!/^[a-z0-9-]+-\d+$/.test(c.bucket_name ?? "") ||
      !/^[a-z0-9-]+$/.test(c.region ?? "") ||
      !c.secret_id || !c.secret_key || !c.token || typeof c.cos_key !== "string" ||
      !c.cos_key || /[\x00-\x1f\x7f\\]/.test(c.cos_key) ||
      c.cos_key.split("/").some(x => !x || x === "." || x === "..")) fail("IMA 未返回有效的 COS 上传凭证");
  const from = Number(c.start_time), to = Number(c.expired_time);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from <= 0 || from > now + 30 || to <= now || to <= from) fail("IMA 返回的 COS 上传凭证已失效");
  const host = `${c.bucket_name}.cos.${c.region}.myqcloud.com`;
  const keyTime = `${from};${to}`;
  const pathname = "/" + c.cos_key.split("/").map(encodeURIComponent).join("/");
  const http = `put\n${pathname}\n\ncontent-length=${bytes.length}&host=${host}\n`;
  const sig = hmac(hmac(c.secret_key,keyTime), `sha1\n${keyTime}\n${hash("sha1",http)}\n`);
  return [`https://${host}${pathname}`, {
    method:"PUT", redirect:"error", signal:AbortSignal.timeout(120_000), body:bytes,
    headers:{"Content-Type":contentType,"Content-Length":String(bytes.length),
      "x-cos-security-token":c.token, Authorization:
        `q-sign-algorithm=sha1&q-ak=${c.secret_id}&q-sign-time=${keyTime}&q-key-time=${keyTime}&q-header-list=content-length;host&q-url-param-list=&q-signature=${sig}`},
  }];
}
async function safeCall(request, input, init, label) {
  let response;
  try { response = await request(input, init); } catch { fail(`${label}请求失败`); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    fail(`${label}失败（HTTP ${response.status}）`);
  }
  return response;
}

export function createAttachmentTools({ imaPost, root, request = fetch,
  extraHosts = [], maxBytes = MAX_BYTES } = {}) {
  return {
    async upload_file(args) {
      const name = fileName(args.file_name);
      const knowledge_base_id = id(args.knowledge_base_id,"knowledge_base_id");
      const folder_id = args.folder_id === undefined ? undefined : id(args.folder_id, "folder_id");
      if (folder_id && !folder_id.startsWith("folder_")) fail("无效的 folder_id");
      const target = {knowledge_base_id, ...(folder_id ? {folder_id} : {})};
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!own(fileTypes, ext)) fail("此版本不支持该文件类型");
      const [media_type, content_type] = fileTypes[ext];
      const limit = Math.min(maxBytes, ([5,7,13,14].includes(media_type) ? 10 : media_type === 9 ? 30 : 200)*MiB);
      const inbox = await workspaceDir(root, "inbox");
      const file = await open(path.join(inbox, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      let bytes;
      try {
        const st = await file.stat();
        if (!st.isFile() || st.nlink !== 1 || st.size <= 0 || st.size > limit) fail("不是普通文件、文件为空或超过大小限制");
        // Read exactly the validated limit; never follow piped input or grow the memory allocation.
        bytes = Buffer.alloc(st.size);
        let n = 0;
        while (n < bytes.length) {
          const result = await file.read(bytes, n, bytes.length - n, n);
          if (!result.bytesRead) fail("读取时文件发生变化");
          n += result.bytesRead;
        }
        const after = await file.stat();
        if (after.size !== st.size || after.mtimeMs !== st.mtimeMs || after.ctimeMs !== st.ctimeMs) fail("读取时文件发生变化");
      } finally { await file.close(); }
      const dup = await imaPost("check_repeated_names", {...target, params:[{name,media_type}]});
      const match = Array.isArray(dup?.results) && dup.results.find(row => row?.name === name);
      if (!match || typeof match.is_repeated !== "boolean") fail("未能确认文件是否同名，未上传");
      if (match.is_repeated) fail("目标目录有同名文件，不覆盖；改名后再试");
      const staged = await imaPost("create_media", {file_name:name,file_size:bytes.length,content_type,knowledge_base_id,file_ext:ext});
      const media_id = id(staged?.media_id, "media_id");
      const [destination, options] = cosPutRequest(staged.cos_credential, bytes, content_type);
      const response = await safeCall(request, destination, options, "COS 上传");
      await response.body?.cancel().catch(() => {});
      const entry = await imaPost("add_knowledge", {...target,media_type,media_id,title:name,
        file_info:{cos_key:staged.cos_credential.cos_key,file_size:bytes.length,file_name:name}});
      return { media_id:id(entry?.media_id,"入库媒体 ID"), file_name:name,
        file_size:bytes.length, sha256:hash("sha256",bytes), ...target };
    },
    async download_file(args) {
      const media_id = id(args.media_id,"media_id");
      const dir = await workspaceDir(root,"exports");
      const entries = await readdir(dir, {withFileTypes:true});
      if (entries.length >= 100) fail("导出目录已达文件数上限，请先清理旧文件");
      let free = 256 * MiB;
      for (const entry of entries) {
        if (entry.isFile()) free -= (await lstat(path.join(dir, entry.name))).size;
      }
      const limit = Math.min(maxBytes, free);
      if (limit <= 0) fail("导出目录已达容量上限，请先清理旧文件");
      const info = await imaPost("get_media_info", {media_id});
      if (![1,3,4,5,7,9,13,14,15].includes(Number(info?.media_type))) fail("这个条目不是可下载的文件附件");
      const source = safeDownloadURL(info?.url_info?.url, extraHosts);
      let inferred = "";
      try { inferred = decodeURIComponent(source.pathname.split("/").at(-1)); } catch {}
      const name = fileName(args.file_name ?? info?.file_info?.file_name ?? info?.title ?? (inferred || `${media_id}.bin`));
      const response = await safeCall(request, source, {headers:safeHeaders(info.url_info.headers, source.hostname),redirect:"error",
        signal:AbortSignal.timeout(120_000)}, "IMA 原件下载");
      const type = response.headers.get("content-type") ?? "";
      if (!response.body || /^(text\/html|application\/(json|problem\+json|xml)|text\/xml)(;|$)/i.test(type) ||
          Number(response.headers.get("content-length")) > limit) {
        await response.body?.cancel().catch(() => {});
        fail("响应不是可接受的附件，或超过大小限制");
      }
      const unique = randomUUID();
      const stored = `${unique}-${name}`;
      const temp = path.join(dir, `.${unique}.part`);
      const digest = createHash("sha256");
      let size = 0;
      const fd = await open(temp, "wx", 0o600);
      try {
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          if (size > limit) fail("附件超过大小限制");
          digest.update(chunk);
          let offset = 0;
          while (offset < chunk.byteLength) {
            const result = await fd.write(chunk, offset, chunk.byteLength-offset);
            if (!result.bytesWritten) fail("写入未完成");
            offset += result.bytesWritten;
          }
        }
        if (!size) fail("附件为空");
        await fd.close();
        await link(temp, path.join(dir, stored));
        return {media_id,file_name:name,workspace_path:`exports/${stored}`,file_size:size,sha256:digest.digest("hex")};
      } finally {
        await fd.close().catch(() => {});
        await unlink(temp).catch(() => {});
      }
    },
  };
}
