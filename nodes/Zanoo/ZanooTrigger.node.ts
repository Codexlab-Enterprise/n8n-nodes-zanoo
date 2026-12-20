import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';
import { verifySignature, zanooApiRequest } from './GenericFunctions';

/**
 * Zanoo Trigger. Activating the workflow creates a webhook endpoint in Zanoo for this node's URL and
 * the one event chosen (`POST /v1/webhook-endpoints`, `source: "n8n"`, so it doesn't count toward the
 * plan's endpoint limit); deactivating deletes it. Zanoo filters the deliveries itself (`filters`:
 * button replies, a status, a stage). The endpoint's signing secret (shown once, at creation) is kept
 * in the node's static data, and every delivery's `Zanoo-Signature` is checked against the raw body.
 * The secret is never rolled: re-activating the workflow subscribes afresh.
 */

/** Trigger choice → Zanoo event type. "Button reply" is a received message of type interactive_reply. */
export const EVENTS: Record<string, string> = {
	messageReceived: 'message.received',
	buttonReply: 'message.received',
	messageStatus: 'message.status',
	messageFailed: 'message.status',
	leadCreated: 'lead.created',
	leadStageChanged: 'lead.stage_changed',
	leadWon: 'lead.stage_changed',
};

/** The endpoint `filters` for a trigger choice and its options, or undefined for none. */
export function filtersFor(event: string, options: IDataObject): IDataObject | undefined {
	if (event === 'buttonReply') return { message_types: ['interactive_reply'] };
	if (event === 'messageFailed') return { message_statuses: ['failed'] };
	if (event === 'leadWon') return { lead_stages: ['won'] };
	if (event === 'messageStatus' && options.status) return { message_statuses: [options.status] };
	if (event === 'leadStageChanged' && options.toStage)
		return { lead_stages: [String(options.toStage).toLowerCase()] };
	return undefined;
}

/**
 * Whether a delivery is for this node: the event type, and a button's title (the one thing Zanoo
 * can't filter on). Types, statuses and stages were filtered by Zanoo already.
 */
export function matches(event: string, options: IDataObject, envelope: IDataObject): boolean {
	if (envelope.type !== EVENTS[event]) return false;
	if (event !== 'buttonReply') return true;
	const want = String(options.reply ?? '')
		.trim()
		.toLowerCase();
	if (!want) return true;
	const message = ((envelope.data ?? {}) as IDataObject).message as IDataObject | undefined;
	const reply = (message?.interactive_reply ?? {}) as IDataObject;
	return [reply.id, reply.title].some(
		(v) =>
			String(v ?? '')
				.trim()
				.toLowerCase() === want,
	);
}

/** An endpoint's filters as Zanoo answers them, for comparing with what the node wants. */
const sameFilters = (have: IDataObject | undefined, want: IDataObject | undefined): boolean => {
	const norm = (f: IDataObject | undefined) =>
		JSON.stringify(
			['message_types', 'message_statuses', 'lead_stages'].map(
				(k) => (f?.[k] as string[] | null) ?? null,
			),
		);
	return norm(have) === norm(want);
};

interface EndpointState {
	endpointId?: string;
	secret?: string;
}

export class ZanooTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zanoo Trigger',
		name: 'zanooTrigger',
		icon: { light: 'file:../../icons/zanoo.svg', dark: 'file:../../icons/zanoo.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts the workflow when a message, button reply, delivery update or lead event happens in Zanoo',
		defaults: { name: 'Zanoo Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'zanooApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'event',
				type: 'options',
				required: true,
				default: 'messageReceived',
				options: [
					{
						name: 'Button Reply',
						value: 'buttonReply',
						description: 'A customer tapped a button or picked a list option in your message',
					},
					{ name: 'Lead Created', value: 'leadCreated', description: 'A new lead was added' },
					{
						name: 'Lead Stage Changed',
						value: 'leadStageChanged',
						description: 'A lead moved to another stage',
					},
					{ name: 'Lead Won', value: 'leadWon', description: 'A lead was moved to Won' },
					{
						name: 'Message Failed',
						value: 'messageFailed',
						description: 'A message you sent could not be delivered (with the reason)',
					},
					{
						name: 'Message Received',
						value: 'messageReceived',
						description: 'A customer sent a message',
					},
					{
						name: 'Message Status Changed',
						value: 'messageStatus',
						description: 'A message you sent was sent, delivered, read or failed',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						event: [
							'messageReceived',
							'buttonReply',
							'messageStatus',
							'messageFailed',
							'leadStageChanged',
						],
					},
				},
				options: [
					{
						displayName: 'Channel',
						name: 'channel',
						type: 'options',
						default: '',
						description: 'Only for this channel',
						options: [
							{ name: 'Any', value: '' },
							{ name: 'Instagram', value: 'instagram' },
							{ name: 'Telegram', value: 'telegram' },
							{ name: 'Web Chat', value: 'webchat' },
							{ name: 'WhatsApp', value: 'whatsapp' },
						],
						displayOptions: {
							show: {
								'/event': ['messageReceived', 'buttonReply', 'messageStatus', 'messageFailed'],
							},
						},
					},
					{
						displayName: 'Number or Account Name or ID',
						name: 'channelAccount',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getChannelAccounts',
							loadOptionsDependsOn: ['options.channel'],
						},
						default: '',
						description:
							'Only for this number or account. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
						displayOptions: {
							show: {
								'/event': ['messageReceived', 'buttonReply', 'messageStatus', 'messageFailed'],
							},
						},
					},
					{
						displayName: 'Only This Reply',
						name: 'reply',
						type: 'string',
						default: '',
						description:
							'Only when the button title or ID is exactly this (not case-sensitive). Empty = any button.',
						displayOptions: { show: { '/event': ['buttonReply'] } },
					},
					{
						displayName: 'Only This Status',
						name: 'status',
						type: 'options',
						default: '',
						options: [
							{ name: 'Any', value: '' },
							{ name: 'Delivered', value: 'delivered' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Read', value: 'read' },
							{ name: 'Sent', value: 'sent' },
						],
						displayOptions: { show: { '/event': ['messageStatus'] } },
					},
					{
						displayName: 'Only When Moved To Name or ID',
						name: 'toStage',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getLeadStages' },
						default: '',
						description:
							'Only when the lead moves to this stage. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
						displayOptions: { show: { '/event': ['leadStageChanged'] } },
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getLeadStages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const stages =
					((await zanooApiRequest.call(this, 'GET', '/lead-stages')).data as IDataObject[]) ?? [];
				return [
					{ name: 'Any', value: '' },
					...stages.map((s) => ({ name: s.name as string, value: s.id as string })),
				];
			},
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channel = this.getCurrentNodeParameter('options.channel') as string | undefined;
				const me = (await zanooApiRequest.call(this, 'GET', '/me')).data as IDataObject;
				const accounts = ((me.channel_accounts as IDataObject[]) ?? []).filter(
					(a) => !channel || a.channel === channel,
				);
				return [
					{ name: 'Any', value: '' },
					...accounts.map((a) => ({ name: `${a.display} (${a.name})`, value: a.id as string })),
				];
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as EndpointState;
				if (!state.endpointId) return false;
				try {
					const endpoint = (
						await zanooApiRequest.call(
							this,
							'GET',
							`/webhook-endpoints/${encodeURIComponent(state.endpointId)}`,
						)
					).data as IDataObject;
					// Same URL, event and filters, and on: keep it. Otherwise subscribe afresh.
					const event = this.getNodeParameter('event') as string;
					const want = filtersFor(event, {
						status: this.getNodeParameter('options.status', ''),
						toStage: this.getNodeParameter('options.toStage', ''),
					});
					if (
						endpoint.url === this.getNodeWebhookUrl('default') &&
						endpoint.enabled !== false &&
						JSON.stringify(endpoint.events) === JSON.stringify([EVENTS[event]]) &&
						sameFilters(endpoint.filters as IDataObject | undefined, want)
					)
						return true;
				} catch (error) {
					// Deleted in Zanoo's dashboard: forget it and create a new one. Anything else is reported.
					if ((error as NodeApiError).httpCode !== '404')
						throw new NodeApiError(this.getNode(), error as JsonObject);
				}
				delete state.endpointId;
				delete state.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const event = this.getNodeParameter('event') as string;
				const channel = this.getNodeParameter('options.channel', '') as string;
				const account = this.getNodeParameter('options.channelAccount', '') as string;
				const body: IDataObject = {
					url: this.getNodeWebhookUrl('default'),
					events: [EVENTS[event]],
					source: 'n8n',
					description: `n8n: ${event}`,
				};
				if (channel) body.channels = [channel];
				if (account) body.channel_accounts = [account];
				const filters = filtersFor(event, {
					status: this.getNodeParameter('options.status', ''),
					toStage: this.getNodeParameter('options.toStage', ''),
				});
				if (filters) body.filters = filters;
				const created = (await zanooApiRequest.call(this, 'POST', '/webhook-endpoints', body)) as {
					data: IDataObject;
					secret: string;
				};
				const state = this.getWorkflowStaticData('node') as EndpointState;
				state.endpointId = created.data.id as string;
				state.secret = created.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as EndpointState;
				if (state.endpointId) {
					try {
						await zanooApiRequest.call(
							this,
							'DELETE',
							`/webhook-endpoints/${encodeURIComponent(state.endpointId)}`,
						);
					} catch (error) {
						// Already gone is fine; anything else is reported.
						if ((error as { httpCode?: string }).httpCode !== '404') return false;
					}
				}
				delete state.endpointId;
				delete state.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const state = this.getWorkflowStaticData('node') as EndpointState;
		if (state.secret) {
			if (!req.rawBody && typeof req.readRawBody === 'function') await req.readRawBody();
			const raw = req.rawBody ? req.rawBody.toString('utf8') : '';
			const header = this.getHeaderData()['zanoo-signature'] as string | undefined;
			if (!raw || !verifySignature(raw, header, state.secret)) {
				const res = this.getResponseObject();
				res.status(401).json({ error: 'Invalid Zanoo-Signature' });
				return { noWebhookResponse: true };
			}
		}

		const envelope = this.getBodyData();
		const options: IDataObject = { reply: this.getNodeParameter('options.reply', '') as string };
		if (!matches(this.getNodeParameter('event') as string, options, envelope)) return {};
		return { workflowData: [this.helpers.returnJsonArray(envelope)] };
	}
}
