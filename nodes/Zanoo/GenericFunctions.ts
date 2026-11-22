import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

/**
 * Calls to the Zanoo Developer API (`<base>/v1/...`). Answers are `{data}` for one object and
 * `{data, next_cursor}` for a page; errors are `{error: {code, message, param, request_id}}`.
 */

type Context = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

const HINTS: Record<string, string> = {
	INVALID_API_KEY:
		'Create a new key in Zanoo → Settings → Developers → API keys and update the credential.',
	MISSING_SCOPE:
		'Create a key with the "Full access" preset in Zanoo → Settings → Developers, or tick the missing permission.',
	OUTSIDE_WINDOW:
		'WhatsApp allows a free-form message only within 24 hours of the customer’s last message. Send a template instead.',
	RECIPIENT_OPTED_OUT: 'This contact opted out of messages (they replied STOP).',
	TEMPLATE_NOT_APPROVED: 'Pick a template WhatsApp has approved.',
	CHANNEL_ACCOUNT_REQUIRED:
		'Your workspace has more than one account on this channel: choose which one sends.',
	PLAN_LIMIT_REACHED:
		'Each active Zanoo Trigger uses one of your plan’s webhook endpoints (Growth 2, Pro 10).',
	FEATURE_NOT_IN_PLAN: 'The Developer API is included on Zanoo’s Growth plan and above.',
};

export async function baseUrl(this: Context): Promise<string> {
	const credentials = await this.getCredentials('zanooApi');
	return String(credentials.baseUrl || 'https://api.zanoo.in').replace(/\/+$/, '');
}

/** The `{error}` object of a failed call, wherever the HTTP helper put the response body. */
export function zanooErrorOf(error: unknown): {
	code?: string;
	message?: string;
	param?: string | null;
	request_id?: string;
} {
	const e = error as IDataObject & {
		response?: { data?: IDataObject; body?: IDataObject };
		cause?: { response?: { data?: IDataObject } };
	};
	const body = (e?.response?.data ?? e?.response?.body ?? e?.cause?.response?.data ?? e?.error) as
		| IDataObject
		| undefined;
	const inner =
		body && typeof body === 'object' ? (body.error as IDataObject | undefined) : undefined;
	return (inner && typeof inner === 'object' ? inner : {}) as {
		code?: string;
		message?: string;
		param?: string | null;
		request_id?: string;
	};
}

export async function zanooApiRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	headers?: IDataObject,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
	const options: IHttpRequestOptions = {
		method,
		url: `${await baseUrl.call(this)}/v1${path}`,
		qs: clean(qs ?? {}),
		headers: { Accept: 'application/json', ...(headers ?? {}) },
		json: true,
	};
	if (body !== undefined) options.body = clean(body);
	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, 'zanooApi', options);
	} catch (error) {
		const err = zanooErrorOf(error);
		const hint = err.code ? HINTS[err.code] : undefined;
		const apiError = new NodeApiError(this.getNode(), error as JsonObject, {
			message: err.message ?? undefined,
		});
		// Set after construction: NodeApiError replaces a given description with the response's message.
		const description = [
			hint,
			err.param ? `Field: ${err.param}` : undefined,
			err.code ? `Code: ${err.code}` : undefined,
			err.request_id ? `Request: ${err.request_id}` : undefined,
		]
			.filter(Boolean)
			.join(' · ');
		if (description) apiError.description = description;
		throw apiError;
	}
}

/** Every page of a list route, or the first `limit` items. */
export async function zanooApiRequestAllItems(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	path: string,
	qs: IDataObject = {},
	limit?: number,
): Promise<IDataObject[]> {
	const out: IDataObject[] = [];
	let cursor: string | undefined;
	do {
		const page = (await zanooApiRequest.call(this, 'GET', path, undefined, {
			...qs,
			limit: 100,
			cursor,
		})) as { data?: IDataObject[]; next_cursor?: string | null };
		out.push(...(page.data ?? []));
		cursor = page.next_cursor ?? undefined;
	} while (cursor && (limit === undefined || out.length < limit));
	return limit === undefined ? out : out.slice(0, limit);
}

/** Drops empty values: n8n sends '' for fields left blank. null is kept (it means "none", e.g. unassign). */
export function clean(obj: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [k, v] of Object.entries(obj)) {
		if (v === undefined || v === '') continue;
		if (Array.isArray(v) && v.length === 0) continue;
		if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0)
			continue;
		out[k] = v;
	}
	return out;
}

/** +E.164: strips spaces, dashes and brackets; a leading 00 becomes +. */
export function e164(v: unknown): string | undefined {
	if (v === undefined || v === null || v === '') return undefined;
	let s = String(v)
		.trim()
		.replace(/[\s\-().]/g, '');
	if (s.startsWith('00')) s = `+${s.slice(2)}`;
	if (!s.startsWith('+') && /^\d{11,15}$/.test(s)) s = `+${s}`;
	return s;
}

/**
 * `Zanoo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>[,v1=…]`,
 * the same check as the Developer API docs. Two v1 values appear for 24 h after a secret rotation.
 */
export function verifySignature(
	rawBody: string,
	header: string | undefined,
	secret: string,
	toleranceSec = 300,
	now = Date.now(),
): boolean {
	if (!header || !secret) return false;
	const parts = header.split(',').map((p) => {
		const i = p.indexOf('=');
		return i < 0 ? [p.trim(), ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()];
	});
	const t = Number(parts.find(([k]) => k === 't')?.[1]);
	if (!t || Math.abs(now / 1000 - t) > toleranceSec) return false;
	const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
	return parts.some(
		([k, v]) =>
			k === 'v1' &&
			v.length === expected.length &&
			timingSafeEqual(Buffer.from(v), Buffer.from(expected)),
	);
}
