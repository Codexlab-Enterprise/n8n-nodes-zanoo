import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { e164, zanooApiRequest, zanooApiRequestAllItems } from './GenericFunctions';
import { nodeProperties } from './descriptions';

/** Template variable keys as Zanoo names them: "1", "2" (body), "header.1", "button.0" (link button). */
export function templatePayload(
	template: { name: string; language: string },
	values: Array<{ key: string; value: string }>,
	headerMedia?: { url?: string; filename?: string },
): IDataObject {
	const variables: IDataObject = {};
	const buttons: IDataObject[] = [];
	for (const { key, value } of values) {
		if (!key) continue;
		const button = /^button\.(\d+)$/.exec(key);
		if (button) buttons.push({ index: Number(button[1]), text: String(value) });
		else variables[key] = String(value);
	}
	const out: IDataObject = { name: template.name, language: template.language };
	if (Object.keys(variables).length) out.variables = variables;
	if (buttons.length) out.buttons = buttons;
	if (headerMedia?.url)
		out.header_media = headerMedia.filename
			? { url: headerMedia.url, filename: headerMedia.filename }
			: { url: headerMedia.url };
	return out;
}

const toRecord = (
	pairs: Array<{ key?: string; value?: unknown }> | undefined,
): IDataObject | undefined => {
	if (!pairs?.length) return undefined;
	const out: IDataObject = {};
	for (const p of pairs) if (p.key) out[p.key] = p.value as IDataObject[string];
	return Object.keys(out).length ? out : undefined;
};

const splitTags = (v: unknown): string[] | undefined => {
	const list = String(v ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	return list.length ? list : undefined;
};

const accountLabel = (a: IDataObject) =>
	`${a.display} (${a.name})${a.status === 'connected' ? '' : ' · disconnected'}`;

export class Zanoo implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zanoo',
		name: 'zanoo',
		icon: { light: 'file:../../icons/zanoo.svg', dark: 'file:../../icons/zanoo.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Send WhatsApp templates and messages, start flows, and manage contacts and leads in Zanoo',
		defaults: { name: 'Zanoo' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'zanooApi', required: true }],
		properties: nodeProperties,
	};

	methods = {
		loadOptions: {
			async getWhatsAppNumbers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const me = (await zanooApiRequest.call(this, 'GET', '/me')).data as IDataObject;
				return ((me.channel_accounts as IDataObject[]) ?? [])
					.filter((a) => a.channel === 'whatsapp')
					.map((a) => ({ name: accountLabel(a), value: a.id as string }));
			},
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channel = this.getCurrentNodeParameter('channel') as string | undefined;
				const me = (await zanooApiRequest.call(this, 'GET', '/me')).data as IDataObject;
				return ((me.channel_accounts as IDataObject[]) ?? [])
					.filter((a) => !channel || a.channel === channel)
					.map((a) => ({ name: accountLabel(a), value: a.id as string }));
			},
			async getTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const account = this.getCurrentNodeParameter('channelAccount') as string | undefined;
				const items = await zanooApiRequestAllItems.call(
					this,
					'/templates',
					{ status: 'approved', channel_account: account || undefined },
					500,
				);
				return items.map((t) => ({
					name: `${t.name} (${t.language})`,
					value: t.id as string,
					description: String(t.category ?? '').toLowerCase(),
				}));
			},
			async getTemplateVariables(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const id = this.getCurrentNodeParameter('template') as string | undefined;
				if (!id) return [];
				const template = (
					await zanooApiRequest.call(this, 'GET', `/templates/${encodeURIComponent(id)}`)
				).data as IDataObject;
				return ((template.variables as IDataObject[]) ?? []).map((v) => {
					const key = String(v.key);
					const where =
						v.component === 'header'
							? `Header {{${key.split('.')[1]}}}`
							: v.component === 'button'
								? `Button ${Number(key.split('.')[1]) + 1} link ending`
								: `Body {{${key}}}`;
					return {
						name: where,
						value: key,
						description: v.example ? `Example: ${v.example}` : undefined,
					};
				});
			},
			async getFlows(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channel =
					(this.getCurrentNodeParameter('channel') as string | undefined) || 'whatsapp';
				const items = await zanooApiRequestAllItems.call(
					this,
					'/flows',
					{ channel, status: 'published' },
					500,
				);
				return items.map((f) => ({ name: f.name as string, value: f.id as string }));
			},
			async getLeadStages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const stages =
					((await zanooApiRequest.call(this, 'GET', '/lead-stages')).data as IDataObject[]) ?? [];
				return stages.map((s) => ({ name: s.name as string, value: s.id as string }));
			},
			async getTeamMembers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const members =
					((await zanooApiRequest.call(this, 'GET', '/team-members')).data as IDataObject[]) ?? [];
				return members.map((m) => ({ name: `${m.name} (${m.role})`, value: m.id as string }));
			},
			async getTags(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const tags =
					((await zanooApiRequest.call(this, 'GET', '/tags')).data as IDataObject[]) ?? [];
				return tags.map((t) => ({ name: `${t.name} (${t.contacts})`, value: t.name as string }));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		const templates = new Map<string, IDataObject>();

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const results = await run.call(this, resource, operation, i, templates);
				for (const json of results) out.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Zanoo's answers are already NodeApiErrors (with the hint); anything else is wrapped.
				throw error instanceof NodeApiError || error instanceof NodeOperationError
					? error
					: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}

const idempotencyHeader = (
	ctx: IExecuteFunctions,
	i: number,
	action: string,
): IDataObject | undefined => {
	const key = String(ctx.getNodeParameter('options.idempotencyKey', i, '') ?? '').trim();
	if (!key) return undefined;
	// Scoped to this workflow and action, so one order id used in two workflows never replays the other.
	return {
		'Idempotency-Key': `n8n:${ctx.getWorkflow().id ?? 'wf'}:${action}:${key}`.slice(0, 255),
	};
};

async function run(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
	templates: Map<string, IDataObject>,
): Promise<IDataObject[]> {
	const param = <T = unknown>(name: string, fallback?: T) =>
		this.getNodeParameter(name, i, fallback) as T;

	if (resource === 'message' && operation === 'sendTemplate') {
		const id = param<string>('template');
		let template = templates.get(id);
		if (!template) {
			template = (await zanooApiRequest.call(this, 'GET', `/templates/${encodeURIComponent(id)}`))
				.data as IDataObject;
			templates.set(id, template);
		}
		const values =
			(param<IDataObject>('variables', {}).variable as Array<{ key: string; value: string }>) ?? [];
		const header = param<IDataObject>('headerMedia', {});
		const body: IDataObject = {
			channel: 'whatsapp',
			channel_account: param<string>('channelAccount', '') || (template.channel_account as string),
			to: e164(param('to')),
			type: 'template',
			template: templatePayload(
				template as { name: string; language: string },
				values,
				header as { url?: string; filename?: string },
			),
		};
		return [
			(
				await zanooApiRequest.call(
					this,
					'POST',
					'/messages',
					body,
					undefined,
					idempotencyHeader(this, i, 'send_template'),
				)
			).data,
		];
	}

	if (resource === 'message' && operation === 'send') {
		const channel = param<string>('channel');
		const type = param<string>('messageType');
		const body: IDataObject = {
			channel,
			channel_account: param<string>('channelAccount', ''),
			to: channel === 'whatsapp' ? e164(param('to', '')) : param<string>('to', ''),
			conversation_id: param<string>('conversationId', ''),
			type,
		};
		if (type === 'text' || type === 'buttons') body.text = param<string>('text');
		if (type === 'buttons') {
			const buttons = (
				(param<IDataObject>('buttons', {}).button as Array<{ id: string; title: string }>) ?? []
			).filter((b) => b.title);
			if (!buttons.length || buttons.length > 3)
				throw new NodeOperationError(this.getNode(), 'Add 1 to 3 buttons.', { itemIndex: i });
			body.buttons = buttons.map((b, n) => ({
				id: b.id || `btn_${n + 1}`,
				title: b.title.slice(0, 20),
			}));
		}
		if (['image', 'video', 'audio', 'document'].includes(type)) {
			body.media = {
				url: param<string>('mediaUrl'),
				caption: type === 'audio' ? undefined : param<string>('caption', '') || undefined,
				filename: param<string>('filename', '') || undefined,
			};
		}
		return [
			(
				await zanooApiRequest.call(
					this,
					'POST',
					'/messages',
					body,
					undefined,
					idempotencyHeader(this, i, 'send_message'),
				)
			).data,
		];
	}

	if (resource === 'flow' && operation === 'start') {
		const channel = param<string>('channel');
		const body: IDataObject = {
			to: channel === 'whatsapp' ? e164(param('to', '')) : param<string>('to', ''),
			conversation_id: param<string>('conversationId', ''),
			channel_account: param<string>('channelAccount', ''),
			contact_name: param<string>('contactName', ''),
			variables: toRecord(
				param<IDataObject>('flowVariables', {}).variable as Array<{ key: string; value: string }>,
			),
		};
		return [
			(
				await zanooApiRequest.call(
					this,
					'POST',
					`/flows/${encodeURIComponent(param<string>('flow'))}/runs`,
					body,
					undefined,
					idempotencyHeader(this, i, 'start_flow'),
				)
			).data,
		];
	}

	if (resource === 'contact' && operation === 'upsert') {
		const extra = param<IDataObject>('additionalFields', {});
		const body: IDataObject = {
			phone: e164(param('phone')),
			name: extra.name,
			email: extra.email,
			tags: splitTags(extra.tags),
			attributes: toRecord(
				(extra.attributes as IDataObject | undefined)?.attribute as Array<{
					key: string;
					value: string;
				}>,
			),
		};
		return [(await zanooApiRequest.call(this, 'POST', '/contacts/upsert', body)).data];
	}

	if (resource === 'contact' && operation === 'get') {
		return [
			(
				await zanooApiRequest.call(
					this,
					'GET',
					`/contacts/${encodeURIComponent(param<string>('contactId'))}`,
				)
			).data,
		];
	}

	if ((resource === 'contact' || resource === 'lead') && operation === 'getAll') {
		const returnAll = param<boolean>('returnAll', false);
		const filters = param<IDataObject>('filters', {});
		const qs: IDataObject = {
			// Exact lookup; Zanoo needs the country code (400 otherwise).
			phone: e164(filters.phone),
			q: filters.q,
			tag: filters.tag,
			stage: resource === 'lead' ? filters.stage : undefined,
		};
		return zanooApiRequestAllItems.call(
			this,
			resource === 'lead' ? '/leads' : '/contacts',
			qs,
			returnAll ? undefined : param<number>('limit', 50),
		);
	}

	if (resource === 'lead' && operation === 'create') {
		const extra = param<IDataObject>('additionalFields', {});
		// The name is optional: Zanoo names a lead after its phone, else its email.
		if (!param<string>('name', '') && !extra.phone && !extra.email) {
			throw new NodeOperationError(this.getNode(), 'Give at least a name, phone number or email.', {
				itemIndex: i,
			});
		}
		const body: IDataObject = {
			name: param<string>('name', ''),
			phone: e164(extra.phone),
			email: extra.email,
			company: extra.company,
			channel: extra.channel,
			stage: extra.stage,
			priority: extra.priority,
			value: extra.value,
			currency: extra.currency,
			tags: splitTags(extra.tags),
			custom_fields: toRecord(
				(extra.customFields as IDataObject | undefined)?.field as Array<{
					key: string;
					value: string;
				}>,
			),
		};
		return [(await zanooApiRequest.call(this, 'POST', '/leads', body)).data];
	}

	if (resource === 'lead' && operation === 'get') {
		return [
			(
				await zanooApiRequest.call(
					this,
					'GET',
					`/leads/${encodeURIComponent(param<string>('leadId'))}`,
				)
			).data,
		];
	}

	if (resource === 'lead' && operation === 'assign') {
		// null unassigns.
		const body: IDataObject = { user_id: param<string>('userId', '') || null };
		return [
			(
				await zanooApiRequest.call(
					this,
					'POST',
					`/leads/${encodeURIComponent(param<string>('leadId'))}/assign`,
					body,
				)
			).data,
		];
	}

	if (resource === 'lead' && operation === 'moveStage') {
		const body: IDataObject = { stage: param<string>('stage') };
		const version = param<number>('expectedVersion', 0);
		if (version) body.expected_version = version;
		return [
			(
				await zanooApiRequest.call(
					this,
					'POST',
					`/leads/${encodeURIComponent(param<string>('leadId'))}/stage`,
					body,
				)
			).data,
		];
	}

	throw new NodeOperationError(
		this.getNode(),
		`The operation "${operation}" is not known for "${resource}".`,
		{ itemIndex: i },
	);
}
