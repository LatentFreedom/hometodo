/**
 * Reads the preview picture a shop page names for itself (og:image or twitter:image),
 * so a purchase card shows the item without the owner uploading anything. Only the
 * image's address is kept; the picture is never copied or stored.
 */

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;
// The meta tags sit in <head>; half a megabyte covers a heavy head without reading a whole page
const MAX_BYTES = 512 * 1024;
const MAX_IMAGE_URL = 2000;

// In order of preference: og:image is what shops fill in most carefully
const IMAGE_KEYS = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];

/**
 * A link the Worker may fetch: http or https to a named host. IP literals, localhost,
 * and names that only mean something on a private network are refused, so a saved link
 * cannot point the Worker at an internal address.
 */
export function isFetchableUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
	if (url.username || url.password) return false;
	const host = url.hostname.toLowerCase().replace(/\.$/, '');
	if (host === '' || !host.includes('.')) return false;
	// IPv6 literals arrive in brackets; an all-numeric dotted name is an IPv4 literal,
	// and so is a last label that is a number (0x7f.1, 127.1)
	if (host.startsWith('[') || /^[\d.]+$/.test(host) || /^(0x[\da-f]+|\d+)$/.test(host.split('.').pop() ?? '')) return false;
	if (host === 'localhost' || /\.(localhost|local|internal|lan|home|arpa)$/.test(host)) return false;
	return true;
}

function decodeEntities(text: string): string {
	return text
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#0*39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&#x2F;|&#47;/gi, '/');
}

function attribute(tag: string, name: string): string | null {
	const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
	return match ? decodeEntities(match[2] ?? match[3] ?? match[4] ?? '').trim() : null;
}

/** The page's preview image as an absolute http(s) address, or null when it names none. */
export function findPreviewImage(html: string, pageUrl: string): string | null {
	const found = new Map<string, string>();
	for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
		const key = (attribute(tag, 'property') ?? attribute(tag, 'name'))?.toLowerCase();
		const content = attribute(tag, 'content');
		if (key && content && IMAGE_KEYS.includes(key) && !found.has(key)) found.set(key, content);
	}
	for (const key of IMAGE_KEYS) {
		const content = found.get(key);
		if (!content) continue;
		try {
			const absolute = new URL(content, pageUrl);
			if ((absolute.protocol === 'http:' || absolute.protocol === 'https:') && absolute.href.length <= MAX_IMAGE_URL) return absolute.href;
		} catch {
			// A broken address in one tag; try the next key
		}
	}
	return null;
}

async function readCapped(response: Response): Promise<string> {
	if (!response.body) return '';
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (size < MAX_BYTES) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.byteLength;
	}
	await reader.cancel().catch(() => undefined);
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes.subarray(0, MAX_BYTES));
}

/**
 * Fetches the page and returns its preview image address. Every failure (a blocked
 * host, a bot wall, a timeout, a page with no image) is null: a missing picture must
 * never fail the save it follows. Redirects are followed by hand so each hop passes
 * the same host check as the first.
 */
export async function fetchPreviewImage(pageUrl: string, fetcher: typeof fetch = fetch): Promise<string | null> {
	let current = pageUrl;
	try {
		const signal = AbortSignal.timeout(TIMEOUT_MS);
		for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
			if (!isFetchableUrl(current)) return null;
			const response = await fetcher(current, {
				redirect: 'manual',
				signal,
				headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; HomeTodosLinkPreview/1.0)' },
			});
			const location = response.headers.get('Location');
			if (response.status >= 300 && response.status < 400 && location) {
				await response.body?.cancel();
				current = new URL(location, current).href;
				continue;
			}
			if (!response.ok || !(response.headers.get('Content-Type') ?? '').includes('html')) {
				await response.body?.cancel();
				return null;
			}
			return findPreviewImage(await readCapped(response), current);
		}
	} catch {
		// Network error or timeout
	}
	return null;
}
