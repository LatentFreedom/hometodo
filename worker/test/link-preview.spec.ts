import { describe, expect, it, vi } from 'vitest';
import { fetchPreviewImage, findPreviewImage, isFetchableUrl } from '../src/lib/link-preview';

const PAGE = 'https://shop.example.com/items/desk?ref=1';

function html(head: string): string {
	return `<!doctype html><html><head><title>Desk</title>${head}</head><body>...</body></html>`;
}

function page(body: string, init: ResponseInit = {}): Response {
	return new Response(body, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }, ...init });
}

describe('findPreviewImage', () => {
	it('reads og:image, in either attribute order and quote style', () => {
		expect(findPreviewImage(html('<meta property="og:image" content="https://cdn.example.com/desk.jpg">'), PAGE)).toBe('https://cdn.example.com/desk.jpg');
		expect(findPreviewImage(html("<meta content='https://cdn.example.com/a.png?w=1&amp;h=2' property='og:image' />"), PAGE)).toBe(
			'https://cdn.example.com/a.png?w=1&h=2',
		);
	});

	it('falls back to twitter:image and prefers og:image when both exist', () => {
		expect(findPreviewImage(html('<meta name="twitter:image" content="https://cdn.example.com/t.jpg">'), PAGE)).toBe('https://cdn.example.com/t.jpg');
		const both = '<meta name="twitter:image" content="https://cdn.example.com/t.jpg"><meta property="og:image" content="https://cdn.example.com/o.jpg">';
		expect(findPreviewImage(html(both), PAGE)).toBe('https://cdn.example.com/o.jpg');
	});

	it('resolves a relative path against the page', () => {
		expect(findPreviewImage(html('<meta property="og:image" content="/img/desk.jpg">'), PAGE)).toBe('https://shop.example.com/img/desk.jpg');
	});

	it('returns null for a page with no image or a non-http one', () => {
		expect(findPreviewImage(html('<meta name="description" content="A desk">'), PAGE)).toBeNull();
		expect(findPreviewImage(html('<meta property="og:image" content="javascript:alert(1)">'), PAGE)).toBeNull();
		expect(findPreviewImage('', PAGE)).toBeNull();
	});
});

describe('isFetchableUrl', () => {
	it('allows a named public host over http or https', () => {
		expect(isFetchableUrl('https://www.example.com/item')).toBe(true);
		expect(isFetchableUrl('http://shop.example.co.uk/x')).toBe(true);
	});

	it('refuses IP literals, localhost, private names, and other schemes', () => {
		for (const url of [
			'http://127.0.0.1/',
			'http://localhost/',
			'http://localhost:8787/api',
			'http://app.localhost/',
			'http://10.0.0.5/admin',
			'http://192.168.1.1/',
			'http://169.254.169.254/latest/meta-data',
			'http://[::1]/',
			'http://0x7f.1/',
			'http://printer.local/',
			'http://intranet/',
			'http://user:pass@example.com/',
			'ftp://example.com/file',
			'file:///etc/passwd',
		]) {
			expect(isFetchableUrl(url), url).toBe(false);
		}
	});
});

describe('fetchPreviewImage', () => {
	it('never fetches a link to 127.0.0.1 or localhost', async () => {
		const fetcher = vi.fn<typeof fetch>();
		expect(await fetchPreviewImage('http://127.0.0.1/', fetcher)).toBeNull();
		expect(await fetchPreviewImage('http://localhost/', fetcher)).toBeNull();
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('follows a redirect to a public page and reads its image', async () => {
		const fetcher = vi.fn<typeof fetch>(async (input) =>
			String(input) === PAGE
				? new Response(null, { status: 301, headers: { Location: '/items/desk-v2' } })
				: page(html('<meta property="og:image" content="https://cdn.example.com/v2.jpg">')),
		);
		expect(await fetchPreviewImage(PAGE, fetcher)).toBe('https://cdn.example.com/v2.jpg');
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('refuses a redirect into a private address', async () => {
		const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }));
		expect(await fetchPreviewImage(PAGE, fetcher)).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('stops after 3 redirects', async () => {
		const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { Location: PAGE } }));
		expect(await fetchPreviewImage(PAGE, fetcher)).toBeNull();
		expect(fetcher).toHaveBeenCalledTimes(4);
	});

	it('returns null for a blocked page, a non-HTML answer, or a network error', async () => {
		expect(await fetchPreviewImage(PAGE, async () => page('Forbidden', { status: 403 }))).toBeNull();
		expect(await fetchPreviewImage(PAGE, async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))).toBeNull();
		expect(
			await fetchPreviewImage(PAGE, async () => {
				throw new TypeError('network down');
			}),
		).toBeNull();
	});
});
