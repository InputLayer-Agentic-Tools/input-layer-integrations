import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Call {
	route: string;
	query: Record<string, string>;
	body: Record<string, unknown> | undefined;
	authorization: string | undefined;
}

type Reply = { status?: number; headers?: Record<string, string>; body?: unknown };

/** An Input Layer that answers what each test needs, for the requests to go through the real Zapier client. */
export class FakeApi {
	calls: Call[] = [];
	replies: Record<string, Reply> = {};
	private server?: Server;

	async start() {
		this.server = createServer((request, response) => {
			let raw = '';
			request.on('data', (chunk) => (raw += chunk));
			request.on('end', () => {
				const url = new URL(request.url ?? '/', 'http://localhost');
				const route = `${request.method} ${url.pathname.replace('/v1', '')}`;
				this.calls.push({
					route,
					query: Object.fromEntries(url.searchParams),
					body: raw ? JSON.parse(raw) : undefined,
					authorization: request.headers.authorization,
				});
				const {
					status = 200,
					headers = {},
					body = {},
				} = this.replies[route] ?? {
					status: 500,
					body: { message: `Unexpected request: ${route}` },
				};
				response.writeHead(status, { 'content-type': 'application/json', ...headers });
				response.end(status === 204 ? undefined : JSON.stringify(body));
			});
		});
		await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
		process.env.BASE_URL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
	}

	stop() {
		this.server?.close();
	}

	reset(replies: Record<string, Reply> = {}) {
		this.calls = [];
		this.replies = replies;
	}

	routes() {
		return this.calls.map(({ route }) => route);
	}
}
