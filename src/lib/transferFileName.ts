// Pure filename extraction and sanitization for LAN transfer links (Node-testable).

/**
 * Extracts a displayable file name from a transfer message link
 * (e.g. `/download/<token>?name=report.pdf` or with additional query params).
 */
export function transferFileName(content: string): string {
  try {
    const parsed = new URL(
      content.startsWith('http')
        ? content
        : `http://tiez.local${content.startsWith('/') ? '' : '/'}${content}`,
    );
    const queryName = parsed.searchParams.get('name');
    if (queryName && queryName.trim()) return queryName.trim();
    const lastSegment = parsed.pathname.split('/').pop();
    if (lastSegment) {
      try {
        return decodeURIComponent(lastSegment);
      } catch {
        return lastSegment;
      }
    }
  } catch {}
  return content.split('/').pop()?.split('?')[0] || 'downloaded_file';
}

/**
 * Strips path separators, traversal segments (`..`), and control chars so a
 * remote filename can never escape the local download cache directory.
 */
export function sanitizeTransferFileName(rawName: string): string {
  const base = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return cleaned.slice(0, 140) || 'downloaded_file';
}
