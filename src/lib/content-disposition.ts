// ─────────────────────────────────────────────────────────────────────────────
// content-disposition.ts — 文件下载响应头的唯一构造处（ASCII 兜底名 + RFC 5987 真名）
//
// 【为什么必须集中】文件名常来自用户输入（收藏夹标题、文章标题）。HTTP 头只允许
// ISO-8859-1，中文直接拼进去会变乱码；而 CR/LF 拼进去就是响应头注入。两条纪律：
//   · 真名走 RFC 5987 的 `filename*=UTF-8''<百分号编码>`，并给一个**固定 ASCII 兜底名**；
//   · 调用方仍要先清洗文件名 —— 本模块只保证编码正确，不负责语义清洗。
//
// rfc5987 比 encodeURIComponent 多编码 `!'()*`：这些不属于 attr-char，`*` 还会与
// ext-value 语法撞车。CR/LF/引号由此一并百分号化，所以即便调用方漏清洗也注入不了头。
// ─────────────────────────────────────────────────────────────────────────────

/**
 * RFC 5987 的 ext-value 编码。
 *
 * `encodeURIComponent` 会漏掉 `!'()*`，而这几个字符不属于 attr-char（`*` 尤其会与
 * ext-value 的语法撞车），所以补一轮手动编码。
 */
export function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * 附件下载的 Content-Disposition 值：`attachment; filename="<ASCII>"; filename*=UTF-8''<真名>`。
 *
 * @param filename     用户可见文件名（可含中文；**调用方须先做文件系统/头安全清洗**）
 * @param asciiFallback 纯 ASCII 兜底名（固定串，绝不能含用户输入）
 */
export function attachmentDisposition(filename: string, asciiFallback: string): string {
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987(filename)}`;
}
